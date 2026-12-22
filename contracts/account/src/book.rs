//! The money rules of one asset: a rolling daily limit and a queue of payments above it.
use soroban_sdk::{Address, Env, Vec, contracttype};

use crate::Key;
use crate::types::{Account, Failure, Order, Payment};

const HOUR: u64 = 3600;
/// A spend is remembered by the hour and dropped once that hour began more than this many hours
/// ago, so a spend of the last 24 hours always counts.
const REMEMBERED: u64 = 24;
/// An outage must not use up the owner's time to react. So a wait also takes ledgers, one for
/// every ten seconds, which is half as many as the network usually closes.
const SECONDS_PER_LEDGER: u32 = 10;

#[contracttype]
pub struct Book {
    pub daily: i128,
    /// Hour of the unix clock and the sum spent in it, oldest first.
    spent: Vec<(u64, i128)>,
    epoch: u32,
    /// The queue is `first..next`. Numbers are never used twice.
    pub first: u32,
    pub next: u32,
    /// All that was ever queued in it, and all that was released from it.
    queued: i128,
    released: i128,
}

impl Book {
    pub fn new(e: &Env, daily: i128) -> Self {
        Self {
            daily,
            spent: Vec::new(e),
            epoch: 0,
            first: 0,
            next: 0,
            queued: 0,
            released: 0,
        }
    }

    /// The book as it stands now, without spends that are a day old and payments that are dead.
    pub fn load(e: &Env, account: &Account, asset: &Address) -> Result<Self, Failure> {
        let key = Key::Book(asset.clone());
        let mut book: Self = e.storage().instance().get(&key).ok_or(Failure::Asset)?;
        let now = hour(e);
        while book
            .spent
            .first()
            .is_some_and(|(hour, _)| hour + REMEMBERED < now)
        {
            book.spent.pop_front();
        }
        if book.epoch != account.epoch {
            book.epoch = account.epoch;
            book.clear();
        }
        Ok(book)
    }

    pub fn save(&self, e: &Env, asset: &Address) {
        e.storage().instance().set(&Key::Book(asset.clone()), self);
    }

    /// Ends every payment in the queue.
    pub fn clear(&mut self) {
        self.first = self.next;
        self.queued = 0;
        self.released = 0;
    }

    /// What is left of the daily limit.
    pub fn left(&self) -> i128 {
        self.spent
            .iter()
            .fold(self.daily, |left, (_, amount)| left - amount)
    }

    /// Takes `amount` out of the daily limit. The caller has checked that it fits.
    pub fn spend(&mut self, e: &Env, amount: i128) {
        let now = hour(e);
        let sum = match self.spent.last() {
            Some((hour, sum)) if hour == now => {
                self.spent.pop_back();
                sum
            }
            _ => 0,
        };
        self.spent.push_back((now, sum + amount));
    }

    pub fn queue(&mut self, e: &Env, order: &Order, wait: u32) -> Payment {
        let (ready_time, ready_ledger) = after(e, wait);
        self.queued += order.amount;
        let payment = Payment {
            id: self.next,
            to: order.to.clone(),
            amount: order.amount,
            ready_time,
            ready_ledger,
            released: false,
            total: self.queued,
        };
        self.next += 1;
        payment.save(e, &order.asset);
        payment
    }

    pub fn release(&mut self, e: &Env, asset: &Address, id: u32) -> Result<Payment, Failure> {
        if id >= self.next {
            return Err(Failure::Unknown);
        }
        if id < self.first {
            return Err(Failure::Dead);
        }
        let mut payment = Payment::load(e, asset, id)?;
        if payment.released {
            return Err(Failure::Released);
        }
        if !is_over(e, payment.ready_time, payment.ready_ledger) {
            return Err(Failure::Early);
        }
        self.released += payment.amount;
        payment.released = true;
        payment.save(e, asset);
        Ok(payment)
    }

    /// The sum anyone can release now, the sum that has to wait, and when the next is ready.
    ///
    /// Payments get ready in the order of their numbers and only a ready one is ever released.
    /// So the running total of the last ready one, less all that was released, is the answer,
    /// and a binary search finds it however long the queue is.
    pub fn waiting(&self, e: &Env, asset: &Address) -> Result<(i128, i128, Option<u64>), Failure> {
        let (mut low, mut high) = (self.first, self.next);
        let (mut total, mut next_ready) = (0, None);
        while low < high {
            let middle = low + (high - low) / 2;
            let payment = Payment::load(e, asset, middle)?;
            if is_over(e, payment.ready_time, payment.ready_ledger) {
                low = middle + 1;
                total = payment.total;
            } else {
                high = middle;
                next_ready = Some(payment.ready_time);
            }
        }
        Ok((total - self.released, self.queued - total, next_ready))
    }
}

impl Payment {
    pub fn load(e: &Env, asset: &Address, id: u32) -> Result<Self, Failure> {
        e.storage()
            .persistent()
            .get(&Key::Payment(asset.clone(), id))
            .ok_or(Failure::Unknown)
    }

    fn save(&self, e: &Env, asset: &Address) {
        e.storage()
            .persistent()
            .set(&Key::Payment(asset.clone(), self.id), self);
    }
}

fn hour(e: &Env) -> u64 {
    e.ledger().timestamp() / HOUR
}

/// The time and the ledger at which a wait that starts now is over.
pub fn after(e: &Env, wait: u32) -> (u64, u32) {
    let ledgers = wait / SECONDS_PER_LEDGER;
    (
        e.ledger().timestamp() + u64::from(wait),
        e.ledger().sequence() + ledgers,
    )
}

pub fn is_over(e: &Env, ready_time: u64, ready_ledger: u32) -> bool {
    e.ledger().timestamp() >= ready_time && e.ledger().sequence() >= ready_ledger
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Recovery;
    use soroban_sdk::testutils::{Address as _, EnvTestConfig, Ledger};
    use soroban_sdk::{BytesN, contract, vec};

    #[contract]
    struct Storage;

    fn setup() -> (Env, Address, Address, Account) {
        let e = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        e.ledger().with_mut(|l| {
            l.sequence_number = 100;
            l.timestamp = HOUR - 1;
        });
        let asset = Address::generate(&e);
        let account = Account {
            owner: Address::generate(&e),
            key: BytesN::from_array(&e, &[0; 1952]),
            stop: BytesN::from_array(&e, &[0; 32]),
            verifier: Address::generate(&e),
            wait: 60,
            assets: vec![&e, asset.clone()],
            epoch: 0,
            label: BytesN::from_array(&e, &[0; 32]),
            nonce: 0,
            revision: 0,
            recovery: Recovery::On,
        };
        let contract = e.register(Storage, ());
        (e, contract, asset, account)
    }

    fn exercise(test: impl FnOnce(&Env, &Address, &mut Account, &mut Book)) {
        let (e, contract, asset, mut account) = setup();
        e.as_contract(&contract, || {
            test(&e, &asset, &mut account, &mut Book::new(&e, 100))
        });
    }

    fn order(e: &Env, asset: &Address, amount: i128) -> Order {
        Order {
            asset: asset.clone(),
            amount,
            epoch: 0,
            to: Address::generate(e),
            nonce: 0,
            valid_until: 5_000,
        }
    }

    #[test]
    fn release_requires_both_clocks_and_pays_once_even_out_of_order() {
        exercise(|e, asset, _, book| {
            book.queue(e, &order(e, asset, 300), 60);
            book.queue(e, &order(e, asset, 700), 60);
            e.ledger().with_mut(|l| l.timestamp += 60);
            assert_eq!(book.release(e, asset, 0), Err(Failure::Early));
            assert_eq!(book.waiting(e, asset).unwrap().0, 0);
            e.ledger().with_mut(|l| l.sequence_number += 6);
            assert_eq!(book.waiting(e, asset).unwrap(), (1000, 0, None));
            assert_eq!(book.release(e, asset, 1).unwrap().amount, 700);
            assert_eq!(book.release(e, asset, 1), Err(Failure::Released));
            assert_eq!(book.waiting(e, asset).unwrap(), (300, 0, None));
            book.release(e, asset, 0).unwrap();
            assert_eq!(book.waiting(e, asset).unwrap(), (0, 0, None));
        });
    }

    #[test]
    fn recovery_discards_a_mature_queue_but_preserves_the_instant_limit() {
        exercise(|e, asset, account, book| {
            book.spend(e, 10);
            book.queue(e, &order(e, asset, 300), 60);
            book.save(e, asset);
            e.ledger().with_mut(|l| {
                l.sequence_number += 100;
                l.timestamp += 60;
            });
            account.epoch += 1;
            let mut after = Book::load(e, account, asset).unwrap();
            assert_eq!(after.left(), 90);
            assert_eq!(after.waiting(e, asset).unwrap(), (0, 0, None));
            assert_eq!(after.release(e, asset, 0), Err(Failure::Dead));
            assert_eq!(after.queue(e, &order(e, asset, 400), 60).id, 1);
        });
    }

    #[test]
    fn changing_epoch_discards_small_and_large_queues_without_rewriting_payments() {
        for count in [3, 200] {
            let (e, contract, asset, mut account) = setup();
            let request = order(&e, &asset, 300);
            e.as_contract(&contract, || Book::new(&e, 100).save(&e, &asset));
            // Each request has its own transaction footprint, as it would on Stellar.
            for id in 0..count {
                e.as_contract(&contract, || {
                    let mut book = Book::load(&e, &account, &asset).unwrap();
                    assert_eq!(book.queue(&e, &request, 60).id, id);
                    book.save(&e, &asset);
                });
            }
            e.as_contract(&contract, || {
                let book = Book::load(&e, &account, &asset).unwrap();
                assert_eq!(book.waiting(&e, &asset).unwrap().1, i128::from(count) * 300);
            });
            account.epoch += 1;
            e.as_contract(&contract, || {
                let mut current = Book::load(&e, &account, &asset).unwrap();
                assert_eq!(current.first, count);
                assert_eq!(current.next, count);
                assert_eq!(current.waiting(&e, &asset).unwrap(), (0, 0, None));
                for id in 0..count {
                    assert_eq!(current.release(&e, &asset, id), Err(Failure::Dead));
                }
            });
            e.as_contract(&contract, || {
                assert!(!Payment::load(&e, &asset, count - 1).unwrap().released);
            });
        }
    }

    #[test]
    fn crossing_an_hour_cannot_double_the_rolling_allowance() {
        exercise(|e, asset, account, book| {
            book.spend(e, 100);
            book.save(e, asset);
            e.ledger().with_mut(|l| l.timestamp += 24 * HOUR - 1);
            assert_eq!(Book::load(e, account, asset).unwrap().left(), 0);
            e.ledger().with_mut(|l| l.timestamp += 2);
            assert_eq!(Book::load(e, account, asset).unwrap().left(), 100);
        });
    }
}
