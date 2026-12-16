//! Gate 1e: a ~69 KB proof as a transaction argument; only its SHA-256 is stored.
#![no_std]
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl, symbol_short};

#[contract]
pub struct ProofArg;

#[contractimpl]
impl ProofArg {
    pub fn submit(env: Env, proof: Bytes) -> BytesN<32> {
        let hash = env.crypto().sha256(&proof).to_bytes();
        env.storage().persistent().set(&symbol_short!("proof"), &hash);
        hash
    }
}
