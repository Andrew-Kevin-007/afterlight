//! Gate 1d: metered cost of the Wasm PoKoS verifier. port.sh copies this to `tests/`.
//! Build with `stellar contract build --profile fast`: the opt-level "z" build traps with
//! "VM call trapped: StackOverflow" inside `verify`.
//! Needs G1_ARGS_DIR holding `pokos-proof` and `pokos-context` from fixtures.rs.

use soroban_sdk::{Bytes, BytesN, Env, testutils::EnvTestConfig};

mod pokos {
    soroban_sdk::contractimport!(file = "target/wasm32v1-none/fast/g1_pokos_r1.wasm");
}

fn report(env: &Env, label: &str) {
    let r = env.cost_estimate().resources();
    println!("{label}: cpu={} mem={}", r.instructions, r.mem_bytes);
}

#[test]
fn r1_cost() {
    let dir = std::path::PathBuf::from(std::env::var("G1_ARGS_DIR").expect("G1_ARGS_DIR"));
    let proof = std::fs::read(dir.join("pokos-proof")).unwrap();
    let context: [u8; 32] = std::fs::read(dir.join("pokos-context")).unwrap().try_into().unwrap();
    // The envelope carries the public key after the 8-byte magic and 64-byte commitment.
    let key: [u8; 32] = proof[72..104].try_into().unwrap();

    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
        ..Default::default()
    });
    env.cost_estimate().disable_resource_limits();
    env.cost_estimate().budget().reset_unlimited();
    let client = pokos::Client::new(&env, &env.register(pokos::WASM, ()));

    client.tables();
    report(&env, "tables only");

    let proof = Bytes::from_slice(&env, &proof);
    let key = BytesN::from_array(&env, &key);
    // Explicit, far above any network limit, so that the call reports its real cost.
    env.cost_estimate().budget().reset_limits(1 << 40, 1 << 33);
    let outcome = client.try_verify(&proof, &key, &BytesN::from_array(&env, &context));
    let budget = env.cost_estimate().budget();
    println!("budget after verify: cpu={} mem={}", budget.cpu_instruction_cost(), budget.memory_bytes_cost());
    assert_eq!(outcome, Ok(Ok(true)));
    report(&env, "full verify");
    assert!(!client.verify(&proof, &key, &BytesN::from_array(&env, &[4; 32])));
}
