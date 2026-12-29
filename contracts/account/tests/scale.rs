//! Offline Wasm benchmark, driven by node drill/scale.mjs. All inputs are public.
use afterlight_account::{AfterlightAccountClient, Failure, Order, Permission};
use lb_crypto::account::{PERMIT, SPEND};
use ml_dsa::{ExpandedSigningKey, MlDsa65};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger};
use soroban_sdk::xdr::{Limits, WriteXdr};
use soroban_sdk::{Address, Bytes, BytesN, Env, TryIntoVal, token::TokenClient, vec, xdr};
use std::{env, fs, rc::Rc};

/// A classic account with an empty or funded line of `asset`.
fn holder(e: &Env, key: [u8; 32], asset: &xdr::Asset, balance: i64) -> Address {
    let id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(key)));
    let xdr::Asset::CreditAlphanum4(code) = asset else {
        panic!("the test token has a four letter code")
    };
    let line = xdr::TrustLineAsset::CreditAlphanum4(code.clone());
    let put = |key, data| {
        let entry = xdr::LedgerEntry {
            data,
            last_modified_ledger_seq: 0,
            ext: xdr::LedgerEntryExt::V0,
        };
        e.host()
            .add_ledger_entry(&Rc::new(key), &Rc::new(entry), None)
            .unwrap();
    };
    put(
        xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
            account_id: id.clone(),
        }),
        xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: id.clone(),
            balance: 100_000_000,
            seq_num: xdr::SequenceNumber(0),
            num_sub_entries: 1,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: xdr::Thresholds([1; 4]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
    );
    put(
        xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine {
            account_id: id.clone(),
            asset: line.clone(),
        }),
        xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry {
            account_id: id.clone(),
            asset: line,
            balance,
            limit: i64::MAX,
            flags: xdr::TrustLineFlags::AuthorizedFlag as u32,
            ext: xdr::TrustLineEntryExt::V0,
        }),
    );
    xdr::ScAddress::Account(id).try_into_val(e).unwrap()
}

fn storage(e: &Env, id: &Address) -> (usize, usize) {
    let mut sizes = std::vec::Vec::new();
    for (key, (entry, _)) in e.to_ledger_snapshot().ledger_entries {
        if let xdr::LedgerKey::ContractData(k) = *key
            && k.contract == xdr::ScAddress::from(id)
        {
            sizes.push(entry.to_xdr(Limits::none()).unwrap().len());
        }
    }
    (sizes.len(), sizes.iter().sum())
}

fn sample(issued: u32, used: u32, invoices: u32) {
    let e = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let data = fs::read(env::var_os("AFTERLIGHT_PUBLIC_INPUT").unwrap()).unwrap();
    e.ledger().with_mut(|l| {
        l.sequence_number = 1000;
        l.timestamp = 1_800_000_000;
        l.network_id = data[..32].try_into().unwrap();
        l.max_entry_ttl = 3_110_400;
        l.min_temp_entry_ttl = 720;
        l.min_persistent_entry_ttl = 120_960;
    });
    let wasm = |path: &str| fs::read(path).unwrap();
    let periodic = e.register(
        wasm("../stark-verifier/dist/pokos_periodic.wasm").as_slice(),
        (),
    );
    let constraints = e.register(
        wasm("../stark-verifier/dist/pokos_constraints.wasm").as_slice(),
        (),
    );
    let verifier = e.register(
        wasm("../stark-verifier/dist/pokos_verifier.wasm").as_slice(),
        (periodic, constraints),
    );
    let asset = e.register_stellar_asset_contract_v2(Address::generate(&e));
    let owner = holder(&e, data[32..64].try_into().unwrap(), &asset.asset(), 100000);
    let recipient = holder(&e, [2; 32], &asset.asset(), 0);
    let id = Address::from_str(&e, &env::var("AFTERLIGHT_PUBLIC_CONTRACT").unwrap());
    let token = asset.address();
    let public = |key: &ExpandedSigningKey<MlDsa65>| {
        BytesN::from_array(
            &e,
            key.verifying_key().encode().as_slice().try_into().unwrap(),
        )
    };
    let sign = |key: &ExpandedSigningKey<MlDsa65>, tag: &[u8], digest: BytesN<32>| {
        let sig = key.sign_deterministic(&digest.to_array(), tag).unwrap();
        BytesN::from_array(&e, sig.encode().as_slice().try_into().unwrap())
    };
    let daily = ExpandedSigningKey::<MlDsa65>::from_seed(&[1; 32].into());
    let mut rows = vec![&e];
    for _ in 0..invoices {
        rows.push_back((recipient.clone(), 150i128));
    }
    e.register_at(
        &id,
        wasm("dist/afterlight_account.wasm").as_slice(),
        (
            owner.clone(),
            public(&daily),
            BytesN::<32>::from_array(&e, &[7; 32]),
            vec![&e, (token.clone(), 2000i128)],
            500000u32,
            60u32,
            verifier,
            false,
            rows,
        ),
    );
    e.set_auths(&[]);
    let c = AfterlightAccountClient::new(&e, &id);
    let before = storage(&e, &id);
    let mut old = None;
    for i in 0..issued {
        let mut seed = [0; 32];
        seed[..4].copy_from_slice(&i.to_be_bytes());
        let app = ExpandedSigningKey::<MlDsa65>::from_seed(&seed.into());
        let permission = Permission {
            epoch: 0,
            asset: token.clone(),
            key: public(&app),
            cap: 2,
            expires: 1_800_003_600,
            serial: u64::from(i),
        };
        let pid = c.permission(&permission);
        let permit = sign(&daily, PERMIT, pid.clone());
        if i < used || i + 1 == issued {
            let order = Order {
                epoch: 0,
                asset: token.clone(),
                to: recipient.clone(),
                amount: 1,
                nonce: 0,
                valid_until: 1_800_003_600,
            };
            let signature = sign(&app, SPEND, c.delegated(&pid, &order));
            if i < used {
                assert!(c.spend(&permission, &permit, &order, &signature));
            }
            old = Some((permission, permit, order, signature));
        }
    }
    let populated = storage(&e, &id);
    assert_eq!(populated.0, before.0 + used as usize);
    let key = BytesN::from_array(&e, data[64..2016].try_into().unwrap());
    let sig = BytesN::from_array(&e, data[2016..5325].try_into().unwrap());
    let proof = Bytes::from_slice(&e, &data[5325..]);
    c.recover(&proof, &key, &sig);
    let recovery = e.cost_estimate().resources();
    assert_eq!(c.state().account.epoch, 1);
    assert_eq!(c.exposure(&token).now, 0);
    assert!(c.settle(&0));
    let payment = e.cost_estimate().resources();
    for _ in 0..32 {
        assert!(!c.settle(&0));
    }
    let retry = e.cost_estimate().resources();
    for i in 1..invoices {
        assert!(c.settle(&i));
    }
    let total = i128::from(used) + 150 * i128::from(invoices);
    let t = TokenClient::new(&e, &token);
    assert_eq!(t.balance(&recipient), total);
    assert_eq!(t.balance(&owner), 100000 - total);
    e.ledger().with_mut(|l| {
        l.sequence_number += 20;
        l.timestamp += 100;
    });
    c.finish();
    if let Some((p, s, o, a)) = old {
        assert_eq!(c.try_spend(&p, &s, &o, &a), Err(Ok(Failure::Dead)));
    }
    println!(
        "scale {issued} {used} {invoices} {} {} {} {} {} {}",
        populated.0,
        populated.1,
        recovery.instructions,
        recovery.mem_bytes,
        payment.instructions,
        retry.instructions
    );
}

#[test]
#[ignore = "Run with node drill/scale.mjs and the pinned local Wasm builds"]
fn recovery_and_settlement_scale() {
    for (issued, used, invoices) in [(0, 0, 2), (1, 1, 2), (100, 1, 2), (32, 32, 2), (32, 32, 32)] {
        sample(issued, used, invoices);
    }
}
