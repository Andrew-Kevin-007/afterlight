//! The layouts of `contracts/account`. The SHA-256 of each is what an ML-DSA key signs, with the
//! layout's own tag as the context string; [`recover_preimage`] is also what a proof is bound to.

use crate::{Party, concat};

/// A payment by the daily key.
pub const PAY: &[u8] = b"AFTERLIGHT/PAY/v1";
/// The daily key gives another key a permission.
pub const PERMIT: &[u8] = b"AFTERLIGHT/PERMIT/v1";
/// A payment by the key of a permission.
pub const SPEND: &[u8] = b"AFTERLIGHT/SPEND/v1";
/// The daily key ends the waiting payments of one asset.
pub const CANCEL: &[u8] = b"AFTERLIGHT/CANCEL/v1";
/// The daily key ends one permission.
pub const REVOKE: &[u8] = b"AFTERLIGHT/REVOKE/v1";
/// A replacement key takes over the account.
pub const RECOVER: &[u8] = b"AFTERLIGHT/RECOVER/v1";
const EPOCH: &[u8] = b"AFTERLIGHT/EPOCH/v1";

/// What every request is bound to. `owner` is the Ed25519 key of the guarded account.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Scope {
    pub network_id: [u8; 32],
    pub contract: [u8; 32],
    pub owner: [u8; 32],
    pub label: [u8; 32],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct OrderInputs {
    pub epoch: u32,
    pub asset: [u8; 32],
    pub to: Party,
    pub to_id: [u8; 32],
    pub amount: i128,
    pub nonce: u64,
    pub valid_until: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PermissionInputs {
    pub epoch: u32,
    pub asset: [u8; 32],
    pub key_hash: [u8; 32],
    pub cap: i128,
    pub expires: u64,
    pub serial: u64,
}

/// `subject` is the asset to cancel or the permission to revoke.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EndInputs {
    pub epoch: u32,
    pub subject: [u8; 32],
    pub nonce: u64,
    pub valid_until: u64,
}

impl Scope {
    fn bytes(&self) -> [u8; 128] {
        concat(&[&self.network_id, &self.contract, &self.owner, &self.label])
    }
}

impl OrderInputs {
    fn bytes(&self) -> [u8; 101] {
        concat(&[
            &self.epoch.to_be_bytes(),
            &self.asset,
            &[self.to as u8],
            &self.to_id,
            &self.amount.to_be_bytes(),
            &self.nonce.to_be_bytes(),
            &self.valid_until.to_be_bytes(),
        ])
    }
}

impl EndInputs {
    fn bytes(&self) -> [u8; 52] {
        concat(&[
            &self.epoch.to_be_bytes(),
            &self.subject,
            &self.nonce.to_be_bytes(),
            &self.valid_until.to_be_bytes(),
        ])
    }
}

pub fn order_preimage(scope: &Scope, order: &OrderInputs) -> [u8; 246] {
    concat(&[PAY, &scope.bytes(), &order.bytes()])
}

pub fn delegated_preimage(scope: &Scope, permission: &[u8; 32], order: &OrderInputs) -> [u8; 280] {
    concat(&[SPEND, &scope.bytes(), permission, &order.bytes()])
}

/// Its SHA-256 is the id of the permission.
pub fn permission_preimage(scope: &Scope, permission: &PermissionInputs) -> [u8; 248] {
    concat(&[
        PERMIT,
        &scope.bytes(),
        &permission.epoch.to_be_bytes(),
        &permission.asset,
        &permission.key_hash,
        &permission.cap.to_be_bytes(),
        &permission.expires.to_be_bytes(),
        &permission.serial.to_be_bytes(),
    ])
}

pub fn cancel_preimage(scope: &Scope, end: &EndInputs) -> [u8; 200] {
    concat(&[CANCEL, &scope.bytes(), &end.bytes()])
}

pub fn revoke_preimage(scope: &Scope, end: &EndInputs) -> [u8; 200] {
    concat(&[REVOKE, &scope.bytes(), &end.bytes()])
}

pub fn recover_preimage(scope: &Scope, key_hash: &[u8; 32]) -> [u8; 181] {
    concat(&[RECOVER, &scope.bytes(), key_hash])
}

/// Its SHA-256 is the label of the next epoch. `cause` is the hash of the replacement key, or
/// the stop code: nobody can sign for an epoch before it begins.
pub fn next_label_preimage(label: &[u8; 32], cause: &[u8; 32]) -> [u8; 83] {
    concat(&[EPOCH, label, cause])
}
