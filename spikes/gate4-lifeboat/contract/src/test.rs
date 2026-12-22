extern crate std;
use super::*;
use ml_dsa::{ExpandedSigningKey, MlDsa65, Seed, SigningKey, B32, signature::Keypair};
use sha2::{Digest, Sha256};
use soroban_sdk::{
    TryIntoVal,
    testutils::Ledger,
    token::TokenClient,
    xdr,
};
use std::{rc::Rc, vec::Vec};

const SEED: [u8; 32] = [42; 32];
const RND: [u8; 32] = [7; 32];

fn account(env: &Env, tag: u8) -> Address {
    xdr::ScAddress::Account(xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256([tag; 32]))))
        .try_into_val(env)
        .expect("account address")
}
fn account_id(a: &Address) -> xdr::AccountId {
    match xdr::ScAddress::from(a) {
        xdr::ScAddress::Account(id) => id,
        _ => panic!("not an account"),
    }
}
fn put(env: &Env, key: xdr::LedgerKey, data: xdr::LedgerEntryData) {
    let entry = xdr::LedgerEntry { data, last_modified_ledger_seq: 0, ext: xdr::LedgerEntryExt::V0 };
    env.host().add_ledger_entry(&Rc::new(key), &Rc::new(entry), None).expect("ledger entry");
}
fn make_account(env: &Env, a: &Address, balance: i64) {
    let id = account_id(a);
    put(
        env,
        xdr::LedgerKey::Account(xdr::LedgerKeyAccount { account_id: id.clone() }),
        xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: id,
            balance,
            flags: 0,
            home_domain: Default::default(),
            inflation_dest: None,
            num_sub_entries: 1,
            seq_num: xdr::SequenceNumber(0),
            thresholds: xdr::Thresholds([1; 4]),
            signers: xdr::VecM::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
    );
}
fn make_trustline(env: &Env, a: &Address, asset: &xdr::Asset, balance: i64) {
    let id = account_id(a);
    let line = match asset.clone() {
        xdr::Asset::Native => panic!("native has no trustline"),
        xdr::Asset::CreditAlphanum4(x) => xdr::TrustLineAsset::CreditAlphanum4(x),
        xdr::Asset::CreditAlphanum12(x) => xdr::TrustLineAsset::CreditAlphanum12(x),
    };
    put(
        env,
        xdr::LedgerKey::Trustline(xdr::LedgerKeyTrustLine { account_id: id.clone(), asset: line.clone() }),
        xdr::LedgerEntryData::Trustline(xdr::TrustLineEntry {
            account_id: id,
            asset: line,
            balance,
            limit: i64::MAX,
            flags: xdr::TrustLineFlags::AuthorizedFlag as u32,
            ext: xdr::TrustLineEntryExt::V0,
        }),
    );
}

fn raw(b: Bytes) -> Vec<u8> {
    let mut v = std::vec![0u8; b.len() as usize];
    b.copy_into_slice(&mut v);
    v
}

fn public_key() -> [u8; 1952] {
    let sk = SigningKey::<MlDsa65>::from_seed(&Seed::try_from(&SEED[..]).expect("seed"));
    let encoded = sk.verifying_key().encode();
    encoded.as_slice().try_into().expect("1952 bytes")
}

/// FIPS 204 external signing with a context, as the Node and browser signers do.
fn mldsa_sign(message: &[u8], context: &[u8]) -> [u8; 3309] {
    let key = ExpandedSigningKey::<MlDsa65>::from_seed(&Seed::try_from(&SEED[..]).expect("seed"));
    let header = [0u8, context.len() as u8];
    let sig = key.sign_internal(&[&header, context, message], &B32::try_from(&RND[..]).expect("rnd"));
    sig.encode().as_slice().try_into().expect("3309 bytes")
}

struct Fx<'a> {
    env: Env,
    owner: Address,
    dest: Address,
    lb: Address,
    lifeboat: LifeboatClient<'a>,
    sac: Address,
    asset: xdr::Asset,
    token: TokenClient<'a>,
}

impl<'a> Fx<'a> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| l.sequence_number = 100);
        let owner = account(&env, 7);
        let dest = account(&env, 8);
        make_account(&env, &owner, 100_000_000);
        make_account(&env, &dest, 100_000_000);
        let asset = env.register_stellar_asset_contract_v2(account(&env, 9));
        make_trustline(&env, &owner, &asset.asset(), 1000);
        make_trustline(&env, &dest, &asset.asset(), 0);
        let lb = env.register(Lifeboat, (owner.clone(), Bytes::from_array(&env, &public_key())));
        let sac = asset.address();
        let token = TokenClient::new(&env, &sac);
        token.approve(&owner, &lb, &1000, &(env.ledger().sequence() + 1000));
        let lifeboat = LifeboatClient::new(&env, &lb);
        // Enforcing mode from here: only the contract-as-invoker rule can authorize a SAC call.
        env.set_auths(&[]);
        let asset = asset.asset();
        Self { env, owner, dest, lb, lifeboat, sac, asset, token }
    }

    fn preimage(&self, domain: &[u8], fields: &[Vec<u8>]) -> Vec<u8> {
        let mut pre = domain.to_vec();
        pre.extend(self.env.ledger().network_id().to_array());
        pre.extend(raw(self.lb.clone().to_xdr(&self.env)));
        pre.extend(raw(self.owner.clone().to_xdr(&self.env)));
        for field in fields {
            pre.extend(field);
        }
        Sha256::digest(&pre).to_vec()
    }
    fn pull_message(&self) -> Vec<u8> {
        self.preimage(b"AFTERLIGHT/PULL/v1", &[])
    }
    fn claim_message(&self, sac: &Address, dest: &Address, nonce: u64) -> Vec<u8> {
        self.preimage(
            b"AFTERLIGHT/CLAIM/v1",
            &[
                raw(sac.clone().to_xdr(&self.env)),
                raw(dest.clone().to_xdr(&self.env)),
                nonce.to_be_bytes().to_vec(),
            ],
        )
    }
    fn sig(&self, bytes: [u8; 3309]) -> BytesN<3309> {
        BytesN::from_array(&self.env, &bytes)
    }
    fn pull_sig(&self) -> BytesN<3309> {
        self.sig(mldsa_sign(&self.pull_message(), CONTEXT))
    }
    fn claim_sig(&self, dest: &Address, nonce: u64) -> BytesN<3309> {
        self.sig(mldsa_sign(&self.claim_message(&self.sac, dest, nonce), CONTEXT))
    }
    fn pull_and_sweep(&self, amount: i128) {
        self.lifeboat.pull(&self.pull_sig());
        assert_eq!(self.lifeboat.sweep(&self.sac, &amount), amount);
    }
}

fn tampered(sig: &BytesN<3309>) -> BytesN<3309> {
    let mut raw = sig.to_array();
    raw[100] ^= 1;
    BytesN::from_array(sig.env(), &raw)
}

#[test]
fn constructor_rejects_a_key_of_the_wrong_length() {
    let env = Env::default();
    let owner = account(&env, 7);
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        env.register(Lifeboat, (owner, Bytes::from_array(&env, &[1u8; 1951])))
    }));
    assert!(r.is_err());
}

#[test]
fn pull_with_the_good_signature_opens_the_lifeboat() {
    let f = Fx::new();
    assert!(!f.lifeboat.pulled());
    f.lifeboat.pull(&f.pull_sig());
    assert!(f.lifeboat.pulled());
}

#[test]
fn second_pull_is_refused() {
    let f = Fx::new();
    f.lifeboat.pull(&f.pull_sig());
    assert_eq!(f.lifeboat.try_pull(&f.pull_sig()), Err(Ok(Failure::AlreadyPulled)));
}

#[test]
fn pull_with_a_tampered_signature_is_refused() {
    let f = Fx::new();
    assert!(f.lifeboat.try_pull(&tampered(&f.pull_sig())).is_err());
    assert!(!f.lifeboat.pulled());
}

#[test]
fn pull_signed_under_another_context_or_message_is_refused() {
    let f = Fx::new();
    let wrong_context = f.sig(mldsa_sign(&f.pull_message(), b"AFTERLIGHT/OTHER/v1"));
    assert!(f.lifeboat.try_pull(&wrong_context).is_err());
    let claim_domain = f.sig(mldsa_sign(&f.preimage(b"AFTERLIGHT/CLAIM/v1", &[]), CONTEXT));
    assert!(f.lifeboat.try_pull(&claim_domain).is_err());
    assert!(!f.lifeboat.pulled());
}

#[test]
fn sweep_before_the_pull_is_refused() {
    let f = Fx::new();
    assert_eq!(f.lifeboat.try_sweep(&f.sac, &1000), Err(Ok(Failure::NotPulled)));
    assert_eq!(f.token.balance(&f.owner), 1000);
}

#[test]
fn sweep_after_the_pull_credits_the_measured_amount_and_is_repeatable() {
    let f = Fx::new();
    f.lifeboat.pull(&f.pull_sig());
    assert_eq!(f.lifeboat.sweep(&f.sac, &400), 400);
    assert_eq!(f.lifeboat.sweep(&f.sac, &600), 600);
    assert_eq!(f.token.balance(&f.owner), 0);
    assert_eq!(f.token.balance(&f.lb), 1000);
    assert_eq!(f.lifeboat.credit(&f.sac), 1000);
}

#[test]
fn sweep_rejects_a_non_positive_amount_and_a_missing_allowance() {
    let f = Fx::new();
    f.lifeboat.pull(&f.pull_sig());
    assert_eq!(f.lifeboat.try_sweep(&f.sac, &0), Err(Ok(Failure::BadAmount)));
    assert!(f.lifeboat.try_sweep(&f.sac, &1001).is_err());
    assert_eq!(f.lifeboat.credit(&f.sac), 0);
}

#[test]
fn claim_pays_the_full_credit_to_the_bound_destination() {
    let f = Fx::new();
    f.pull_and_sweep(1000);
    assert_eq!(f.lifeboat.claim(&f.sac, &f.dest, &0, &f.claim_sig(&f.dest, 0)), 1000);
    assert_eq!(f.token.balance(&f.dest), 1000);
    assert_eq!(f.token.balance(&f.lb), 0);
    assert_eq!(f.lifeboat.credit(&f.sac), 0);
    assert_eq!(f.lifeboat.next_nonce(), 1);
}

#[test]
fn claim_with_the_wrong_nonce_is_refused() {
    let f = Fx::new();
    f.pull_and_sweep(1000);
    let r = f.lifeboat.try_claim(&f.sac, &f.dest, &1, &f.claim_sig(&f.dest, 1));
    assert_eq!(r, Err(Ok(Failure::BadNonce)));
    assert_eq!(f.lifeboat.credit(&f.sac), 1000);
}

#[test]
fn claim_signed_for_another_destination_is_refused() {
    let f = Fx::new();
    f.pull_and_sweep(1000);
    let thief = account(&f.env, 11);
    make_account(&f.env, &thief, 100_000_000);
    make_trustline(&f.env, &thief, &f.asset, 0);
    let signed_for_dest = f.claim_sig(&f.dest, 0);
    assert!(f.lifeboat.try_claim(&f.sac, &thief, &0, &signed_for_dest).is_err());
    assert_eq!(f.lifeboat.credit(&f.sac), 1000);
    assert_eq!(f.lifeboat.next_nonce(), 0);
}

#[test]
fn claim_signed_for_another_asset_is_refused() {
    let f = Fx::new();
    f.pull_and_sweep(1000);
    let other = f.env.register_stellar_asset_contract_v2(account(&f.env, 10)).address();
    let sig = f.sig(mldsa_sign(&f.claim_message(&other, &f.dest, 0), CONTEXT));
    assert!(f.lifeboat.try_claim(&f.sac, &f.dest, &0, &sig).is_err());
    assert_eq!(f.lifeboat.credit(&f.sac), 1000);
}

#[test]
fn claim_with_a_tampered_signature_is_refused() {
    let f = Fx::new();
    f.pull_and_sweep(1000);
    assert!(f.lifeboat.try_claim(&f.sac, &f.dest, &0, &tampered(&f.claim_sig(&f.dest, 0))).is_err());
    assert_eq!(f.lifeboat.credit(&f.sac), 1000);
    assert_eq!(f.token.balance(&f.dest), 0);
}

#[test]
fn a_replayed_claim_is_refused_even_after_more_funds_arrive() {
    let f = Fx::new();
    f.pull_and_sweep(600);
    let sig = f.claim_sig(&f.dest, 0);
    f.lifeboat.claim(&f.sac, &f.dest, &0, &sig);
    f.env.mock_all_auths();
    f.token.approve(&f.owner, &f.lb, &400, &(f.env.ledger().sequence() + 1000));
    f.env.set_auths(&[]);
    assert_eq!(f.lifeboat.sweep(&f.sac, &400), 400);
    assert_eq!(f.lifeboat.try_claim(&f.sac, &f.dest, &0, &sig), Err(Ok(Failure::BadNonce)));
    assert!(f.lifeboat.try_claim(&f.sac, &f.dest, &1, &sig).is_err());
    assert_eq!(f.lifeboat.credit(&f.sac), 400);
}

#[test]
fn claim_with_nothing_credited_is_refused() {
    let f = Fx::new();
    f.lifeboat.pull(&f.pull_sig());
    let r = f.lifeboat.try_claim(&f.sac, &f.dest, &0, &f.claim_sig(&f.dest, 0));
    assert_eq!(r, Err(Ok(Failure::NothingToClaim)));
}

#[test]
fn an_outsider_cannot_use_the_allowance_directly() {
    let f = Fx::new();
    let r = f.token.try_transfer_from(&f.lb, &f.owner, &f.lb, &1000);
    assert!(r.is_err());
    assert_eq!(f.token.balance(&f.owner), 1000);
}
