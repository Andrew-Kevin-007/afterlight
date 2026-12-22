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
    ) -> Result<(), Failure> {
        let countable = 1..=MAX_ASSETS;
        if bind::classic(&owner).is_none()
            || !WAIT.contains(&wait)
            || !countable.contains(&limits.len())
        {
            return Err(Failure::Setup);
        }
        owner.require_auth();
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
        account.send(&e, &order.asset, &order.to, order.amount);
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
        account.send(&e, &asset, &to, amount);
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
        account.send(&e, &order.asset, &order.to, order.amount);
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

    fn send(&self, e: &Env, asset: &Address, to: &Address, amount: i128) {
        TokenClient::new(e, asset).transfer_from(
            &e.current_contract_address(),
            &self.owner,
            to,
            &amount,
        );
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
