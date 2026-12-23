use lb_crypto::{Party, account::*};

const SCOPE: Scope = Scope {
    network_id: [1; 32],
    contract: [2; 32],
    owner: [3; 32],
    label: [4; 32],
};

fn tail<'a>(message: &'a [u8], tag: &[u8], len: usize) -> &'a [u8] {
    assert_eq!(message.len(), len);
    let body = message.strip_prefix(tag).expect("wrong signing domain");
    assert_eq!(&body[..32], &[1; 32]);
    assert_eq!(&body[32..64], &[2; 32]);
    assert_eq!(&body[64..96], &[3; 32]);
    assert_eq!(&body[96..128], &[4; 32]);
    &body[128..]
}

#[test]
fn delegation_adds_only_the_permission_id_to_the_order_fields() {
    let order = OrderInputs {
        epoch: 0x01020304,
        asset: [5; 32],
        to: Party::Account,
        to_id: [6; 32],
        amount: 0x0102,
        nonce: 0x0102030405060708,
        valid_until: 0x090a0b0c0d0e0f10,
    };
    let plain = order_preimage(&SCOPE, &order);
    let fields = tail(&plain, b"AFTERLIGHT/PAY/v1", 246);
    assert_eq!(&fields[..4], &[1, 2, 3, 4]);
    assert_eq!(&fields[4..36], &[5; 32]);
    assert_eq!(fields[36], 0);
    assert_eq!(&fields[37..69], &[6; 32]);
    assert_eq!(&fields[69..83], &[0; 14]);
    assert_eq!(&fields[83..85], &[1, 2]);
    assert_eq!(&fields[85..], &(1u8..=16).collect::<Vec<_>>());
    let delegated = delegated_preimage(&SCOPE, &[7; 32], &order);
    let app = tail(&delegated, b"AFTERLIGHT/SPEND/v1", 280);
    assert_eq!(&app[..32], &[7; 32]);
    assert_eq!(&app[32..], fields);
}

#[test]
fn app_cap_expiry_and_serial_have_separate_fields() {
    let permission = PermissionInputs {
        epoch: 0x01020304,
        asset: [5; 32],
        key_hash: [6; 32],
        cap: 0x0102,
        expires: 0x0304,
        serial: 0x0506,
    };
    let msg = permission_preimage(&SCOPE, &permission);
    let p = tail(&msg, b"AFTERLIGHT/PERMIT/v1", 248);
    assert_eq!(&p[..4], &[1, 2, 3, 4]);
    assert_eq!(&p[4..36], &[5; 32]);
    assert_eq!(&p[36..68], &[6; 32]);
    assert_eq!(&p[68..84], &0x0102_i128.to_be_bytes());
    assert_eq!(&p[84..92], &[0, 0, 0, 0, 0, 0, 3, 4]);
    assert_eq!(&p[92..], &[0, 0, 0, 0, 0, 0, 5, 6]);
}

#[test]
fn revocation_cancellation_recovery_and_epoch_have_distinct_domains() {
    let end = EndInputs {
        epoch: 8,
        subject: [9; 32],
        nonce: 10,
        valid_until: 11,
    };
    let cancel = cancel_preimage(&SCOPE, &end);
    let revoke = revoke_preimage(&SCOPE, &end);
    let data = tail(&cancel, b"AFTERLIGHT/CANCEL/v1", 200);
    assert_eq!(data, tail(&revoke, b"AFTERLIGHT/REVOKE/v1", 200));
    assert_eq!(&data[..4], &[0, 0, 0, 8]);
    assert_eq!(&data[4..36], &[9; 32]);
    assert_eq!(&data[36..44], &10_u64.to_be_bytes());
    assert_eq!(&data[44..], &11_u64.to_be_bytes());
    let proof = recover_preimage(&SCOPE, &[12; 32]);
    assert_eq!(tail(&proof, b"AFTERLIGHT/RECOVER/v1", 181), &[12; 32]);
    let label = next_label_preimage(&SCOPE.label, &[12; 32]);
    assert_eq!(label.len(), 83);
    assert_eq!(&label[..19], b"AFTERLIGHT/EPOCH/v1");
    assert_eq!(&label[19..51], &[4; 32]);
    assert_eq!(&label[51..], &[12; 32]);
}
