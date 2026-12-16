//! Gate 1d (route R1): the PoKoS verify path compiled to Wasm.
//!
//! `config.rs` and `encoding.rs` are the prover crate's own files (port.sh copies them);
//! this file replaces `stark/air.rs`, `stark/proof.rs` and `verifier.rs`, taking the
//! periodic columns from the crate's compact export instead of rebuilding them.
#![no_std]
#![allow(dead_code)]
extern crate alloc;

mod config;
mod encoding;

use alloc::{borrow::Cow, vec, vec::Vec};
use config::{Blinding, ProofSettings, setup_config};
use ed25519_pokos_air::scalar_mul::{
    FIRST_ROW, NIBBLES, PERIODIC_TABLE_P_BASE, PERIODIC_TABLE_Q_BASE, PERIODIC_WIDTH, PHASE_T,
    PHASE_X_IN, PHASE_Y_IN, STEP_ROWS, TABLE_ENTRIES, table_col,
};
use ed25519_pokos_air::{PUBLIC_VALUE_COUNT, SeedChainConstraints, TRACE_COLS, TRACE_ROWS, WINDOW_COUNT};
use p3_air::{Air, AirBuilder, BaseAir};
use p3_field::PrimeCharacteristicRing;
use p3_koala_bear::KoalaBear;
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl};

pub type Context = [u8; 32];

/// `periodic.bin` is `ed25519_pokos::export_periodic_columns()`.
static PERIODIC: &[u8] = include_bytes!("periodic.bin");
const BALANCED_OFFSET: i32 = 7;

/// Rebuilds the periodic columns from the export, the way the crate's own test does.
fn periodic_columns() -> Vec<Vec<KoalaBear>> {
    let bytes = PERIODIC;
    let mut columns = vec![vec![KoalaBear::ZERO; TRACE_ROWS]; PERIODIC_WIDTH];
    let count = u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize;
    let (sparse, table) = bytes[4..].split_at(count * 8);
    for entry in sparse.as_chunks::<8>().0 {
        let col = u16::from_le_bytes([entry[0], entry[1]]) as usize;
        let row = u16::from_le_bytes([entry[2], entry[3]]) as usize;
        columns[col][row] = KoalaBear::new(u32::from_le_bytes(entry[4..8].try_into().unwrap()));
    }
    for step in 0..WINDOW_COUNT {
        let first_row = FIRST_ROW + step * STEP_ROWS;
        for entry in 0..TABLE_ENTRIES {
            let at = (step * TABLE_ENTRIES + entry) * 96;
            let nibbles = |field: usize, offset: i32| -> Vec<KoalaBear> {
                let from = at + 32 * field;
                let field_bytes = &table[from..from + 32];
                (0..NIBBLES)
                    .map(|k| {
                        let nibble = (field_bytes[k / 2] >> (4 * (k % 2))) & 0xf;
                        KoalaBear::from_i32(i32::from(nibble) - offset)
                    })
                    .collect()
            };
            let (x, y, dxy) = (nibbles(0, BALANCED_OFFSET), nibbles(1, 0), nibbles(2, BALANCED_OFFSET));
            for (phase, base, constant) in [
                (PHASE_T, PERIODIC_TABLE_P_BASE, &dxy),
                (PHASE_X_IN, PERIODIC_TABLE_P_BASE, &y),
                (PHASE_X_IN, PERIODIC_TABLE_Q_BASE, &x),
                (PHASE_Y_IN, PERIODIC_TABLE_P_BASE, &x),
                (PHASE_Y_IN, PERIODIC_TABLE_Q_BASE, &y),
            ] {
                for (k, &value) in constant.iter().enumerate() {
                    columns[table_col(base, entry, k)][first_row + phase] = value;
                }
            }
        }
    }
    columns
}

struct SeedChainAir {
    periodic: Vec<Vec<KoalaBear>>,
}

impl BaseAir<KoalaBear> for SeedChainAir {
    fn width(&self) -> usize {
        TRACE_COLS
    }

    fn num_periodic_columns(&self) -> usize {
        PERIODIC_WIDTH
    }

    fn periodic_columns(&self) -> Cow<'_, [Vec<KoalaBear>]> {
        Cow::Borrowed(&self.periodic)
    }

    fn num_public_values(&self) -> usize {
        PUBLIC_VALUE_COUNT
    }
}

impl<AB: AirBuilder<F = KoalaBear>> Air<AB> for SeedChainAir {
    fn eval(&self, builder: &mut AB) {
        SeedChainConstraints.eval(builder);
    }
}

/// `envelope` is `serialize_proof` output: magic, commit, public key, context, length, proof.
pub fn verify_envelope(envelope: &[u8], public_key: &[u8; 32], context: &Context) -> bool {
    if envelope.len() < 144 || &envelope[..8] != b"EPKOS001" {
        return false;
    }
    let commit: [u8; 64] = envelope[8..72].try_into().unwrap();
    if envelope[72..104] != public_key[..] || envelope[104..136] != context[..] {
        return false;
    }
    let Some(proof) = encoding::deserialize_seed_chain_proof(&envelope[144..]) else {
        return false;
    };
    let air = SeedChainAir { periodic: periodic_columns() };
    let config = setup_config(ProofSettings::active(), Blinding::Public, context);
    let public_values = ed25519_pokos_air::public_values_from_statement(&commit, public_key);
    p3_uni_stark::verify(&config, &air, &proof, &public_values).is_ok()
}

#[contract]
pub struct Pokos;

#[contractimpl]
impl Pokos {
    pub fn verify(_env: Env, proof: Bytes, public_key: BytesN<32>, context: BytesN<32>) -> bool {
        let envelope = proof.to_alloc_vec();
        verify_envelope(&envelope, &public_key.to_array(), &context.to_array())
    }

    /// The part of `verify` that only rebuilds the public tables, to size it on its own.
    pub fn tables(_env: Env) -> u32 {
        periodic_columns().len() as u32
    }
}
