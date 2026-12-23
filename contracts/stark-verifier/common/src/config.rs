//! The verifier-side STARK configuration of the ed25519-pokos proof.
//!
//! It mirrors `ed25519_pokos::stark::config` at the pinned revision, with the settings of
//! `ed25519_pokos_air::settings` and a verifier that commits to nothing: where the prover
//! draws blinding randomness, this configuration holds [`NoRng`], which is never asked for
//! any.
use core::convert::Infallible;

use ed25519_pokos_air::settings::{
    BATCH_POW_BITS, COMMIT_POW_BITS, DIGEST_BYTES, LOG_BLOWUP, LOG_FINAL_POLY_LEN, MAX_LOG_ARITY,
    MERKLE_CAP_HEIGHT, MERKLE_SALT_ELEMS, NUM_QUERIES, NUM_RANDOM_CODEWORDS, QUERY_POW_BITS,
    RNG_SEED,
};
use p3_challenger::{HashChallenger, SerializingChallenger32};
use p3_commit::ExtensionMmcs;
use p3_dft::Radix2DitParallel;
use p3_field::extension::BinomialExtensionField;
use p3_fri::{FriParameters, HidingFriPcs};
use p3_keccak::Keccak256Hash;
use p3_koala_bear::KoalaBear;
use p3_merkle_tree::MerkleTreeHidingMmcs;
use p3_symmetric::{CompressionFunctionFromHasher, SerializingHasher};
use p3_uni_stark::{Proof, StarkConfig};
use rand_core::{Rng, SeedableRng, TryCryptoRng, TryRng};

/// The base field.
pub type Val = KoalaBear;
/// The field the out-of-domain point and the other challenges live in.
pub type Challenge = BinomialExtensionField<Val, 4>;
/// A Merkle digest.
pub type Digest = [u8; DIGEST_BYTES];

type ByteHash = Keccak256Hash;
type FieldHash = SerializingHasher<ByteHash>;
type Compress = CompressionFunctionFromHasher<ByteHash, 2, DIGEST_BYTES>;
type ValMmcs =
    MerkleTreeHidingMmcs<Val, u8, FieldHash, Compress, NoRng, 2, DIGEST_BYTES, MERKLE_SALT_ELEMS>;
type ChallengeMmcs = ExtensionMmcs<Val, Challenge, ValMmcs>;
type Challenger = SerializingChallenger32<Val, HashChallenger<u8, ByteHash, DIGEST_BYTES>>;
type Dft = Radix2DitParallel<Val>;
type Pcs = HidingFriPcs<Val, Dft, ValMmcs, ChallengeMmcs, NoRng>;

/// The STARK configuration the proof is verified under.
pub type Config = StarkConfig<Pcs, Challenge, Challenger>;
/// A proof under [`Config`].
pub type StarkProof = Proof<Config>;

/// The blinding source of a configuration that only verifies.
///
/// A verifier commits to nothing, so nothing may draw from it: any draw is a bug and aborts
/// rather than returning bytes that a caller could mistake for randomness.
#[derive(Clone, Copy, Debug)]
pub struct NoRng;

impl TryRng for NoRng {
    type Error = Infallible;

    fn try_next_u32(&mut self) -> Result<u32, Infallible> {
        unreachable!("the verifier draws no randomness")
    }

    fn try_next_u64(&mut self) -> Result<u64, Infallible> {
        unreachable!("the verifier draws no randomness")
    }

    fn try_fill_bytes(&mut self, _dst: &mut [u8]) -> Result<(), Infallible> {
        unreachable!("the verifier draws no randomness")
    }
}

// The trait only states that a source would be fit to blind with; `NoRng` is never used to.
impl TryCryptoRng for NoRng {}

impl SeedableRng for NoRng {
    type Seed = [u8; 0];

    fn from_seed(_seed: [u8; 0]) -> Self {
        Self
    }

    /// Cloning the commitment scheme reseeds its generator; that must not count as a draw.
    fn from_rng<R: Rng + ?Sized>(_rng: &mut R) -> Self {
        Self
    }
}

/// The configuration for verifying a proof made for `context`.
///
/// The transcript starts from `RNG_SEED || context`, so every challenge depends on the
/// context and a proof made for another one does not verify.
pub fn verifier_config(context: &[u8; 32]) -> Config {
    let byte_hash = ByteHash {};
    let val_mmcs = ValMmcs::new(
        FieldHash::new(byte_hash),
        Compress::new(byte_hash),
        MERKLE_CAP_HEIGHT,
        NoRng,
    );
    let fri_params = FriParameters {
        log_blowup: LOG_BLOWUP,
        log_final_poly_len: LOG_FINAL_POLY_LEN,
        max_log_arity: MAX_LOG_ARITY,
        num_queries: NUM_QUERIES,
        batch_proof_of_work_bits: BATCH_POW_BITS,
        commit_proof_of_work_bits: COMMIT_POW_BITS,
        query_proof_of_work_bits: QUERY_POW_BITS,
        mmcs: ChallengeMmcs::new(val_mmcs.clone()),
    };
    let pcs = Pcs::new(
        Dft::default(),
        val_mmcs,
        fri_params,
        NUM_RANDOM_CODEWORDS,
        NoRng,
    );
    let mut seed = [0; 8 + 32];
    seed[..8].copy_from_slice(&RNG_SEED.to_le_bytes());
    seed[8..].copy_from_slice(context);
    Config::new(pcs, Challenger::from_hasher(seed.to_vec(), byte_hash))
}
