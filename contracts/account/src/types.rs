//! The public interface: arguments, answers, events, errors, and what this contract calls.
use soroban_sdk::{
    Address, Bytes, BytesN, Env, Vec, contractclient, contracterror, contractevent, contracttype,
};

/// A payment, signed by the daily key or by the key of a permission.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Order {
    pub epoch: u32,
    pub asset: Address,
    pub to: Address,
    pub amount: i128,
    /// The next number of the key that signs.
    pub nonce: u64,
    pub valid_until: u64,
}

/// What the daily key lets another key do, on its own and until `expires`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Permission {
    pub epoch: u32,
    pub asset: Address,
    pub key: BytesN<1952>,
    /// The most it can ever spend.
    pub cap: i128,
    pub expires: u64,
    /// Tells two otherwise equal permissions apart.
    pub serial: u64,
}

/// How far a permission has been used.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Used {
    pub nonce: u64,
    pub spent: i128,
    pub revoked: bool,
}

/// A payment above the daily limit.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub id: u32,
    pub to: Address,
    pub amount: i128,
    pub ready_time: u64,
    pub ready_ledger: u32,
    pub released: bool,
    /// This amount and all before it in the queue.
    pub total: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Recovery {
    On,
    Pending(Pending),
    /// A recovery was refused, so the secret is known to someone else: proofs count no more.
    Off,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub key: BytesN<1952>,
    pub ready_time: u64,
    pub ready_ledger: u32,
}

/// The rules and the moment they are in.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Account {
    pub owner: Address,
    pub key: BytesN<1952>,
    pub stop: BytesN<32>,
    pub verifier: Address,
    pub wait: u32,
    pub assets: Vec<Address>,
    pub epoch: u32,
    pub label: BytesN<32>,
    pub nonce: u64,
    /// Goes up with every change, so two reads can be told to belong together.
    pub revision: u64,
    pub recovery: Recovery,
}

/// The ledger and the state that an answer was taken from.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct At {
    pub ledger: u32,
    pub time: u64,
    pub epoch: u32,
    pub revision: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct State {
    pub at: At,
    pub account: Account,
}

/// What can leave through this contract, for one asset.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Exposure {
    pub at: At,
    /// The most that can leave in this ledger.
    pub now: i128,
    /// What is left of the daily limit.
    pub left: i128,
    /// Waiting payments that anyone can release now.
    pub ready: i128,
    /// Waiting payments whose time has not come.
    pub waiting: i128,
    pub next_ready: Option<u64>,
    pub daily: i128,
    pub balance: i128,
    pub allowance: i128,
    pub first: u32,
    pub next: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Page {
    pub at: At,
    pub first: u32,
    pub next: u32,
    pub payments: Vec<Payment>,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Failure {
    /// A constructor argument is out of range.
    Setup = 1,
    /// A recovery is pending: nothing moves.
    Frozen = 2,
    /// There is no recovery to finish or refuse.
    NotPending = 3,
    /// The wait is not over.
    Early = 4,
    /// From an earlier epoch, or cancelled.
    Dead = 5,
    /// Not the next number of this key.
    Nonce = 6,
    /// Too late, or valid for longer than allowed.
    Expired = 7,
    /// Not positive, or too large.
    Amount = 8,
    /// The account itself or this contract.
    Recipient = 9,
    /// Not one of this account's assets, or not the permission's.
    Asset = 10,
    /// More than is left of the daily limit, which a permission cannot exceed.
    OverLimit = 11,
    /// More than the permission's own cap.
    OverCap = 12,
    /// The permission was revoked.
    Revoked = 13,
    /// No waiting payment has this number.
    Unknown = 14,
    /// Already paid.
    Released = 15,
    /// The replacement is the current daily key.
    SameKey = 16,
    /// The checker refused the proof.
    ProofRefused = 17,
    /// The proof was made for another account, epoch or replacement key.
    OtherContext = 18,
    /// Recovery by proof was switched off.
    Off = 19,
    /// Not the stop code.
    WrongCode = 20,
}

/// Paid at once. `permission` is empty when the daily key paid.
#[contractevent]
pub struct Paid {
    #[topic]
    pub asset: Address,
    #[topic]
    pub to: Address,
    pub amount: i128,
    pub permission: Option<BytesN<32>>,
}

#[contractevent]
pub struct Waiting {
    #[topic]
    pub asset: Address,
    #[topic]
    pub to: Address,
    pub id: u32,
    pub amount: i128,
    pub ready_time: u64,
    pub ready_ledger: u32,
}

#[contractevent]
pub struct Released {
    #[topic]
    pub asset: Address,
    #[topic]
    pub to: Address,
    pub id: u32,
    pub amount: i128,
}

/// Every payment of `asset` below `next` is dead.
#[contractevent]
pub struct Cancelled {
    #[topic]
    pub asset: Address,
    pub next: u32,
}

#[contractevent]
pub struct Revoked {
    #[topic]
    pub permission: BytesN<32>,
}

/// A proof was accepted. Everything from earlier epochs is dead.
#[contractevent]
pub struct Recovering {
    pub epoch: u32,
    pub key_hash: BytesN<32>,
    pub ready_time: u64,
    pub ready_ledger: u32,
}

#[contractevent]
pub struct Recovered {
    pub epoch: u32,
}

#[contractevent]
pub struct Refused {
    pub epoch: u32,
}

/// The one refusal of the checker that is told apart from the others.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Refusal {
    ContextMismatch = 3,
}

/// `contracts/stark-verifier`.
#[contractclient(name = "CheckerClient")]
pub trait Checker {
    fn verify(
        e: Env,
        envelope: Bytes,
        public_key: BytesN<32>,
        context: BytesN<32>,
    ) -> Result<(), Refusal>;
}
