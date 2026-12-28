use super::*;
use soroban_sdk::{
    testutils::{Address as _, EnvTestConfig, Ledger},
    token::StellarAssetClient,
    vec,
};

struct Fixture {
    e: Env,
    registry: RegistryClient<'static>,
    token: TokenClient<'static>,
    owner: Address,
    to: Address,
}

impl Fixture {
    fn new() -> Self {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.ledger().set_sequence_number(10);
        e.mock_all_auths();
        let asset = e
            .register_stellar_asset_contract_v2(Address::generate(&e))
            .address();
        let owner = Address::generate(&e);
        StellarAssetClient::new(&e, &asset).mint(&owner, &1_000);
        let address = e.register(Registry, (owner.clone(), asset.clone()));
        e.set_auths(&[]);
        Self {
            registry: RegistryClient::new(&e, &address),
            token: TokenClient::new(&e, &asset),
            owner,
            to: Address::generate(&e),
            e,
        }
    }

    fn row(&self, n: u8) -> (Id, Terms) {
        (
            BytesN::from_array(&self.e, &[n; 32]),
            Terms {
                recipient: self.to.clone(),
                amount: 20,
                opens: 10,
                expires: 20,
            },
        )
    }

    fn fund(&self, rows: Vec<(Id, Terms)>) -> i128 {
        self.registry.mock_all_auths().fund(&rows)
    }
}

#[test]
fn new_batch_resumes_pending_rows_and_charges_only_new_ids() {
    let f = Fixture::new();
    let (a, b, c) = (f.row(1), f.row(2), f.row(3));
    assert_eq!(f.fund(vec![&f.e, a.clone(), b.clone(), a.clone()]), 40);
    assert!(f.registry.settle(&a.0));
    assert_eq!(f.fund(vec![&f.e, b.clone(), c.clone(), a.clone()]), 20);
    assert!(!f.registry.settle(&a.0));
    assert!(f.registry.settle(&b.0));
    assert!(f.registry.settle(&c.0));
    assert_eq!(f.fund(vec![&f.e, c, b, a]), 0);
    assert_eq!(f.token.balance(&f.owner), 940);
    assert_eq!(f.token.balance(&f.to), 60);
    assert_eq!(f.token.balance(&f.registry.address), 0);
}

#[test]
fn changed_terms_reject_the_entire_batch_even_after_payment() {
    let f = Fixture::new();
    let (id, terms) = f.row(1);
    f.fund(vec![&f.e, f.row(1)]);
    assert!(f.registry.settle(&id));
    for changed in [
        Terms {
            amount: 1,
            ..terms.clone()
        },
        Terms {
            opens: 11,
            ..terms.clone()
        },
        Terms {
            expires: 25,
            ..terms.clone()
        },
        Terms {
            recipient: f.owner.clone(),
            ..terms.clone()
        },
    ] {
        let rows = vec![&f.e, f.row(2), (id.clone(), changed)];
        assert_eq!(
            f.registry.mock_all_auths().try_fund(&rows),
            Err(Ok(Failure::Conflict))
        );
        assert_eq!(f.registry.lookup(&f.row(2).0), None);
    }
    assert_eq!(
        f.registry.lookup(&id),
        Some(Record {
            terms,
            status: Status::Paid
        })
    );
    assert_eq!(f.token.balance(&f.owner), 980);
}

#[test]
fn only_treasury_authorizes_funding_but_settlement_needs_no_treasury_signature() {
    let f = Fixture::new();
    let rows = vec![&f.e, f.row(1)];
    assert!(f.registry.try_fund(&rows).is_err());
    assert_eq!(f.registry.lookup(&f.row(1).0), None);
    f.fund(rows);
    f.e.set_auths(&[]);
    assert!(f.registry.settle(&f.row(1).0));
    assert_eq!(f.token.balance(&f.to), 20);
}

#[test]
fn failed_escrow_debit_does_not_create_an_obligation() {
    let f = Fixture::new();
    let mut row = f.row(1);
    row.1.amount = 1_001;
    let rows = vec![&f.e, row.clone()];
    assert!(f.registry.mock_all_auths().try_fund(&rows).is_err());
    assert_eq!(f.registry.lookup(&row.0), None);
    assert_eq!(f.token.balance(&f.owner), 1_000);
}

#[test]
fn unsuccessful_transfer_preserves_the_funded_record_for_retry() {
    let f = Fixture::new();
    let (id, terms) = f.row(1);
    f.fund(vec![&f.e, f.row(1)]);
    // Local host fault injection only. The deployed registry exposes no such withdrawal.
    f.token
        .mock_all_auths()
        .transfer(&f.registry.address, &f.owner, &20);
    f.e.set_auths(&[]);
    assert!(f.registry.try_settle(&id).is_err());
    assert_eq!(
        f.registry.lookup(&id),
        Some(Record {
            terms,
            status: Status::Funded
        })
    );
    assert_eq!(f.token.balance(&f.to), 0);
    f.token
        .mock_all_auths()
        .transfer(&f.owner, &f.registry.address, &20);
    f.e.set_auths(&[]);
    assert!(f.registry.settle(&id));
    assert!(!f.registry.settle(&id));
    assert_eq!(f.token.balance(&f.to), 20);
}

#[test]
fn disjoint_payment_and_refund_windows_preserve_consumed_identifiers() {
    let f = Fixture::new();
    let mut a = f.row(1);
    a.1.opens = 15;
    let b = f.row(2);
    let rows = vec![&f.e, a.clone(), b.clone(), f.row(3)];
    f.fund(rows.clone());
    assert_eq!(f.registry.try_settle(&a.0), Err(Ok(Failure::Early)));
    f.e.ledger().set_sequence_number(15);
    assert!(f.registry.settle(&a.0));
    f.e.ledger().set_sequence_number(20);
    assert_eq!(f.registry.try_refund(&b.0), Err(Ok(Failure::Early)));
    assert!(f.registry.settle(&f.row(3).0));
    f.e.ledger().set_sequence_number(21);
    assert_eq!(f.registry.try_settle(&b.0), Err(Ok(Failure::Expired)));
    assert!(f.registry.refund(&b.0));
    assert!(!f.registry.refund(&a.0));
    assert!(!f.registry.refund(&b.0));
    assert!(!f.registry.settle(&b.0));
    assert_eq!(f.fund(rows), 0);
    assert_eq!(f.registry.lookup(&b.0).unwrap().status, Status::Refunded);
    assert_eq!(f.token.balance(&f.owner), 960);
    assert_eq!(f.token.balance(&f.to), 40);
}

#[test]
fn validate_new_rows_and_batch_limits_before_moving_funds() {
    let f = Fixture::new();
    let invalid = Err(Ok(Failure::Invalid));
    assert_eq!(f.registry.try_fund(&Vec::new(&f.e)), invalid);
    assert_eq!(
        f.registry.try_settle(&f.row(1).0),
        Err(Ok(Failure::Unknown))
    );
    let (id, terms) = f.row(1);
    for bad in [
        Terms {
            amount: 0,
            ..terms.clone()
        },
        Terms {
            amount: -1,
            ..terms.clone()
        },
        Terms {
            amount: i128::MAX,
            ..terms.clone()
        },
        Terms {
            recipient: f.registry.address.clone(),
            ..terms.clone()
        },
        Terms {
            expires: 9,
            opens: 8,
            ..terms.clone()
        },
        Terms {
            expires: 20,
            opens: 21,
            ..terms.clone()
        },
    ] {
        let rows = vec![&f.e, (id.clone(), bad)];
        assert_eq!(f.registry.mock_all_auths().try_fund(&rows), invalid);
    }
    let mut rows = vec![&f.e, f.row(0)];
    assert_eq!(f.registry.mock_all_auths().try_fund(&rows), invalid);
    for n in 1..=32 {
        rows.push_back(f.row(n));
    }
    assert_eq!(f.registry.try_fund(&rows), invalid);
    rows.pop_front();
    assert_eq!(f.fund(rows), 640);
}

// Reuse the same registry for every import. The two files have different
// ordering and batch boundaries, but the issuer's business IDs are stable.
#[test]
fn a_thousand_reordered_obligations_reconcile_across_sliced_imports() {
    let f = Fixture::new();
    let id = |i: u32| {
        let mut bytes = [0u8; 32];
        bytes[..4].copy_from_slice(&i.to_be_bytes());
        BytesN::from_array(&f.e, &bytes)
    };
    let template = Terms {
        amount: 1,
        ..f.row(1).1
    };
    let import = |width: u32, reverse: bool| {
        let mut debit = 0;
        let mut batch = Vec::new(&f.e);
        for i in 1..=1_000 {
            let n = if reverse { 1_001 - i } else { i };
            batch.push_back((id(n), template.clone()));
            if batch.len() == width || i == 1_000 {
                debit += f.fund(batch);
                batch = Vec::new(&f.e);
            }
        }
        debit
    };
    assert_eq!(import(32, false), 1_000);
    for i in (1..=1_000).step_by(2) {
        assert!(f.registry.settle(&id(i)));
    }
    assert_eq!(f.token.balance(&f.to), 500);
    assert_eq!(import(17, true), 0);
    for i in (1..=1_000).rev() {
        assert_eq!(f.registry.settle(&id(i)), i % 2 == 0);
    }
    assert_eq!(f.token.balance(&f.owner), 0);
    assert_eq!(f.token.balance(&f.registry.address), 0);
    assert_eq!(f.token.balance(&f.to), 1_000);
}
