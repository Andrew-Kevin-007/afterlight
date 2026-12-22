//! Contract B: verifies an ed25519-pokos proof in one transaction.
//!
//! The proof shows knowledge of an Ed25519 seed, bound to a public key and to a 32-byte
//! context, with a post-quantum STARK. This contract decodes the proof, replays the
//! Fiat-Shamir transcript, and checks the FRI low-degree test and every Merkle opening. The
//! two evaluations at the out-of-domain point that do not fit beside that code in 128 KiB of
//! Wasm are done by `periodic` (C) and `constraints` (A), whose addresses are fixed when this
//! contract is created and never change.
#![no_std]
extern crate alloc;

mod decode;
mod stark;

use alloc::vec::Vec;

use ed25519_pokos_air::public_values_from_statement;
use pokos_common::Error;
use pokos_common::config::verifier_config;
use pokos_common::field::{
    CHALLENGE_BYTES, encode_challenge, encode_challenges_into, encode_vals_into,
};
use pokos_common::interface::{ConstraintsClient, PeriodicClient};
use soroban_sdk::{Address, Bytes, BytesN, Env, contract, contractimpl, contracttype};

/// Starts every envelope: `ed25519_pokos::PROOF_FORMAT_MAGIC`.
const MAGIC: &[u8; 8] = b"EPKOS001";
/// Magic, commitment to the seed (64), public key (32), context (32), proof length (8).
const HEADER_BYTES: usize = 8 + 64 + 32 + 32 + 8;
/// A transaction cannot carry more than this, so nothing larger is worth copying.
const MAX_ENVELOPE_BYTES: u32 = 1 << 17;

#[contracttype]
enum Key {
    Periodic,
    Constraints,
}

#[contract]
pub struct Verifier;

#[contractimpl]
impl Verifier {
    /// Fixes the contracts that do the out-of-domain evaluations. There is no way to change
    /// them afterwards.
    pub fn __constructor(env: Env, periodic: Address, constraints: Address) {
        env.storage().instance().set(&Key::Periodic, &periodic);
        env.storage()
            .instance()
            .set(&Key::Constraints, &constraints);
    }

    /// Succeeds only if `envelope` is a valid proof, for exactly `public_key` and `context`,
    /// that the prover knew the seed behind `public_key`.
    ///
    /// `envelope` is the output of `ed25519_pokos::serialize_proof`.
    pub fn verify(
        env: Env,
        envelope: Bytes,
        public_key: BytesN<32>,
        context: BytesN<32>,
    ) -> Result<(), Error> {
        if !(HEADER_BYTES as u32..=MAX_ENVELOPE_BYTES).contains(&envelope.len()) {
            return Err(Error::MalformedEnvelope);
        }
        let bytes = envelope.to_alloc_vec();
        let (header, proof) = bytes.split_at(HEADER_BYTES);
        let field = |from: usize, len: usize| &header[from..from + len];
        let declared = u64::from_be_bytes(
            field(HEADER_BYTES - 8, 8)
                .try_into()
                .map_err(|_| Error::MalformedEnvelope)?,
        );
        if field(0, 8) != MAGIC || declared != proof.len() as u64 {
            return Err(Error::MalformedEnvelope);
        }
        let (public_key, context) = (public_key.to_array(), context.to_array());
        if field(72, 32) != public_key {
            return Err(Error::PublicKeyMismatch);
        }
        if field(104, 32) != context {
            return Err(Error::ContextMismatch);
        }
        let commit: [u8; 64] = field(8, 64)
            .try_into()
            .map_err(|_| Error::MalformedEnvelope)?;

        let proof = decode::decode_proof(proof).ok_or(Error::MalformedProof)?;
        let public_values = public_values_from_statement(&commit, &public_key);
        let config = verifier_config(&context);

        stark::verify(&config, &proof, &public_values, |ood| {
            let storage = env.storage().instance();
            let periodic: Address = storage.get(&Key::Periodic).ok_or(Error::ProofRejected)?;
            let constraints: Address =
                storage.get(&Key::Constraints).ok_or(Error::ProofRejected)?;
            let point = |value| BytesN::from_array(&env, &encode_challenge(value));

            let zeta = point(&ood.zeta);
            let periodic_values = PeriodicClient::new(&env, &periodic)
                .try_evaluate(&zeta)
                .map_err(|_| Error::ProofRejected)?
                .map_err(|_| Error::ProofRejected)?;

            let mut opened = Vec::with_capacity(
                (ood.trace_local.len() + ood.trace_next.len()) * CHALLENGE_BYTES,
            );
            encode_challenges_into(&mut opened, ood.trace_local);
            encode_challenges_into(&mut opened, ood.trace_next);
            let mut public = Vec::with_capacity(public_values.len() * 4);
            encode_vals_into(&mut public, &public_values);

            ConstraintsClient::new(&env, &constraints)
                .try_check(
                    &Bytes::from_slice(&env, &opened),
                    &periodic_values,
                    &Bytes::from_slice(&env, &public),
                    &zeta,
                    &point(&ood.alpha),
                    &point(&ood.quotient),
                )
                .map_err(|_| Error::ProofRejected)?
                .map_err(|_| Error::ProofRejected)
        })
    }
}
