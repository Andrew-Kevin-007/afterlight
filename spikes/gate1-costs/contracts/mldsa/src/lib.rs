//! Gate 1a: ML-DSA verification through the CAP-87 host functions.
#![no_std]
use soroban_sdk::{Bytes, BytesN, Env, Vec, contract, contractimpl};

#[contract]
pub struct MlDsa;

#[contractimpl]
impl MlDsa {
    pub fn verify44(env: Env, pk: BytesN<1312>, msg: Bytes, sig: BytesN<2420>, ctx: Bytes) {
        env.crypto().ml_dsa_44_verify(&pk, &msg, &sig, &ctx);
    }

    pub fn verify65(env: Env, pk: BytesN<1952>, msg: Bytes, sig: BytesN<3309>, ctx: Bytes) {
        env.crypto().ml_dsa_65_verify(&pk, &msg, &sig, &ctx);
    }

    pub fn verify87(env: Env, pk: BytesN<2592>, msg: Bytes, sig: BytesN<4627>, ctx: Bytes) {
        env.crypto().ml_dsa_87_verify(&pk, &msg, &sig, &ctx);
    }

    /// k signatures over one message: the shape of a k-of-n committee verdict.
    pub fn committee(env: Env, pks: Vec<BytesN<1952>>, msg: Bytes, sigs: Vec<BytesN<3309>>, ctx: Bytes) {
        assert_eq!(pks.len(), sigs.len());
        for (pk, sig) in pks.iter().zip(sigs.iter()) {
            env.crypto().ml_dsa_65_verify(&pk, &msg, &sig, &ctx);
        }
    }
}
