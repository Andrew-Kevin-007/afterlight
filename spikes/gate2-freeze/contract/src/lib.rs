//! Throwaway gate 2 spike: does Soroban accept the signature that stellar-core accepted
//! for a CAP-40 signed-payload extra signer?
#![no_std]

use soroban_sdk::{contract, contractimpl, Bytes, BytesN, Env};

#[contract]
pub struct TriggerVerify;

#[contractimpl]
impl TriggerVerify {
    /// Traps unless `signature` is a valid Ed25519 signature by `key` over `payload`.
    pub fn verify(env: Env, key: BytesN<32>, payload: Bytes, signature: BytesN<64>) {
        env.crypto().ed25519_verify(&key, &payload, &signature);
    }
}
