//! Domain strings and byte layouts shared by the Afterlight contracts and clients.
//!
//! Every value that is signed or hashed on one side and checked on the other is built here,
//! once. Layouts are fixed-size, big-endian and free of length-prefixed fields, so two
//! different inputs can never encode to the same bytes. Callers hash with their own SHA-256:
//! the host function inside a contract, a library outside it.
#![no_std]

pub mod account;

/// ML-DSA context string for account authorization signatures.
pub const AUTH_CONTEXT: &[u8] = b"LIFEBOAT/AUTH/v1";
/// ML-DSA context string for committee verdict signatures.
pub const VERDICT_CONTEXT: &[u8] = b"LIFEBOAT/COMMITTEE/v1";

const FREEZE_TRIGGER: &[u8] = b"LIFEBOAT/FREEZE-TRIGGER/v1";
const CANARY_CLAIM: &[u8] = b"LIFEBOAT/CANARY/CLAIM/v1";
const POKOS_CONTEXT: &[u8] = b"LIFEBOAT/POKOS-CTX/v1";
const STATEMENT: &[u8] = b"LIFEBOAT/STATEMENT/v1";
const VERDICT: &[u8] = b"LIFEBOAT/VERDICT/v1";

/// What a canary bounty is paid to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Party {
    Account = 0,
    Contract = 1,
}

/// The fields a seed-knowledge proof is bound to (design 6.6).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ContextInputs {
    pub network_id: [u8; 32],
    pub succession: [u8; 32],
    pub account: [u8; 32],
    pub signer: [u8; 32],
    pub config_hash: [u8; 32],
    pub successor_hash: [u8; 32],
    pub recovery_epoch: u32,
    pub migration_nonce: u64,
}

/// The fields a committee member signs (design 6.6).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct VerdictInputs {
    pub network_id: [u8; 32],
    pub contract: [u8; 32],
    pub claim_id: u64,
    pub statement_hash: [u8; 32],
    pub proof_hash: [u8; 32],
    pub valid: bool,
    pub expiry_ledger: u32,
}

/// Concatenates `parts` into an array they fill exactly. A wrong `N` panics, so every
/// layout's length is checked by the tests that build it.
fn concat<const N: usize>(parts: &[&[u8]]) -> [u8; N] {
    let mut out = [0; N];
    let mut offset = 0;
    for part in parts {
        out[offset..offset + part.len()].copy_from_slice(part);
        offset += part.len();
    }
    assert!(offset == N, "layout does not fill its array");
    out
}

/// The canary signature over the SHA-256 of this is what releases a freeze lifeboat.
pub fn freeze_trigger_preimage(network_id: &[u8; 32], registry: &[u8; 32]) -> [u8; 90] {
    concat(&[FREEZE_TRIGGER, network_id, registry])
}

/// The message the canary key signs to claim the bounty.
pub fn canary_claim_preimage(
    network_id: &[u8; 32],
    registry: &[u8; 32],
    claimant: Party,
    claimant_id: &[u8; 32],
) -> [u8; 121] {
    concat(&[
        CANARY_CLAIM,
        network_id,
        registry,
        &[claimant as u8],
        claimant_id,
    ])
}

/// Its SHA-256 is the context of a PoKoS proof.
pub fn pokos_context_preimage(inputs: &ContextInputs) -> [u8; 225] {
    concat(&[
        POKOS_CONTEXT,
        &inputs.network_id,
        &inputs.succession,
        &inputs.account,
        &inputs.signer,
        &inputs.config_hash,
        &inputs.successor_hash,
        &inputs.recovery_epoch.to_be_bytes(),
        &inputs.migration_nonce.to_be_bytes(),
    ])
}

/// Its SHA-256 identifies what a proof claims: the commitment, the key and the context.
pub fn statement_preimage(
    commit: &[u8; 64],
    public_key: &[u8; 32],
    context: &[u8; 32],
) -> [u8; 149] {
    concat(&[STATEMENT, commit, public_key, context])
}

/// Its SHA-256 is what a committee member signs.
pub fn verdict_preimage(inputs: &VerdictInputs) -> [u8; 160] {
    concat(&[
        VERDICT,
        &inputs.network_id,
        &inputs.contract,
        &inputs.claim_id.to_be_bytes(),
        &inputs.statement_hash,
        &inputs.proof_hash,
        &[u8::from(inputs.valid)],
        &inputs.expiry_ledger.to_be_bytes(),
    ])
}
