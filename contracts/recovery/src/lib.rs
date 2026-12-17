//! Single-use testnet registry for a single classic account. Native verifiers
//! must independently validate the checkpoint and PoKoS before signing.
#![no_std]
#![forbid(unsafe_code)]
use lb_crypto::{
    ContextInputs, VERDICT_CONTEXT, VerdictInputs, freeze_trigger_preimage, pokos_context_preimage,
    statement_preimage, verdict_preimage,
};
use soroban_sdk::{
    Bytes, BytesN, Env, Vec, address_payload::AddressPayload, contract, contracterror, contractimpl,
};
type Id = BytesN<32>;
type Member = BytesN<1952>;

#[contracterror]
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub enum Failure {
    Committee = 1,
    Expired = 2,
    NotTriggered = 3,
    Consumed = 4,
    Malformed = 5,
    Missing = 6,
}

#[contract]
pub struct Recovery;
fn registry(e: &Env) -> Result<[u8; 32], Failure> {
    match e.current_contract_address().to_payload() {
        Some(AddressPayload::ContractIdHash(k)) => Ok(k.to_array()),
        _ => Err(Failure::Missing),
    }
}
fn hash(e: &Env, bytes: &[u8]) -> Id {
    e.crypto().sha256(&Bytes::from_slice(e, bytes)).to_bytes()
}

#[contractimpl]
impl Recovery {
    pub fn __constructor(
        e: Env,
        account: Id,
        canary: Id,
        members: Vec<Member>,
    ) -> Result<(), Failure> {
        if members.len() != 3
            || members.get(0) == members.get(1)
            || members.get(0) == members.get(2)
            || members.get(1) == members.get(2)
            || account == canary
        {
            return Err(Failure::Committee);
        }
        let store = e.storage().instance();
        store.set(&0u32, &account);
        store.set(&1u32, &canary);
        store.set(&2u32, &members);
        let ttl = e.storage().max_ttl();
        store.extend_ttl(ttl, ttl);
        Ok(())
    }
    pub fn trigger(e: Env, signature: BytesN<64>) -> Result<(), Failure> {
        let store = e.storage().instance();
        if store.has(&3u32) {
            return Err(Failure::Consumed);
        }
        let canary: Id = store.get(&1u32).ok_or(Failure::Missing)?;
        let payload = hash(
            &e,
            &freeze_trigger_preimage(&e.ledger().network_id().to_array(), &registry(&e)?),
        );
        e.crypto()
            .ed25519_verify(&canary, &payload.into(), &signature);
        store.set(&3u32, &signature);
        Ok(())
    }

    /// Atomic submission avoids a public pending slot which could be squatted.
    /// Epoch, nonce and claim ID are 1 for this one-use deployment.
    pub fn attest(
        e: Env,
        proof: Bytes,
        checkpoint: Id,
        successor: Id,
        expiry: u32,
        indices: Vec<u32>,
        signatures: Vec<BytesN<3309>>,
    ) -> Result<Id, Failure> {
        let store = e.storage().instance();
        if !store.has(&3u32) {
            return Err(Failure::NotTriggered);
        }
        if store.has(&4u32) {
            return Err(Failure::Consumed);
        }
        if expiry < e.ledger().sequence() {
            return Err(Failure::Expired);
        }
        if indices.len() != 2 || signatures.len() != 2 || indices.get(0) == indices.get(1) {
            return Err(Failure::Committee);
        }
        if !(145..=90000).contains(&proof.len()) {
            return Err(Failure::Malformed);
        }
        let account: Id = store.get(&0u32).ok_or(Failure::Missing)?;
        let network_id = e.ledger().network_id().to_array();
        let contract = registry(&e)?;
        let ctx = hash(
            &e,
            &pokos_context_preimage(&ContextInputs {
                network_id,
                succession: contract,
                account: account.to_array(),
                signer: account.to_array(),
                config_hash: checkpoint.to_array(),
                successor_hash: successor.to_array(),
                recovery_epoch: 1,
                migration_nonce: 1,
            }),
        );
        if proof.slice(72..104) != Bytes::from(account.clone())
            || proof.slice(104..136) != Bytes::from(ctx.clone())
        {
            return Err(Failure::Malformed);
        }
        let mut commit = [0; 64];
        proof.slice(8..72).copy_into_slice(&mut commit);
        let statement = hash(
            &e,
            &statement_preimage(&commit, &account.to_array(), &ctx.to_array()),
        );
        let digest = e.crypto().sha256(&proof).to_bytes();
        let msg: Bytes = hash(
            &e,
            &verdict_preimage(&VerdictInputs {
                network_id,
                contract,
                claim_id: 1,
                statement_hash: statement.to_array(),
                proof_hash: digest.to_array(),
                valid: true,
                expiry_ledger: expiry,
            }),
        )
        .into();
        let members: Vec<Member> = store.get(&2u32).ok_or(Failure::Missing)?;
        let domain = Bytes::from_slice(&e, VERDICT_CONTEXT);
        for (index, sig) in indices.iter().zip(signatures.iter()) {
            let key = members.get(index).ok_or(Failure::Committee)?;
            e.crypto().ml_dsa_65_verify(&key, &msg, &sig, &domain);
        }
        store.set(&4u32, &(successor, checkpoint, digest.clone(), statement));
        Ok(digest)
    }
    pub fn receipt(e: Env) -> Option<(Id, Id, Id, Id)> {
        e.storage().instance().get(&4u32)
    }
}
