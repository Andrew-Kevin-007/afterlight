//! The deployed Wasm under the resource limits of the network.
use ed25519_pokos::{gen_pokos, public_key, serialize_proof};
use pokos_common::interface::Error;
use pokos_tests::ledger;
use pokos_verifier::VerifierClient;
use soroban_sdk::{Bytes, BytesN};

const PERIODIC: &[u8] = include_bytes!("../../dist/pokos_periodic.wasm");
const CONSTRAINTS: &[u8] = include_bytes!("../../dist/pokos_constraints.wasm");
const VERIFIER: &[u8] = include_bytes!("../../dist/pokos_verifier.wasm");
/// The first byte of the first Merkle root: after the header and the root count.
const ROOT_AT: usize = 144 + 8;
/// Largest contract the network accepts.
const MAX_CONTRACT_BYTES: usize = 128 * 1024;
/// The limit is 400 million; an account contract needs a share of it for its own rules.
const MAX_INSTRUCTIONS: i64 = 350_000_000;

#[test]
fn verifies_inside_one_transaction() {
    let (seed, context) = ([11; 32], [3; 32]);
    let proof = serialize_proof(&gen_pokos(&seed, context).unwrap());
    let env = ledger();
    for wasm in [PERIODIC, CONSTRAINTS, VERIFIER] {
        assert!(wasm.len() <= MAX_CONTRACT_BYTES);
    }
    let helpers = (env.register(PERIODIC, ()), env.register(CONSTRAINTS, ()));
    let checker = VerifierClient::new(&env, &env.register(VERIFIER, helpers));
    let verify = |envelope: &[u8]| {
        checker.try_verify(
            &Bytes::from_slice(&env, envelope),
            &BytesN::from_array(&env, &public_key(&seed)),
            &BytesN::from_array(&env, &context),
        )
    };

    assert_eq!(verify(&proof), Ok(Ok(())));
    let used = env.cost_estimate().resources();
    println!(
        "{} byte proof: {} instructions, {} bytes of memory",
        proof.len(),
        used.instructions,
        used.mem_bytes
    );
    assert!(used.instructions <= MAX_INSTRUCTIONS);

    let mut flipped = proof;
    flipped[ROOT_AT] ^= 1;
    assert_eq!(verify(&flipped), Err(Ok(Error::ProofRejected)));
}
