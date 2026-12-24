//! Guards one classic Stellar account. The account's own key is locked and this contract holds
//! an allowance, so what leaves the account is what the rules here let through:
//!
//! - the daily key and every permission it gave out share one rolling limit;
//! - more than that has to wait, in the open;
//! - a proof of the secret behind the address ends all of it and brings in a new key;
//! - while that waits, the stop code can refuse it.
//!
//! The readme describes the interface. There is no administrator, no upgrade and no setting
//! that changes after setup.
#![no_std]
#![cfg_attr(target_arch = "wasm32", forbid(unsafe_code))]

mod bind;
mod book;
mod types;

use lb_crypto::account::{CANCEL, PAY, PERMIT, RECOVER, REVOKE, SPEND};
use soroban_sdk::token::TokenClient;
use soroban_sdk::{Address, Bytes, BytesN, Env, Vec, contract, contractimpl, contracttype};

use bind::{key_hash, verify};
use book::{Book, after, is_over};
pub use types::*;

/// Between a minute, for a demonstration, and 30 days.
const WAIT: core::ops::RangeInclusive<u32> = 60..=30 * 24 * 3600;
const MAX_ASSETS: u32 = 8;
/// The largest amount of a classic asset.
const MAX_AMOUNT: i128 = i64::MAX as i128;
/// How far ahead a request may be dated, in seconds.
const MAX_VALIDITY: u64 = 3600;
const MAX_PAGE: u32 = 100;

#[contracttype]
enum Key {
    Account,
    Book(Address),
    Payment(Address, u32),
    Used(BytesN<32>),
    AutoDisconnect,
    Payroll,
}

/// Immutable owner-approved lines. The invoice ID is the contract plus row index.
#[contracttype]
#[derive(Clone)]
pub struct Payroll {
    pub lines: Vec<(Address, i128)>,
    pub paid: u32,
    pub remaining: i128,
    pub reserved: i128,
    pub expires: u32,
}

impl Payroll {
    fn get(e: &Env) -> Option<Self> {
        e.storage().instance().get(&Key::Payroll)
    }
    fn save(&self, e: &Env) {
        e.storage().instance().set(&Key::Payroll, self);
    }
    fn available(&self, balance: i128, allowance: i128) -> i128 {
        self.remaining
            .min(balance.min(allowance).saturating_sub(self.reserved).max(0))
    }
}

#[soroban_sdk::contractevent]
pub struct Settlement {
    #[topic]
    pub invoice: u32,
    pub paid: bool,
}

#[contract]
pub struct AfterlightAccount;

#[contractimpl]
impl AfterlightAccount {
    pub fn __constructor(
        e: Env,
        owner: Address,
        key: BytesN<1952>,
        stop: BytesN<32>,
        limits: Vec<(Address, i128)>,
        live_until: u32,
        wait: u32,
        verifier: Address,
        auto_disconnect: bool,
        invoices: Vec<(Address, i128)>,
    ) -> Result<(), Failure> {
        let countable = 1..=MAX_ASSETS;
        if bind::classic(&owner).is_none()
            || !WAIT.contains(&wait)
            || !countable.contains(&limits.len())
        {
            return Err(Failure::Setup);
        }
        owner.require_auth();
        if !invoices.is_empty() {
            if limits.len() != 1 || invoices.len() > 32 || live_until <= e.ledger().sequence() {
                return Err(Failure::Setup);
            }
            let (asset, remaining) = limits.get(0).ok_or(Failure::Setup)?;
            let mut reserved = 0i128;
            for (dest, value) in invoices.iter() {
                if dest == owner
                    || bind::classic(&dest).is_none()
                    || !(1..=MAX_AMOUNT).contains(&value)
                {
                    return Err(Failure::Setup);
                }
                reserved += value;
            }
            if !(1..=MAX_AMOUNT).contains(&remaining)
                || TokenClient::new(&e, &asset).balance(&owner) < reserved + remaining
            {
                return Err(Failure::Setup);
            }
            Payroll {
                lines: invoices,
                paid: 0,
                remaining,
                reserved,
                expires: live_until,
            }
            .save(&e);
        }
        e.storage()
            .instance()
            .set(&Key::AutoDisconnect, &auto_disconnect);
        let mut assets = Vec::new(&e);
        for (asset, daily) in limits {
            if bind::contract(&asset).is_none()
                || assets.contains(&asset)
                || !(1..=MAX_AMOUNT).contains(&daily)
            {
                return Err(Failure::Setup);
            }
            TokenClient::new(&e, &asset).approve(
                &owner,
                &e.current_contract_address(),
                &i128::MAX,
                &live_until,
            );
            Book::new(&e, daily).save(&e, &asset);
            assets.push_back(asset);
        }
        let label = BytesN::from_array(&e, &[0; 32]);
        let recovery = Recovery::On;
        Account {
            owner,
            key,
            stop,
            verifier,
            wait,
            assets,
            epoch: 0,
            label,
            nonce: 0,
            revision: 0,
            recovery,
        }
        .save(&e);
        Ok(())
    }

    /// Within the daily limit: pays now. Above it: queues the payment and returns its number.
    pub fn pay(e: Env, order: Order, signature: BytesN<3309>) -> Result<Option<u32>, Failure> {
        let mut account = Account::active(&e, order.epoch)?;
        account.check(&e, &order)?;
        let mut book = Book::load(&e, &account, &order.asset)?;
        let digest = account.order_digest(&e, &order)?;
        account.approve(&e, PAY, &digest, order.nonce, order.valid_until, &signature)?;
        account.save(&e);

        if order.amount > book.left() {
            if Payroll::get(&e).is_some() {
                return Err(Failure::OverLimit);
            }
            let Payment {
                id,
                ready_time,
                ready_ledger,
                ..
            } = book.queue(&e, &order, account.wait);
            book.save(&e, &order.asset);
            let Order {
                asset, to, amount, ..
            } = order;
            Waiting {
                asset,
                to,
                id,
                amount,
                ready_time,
                ready_ledger,
            }
            .publish(&e);
            return Ok(Some(id));
        }
        book.spend(&e, order.amount);
        book.save(&e, &order.asset);
        account.send(&e, &order.asset, &order.to, order.amount)?;
        Paid {
            asset: order.asset,
            to: order.to,
            amount: order.amount,
            permission: None,
        }
        .publish(&e);
        Ok(None)
    }

    /// Pays a queued payment whose wait is over. Anyone may ask, and it works once.
    pub fn release(e: Env, asset: Address, id: u32) -> Result<(), Failure> {
        let mut account = Account::load(&e);
        account.moving()?;
        let mut book = Book::load(&e, &account, &asset)?;
        let Payment { to, amount, .. } = book.release(&e, &asset, id)?;
        book.save(&e, &asset);
        account.save(&e);
        account.send(&e, &asset, &to, amount)?;
        Released {
            asset,
            to,
            id,
            amount,
        }
        .publish(&e);
        Ok(())
    }

    /// Pays now or not at all, from the daily limit and the permission's own cap.
    pub fn spend(
        e: Env,
        permission: Permission,
        permit: BytesN<3309>,
        order: Order,
        signature: BytesN<3309>,
    ) -> Result<bool, Failure> {
        let mut account = Account::active(&e, order.epoch)?;
        account.check(&e, &order)?;
        if permission.epoch != account.epoch {
            return Err(Failure::Dead);
        }
        if permission.asset != order.asset {
            return Err(Failure::Asset);
        }
        if e.ledger().timestamp() > permission.expires {
            return Err(Failure::Expired);
        }
        let id = account.permission_digest(&e, &permission)?;
        let mut used = Self::used(e.clone(), id.clone());
        if used.revoked {
            return Err(Failure::Revoked);
        }
        in_turn(&e, used.nonce, order.nonce, order.valid_until)?;
        verify(&e, &account.key, PERMIT, &id, &permit);
        verify(
            &e,
            &permission.key,
            SPEND,
            &account.delegated_digest(&e, &id, &order)?,
            &signature,
        );
        // A contract error would roll back the disconnection. False commits the
        // revocation and explicitly reports that no transfer was performed.
        if order.amount > permission.cap - used.spent {
            // Normal exhaustion of a cumulative allowance is not abuse.
            if order.amount <= permission.cap {
                return Err(Failure::OverCap);
            }
            if !e
                .storage()
                .instance()
                .get::<_, bool>(&Key::AutoDisconnect)
                .unwrap_or(false)
            {
                return Err(Failure::OverCap);
            }
            used.revoked = true;
            e.storage().persistent().set(&Key::Used(id.clone()), &used);
            account.save(&e);
            Revoked { permission: id }.publish(&e);
            return Ok(false);
        }
        let mut book = Book::load(&e, &account, &order.asset)?;
        if order.amount > book.left() {
            return Err(Failure::OverLimit);
        }

        used.nonce += 1;
        used.spent += order.amount;
        e.storage().persistent().set(&Key::Used(id.clone()), &used);
        book.spend(&e, order.amount);
        book.save(&e, &order.asset);
        account.save(&e);
        account.send(&e, &order.asset, &order.to, order.amount)?;
        Paid {
            asset: order.asset,
            to: order.to,
            amount: order.amount,
            permission: Some(id),
        }
        .publish(&e);
        Ok(true)
    }

    /// Ends every waiting payment of one asset.
    pub fn cancel(
        e: Env,
        asset: Address,
        epoch: u32,
        nonce: u64,
        valid_until: u64,
        signature: BytesN<3309>,
    ) -> Result<(), Failure> {
        let mut account = Account::active(&e, epoch)?;
        let mut book = Book::load(&e, &account, &asset)?;
        let digest = account.cancel_digest(&e, &asset, nonce, valid_until)?;
        account.approve(&e, CANCEL, &digest, nonce, valid_until, &signature)?;
        account.save(&e);
        book.clear();
        book.save(&e, &asset);
        Cancelled {
            asset,
            next: book.next,
        }
        .publish(&e);
        Ok(())
    }

    /// Ends one permission.
    pub fn revoke(
        e: Env,
        permission: BytesN<32>,
        epoch: u32,
        nonce: u64,
        valid_until: u64,
        signature: BytesN<3309>,
    ) -> Result<(), Failure> {
        let mut account = Account::active(&e, epoch)?;
        let digest = account.revoke_digest(&e, &permission, nonce, valid_until)?;
        account.approve(&e, REVOKE, &digest, nonce, valid_until, &signature)?;
        account.save(&e);
        let used = Used {
            revoked: true,
            ..Self::used(e.clone(), permission.clone())
        };
        e.storage()
            .persistent()
            .set(&Key::Used(permission.clone()), &used);
        Revoked { permission }.publish(&e);
        Ok(())
    }

    /// Freezes the account and ends the epoch, if `proof` shows that its maker knows the secret
    /// behind `owner` and made it for `key`. Returns when [`Self::finish`] becomes possible.
    pub fn recover(
        e: Env,
        proof: Bytes,
        key: BytesN<1952>,
        possession: BytesN<3309>,
    ) -> Result<u64, Failure> {
        let mut account = Account::load(&e);
        match account.recovery {
            Recovery::On => {}
            Recovery::Pending(_) => return Err(Failure::Frozen),
            Recovery::Off => return Err(Failure::Off),
        }
        if key == account.key {
            return Err(Failure::SameKey);
        }
        let hash = key_hash(&e, &key);
        let context = account.context(&e, &hash)?;
        verify(&e, &key, RECOVER, &context, &possession);
        let owner = bind::classic(&account.owner).ok_or(Failure::Setup)?;
        match CheckerClient::new(&e, &account.verifier).try_verify(
            &proof,
            &BytesN::from_array(&e, &owner),
            &context,
        ) {
            Ok(Ok(())) => {}
            Err(Ok(Refusal::ContextMismatch)) => return Err(Failure::OtherContext),
            _ => return Err(Failure::ProofRefused),
        }

        let (ready_time, ready_ledger) = after(&e, account.wait);
        account.recovery = Recovery::Pending(Pending {
            key,
            ready_time,
            ready_ledger,
        });
        account.next_epoch(&e, &hash);
        account.save(&e);
        Recovering {
            epoch: account.epoch,
            key_hash: hash,
            ready_time,
            ready_ledger,
        }
        .publish(&e);
        Ok(ready_time)
    }

    /// Hands the account to the replacement key once the wait is over. Anyone may ask.
    pub fn finish(e: Env) -> Result<(), Failure> {
        let mut account = Account::load(&e);
        let Recovery::Pending(pending) = account.recovery else {
            return Err(Failure::NotPending);
        };
        if !is_over(&e, pending.ready_time, pending.ready_ledger) {
            return Err(Failure::Early);
        }
        account.key = pending.key;
        account.recovery = Recovery::On;
        account.save(&e);
        Recovered {
            epoch: account.epoch,
        }
        .publish(&e);
        Ok(())
    }

    /// Refuses the pending recovery with the stop code. The daily key works again, and since
    /// someone else knows the secret, no proof is accepted any more.
    pub fn refuse(e: Env, code: BytesN<32>) -> Result<(), Failure> {
        let mut account = Account::load(&e);
        if !matches!(account.recovery, Recovery::Pending(_)) {
            return Err(Failure::NotPending);
        }
        if e.crypto().sha256(code.as_ref()).to_bytes() != account.stop {
            return Err(Failure::WrongCode);
        }
        account.recovery = Recovery::Off;
        account.next_epoch(&e, &code);
        account.save(&e);
        Refused {
            epoch: account.epoch,
        }
        .publish(&e);
        Ok(())
    }

    pub fn payroll(e: Env) -> Option<Payroll> {
        Payroll::get(&e)
    }

    /// A relay has no choice of destination, amount or asset. A retry is a no-op.
    pub fn settle(e: Env, invoice: u32) -> Result<bool, Failure> {
        let mut batch = Payroll::get(&e).ok_or(Failure::Unknown)?;
        let (to, amount) = batch.lines.get(invoice).ok_or(Failure::Unknown)?;
        let bit = 1u32 << invoice;
        let paid = batch.paid & bit == 0;
        if paid {
            if e.ledger().sequence() > batch.expires {
                return Err(Failure::Expired);
            }
            let mut account = Account::load(&e);
            let asset = account.assets.get(0).ok_or(Failure::Asset)?;
            batch.paid |= bit;
            batch.reserved -= amount;
            batch.save(&e);
            account.save(&e);
            TokenClient::new(&e, &asset).transfer_from(
                &e.current_contract_address(),
                &account.owner,
                &to,
                &amount,
            );
        }
        Settlement { invoice, paid }.publish(&e);
        Ok(paid)
    }

    pub fn state(e: Env) -> State {
        let account = Account::load(&e);
        State {
            at: account.at(&e),
            account,
        }
    }

    /// The most that can leave the account through this contract in this ledger, and its parts.
    pub fn exposure(e: Env, asset: Address) -> Result<Exposure, Failure> {
        let account = Account::load(&e);
        let book = Book::load(&e, &account, &asset)?;
        let (left, (ready, waiting, next_ready)) = (book.left(), book.waiting(&e, &asset)?);
        let token = TokenClient::new(&e, &asset);
        let balance = token.balance(&account.owner);
        let allowance = token.allowance(&account.owner, &e.current_contract_address());
        let left = Payroll::get(&e).map_or(left, |p| left.min(p.available(balance, allowance)));
        let open = account.moving().map_or(0, |()| left + ready);
        Ok(Exposure {
            at: account.at(&e),
            now: open.min(balance).min(allowance),
            left,
            ready,
            waiting,
            next_ready,
            daily: book.daily,
            balance,
            allowance,
            first: book.first,
            next: book.next,
        })
    }

    /// The payments of this epoch from number `from` on, released ones included.
    pub fn queue(e: Env, asset: Address, from: u32, count: u32) -> Result<Page, Failure> {
        let account = Account::load(&e);
        let Book { first, next, .. } = Book::load(&e, &account, &asset)?;
        let from = from.max(first);
        let mut payments = Vec::new(&e);
        for id in from..next.min(from.saturating_add(count.min(MAX_PAGE))) {
            payments.push_back(Payment::load(&e, &asset, id)?);
        }
        Ok(Page {
            at: account.at(&e),
            first,
            next,
            payments,
        })
    }

    pub fn used(e: Env, permission: BytesN<32>) -> Used {
        let fresh = Used {
            nonce: 0,
            spent: 0,
            revoked: false,
        };
        e.storage()
            .persistent()
            .get(&Key::Used(permission))
            .unwrap_or(fresh)
    }

    /// What the daily key signs for [`Self::pay`].
    pub fn order(e: Env, order: Order) -> Result<BytesN<32>, Failure> {
        Account::load(&e).order_digest(&e, &order)
    }

    /// What the key of a permission signs for [`Self::spend`].
    pub fn delegated(e: Env, permission: BytesN<32>, order: Order) -> Result<BytesN<32>, Failure> {
        Account::load(&e).delegated_digest(&e, &permission, &order)
    }

    /// The id of a permission, which the daily key signs to give it.
    pub fn permission(e: Env, permission: Permission) -> Result<BytesN<32>, Failure> {
        Account::load(&e).permission_digest(&e, &permission)
    }

    /// What a recovery proof is made for and the replacement key signs.
    pub fn context(e: Env, key: BytesN<1952>) -> Result<BytesN<32>, Failure> {
        Account::load(&e).context(&e, &key_hash(&e, &key))
    }
}

impl Account {
    fn load(e: &Env) -> Self {
        e.storage()
            .instance()
            .get(&Key::Account)
            .expect("the constructor stored it")
    }

    fn save(&mut self, e: &Env) {
        self.revision += 1;
        let instance = e.storage().instance();
        instance.set(&Key::Account, self);
        // Keep enough time for both waits. Short Testnet sessions already fit
        // in the network minimum. Extending to the maximum also rents the
        // shared Wasm for months, even for an account with a one-minute wait.
        let window = self.wait.div_ceil(2).saturating_add(1_000);
        let keep = window.saturating_mul(2).min(e.storage().max_ttl());
        instance.extend_ttl(window.min(keep), keep);
    }

    /// The account, if it is free to move and `epoch` is the current one.
    fn active(e: &Env, epoch: u32) -> Result<Self, Failure> {
        let account = Self::load(e);
        account.moving()?;
        if epoch != account.epoch {
            Err(Failure::Dead)
        } else {
            Ok(account)
        }
    }

    fn moving(&self) -> Result<(), Failure> {
        if matches!(self.recovery, Recovery::Pending(_)) {
            Err(Failure::Frozen)
        } else {
            Ok(())
        }
    }

    fn check(&self, e: &Env, order: &Order) -> Result<(), Failure> {
        if !(1..=MAX_AMOUNT).contains(&order.amount) {
            return Err(Failure::Amount);
        }
        if order.to == self.owner || order.to == e.current_contract_address() {
            return Err(Failure::Recipient);
        }
        Ok(())
    }

    /// Takes the daily key's next number for a request that it signed.
    fn approve(
        &mut self,
        e: &Env,
        tag: &[u8],
        digest: &BytesN<32>,
        nonce: u64,
        valid_until: u64,
        signature: &BytesN<3309>,
    ) -> Result<(), Failure> {
        in_turn(e, self.nonce, nonce, valid_until)?;
        verify(e, &self.key, tag, digest, signature);
        self.nonce += 1;
        Ok(())
    }

    fn send(&self, e: &Env, asset: &Address, to: &Address, amount: i128) -> Result<(), Failure> {
        if let Some(mut batch) = Payroll::get(e) {
            let token = TokenClient::new(e, asset);
            if amount
                > batch.available(
                    token.balance(&self.owner),
                    token.allowance(&self.owner, &e.current_contract_address()),
                )
            {
                return Err(Failure::OverLimit);
            }
            batch.remaining -= amount;
            batch.save(e);
        }
        TokenClient::new(e, asset).transfer_from(
            &e.current_contract_address(),
            &self.owner,
            to,
            &amount,
        );
        Ok(())
    }

    fn at(&self, e: &Env) -> At {
        At {
            ledger: e.ledger().sequence(),
            time: e.ledger().timestamp(),
            epoch: self.epoch,
            revision: self.revision,
        }
    }
}

fn in_turn(e: &Env, expected: u64, nonce: u64, valid_until: u64) -> Result<(), Failure> {
    if nonce != expected {
        return Err(Failure::Nonce);
    }
    let now = e.ledger().timestamp();
    if (now..=now + MAX_VALIDITY).contains(&valid_until) {
        Ok(())
    } else {
        Err(Failure::Expired)
    }
}

#[cfg(test)]
mod payroll_tests {
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, EnvTestConfig, Ledger},
        vec,
    };
    #[test]
    fn reserved_funds_are_never_discretionary() {
        let e = Env::default();
        let p = Payroll {
            lines: vec![&e],
            paid: 0,
            remaining: 89,
            reserved: 300,
            expires: 1000,
        };
        assert_eq!(p.available(1000, 350), 50);
        assert_eq!(p.available(299, 1000), 0);
        assert_eq!(p.available(1000, 1000), 89);
    }
    // Isolate the invoice state machine. The live drill uses the native SAC.
    #[contract]
    struct TestToken;
    #[contractimpl]
    impl TestToken {
        pub fn approve(e: Env, from: Address, _spender: Address, _amount: i128, _expiry: u32) {
            e.storage().instance().set(&from, &1000i128);
        }
        pub fn allowance(_e: Env, _from: Address, _spender: Address) -> i128 {
            1000
        }
        pub fn balance(e: Env, id: Address) -> i128 {
            e.storage().instance().get(&id).unwrap_or(1000)
        }
        pub fn transfer_from(e: Env, _spender: Address, from: Address, to: Address, v: i128) {
            let store = e.storage().instance();
            let n: i128 = store.get(&from).unwrap();
            let m: i128 = store.get(&to).unwrap_or(0);
            store.set(&from, &(n - v));
            store.set(&to, &(m + v));
        }
    }
    #[test]
    fn settlement_is_idempotent_across_recovery_and_expires() {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.mock_all_auths();
        let owner = Address::from_str(
            &e,
            "GBOCPFUUFHAZZHOOAEQKQGZCDVBPHZ47JGP7HRJVQ772OYKGAXG7RT22",
        );
        let dest = Address::from_str(
            &e,
            "GD4JENFTVQHUZT4TIAIYRYQAY2Z2ERH75EI4EIFMQPF7SAN2M6GNOXPE",
        );
        let asset = e.register(TestToken, ());
        let line = (dest.clone(), 150i128);
        let addr = e.register(
            AfterlightAccount,
            (
                owner.clone(),
                BytesN::from_array(&e, &[2; 1952]),
                BytesN::from_array(&e, &[0; 32]),
                vec![&e, (asset.clone(), 100i128)],
                1000u32,
                60u32,
                Address::generate(&e),
                false,
                vec![&e, line.clone(), line.clone(), line],
            ),
        );
        let c = AfterlightAccountClient::new(&e, &addr);
        assert!(c.settle(&0));
        e.as_contract(&addr, || {
            let mut a = Account::load(&e);
            a.epoch += 1;
            a.recovery = Recovery::Pending(Pending {
                key: a.key.clone(),
                ready_time: 999,
                ready_ledger: 99,
            });
            a.save(&e);
        });
        assert!(!c.settle(&0));
        assert!(c.settle(&1));
        assert_eq!(TokenClient::new(&e, &asset).balance(&dest), 300);
        assert_eq!(c.exposure(&asset).now, 0);
        assert_eq!(c.try_settle(&32), Err(Ok(Failure::Unknown)));
        e.ledger().with_mut(|l| l.sequence_number = 1001);
        assert_eq!(c.try_settle(&2), Err(Ok(Failure::Expired)));
    }
}

#[cfg(test)]
mod archival;
