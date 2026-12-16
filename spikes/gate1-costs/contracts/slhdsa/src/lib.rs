//! Gate 1c: SLH-DSA-SHA2-128s verification compiled to Wasm (pure Rust SHA-256).
#![no_std]
use slh_dsa::{Sha2_128s, Signature, VerifyingKey, signature::Verifier};
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl};

const SIG_LEN: usize = 7856;
const MAX_MSG: usize = 64;

#[contract]
pub struct SlhDsa;

#[contractimpl]
impl SlhDsa {
    pub fn verify(_env: Env, pk: BytesN<32>, msg: Bytes, sig: BytesN<7856>) {
        let mut msg_buf = [0u8; MAX_MSG];
        let msg_len = msg.len() as usize;
        msg.copy_into_slice(&mut msg_buf[..msg_len]);
        let sig_buf: [u8; SIG_LEN] = sig.to_array();
        let key = VerifyingKey::<Sha2_128s>::try_from(&pk.to_array()[..]).expect("key");
        let sig = Signature::<Sha2_128s>::try_from(&sig_buf[..]).expect("signature");
        key.verify(&msg_buf[..msg_len], &sig).expect("verify");
    }
}
