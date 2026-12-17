use lb_chain::{Freeze, Refusal, inspect};
use stellar_xdr::*;

fn key(n: u8) -> Uint256 {
    Uint256([n; 32])
}
fn plan() -> Freeze {
    Freeze {
        network: [7; 32],
        registry: [8; 32],
        canary: key(9),
        protected: key(1),
        trigger: key(2),
        sequence: 123,
    }
}
fn encode(tx: Transaction) -> Vec<u8> {
    TransactionEnvelope::Tx(TransactionV1Envelope {
        tx,
        signatures: Default::default(),
    })
    .to_xdr(Limits::none())
    .expect("encode")
}
fn armed(p: &Freeze, tx: &Transaction) -> (AccountEntry, AccountEntry) {
    let signer = Signer {
        key: SignerKey::PreAuthTx(Uint256(tx.hash(p.network).expect("hash"))),
        weight: 1,
    };
    let account = |id: Uint256| AccountEntry {
        account_id: AccountId(PublicKey::PublicKeyTypeEd25519(id)),
        thresholds: Thresholds([1, 0, 0, 0]),
        signers: vec![signer.clone()].try_into().expect("one signer"),
        num_sub_entries: 1,
        balance: 50_000_000,
        ..Default::default()
    };
    let mut t = account(p.trigger.clone());
    t.thresholds = Thresholds([0, 1, 1, 1]);
    t.seq_num = SequenceNumber(p.sequence);
    (account(p.protected.clone()), t)
}
#[test]
fn daily_activity_and_obsolete_removals_are_allowed() {
    let p = plan();
    let tx = p.build(&[SignerKey::Ed25519(key(4))]).expect("freeze");
    let (mut g, t) = armed(&p, &tx);
    g.seq_num = SequenceNumber(918);
    assert_eq!(
        inspect(&p, &encode(tx.clone()), &g, &t, 5_000_000),
        tx.hash(p.network).map_err(|_| Refusal::Malformed)
    );
}
#[test]
fn rejects_drift_before_consuming_authority() {
    let p = plan();
    let tx = p.build(&[]).expect("freeze");
    let (mut g, mut t) = armed(&p, &tx);
    let bytes = encode(tx);
    let check = |g: &AccountEntry, t: &AccountEntry| inspect(&p, &bytes, g, t, 5_000_000);
    t.seq_num.0 += 1;
    assert_eq!(check(&g, &t), Err(Refusal::Sequence));
    t.seq_num.0 -= 1;
    t.thresholds.0[0] = 1;
    assert_eq!(check(&g, &t), Err(Refusal::TriggerAuthority));
    t.thresholds.0[0] = 0;
    t.balance = 15_000_999;
    assert_eq!(check(&g, &t), Err(Refusal::Reserve));
    t.balance += 1;
    assert!(check(&g, &t).is_ok());
    g.thresholds.0[3] = 2;
    assert_eq!(check(&g, &t), Err(Refusal::MissingAuthorization));
    g.thresholds.0[3] = 0;
    let old = g.signers[0].clone();
    g.signers = vec![
        old,
        Signer {
            key: SignerKey::Ed25519(key(4)),
            weight: 1,
        },
    ]
    .try_into()
    .expect("signers");
    assert_eq!(check(&g, &t), Err(Refusal::UncoveredSigner));
    g.signers = Default::default();
    assert_eq!(check(&g, &t), Err(Refusal::MissingAuthorization));
}
#[test]
fn even_pre_authorized_mutations_fail_closed() {
    let p = plan();
    let tx = p.build(&[]).expect("freeze");
    let mut no_trigger = tx.clone();
    no_trigger.cond = Preconditions::None;
    let mut redirect = tx.clone();
    redirect.operations = vec![Operation {
        source_account: None,
        body: OperationBody::EndSponsoringFutureReserves,
    }]
    .try_into()
    .expect("op");
    let mut wrong = plan();
    wrong.registry = [0; 32];
    for altered in [
        no_trigger,
        redirect,
        wrong.build(&[]).expect("wrong registry"),
    ] {
        let (g, t) = armed(&p, &altered);
        assert_eq!(
            inspect(&p, &encode(altered), &g, &t, 5_000_000),
            Err(Refusal::Template)
        );
    }
    let (g, t) = armed(&p, &tx);
    let mut bytes = encode(tx);
    bytes.push(0);
    assert_eq!(
        inspect(&p, &bytes, &g, &t, 5_000_000),
        Err(Refusal::Malformed)
    );
}

#[test]
fn covers_every_supported_signer_count() {
    let p = plan();
    for count in 0..=19 {
        let keys: Vec<_> = (0..count)
            .map(|i| SignerKey::Ed25519(key(20 + i)))
            .collect();
        let tx = p.build(&keys).expect("supported count");
        let (mut g, t) = armed(&p, &tx);
        let mut signers = vec![g.signers[0].clone()];
        signers.extend(keys.into_iter().map(|key| Signer { key, weight: 1 }));
        g.signers = signers.try_into().expect("signer slots");
        g.num_sub_entries = 1 + u32::from(count);
        assert!(inspect(&p, &encode(tx), &g, &t, 5_000_000).is_ok());
    }
    let keys: Vec<_> = (0..20).map(|i| SignerKey::Ed25519(key(20 + i))).collect();
    assert_eq!(p.build(&keys), Err(Refusal::Template));
}

#[test]
fn rejects_unrecognized_authority_even_if_listed_for_removal() {
    let p = plan();
    for k in [SignerKey::HashX(key(5)), SignerKey::PreAuthTx(key(6))] {
        let tx = p.build(std::slice::from_ref(&k)).expect("template");
        let (mut g, t) = armed(&p, &tx);
        g.signers = vec![g.signers[0].clone(), Signer { key: k, weight: 1 }]
            .try_into()
            .expect("two signers");
        assert_eq!(
            inspect(&p, &encode(tx), &g, &t, 5_000_000),
            Err(Refusal::UnknownSigner)
        );
    }
}

#[test]
fn rejects_wrong_account_excessive_input_and_invalid_arithmetic() {
    let mut p = plan();
    let tx = p.build(&[]).expect("template");
    let (g, t) = armed(&p, &tx);
    let bytes = encode(tx);
    assert_eq!(inspect(&p, &bytes, &t, &g, 1), Err(Refusal::WrongAccount));
    assert_eq!(inspect(&p, &bytes, &g, &t, i64::MAX), Err(Refusal::Reserve));
    assert_eq!(
        inspect(&p, &vec![0; 16385], &g, &t, 1),
        Err(Refusal::Malformed)
    );
    p.sequence = i64::MAX;
    assert_eq!(p.build(&[]), Err(Refusal::Sequence));
}

#[test]
fn reject_ambiguous_arming_parameters() {
    let mut p = plan();
    let signer = SignerKey::Ed25519(key(8));
    assert_eq!(p.build(&[signer.clone(), signer]), Err(Refusal::Template));
    assert_eq!(
        p.build(&[SignerKey::Ed25519(p.protected.clone())]),
        Err(Refusal::Template)
    );
    p.sequence = -1;
    assert_eq!(p.build(&[]), Err(Refusal::Sequence));
    p.canary = p.trigger.clone();
    assert_eq!(p.build(&[]), Err(Refusal::Template));
}

#[test]
fn reject_trigger_account_liabilities_sponsorship_and_extra_entries() {
    let p = plan();
    let tx = p.build(&[]).expect("freeze");
    let (g, mut t) = armed(&p, &tx);
    let bytes = encode(tx);
    let check = |t: &AccountEntry| inspect(&p, &bytes, &g, t, 5_000_000);
    t.num_sub_entries = 2;
    assert_eq!(check(&t), Err(Refusal::Reserve));
    t.num_sub_entries = 1;
    let mut v = AccountEntryExtensionV1::default();
    v.liabilities.selling = 1;
    t.ext = AccountEntryExt::V1(v.clone());
    assert_eq!(check(&t), Err(Refusal::Reserve));
    v.liabilities.selling = 0;
    v.ext = AccountEntryExtensionV1Ext::V2(AccountEntryExtensionV2 {
        num_sponsoring: 1,
        ..Default::default()
    });
    t.ext = AccountEntryExt::V1(v);
    assert_eq!(check(&t), Err(Refusal::Reserve));
}
#[test]
fn only_unsigned_v1_envelopes_may_be_inspected() {
    let p = plan();
    let tx = p.build(&[]).expect("freeze");
    let (g, t) = armed(&p, &tx);
    for env in [
        TransactionEnvelope::TxV0(TransactionV0Envelope::default()),
        TransactionEnvelope::Tx(TransactionV1Envelope {
            tx,
            signatures: vec![DecoratedSignature::default()]
                .try_into()
                .expect("one signature"),
        }),
    ] {
        assert_eq!(
            inspect(
                &p,
                &env.to_xdr(Limits::none()).expect("encode"),
                &g,
                &t,
                5_000_000
            ),
            Err(Refusal::Template)
        );
    }
}
