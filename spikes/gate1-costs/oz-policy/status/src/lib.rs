//! Stub of lb-status: one flag the policy reads during authorization.
#![no_std]
use soroban_sdk::{Env, contract, contractimpl, symbol_short};

#[contract]
pub struct Status;

#[contractimpl]
impl Status {
    pub fn trip(env: Env) {
        env.storage().instance().set(&symbol_short!("broken"), &true);
    }

    pub fn elliptic_broken(env: Env) -> bool {
        env.storage().instance().get(&symbol_short!("broken")).unwrap_or(false)
    }
}
