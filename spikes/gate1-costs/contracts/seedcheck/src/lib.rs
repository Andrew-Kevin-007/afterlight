//! Gate 1b: seed -> SHA-512 -> clamp -> fixed-base multiplication -> compare.
#![no_std]
use curve25519_dalek::edwards::EdwardsPoint;
use sha2::{Digest, Sha512};
use soroban_sdk::{BytesN, Env, contract, contractimpl};

#[contract]
pub struct SeedCheck;

#[contractimpl]
impl SeedCheck {
    pub fn check(_env: Env, seed: BytesN<32>, pk: BytesN<32>) -> bool {
        let hash = Sha512::digest(seed.to_array());
        let mut scalar = [0u8; 32];
        scalar.copy_from_slice(&hash[..32]);
        EdwardsPoint::mul_base_clamped(scalar).compress().to_bytes() == pk.to_array()
    }
}
