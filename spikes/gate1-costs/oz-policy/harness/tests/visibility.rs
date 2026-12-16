//! Gate 1f: every contract runs as Wasm, with real signatures and metered cost.
//! Build the Wasm first (`stellar contract build`).
#![allow(non_upper_case_globals)]

use ed25519_dalek::{Signer as _, SigningKey};
use fips204::traits::{SerDes, Signer as _};
use soroban_sdk::{
    Address, Bytes, BytesN, Env, IntoVal, Map, Symbol, TryFromVal, Val, Vec,
    auth::{Context, ContractContext},
    contracttype,
    testutils::{Address as _, EnvTestConfig},
    vec,
};
use stellar_accounts::smart_account::{AuthDigestPreimage, AuthPayload, Signer, SmartAccountError};

macro_rules! wasm {
    ($name:ident) => {
        const $name: &[u8] = include_bytes!(concat!(
            "../../target/wasm32v1-none/release/g1f_",
            stringify!($name),
            ".wasm"
        ));
    };
}
wasm!(status);
wasm!(ed25519_verifier);
wasm!(mldsa_verifier);
wasm!(policy);
wasm!(account);

#[contracttype]
struct Config {
    status: Address,
    elliptic: Address,
    lattice: Address,
}

#[derive(Clone, Copy)]
enum Who {
    Both,
    EllipticOnly,
    BadLattice,
}

fn random<const N: usize>() -> [u8; N] {
    let mut out = [0; N];
    getrandom::fill(&mut out).unwrap();
    out
}

#[test]
fn policy_sees_signers_and_reads_status() {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
        ..Default::default()
    });
    env.cost_estimate().disable_resource_limits();

    let ed_key = SigningKey::from_bytes(&random());
    let (ml_pk, ml_sk) = fips204::ml_dsa_65::try_keygen().unwrap();
    let ml_pk = ml_pk.into_bytes();

    let elliptic = env.register(ed25519_verifier, ());
    let lattice = env.register(mldsa_verifier, ());
    let status_id = env.register(status, ());
    let policy_id = env.register(policy, ());

    let ed_signer = Signer::External(
        elliptic.clone(),
        Bytes::from_array(&env, &ed_key.verifying_key().to_bytes()),
    );
    let ml_hash = env.crypto().sha256(&Bytes::from_array(&env, &ml_pk)).to_bytes();
    let ml_signer = Signer::External(lattice.clone(), ml_hash.into());
    let signers: Vec<Signer> = vec![&env, ed_signer.clone(), ml_signer.clone()];
    let config = Config { status: status_id.clone(), elliptic, lattice };
    let mut policies = Map::<Address, Val>::new(&env);
    policies.set(policy_id, config.into_val(&env));
    let account_id = env.register(account, (signers, policies));

    let context = Context::Contract(ContractContext {
        contract: Address::generate(&env),
        fn_name: Symbol::new(&env, "transfer"),
        args: Vec::new(&env),
    });

    let authorize = |who: Who| -> bool {
        let payload = BytesN::from_array(&env, &random::<32>());
        let rule_ids: Vec<u32> = vec![&env, 0];
        let digest = AuthDigestPreimage {
            account: account_id.clone(),
            signature_payload: payload.clone(),
            context_rule_ids: rule_ids.clone(),
        }
        .digest(&env)
        .to_array();

        let mut signatures = Map::<Signer, Bytes>::new(&env);
        let ed_sig = ed_key.sign(&digest).to_bytes();
        signatures.set(ed_signer.clone(), Bytes::from_array(&env, &ed_sig));
        if !matches!(who, Who::EllipticOnly) {
            let mut sig = ml_sk.try_sign(&digest, b"LIFEBOAT/AUTH/v1").unwrap();
            if matches!(who, Who::BadLattice) {
                sig[100] ^= 1;
            }
            let mut data = Bytes::from_array(&env, &ml_pk);
            data.extend_from_array(&sig);
            signatures.set(ml_signer.clone(), data);
        }
        let auth = AuthPayload { signers: signatures, context_rule_ids: rule_ids };

        env.cost_estimate().budget().reset_unlimited();
        let outcome = env.try_invoke_contract_check_auth::<SmartAccountError>(
            &account_id,
            &payload,
            auth.into_val(&env),
            &vec![&env, context.clone()],
        );
        let budget = env.cost_estimate().budget();
        println!(
            "cpu={} mem={} ok={}",
            budget.cpu_instruction_cost(),
            budget.memory_bytes_cost(),
            outcome.is_ok()
        );
        outcome.is_ok()
    };

    assert!(authorize(Who::Both), "two healthy families");
    assert!(!authorize(Who::EllipticOnly), "one family is not enough");
    assert!(!authorize(Who::BadLattice), "forged lattice signature");

    env.invoke_contract::<Val>(&status_id, &Symbol::new(&env, "trip"), Vec::new(&env));
    assert!(bool::try_from_val(
        &env,
        &env.invoke_contract::<Val>(&status_id, &Symbol::new(&env, "elliptic_broken"), Vec::new(&env))
    )
    .unwrap());
    assert!(!authorize(Who::Both), "a broken family stops counting");
}
