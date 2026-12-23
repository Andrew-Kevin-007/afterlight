//! The byte form of a proof, as `ed25519_pokos::stark::encoding` writes it.
//!
//! That is `wincode` with its default configuration: integers fixed-width little-endian, a
//! sequence as its `u64` length and then its items, no padding. Every field element is its
//! canonical `u32` and every digest 32 bytes. This module reads it back by hand, so that the
//! contract does not carry a general serialization framework, and is strict: it accepts
//! exactly the bytes the encoder writes, so a proof has one encoding.
use alloc::vec::Vec;

use ed25519_pokos_air::settings::MERKLE_CAP_HEIGHT;
use p3_fri::{BatchMultiOpening, CommitPhaseMultiStep, FriProof};
use p3_merkle_tree::PrunedMerklePaths;
use p3_symmetric::MerkleCap;
use p3_uni_stark::{Commitments, OpenedValues};
use pokos_common::config::{Challenge, Digest, StarkProof, Val};
use pokos_common::field::{CHALLENGE_BYTES, VAL_BYTES, decode_challenge, decode_val};

type Cap = MerkleCap<Val, Digest>;

/// A forward-only reader over untrusted bytes. Every read can fail, none can panic.
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn take<const N: usize>(&mut self) -> Option<&'a [u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>()?;
        self.0 = rest;
        Some(head)
    }

    fn val(&mut self) -> Option<Val> {
        decode_val(*self.take::<VAL_BYTES>()?)
    }

    fn challenge(&mut self) -> Option<Challenge> {
        decode_challenge(self.take::<CHALLENGE_BYTES>()?)
    }

    fn digest(&mut self) -> Option<Digest> {
        self.take().copied()
    }

    /// A sequence: its `u64` length, then that many items of at least `min_item` bytes.
    ///
    /// The length is checked against what remains before anything is allocated, so the
    /// bytes cannot ask for more memory than they are long.
    fn seq<T>(
        &mut self,
        min_item: usize,
        mut item: impl FnMut(&mut Self) -> Option<T>,
    ) -> Option<Vec<T>> {
        let len = usize::try_from(u64::from_le_bytes(*self.take()?)).ok()?;
        if len > self.0.len() / min_item {
            return None;
        }
        let mut items = Vec::with_capacity(len);
        for _ in 0..len {
            items.push(item(self)?);
        }
        Some(items)
    }

    fn vals(&mut self) -> Option<Vec<Val>> {
        self.seq(VAL_BYTES, Self::val)
    }

    fn challenges(&mut self) -> Option<Vec<Challenge>> {
        self.seq(CHALLENGE_BYTES, Self::challenge)
    }

    fn digests(&mut self) -> Option<Vec<Digest>> {
        self.seq(size_of::<Digest>(), Self::digest)
    }

    /// A Merkle cap: exactly the `2^MERKLE_CAP_HEIGHT` digests the configuration fixes.
    fn cap(&mut self) -> Option<Cap> {
        let roots = self.digests()?;
        (roots.len() == 1 << MERKLE_CAP_HEIGHT).then(|| MerkleCap::new(roots))
    }

    /// Salts: one sequence of values per queried row, per matrix, per opening.
    fn salts(&mut self) -> Option<Vec<Vec<Vec<Val>>>> {
        self.seq(8, |r| r.seq(8, Self::vals))
    }
}

const SEQ: usize = 8;

/// Decodes a proof, or `None` if the bytes are not exactly the encoding of one.
pub fn decode_proof(bytes: &[u8]) -> Option<StarkProof> {
    let mut r = Reader(bytes);

    let trace = r.cap()?;
    let quotient_chunks_commit = r.cap()?;
    let random_commit = r.cap()?;
    let trace_local = r.challenges()?;
    let trace_next = r.challenges()?;
    let quotient_chunks = r.seq(SEQ, Reader::challenges)?;
    let random = r.challenges()?;
    // Openings of the random codewords the hiding commitment scheme adds.
    let hidden_openings = r.seq(SEQ, |r| r.seq(SEQ, |r| r.seq(SEQ, Reader::challenges)))?;
    let batch_pow_witness = r.val()?;
    let commit_phase_commits = r.seq(SEQ, Reader::cap)?;
    let commit_pow_witnesses = r.vals()?;
    let input_openings = r.seq(3 * SEQ, |r| {
        let opened_values = r.seq(SEQ, |r| r.seq(SEQ, Reader::vals))?;
        let salts = r.salts()?;
        let sibling_hashes = r.digests()?;
        Some(BatchMultiOpening {
            opened_values,
            opening_proof: (salts, PrunedMerklePaths { sibling_hashes }),
        })
    })?;
    let commit_phase_openings = r.seq(3 * SEQ, |r| {
        let sibling_values = r.seq(SEQ, Reader::challenges)?;
        let salts = r.salts()?;
        let sibling_hashes = r.digests()?;
        Some(CommitPhaseMultiStep {
            sibling_values,
            opening_proof: (salts, PrunedMerklePaths { sibling_hashes }),
        })
    })?;
    let final_poly = r.challenges()?;
    let query_pow_witness = r.val()?;
    let degree_bits = usize::from(r.take::<1>()?[0]);
    let ood_pow_witness = r.val()?;
    // Nothing may follow: a second encoding of the same proof would be a malleability.
    if !r.0.is_empty() {
        return None;
    }

    Some(StarkProof {
        commitments: Commitments {
            trace,
            quotient_chunks: quotient_chunks_commit,
            random: Some(random_commit),
        },
        opened_values: OpenedValues {
            trace_local,
            trace_next: Some(trace_next),
            preprocessed: None,
            quotient_chunks,
            random: Some(random),
        },
        opening_proof: (
            hidden_openings,
            FriProof {
                batch_pow_witness,
                commit_phase_commits,
                commit_pow_witnesses,
                input_openings,
                commit_phase_openings,
                final_poly,
                query_pow_witness,
            },
        ),
        degree_bits,
        ood_pow_witness,
    })
}
