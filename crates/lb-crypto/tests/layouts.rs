//! Every layout is checked field by field: contracts and clients must agree on each byte.

use lb_crypto::{
    ContextInputs, Party, VerdictInputs, canary_claim_preimage, freeze_trigger_preimage,
    pokos_context_preimage, statement_preimage, verdict_preimage,
};
use sha2::{Digest, Sha256};

/// Splits `bytes` into the parts of the given lengths, which must cover it exactly.
fn parts<'a>(mut bytes: &'a [u8], lengths: &[usize]) -> Vec<&'a [u8]> {
    let split = lengths
        .iter()
        .map(|&length| {
            let (part, rest) = bytes.split_at(length);
            bytes = rest;
            part
        })
        .collect();
    assert!(bytes.is_empty(), "{} bytes left over", bytes.len());
    split
}

fn hex32(text: &str) -> [u8; 32] {
    assert_eq!(text.len(), 64);
    std::array::from_fn(|i| {
        u8::from_str_radix(&text[2 * i..2 * i + 2], 16).expect("valid hexadecimal fixture")
    })
}

#[test]
fn freeze_trigger_layout() {
    let preimage = freeze_trigger_preimage(&[1; 32], &[2; 32]);
    assert_eq!(
        parts(&preimage, &[26, 32, 32]),
        [b"LIFEBOAT/FREEZE-TRIGGER/v1".as_slice(), &[1; 32], &[2; 32]]
    );
}

/// The payload a testnet freeze accepted on 16 Dec 2026 (gate 2, registry CCQ654GB…).
#[test]
fn freeze_trigger_matches_the_testnet_run() {
    let network = hex32("cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472");
    let registry = hex32("a1eef0c1a31982dd7e3a38dbe0c5b4378d845834515d499be63a1a248f43ec74");
    let payload = Sha256::digest(freeze_trigger_preimage(&network, &registry));
    assert_eq!(
        payload.as_slice(),
        hex32("2cb231ad4f93d2c59fae0a618deb46863b086f4c5e30366b5898a715a33acf37")
    );
}

#[test]
fn canary_claim_layout() {
    for (party, tag) in [(Party::Account, 0u8), (Party::Contract, 1u8)] {
        let preimage = canary_claim_preimage(&[1; 32], &[2; 32], party, &[3; 32]);
        assert_eq!(
            parts(&preimage, &[24, 32, 32, 1, 32]),
            [
                b"LIFEBOAT/CANARY/CLAIM/v1".as_slice(),
                &[1; 32],
                &[2; 32],
                &[tag],
                &[3; 32]
            ]
        );
    }
}

#[test]
fn pokos_context_layout() {
    let preimage = pokos_context_preimage(&ContextInputs {
        network_id: [1; 32],
        succession: [2; 32],
        account: [3; 32],
        signer: [4; 32],
        config_hash: [5; 32],
        successor_hash: [6; 32],
        recovery_epoch: 0x0102_0304,
        migration_nonce: 0x0506_0708_090a_0b0c,
    });
    assert_eq!(
        parts(&preimage, &[21, 32, 32, 32, 32, 32, 32, 4, 8]),
        [
            b"LIFEBOAT/POKOS-CTX/v1".as_slice(),
            &[1; 32],
            &[2; 32],
            &[3; 32],
            &[4; 32],
            &[5; 32],
            &[6; 32],
            &[1, 2, 3, 4],
            &[5, 6, 7, 8, 9, 10, 11, 12]
        ]
    );
}

#[test]
fn statement_layout() {
    let preimage = statement_preimage(&[1; 64], &[2; 32], &[3; 32]);
    assert_eq!(
        parts(&preimage, &[21, 64, 32, 32]),
        [
            b"LIFEBOAT/STATEMENT/v1".as_slice(),
            &[1; 64],
            &[2; 32],
            &[3; 32]
        ]
    );
}

#[test]
fn verdict_layout() {
    for (valid, byte) in [(false, 0u8), (true, 1u8)] {
        let preimage = verdict_preimage(&VerdictInputs {
            network_id: [1; 32],
            contract: [2; 32],
            claim_id: 0x0102_0304_0506_0708,
            statement_hash: [3; 32],
            proof_hash: [4; 32],
            valid,
            expiry_ledger: 0x090a_0b0c,
        });
        assert_eq!(
            parts(&preimage, &[19, 32, 32, 8, 32, 32, 1, 4]),
            [
                b"LIFEBOAT/VERDICT/v1".as_slice(),
                &[1; 32],
                &[2; 32],
                &[1, 2, 3, 4, 5, 6, 7, 8],
                &[3; 32],
                &[4; 32],
                &[byte],
                &[9, 10, 11, 12]
            ]
        );
    }
}
