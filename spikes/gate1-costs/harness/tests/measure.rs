//! Gate 1a, 1b, 1c, 1e: run each compiled Wasm in the SDK 30 host, print its
//! metered resources, and write the public arguments for the testnet run.
//! Build the Wasm first (`stellar contract build`).

use soroban_sdk::{Bytes, BytesN, Env, Vec, testutils::EnvTestConfig};
use std::{fs, path::PathBuf};

macro_rules! wasm {
    ($name:ident, $file:literal) => {
        mod $name {
            soroban_sdk::contractimport!(file = $file);
        }
    };
}
wasm!(mldsa, "../target/wasm32v1-none/release/g1_mldsa.wasm");
wasm!(seedcheck, "../target/wasm32v1-none/release/g1_seedcheck.wasm");
wasm!(slhdsa, "../target/wasm32v1-none/release/g1_slhdsa.wasm");
wasm!(lms, "../target/wasm32v1-none/release/g1_lms.wasm");
wasm!(proofarg, "../target/wasm32v1-none/release/g1_proofarg.wasm");

const MSG: [u8; 32] = [0x5a; 32];
const CTX: &[u8] = b"LIFEBOAT/GATE1/v1";

fn env() -> Env {
    let env = Env::new_with_config(EnvTestConfig { capture_snapshot_at_drop: false, ..Default::default() });
    // Measure even when a call is over a network limit.
    env.cost_estimate().disable_resource_limits();
    env.cost_estimate().budget().reset_unlimited();
    env
}

fn report(env: &Env, label: &str) {
    let r = env.cost_estimate().resources();
    println!("{label}: cpu={} mem={} write_bytes={}", r.instructions, r.mem_bytes, r.write_bytes);
}

/// Public call arguments for `testnet/`, kept outside the repository.
fn save(name: &str, data: &[u8]) {
    let dir = PathBuf::from(std::env::var("G1_ARGS_DIR").expect("G1_ARGS_DIR"));
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(name), data).unwrap();
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn random<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    getrandom::fill(&mut out).unwrap();
    out
}

/// Both client libraries must be accepted, and a changed context or message refused.
macro_rules! mldsa_case {
    ($test:ident, $set:ident, $params:ident, $pk:literal, $sig:literal, $verify:ident, $try_verify:ident, $label:literal) => {
        #[test]
        fn $test() {
            use fips204::traits::{SerDes, Signer};
            let (pk, sk) = fips204::$set::try_keygen().unwrap();
            let pk_fips204 = pk.into_bytes();
            let sig_fips204 = sk.try_sign(&MSG, CTX).unwrap();

            let sk = ml_dsa::SigningKey::<ml_dsa::$params>::from_seed(&random::<32>().into());
            let pk_rc = sk.expanded_key().verifying_key().encode();
            let sig_rc = sk.expanded_key().sign_deterministic(&MSG, CTX).unwrap().encode();

            for (lib, pk, sig) in [
                ("fips204", &pk_fips204[..], &sig_fips204[..]),
                ("ml-dsa", &pk_rc[..], &sig_rc[..]),
            ] {
                let env = env();
                let client = mldsa::Client::new(&env, &env.register(mldsa::WASM, ()));
                let pk = BytesN::<$pk>::from_array(&env, pk.try_into().unwrap());
                let sig = BytesN::<$sig>::from_array(&env, sig.try_into().unwrap());
                let msg = Bytes::from_slice(&env, &MSG);
                let ctx = Bytes::from_slice(&env, CTX);
                client.$verify(&pk, &msg, &sig, &ctx);
                report(&env, &format!("{} signed by {lib}", $label));
                let wrong_ctx = Bytes::from_slice(&env, b"other");
                assert!(client.$try_verify(&pk, &msg, &sig, &wrong_ctx).is_err(), "wrong context accepted");
                let wrong_msg = Bytes::from_slice(&env, &[0x5b; 32]);
                assert!(client.$try_verify(&pk, &wrong_msg, &sig, &ctx).is_err(), "wrong message accepted");
            }
            save(concat!($label, "-pk"), &pk_fips204);
            save(concat!($label, "-sig"), &sig_fips204);
        }
    };
}
mldsa_case!(mldsa44, ml_dsa_44, MlDsa44, 1312, 2420, verify44, try_verify44, "mldsa44");
mldsa_case!(mldsa65, ml_dsa_65, MlDsa65, 1952, 3309, verify65, try_verify65, "mldsa65");
mldsa_case!(mldsa87, ml_dsa_87, MlDsa87, 2592, 4627, verify87, try_verify87, "mldsa87");

#[test]
fn committee_of_three() {
    use fips204::traits::{SerDes, Signer};
    let env = env();
    let client = mldsa::Client::new(&env, &env.register(mldsa::WASM, ()));
    let (mut pks, mut sigs) = (Vec::new(&env), Vec::new(&env));
    let (mut pks_json, mut sigs_json) = (std::vec::Vec::new(), std::vec::Vec::new());
    for _ in 0..3 {
        let (pk, sk) = fips204::ml_dsa_65::try_keygen().unwrap();
        let (pk, sig) = (pk.into_bytes(), sk.try_sign(&MSG, CTX).unwrap());
        pks.push_back(BytesN::from_array(&env, &pk));
        sigs.push_back(BytesN::from_array(&env, &sig));
        pks_json.push(format!("\"{}\"", hex(&pk)));
        sigs_json.push(format!("\"{}\"", hex(&sig)));
    }
    client.committee(&pks, &Bytes::from_slice(&env, &MSG), &sigs, &Bytes::from_slice(&env, CTX));
    report(&env, "mldsa65 x3");
    save("committee-pks.json", format!("[{}]", pks_json.join(",")).as_bytes());
    save("committee-sigs.json", format!("[{}]", sigs_json.join(",")).as_bytes());
    save("msg", &MSG);
    save("ctx", CTX);
}

#[test]
fn seed_check() {
    // RFC 8032 section 7.1, TEST 1: a published vector, so nothing secret goes on-chain.
    let seed: [u8; 32] = [
        0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c, 0xc4,
        0x44, 0x49, 0xc5, 0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae, 0x7f, 0x60,
    ];
    let pk = ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    assert_eq!(hex(&pk), "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
    let env = env();
    let client = seedcheck::Client::new(&env, &env.register(seedcheck::WASM, ()));
    let seed_arg = BytesN::from_array(&env, &seed);
    assert!(client.check(&seed_arg, &BytesN::from_array(&env, &pk)));
    report(&env, "seed check");
    let mut other = pk;
    other[0] ^= 1;
    assert!(!client.check(&seed_arg, &BytesN::from_array(&env, &other)));
    save("rfc8032-seed", &seed);
    save("rfc8032-pk", &pk);
}

#[test]
fn slh_dsa_128s() {
    use slh_dsa::signature::{Keypair, Signer};
    let sk = slh_dsa::SigningKey::<slh_dsa::Sha2_128s>::slh_keygen_internal(
        &random::<16>(),
        &random::<16>(),
        &random::<16>(),
    );
    let pk: [u8; 32] = sk.verifying_key().to_bytes().as_slice().try_into().unwrap();
    let env = env();
    let client = slhdsa::Client::new(&env, &env.register(slhdsa::WASM, ()));
    let pk_arg = BytesN::from_array(&env, &pk);
    // Chain lengths depend on the digest, so report the spread over several messages.
    let (mut lo, mut hi) = (i64::MAX, 0);
    for i in (0u8..8).rev() {
        let msg = if i == 0 { MSG } else { [i; 32] };
        let sig = sk.try_sign(&msg).unwrap().to_bytes();
        let sig_arg = BytesN::from_array(&env, sig.as_slice().try_into().unwrap());
        client.verify(&pk_arg, &Bytes::from_slice(&env, &msg), &sig_arg);
        let cpu = env.cost_estimate().resources().instructions;
        (lo, hi) = (lo.min(cpu), hi.max(cpu));
        if i == 0 {
            report(&env, "slh-dsa-sha2-128s");
            println!("slh-dsa-sha2-128s: cpu over 8 messages {lo}..{hi}, signature {} bytes", sig.len());
            assert!(client.try_verify(&pk_arg, &Bytes::from_slice(&env, &[0x5b; 32]), &sig_arg).is_err());
            save("slh-sig", sig.as_slice());
        }
    }
    save("slh-pk", &pk);
}

fn lms_case(ots: hbs_lms::LmotsAlgorithm, label: &str) {
    use hbs_lms::{HssParameter, LmsAlgorithm, Seed, Sha256_256};
    let mut seed = Seed::<Sha256_256>::default();
    seed.as_mut_slice().copy_from_slice(&random::<32>());
    let (sk, vk) =
        hbs_lms::keygen::<Sha256_256>(&[HssParameter::new(ots, LmsAlgorithm::LmsH10)], &seed, None).unwrap();
    let env = env();
    let client = lms::Client::new(&env, &env.register(lms::WASM, ()));
    // A one-level HSS key and signature are a 4-byte header followed by the LMS ones.
    let pk: [u8; 56] = vk.bytes.as_slice()[4..].try_into().unwrap();
    let pk_arg = BytesN::from_array(&env, &pk);
    let msg = Bytes::from_slice(&env, &MSG);
    let mut key = sk.bytes.to_vec();
    // Chain lengths depend on the digest, so report the spread over several signatures.
    let (mut lo, mut hi) = (i64::MAX, 0);
    let mut last = std::vec::Vec::new();
    for _ in 0..8 {
        let mut next = std::vec::Vec::new();
        let sig = hbs_lms::sign::<Sha256_256>(
            &MSG,
            &key,
            &mut |new: &[u8]| {
                next = new.to_vec();
                Ok(())
            },
            None,
        )
        .unwrap();
        key = next;
        last = sig.as_ref()[4..].to_vec();
        client.verify(&pk_arg, &msg, &Bytes::from_slice(&env, &last));
        let cpu = env.cost_estimate().resources().instructions;
        (lo, hi) = (lo.min(cpu), hi.max(cpu));
    }
    report(&env, label);
    println!("{label}: cpu over 8 signatures {lo}..{hi}, signature {} bytes", last.len());
    let mut bad = last.clone();
    *bad.last_mut().unwrap() ^= 1;
    assert!(client.try_verify(&pk_arg, &msg, &Bytes::from_slice(&env, &bad)).is_err());
    save(&format!("{label}-pk"), &pk);
    save(&format!("{label}-sig"), &last);
}

#[test]
fn lms_w4() {
    lms_case(hbs_lms::LmotsAlgorithm::LmotsW4, "lms-w4");
}

#[test]
fn lms_w8() {
    lms_case(hbs_lms::LmotsAlgorithm::LmotsW8, "lms-w8");
}

#[test]
fn proof_argument() {
    let mut proof = std::vec![0u8; 69 * 1024];
    getrandom::fill(&mut proof).unwrap();
    let env = env();
    let client = proofarg::Client::new(&env, &env.register(proofarg::WASM, ()));
    let arg = Bytes::from_slice(&env, &proof);
    let hash = client.submit(&arg);
    report(&env, "proof argument 70656 bytes");
    assert_eq!(hash, env.crypto().sha256(&arg).to_bytes());
    save("proof", &proof);
}
