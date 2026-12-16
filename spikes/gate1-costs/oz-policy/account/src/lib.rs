//! The smallest OpenZeppelin smart account: one default rule with a policy attached.
#![no_std]
use soroban_sdk::{
    Address, Env, Map, String, Val, Vec,
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
};
use stellar_accounts::smart_account::{
    AuthPayload, ContextRuleType, Signer, SmartAccountError, add_context_rule, do_check_auth,
};

#[contract]
pub struct Account;

#[contractimpl]
impl Account {
    pub fn __constructor(e: &Env, signers: Vec<Signer>, policies: Map<Address, Val>) {
        let name = String::from_str(e, "all");
        add_context_rule(e, &ContextRuleType::Default, &name, None, &signers, &policies);
    }
}

#[contractimpl]
impl CustomAccountInterface for Account {
    type Signature = AuthPayload;
    type Error = SmartAccountError;

    fn __check_auth(
        e: Env,
        signature_payload: Hash<32>,
        signatures: AuthPayload,
        auth_contexts: Vec<Context>,
    ) -> Result<(), SmartAccountError> {
        do_check_auth(&e, &signature_payload, &signatures, &auth_contexts)
    }
}
