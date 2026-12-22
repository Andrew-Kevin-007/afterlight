//! Contract C: the periodic columns of the seed-chain AIR at one point.
//!
//! The columns are public and fixed by the protocol. They cost nothing in the proof, so the
//! verifier has to evaluate them itself at the out-of-domain point. Rebuilding them is far
//! too slow on chain, so [`evaluate`] sums straight from `periodic.bin`, the crate's compact
//! export, and visits only the entries that are not zero.
#![no_std]
extern crate alloc;

pub mod evaluate;

use alloc::vec::Vec;
use pokos_common::Error;
use pokos_common::field::{CHALLENGE_BYTES, decode_challenge, encode_challenges_into};
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl};

#[contract]
pub struct Periodic;

#[contractimpl]
impl Periodic {
    /// See [`pokos_common::interface::PeriodicEvaluator::evaluate`].
    pub fn evaluate(env: Env, zeta: BytesN<16>) -> Result<Bytes, Error> {
        let zeta = decode_challenge(&zeta.to_array()).ok_or(Error::MalformedInput)?;
        let values = evaluate::periodic_at(zeta).ok_or(Error::PointInDomain)?;
        let mut out = Vec::with_capacity(values.len() * CHALLENGE_BYTES);
        encode_challenges_into(&mut out, &values);
        Ok(Bytes::from_slice(&env, &out))
    }
}
