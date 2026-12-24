//! Dormant storage: every persistent entry of an account lapses at once and is then used again.
//!
//! This is a local emulation of dormant storage, not evidence of a restoration on a real network.
//! The test host restores a lapsed persistent or instance entry when it is accessed and treats a
//! lapsed temporary one as absent, which is what the network does with a declared entry since
//! protocol 23. The lifetimes are those measured on Testnet on 23 December 2026.
extern crate std;

use std::rc::Rc;

use ml_dsa::{ExpandedSigningKey, MlDsa65};
use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger};
use soroban_sdk::{Error, IntoVal, InvokeError, Symbol, TryIntoVal, vec, xdr};

use super::*;

mod refusals;

const START: u32 = 1_000;
const SECONDS_PER_LEDGER: u64 = 5;
/// Outlives a lapse, which is some 121 000 ledgers.
const ALLOWANCE_END: u32 = START + 500_000;
const DAILY: i128 = 100;
const FUNDS: i128 = 1_000;
/// A payroll line, and as a payment of the daily key one that has to wait.
const LARGE: i128 = 150;
const WAIT_SECONDS: u32 = 60;
const STOP_CODE: [u8; 32] = [9; 32];

/// Stands in for `contracts/stark-verifier` and proves nothing: it accepts an envelope that is
/// nothing but the context it is asked about, and traps on an empty one.
#[contract]
struct StubChecker;

#[contractimpl]
impl StubChecker {
    pub fn verify(
        _e: Env,
        envelope: Bytes,
        _public_key: BytesN<32>,
        context: BytesN<32>,
    ) -> Result<(), Refusal> {
        assert!(!envelope.is_empty());
        if envelope == Bytes::from(context) {
            Ok(())
        } else {
            Err(Refusal::ContextMismatch)
        }
    }
}

struct Signer(ExpandedSigningKey<MlDsa65>);

impl Signer {
    fn new(seed: u8) -> Self {
        Self(ExpandedSigningKey::from_seed(&[seed; 32].into()))
    }

    fn public(&self, e: &Env) -> BytesN<1952> {
        let key = self.0.verifying_key().encode();
        BytesN::from_array(e, key.as_slice().try_into().unwrap())
    }

    fn sign(&self, e: &Env, tag: &[u8], digest: &BytesN<32>) -> BytesN<3309> {
        let signature = self.0.sign_deterministic(&digest.to_array(), tag).unwrap();
        BytesN::from_array(e, signature.encode().as_slice().try_into().unwrap())
    }
}

struct Grant {
    key: Signer,
    permission: Permission,
    id: BytesN<32>,
    permit: BytesN<3309>,
}

type Signed = (Order, BytesN<3309>);

/// What a recovery takes: the proof, the replacement key and its signature.
type Claim = (Bytes, BytesN<1952>, BytesN<3309>);

/// A classic account with an empty or funded line of `asset`.
fn holder(e: &Env, tag: u8, asset: &xdr::Asset, balance: i64) -> Address {
    let id = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
        [tag; 32],
    )));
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

struct Fixture {
    e: Env,
    c: AfterlightAccountClient<'static>,
    asset: Address,
    token: TokenClient<'static>,
    owner: Address,
    alice: Address,
    bob: Address,
    daily: Signer,
}

impl Fixture {
    /// An account with `invoices` payroll lines, paid to Alice and Bob in turn.
    fn new(invoices: u32, live_until: u32) -> Self {
        Self::with(invoices, live_until, false)
    }

    fn with(invoices: u32, live_until: u32, auto_disconnect: bool) -> Self {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.ledger().with_mut(|l| {
            l.sequence_number = START;
            l.timestamp = 1_800_000_000;
            l.max_entry_ttl = 3_110_400;
            l.min_temp_entry_ttl = 720;
            l.min_persistent_entry_ttl = 120_960;
        });
        let sac = e.register_stellar_asset_contract_v2(Address::generate(&e));
        let owner = holder(&e, 1, &sac.asset(), FUNDS as i64);
        let alice = holder(&e, 2, &sac.asset(), 0);
        let bob = holder(&e, 3, &sac.asset(), 0);
        let asset = sac.address();
        let daily = Signer::new(1);
        let mut lines = Vec::new(&e);
        for line in 0..invoices {
            let to = if line % 2 == 0 { &alice } else { &bob };
            lines.push_back((to.clone(), LARGE));
        }
        let stop = e.crypto().sha256(&Bytes::from_array(&e, &STOP_CODE));
        let account = e.register(
            AfterlightAccount,
            (
                owner.clone(),
                daily.public(&e),
                stop.to_bytes(),
                vec![&e, (asset.clone(), DAILY)],
                live_until,
                WAIT_SECONDS,
                e.register(StubChecker, ()),
                auto_disconnect,
                lines,
            ),
        );
        // Registration recorded the owner's authorization. Nothing later is authorized for free.
        e.set_auths(&[]);
        Self {
            c: AfterlightAccountClient::new(&e, &account),
            token: TokenClient::new(&e, &asset),
            e,
            asset,
            owner,
            alice,
            bob,
            daily,
        }
    }

    /// The balances of the owner, Alice and Bob.
    fn holds(&self, owner: i128, alice: i128, bob: i128) {
        let balances = [&self.owner, &self.alice, &self.bob].map(|id| self.token.balance(id));
        assert_eq!(balances, [owner, alice, bob]);
    }

    fn advance(&self, ledgers: u32) {
        self.e.ledger().with_mut(|l| {
            l.sequence_number += ledgers;
            l.timestamp += u64::from(ledgers) * SECONDS_PER_LEDGER;
        });
    }

    /// Live-until ledgers of the account contract's persistent entries: the instance, the rest.
    fn lifetimes(&self) -> (u32, std::vec::Vec<u32>) {
        let account = xdr::ScAddress::from(&self.c.address);
        let mut instance = None;
        let mut data = std::vec::Vec::new();
        for (key, (_, live_until)) in self.e.to_ledger_snapshot().ledger_entries {
            let xdr::LedgerKey::ContractData(entry) = *key else {
                continue;
            };
            if entry.contract != account
                || entry.durability != xdr::ContractDataDurability::Persistent
            {
                continue;
            }
            if entry.key == xdr::ScVal::LedgerKeyContractInstance {
                instance = live_until;
            } else {
                data.push(live_until.unwrap());
            }
        }
        (instance.unwrap(), data)
    }

    /// Goes past the life of the instance and of all `entries` other persistent entries.
    fn lapse(&self, entries: usize) {
        let (instance, data) = self.lifetimes();
        let last = data.into_iter().fold(instance, u32::max);
        self.advance(last + 1 - self.e.ledger().sequence());
        let (instance, data) = self.lifetimes();
        assert_eq!(
            data.len(),
            entries,
            "persistent entries besides the instance"
        );
        let now = self.e.ledger().sequence();
        assert!(data.into_iter().chain([instance]).all(|until| until < now));
    }

    fn valid_until(&self) -> u64 {
        self.e.ledger().timestamp() + MAX_VALIDITY
    }

    fn order(&self, to: &Address, amount: i128, nonce: u64) -> Order {
        Order {
            epoch: self.c.state().account.epoch,
            asset: self.asset.clone(),
            to: to.clone(),
            amount,
            nonce,
            valid_until: self.valid_until(),
        }
    }

    /// A payment in the current epoch, signed by `key` as the daily key.
    fn payment(&self, key: &Signer, to: &Address, amount: i128) -> Signed {
        let order = self.order(to, amount, self.c.state().account.nonce);
        let signature = key.sign(&self.e, PAY, &self.c.order(&order));
        (order, signature)
    }

    fn pay(&self, key: &Signer, to: &Address, amount: i128) -> Option<u32> {
        let (order, signature) = self.payment(key, to, amount);
        self.c.pay(&order, &signature)
    }

    fn grant(&self, seed: u8, cap: i128) -> Grant {
        let key = Signer::new(seed);
        let permission = Permission {
            epoch: self.c.state().account.epoch,
            asset: self.asset.clone(),
            key: key.public(&self.e),
            cap,
            expires: self.e.ledger().timestamp() + 365 * 24 * 3600,
            serial: u64::from(seed),
        };
        let id = self.c.permission(&permission);
        let permit = self.daily.sign(&self.e, PERMIT, &id);
        Grant {
            key,
            permission,
            id,
            permit,
        }
    }

    fn request(&self, grant: &Grant, to: &Address, amount: i128) -> Signed {
        let order = self.order(to, amount, self.c.used(&grant.id).nonce);
        let digest = self.c.delegated(&grant.id, &order);
        let signature = grant.key.sign(&self.e, SPEND, &digest);
        (order, signature)
    }

    fn spend(&self, grant: &Grant, (order, signature): &Signed) -> Result<bool, Failure> {
        match self
            .c
            .try_spend(&grant.permission, &grant.permit, order, signature)
        {
            Ok(paid) => Ok(paid.unwrap()),
            Err(failure) => Err(failure.unwrap()),
        }
    }

    /// The daily key's signature over an ending, whose digest the contract does not publish.
    fn ending(
        &self,
        tag: &[u8],
        digest: impl FnOnce(&Account, u64, u64) -> Result<BytesN<32>, Failure>,
    ) -> (u32, u64, u64, BytesN<3309>) {
        let account = self.c.state().account;
        let until = self.valid_until();
        let digest = self
            .e
            .as_contract(&self.c.address, || digest(&account, account.nonce, until))
            .unwrap();
        let signature = self.daily.sign(&self.e, tag, &digest);
        (account.epoch, account.nonce, until, signature)
    }

    fn claim(&self, next: &Signer) -> Claim {
        let key = next.public(&self.e);
        let context = self.c.context(&key);
        let possession = next.sign(&self.e, RECOVER, &context);
        (context.into(), key, possession)
    }

    fn recover(&self, (proof, key, possession): &Claim) {
        let ready = self.c.recover(proof, key, possession);
        assert_eq!(ready, self.e.ledger().timestamp() + u64::from(WAIT_SECONDS));
    }

    fn wait_out(&self) {
        self.advance(WAIT_SECONDS / SECONDS_PER_LEDGER as u32);
    }
}

#[test]
fn lapsed_payroll_settles_each_line_once_and_keeps_its_flexible_budget() {
    let f = Fixture::new(3, ALLOWANCE_END);
    assert!(f.c.settle(&0));
    f.holds(850, 150, 0);
    assert_eq!(f.pay(&f.daily, &f.bob, 10), None);
    f.holds(840, 150, 10);

    f.lapse(0);
    assert!(!f.c.settle(&0));
    f.holds(840, 150, 10);
    assert!(f.c.settle(&1));
    f.holds(690, 150, 160);
    assert!(!f.c.settle(&1));
    f.holds(690, 150, 160);
    assert_eq!(f.c.payroll().unwrap().remaining, 90);
    assert_eq!(f.c.exposure(&f.asset).now, 90);

    let (order, signature) = f.payment(&f.daily, &f.bob, 91);
    assert_eq!(f.c.try_pay(&order, &signature), Err(Ok(Failure::OverLimit)));
    f.holds(690, 150, 160);
    assert_eq!(f.pay(&f.daily, &f.bob, 90), None);
    f.holds(600, 150, 250);

    f.advance(ALLOWANCE_END + 1 - f.e.ledger().sequence());
    assert_eq!(f.c.try_settle(&2), Err(Ok(Failure::Expired)));
    f.holds(600, 150, 250);
}

#[test]
fn lapsed_permissions_keep_their_nonce_revocation_and_spent_cap() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let once = f.grant(2, 50);
    let replayed = f.request(&once, &f.alice, 10);
    assert_eq!(f.spend(&once, &replayed), Ok(true));
    f.holds(990, 10, 0);

    let revoked = f.grant(3, 50);
    let (epoch, nonce, until, signature) = f.ending(REVOKE, |account, nonce, until| {
        account.revoke_digest(&f.e, &revoked.id, nonce, until)
    });
    f.c.revoke(&revoked.id, &epoch, &nonce, &until, &signature);

    let partial = f.grant(4, 50);
    assert_eq!(
        f.spend(&partial, &f.request(&partial, &f.bob, 30)),
        Ok(true)
    );
    f.holds(960, 10, 30);

    f.lapse(3);
    assert_eq!(f.spend(&once, &replayed), Err(Failure::Nonce));
    f.holds(960, 10, 30);
    assert_eq!(
        f.spend(&revoked, &f.request(&revoked, &f.alice, 1)),
        Err(Failure::Revoked)
    );
    f.holds(960, 10, 30);
    assert_eq!(
        f.spend(&partial, &f.request(&partial, &f.bob, 21)),
        Err(Failure::OverCap)
    );
    f.holds(960, 10, 30);
    assert_eq!(
        f.spend(&partial, &f.request(&partial, &f.bob, 20)),
        Ok(true)
    );
    f.holds(940, 10, 50);
}

#[test]
fn a_permission_counter_that_lapses_alone_still_refuses_replay() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let grant = f.grant(2, 50);
    let replayed = f.request(&grant, &f.alice, 30);
    assert_eq!(f.spend(&grant, &replayed), Ok(true));
    f.holds(970, 30, 0);

    // A save extends the instance only near its end, so use the account then.
    let (instance, _) = f.lifetimes();
    f.advance(instance - f.e.ledger().sequence() - 500);
    assert_eq!(f.pay(&f.daily, &f.bob, 1), None);
    f.holds(969, 30, 1);

    let (_, counters) = f.lifetimes();
    let [counter] = counters[..] else {
        panic!("one permission counter, not {counters:?}")
    };
    f.advance(counter + 1 - f.e.ledger().sequence());
    let (instance, counters) = f.lifetimes();
    let now = f.e.ledger().sequence();
    assert_eq!(counters, [counter]);
    assert!(counter < now && now <= instance);

    assert_eq!(f.spend(&grant, &replayed), Err(Failure::Nonce));
    f.holds(969, 30, 1);
    assert_eq!(
        f.spend(&grant, &f.request(&grant, &f.alice, 21)),
        Err(Failure::OverCap)
    );
    f.holds(969, 30, 1);
    assert_eq!(f.spend(&grant, &f.request(&grant, &f.alice, 20)), Ok(true));
    f.holds(949, 50, 1);
}

#[test]
fn a_lapsed_queue_releases_once_and_cancelled_payments_stay_dead() {
    let f = Fixture::new(0, ALLOWANCE_END);
    assert_eq!(f.pay(&f.daily, &f.alice, LARGE), Some(0));
    let (epoch, nonce, until, signature) = f.ending(CANCEL, |account, nonce, until| {
        account.cancel_digest(&f.e, &f.asset, nonce, until)
    });
    f.c.cancel(&f.asset, &epoch, &nonce, &until, &signature);
    assert_eq!(f.pay(&f.daily, &f.bob, LARGE + 1), Some(1));
    f.holds(1_000, 0, 0);

    f.lapse(2);
    assert_eq!(f.c.try_release(&f.asset, &0), Err(Ok(Failure::Dead)));
    f.holds(1_000, 0, 0);
    f.c.release(&f.asset, &1);
    f.holds(849, 0, 151);
    assert_eq!(f.c.try_release(&f.asset, &1), Err(Ok(Failure::Released)));
    f.holds(849, 0, 151);
    assert_eq!(f.c.try_release(&f.asset, &0), Err(Ok(Failure::Dead)));
    f.holds(849, 0, 151);
}

#[test]
fn a_proof_signed_before_the_lapse_recovers_an_idle_account() {
    let f = Fixture::new(0, ALLOWANCE_END);
    let next = Signer::new(5);
    let claim = f.claim(&next);

    f.lapse(0);
    f.recover(&claim);
    f.holds(1_000, 0, 0);
    let (order, signature) = f.payment(&f.daily, &f.alice, 10);
    assert_eq!(f.c.try_pay(&order, &signature), Err(Ok(Failure::Frozen)));
    f.holds(1_000, 0, 0);
    assert_eq!(f.c.try_finish(), Err(Ok(Failure::Early)));
    f.holds(1_000, 0, 0);

    f.wait_out();
    f.c.finish();
    assert_eq!(f.pay(&next, &f.alice, 10), None);
    f.holds(990, 10, 0);
}

#[test]
fn a_recovery_pending_through_the_lapse_finishes_and_retires_the_old_key() {
    let f = Fixture::new(0, ALLOWANCE_END);
    assert_eq!(f.pay(&f.daily, &f.alice, LARGE), Some(0));
    let (old_order, old_signature) = f.payment(&f.daily, &f.alice, 10);
    let next = Signer::new(5);
    f.recover(&f.claim(&next));
    f.holds(1_000, 0, 0);

    f.lapse(1);
    f.c.finish();
    assert_eq!(
        f.c.try_pay(&old_order, &old_signature),
        Err(Ok(Failure::Dead))
    );
    f.holds(1_000, 0, 0);
    assert_eq!(f.c.try_release(&f.asset, &0), Err(Ok(Failure::Dead)));
    f.holds(1_000, 0, 0);
    // The old key cannot sign for the new epoch: the host traps on the signature. The same
    // order signed by the new key pays below, so nothing else about it is at fault.
    let (order, forged) = f.payment(&f.daily, &f.alice, 10);
    assert_eq!(f.c.try_pay(&order, &forged), Err(Err(InvokeError::Abort)));
    f.holds(1_000, 0, 0);

    assert_eq!(f.pay(&next, &f.alice, 10), None);
    f.holds(990, 10, 0);
}

#[test]
fn payroll_still_pays_while_recovery_pends_after_the_lapse() {
    let f = Fixture::new(2, ALLOWANCE_END);
    f.recover(&f.claim(&Signer::new(5)));

    f.lapse(0);
    assert!(f.c.settle(&0));
    f.holds(850, 150, 0);
    assert!(!f.c.settle(&0));
    f.holds(850, 150, 0);
    let (order, signature) = f.payment(&f.daily, &f.bob, 10);
    assert_eq!(f.c.try_pay(&order, &signature), Err(Ok(Failure::Frozen)));
    f.holds(850, 150, 0);
    assert!(matches!(f.c.state().account.recovery, Recovery::Pending(_)));
}

#[test]
fn the_stop_code_still_refuses_after_the_lapse_and_proofs_stay_off() {
    let f = Fixture::new(0, ALLOWANCE_END);
    f.recover(&f.claim(&Signer::new(5)));

    f.lapse(0);
    let wrong = BytesN::from_array(&f.e, &[8; 32]);
    assert_eq!(f.c.try_refuse(&wrong), Err(Ok(Failure::WrongCode)));
    f.holds(1_000, 0, 0);
    f.c.refuse(&BytesN::from_array(&f.e, &STOP_CODE));
    assert_eq!(f.c.state().account.recovery, Recovery::Off);
    assert_eq!(f.c.try_finish(), Err(Ok(Failure::NotPending)));
    f.holds(1_000, 0, 0);

    f.lapse(0);
    let (proof, key, possession) = f.claim(&Signer::new(6));
    assert_eq!(
        f.c.try_recover(&proof, &key, &possession),
        Err(Ok(Failure::Off))
    );
    f.holds(1_000, 0, 0);
    assert_eq!(f.pay(&f.daily, &f.alice, 10), None);
    f.holds(990, 10, 0);
}

#[test]
fn restored_storage_cannot_spend_through_an_expired_allowance() {
    let f = Fixture::new(0, START + 10_000);
    assert_eq!(f.pay(&f.daily, &f.alice, LARGE), Some(0));
    f.holds(1_000, 0, 0);

    f.lapse(1);
    let exposure = f.c.exposure(&f.asset);
    assert_eq!(
        (exposure.now, exposure.allowance, exposure.ready),
        (0, 0, LARGE)
    );
    // The token's `AllowanceError` is number 9, which this contract's client reads as `Recipient`.
    let refused = Error::from_contract_error(9);
    let (order, signature) = f.payment(&f.daily, &f.bob, 10);
    assert_eq!(
        f.e.try_invoke_contract::<Option<u32>, Error>(
            &f.c.address,
            &Symbol::new(&f.e, "pay"),
            (order, signature).into_val(&f.e),
        ),
        Err(Ok(refused))
    );
    f.holds(1_000, 0, 0);
    assert_eq!(
        f.e.try_invoke_contract::<(), Error>(
            &f.c.address,
            &Symbol::new(&f.e, "release"),
            (f.asset.clone(), 0u32).into_val(&f.e),
        ),
        Err(Ok(refused))
    );
    f.holds(1_000, 0, 0);
}
