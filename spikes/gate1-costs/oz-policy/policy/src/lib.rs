//! Family policy stub: needs two healthy signature families among the authenticated signers.
#![no_std]
use soroban_sdk::{
    Address, Env, Vec, auth::Context, contract, contractclient, contractimpl, contracttype,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, Signer},
};

#[contractclient(name = "StatusClient")]
pub trait StatusInterface {
    fn elliptic_broken(env: Env) -> bool;
}

#[contracttype]
pub struct Config {
    pub status: Address,
    pub elliptic: Address,
    pub lattice: Address,
}

#[contract]
pub struct FamilyPolicy;

#[contractimpl]
impl Policy for FamilyPolicy {
    type AccountParams = Config;

    fn enforce(
        e: &Env,
        _context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        let config: Config =
            e.storage().persistent().get(&(smart_account, context_rule.id)).expect("not installed");
        let signed_by = |verifier: &Address| {
            authenticated_signers
                .iter()
                .any(|s| matches!(s, Signer::External(v, _) if v == *verifier))
        };
        let elliptic = signed_by(&config.elliptic)
            && !StatusClient::new(e, &config.status).elliptic_broken();
        let healthy = u32::from(elliptic) + u32::from(signed_by(&config.lattice));
        assert!(healthy >= 2, "needs two healthy families");
    }

    fn install(e: &Env, config: Config, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        e.storage().persistent().set(&(smart_account, context_rule.id), &config);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        e.storage().persistent().remove(&(smart_account, context_rule.id));
    }
}
