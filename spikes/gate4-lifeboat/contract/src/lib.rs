//! Gate 4 spike: an immutable lifeboat for one classic account.
//!
//! The owner arms it while Ed25519 is safe (SAC `approve` allowances to this contract and an
//! ML-DSA-65 key). One ML-DSA-signed `pull` opens it, `sweep` moves the owner's balances in with
//! SAC `transfer_from`, and only the ML-DSA key can `claim` them out. There is no admin and no
//! upgrade path.
#![no_std]
#![deny(unsafe_code)]
use soroban_sdk::{
    Address, Bytes, BytesN, Env, contract, contracterror, contractimpl, contracttype, token,
    xdr::ToXdr,
};

const PULL_DOMAIN: &[u8] = b"AFTERLIGHT/PULL/v1";
const CLAIM_DOMAIN: &[u8] = b"AFTERLIGHT/CLAIM/v1";
/// FIPS 204 context string, passed to the verifier and never prepended to the message.
const CONTEXT: &[u8] = b"AFTERLIGHT/LIFEBOAT/v1";

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Failure {
    BadKey = 1,
    AlreadyPulled = 2,
    NotPulled = 3,
    BadNonce = 4,
    NothingToClaim = 5,
    BadAmount = 6,
    Overflow = 7,
    NotSwept = 8,
    Missing = 9,
}

#[contracttype]
enum Key {
    Owner,
    PublicKey,
    Pulled,
    Nonce,
    Credit(Address),
}

#[contract]
pub struct Lifeboat;

fn keep(e: &Env) {
    let ttl = e.storage().max_ttl();
    e.storage().instance().extend_ttl(ttl, ttl);
}

fn owner(e: &Env) -> Result<Address, Failure> {
    e.storage().instance().get(&Key::Owner).ok_or(Failure::Missing)
}

/// Domain, network, this contract, the owner, then the action fields. Addresses enter as their
/// ScVal XDR so an account and a contract with equal payload bytes cannot collide.
fn digest(e: &Env, domain: &[u8], fields: &[Bytes]) -> Result<BytesN<32>, Failure> {
    let mut pre = Bytes::from_slice(e, domain);
    pre.append(&e.ledger().network_id().into());
    pre.append(&e.current_contract_address().to_xdr(e));
    pre.append(&owner(e)?.to_xdr(e));
    for field in fields {
        pre.append(field);
    }
    Ok(e.crypto().sha256(&pre).to_bytes())
}

fn verify(e: &Env, message: &BytesN<32>, signature: &BytesN<3309>) -> Result<(), Failure> {
    let key: BytesN<1952> = e.storage().instance().get(&Key::PublicKey).ok_or(Failure::Missing)?;
    e.crypto().ml_dsa_65_verify(&key, &message.clone().into(), signature, &Bytes::from_slice(e, CONTEXT));
    Ok(())
}

#[contractimpl]
impl Lifeboat {
    pub fn __constructor(e: Env, owner: Address, mldsa_pk: Bytes) -> Result<(), Failure> {
        let key: BytesN<1952> = mldsa_pk.try_into().map_err(|_| Failure::BadKey)?;
        let store = e.storage().instance();
        store.set(&Key::Owner, &owner);
        store.set(&Key::PublicKey, &key);
        store.set(&Key::Nonce, &0u64);
        keep(&e);
        Ok(())
    }

    /// Opens the lifeboat. The ML-DSA signature is the only authority, so anyone may submit it.
    pub fn pull(e: Env, signature: BytesN<3309>) -> Result<(), Failure> {
        keep(&e);
        if e.storage().instance().has(&Key::Pulled) {
            return Err(Failure::AlreadyPulled);
        }
        verify(&e, &digest(&e, PULL_DOMAIN, &[])?, &signature)?;
        e.storage().instance().set(&Key::Pulled, &true);
        Ok(())
    }

    /// Moves `amount` of `sac` from the owner into this contract and credits what actually
    /// arrived. Callable by anyone after the pull and repeatable; funds can only land here.
    pub fn sweep(e: Env, sac: Address, amount: i128) -> Result<i128, Failure> {
        keep(&e);
        if !e.storage().instance().has(&Key::Pulled) {
            return Err(Failure::NotPulled);
        }
        if amount <= 0 {
            return Err(Failure::BadAmount);
        }
        let me = e.current_contract_address();
        let token = token::Client::new(&e, &sac);
        let before = token.balance(&me);
        token.transfer_from(&me, &owner(&e)?, &me, &amount);
        let delta = token.balance(&me).checked_sub(before).ok_or(Failure::Overflow)?;
        if delta <= 0 {
            return Err(Failure::NotSwept);
        }
        let key = Key::Credit(sac);
        let credit: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        let total = credit.checked_add(delta).ok_or(Failure::Overflow)?;
        e.storage().persistent().set(&key, &total);
        let ttl = e.storage().max_ttl();
        e.storage().persistent().extend_ttl(&key, ttl, ttl);
        Ok(delta)
    }

    /// Pays the whole credit for `sac` to `dest`. Bound to `dest` and the next nonce.
    pub fn claim(e: Env, sac: Address, dest: Address, nonce: u64, signature: BytesN<3309>) -> Result<i128, Failure> {
        keep(&e);
        let next: u64 = e.storage().instance().get(&Key::Nonce).unwrap_or(0);
        if nonce != next {
            return Err(Failure::BadNonce);
        }
        let key = Key::Credit(sac.clone());
        let credit: i128 = e.storage().persistent().get(&key).unwrap_or(0);
        if credit <= 0 {
            return Err(Failure::NothingToClaim);
        }
        let message = digest(
            &e,
            CLAIM_DOMAIN,
            &[sac.clone().to_xdr(&e), dest.clone().to_xdr(&e), Bytes::from_array(&e, &nonce.to_be_bytes())],
        )?;
        verify(&e, &message, &signature)?;
        e.storage().instance().set(&Key::Nonce, &next.checked_add(1).ok_or(Failure::Overflow)?);
        e.storage().persistent().set(&key, &0i128);
        token::Client::new(&e, &sac).transfer(&e.current_contract_address(), &dest, &credit);
        Ok(credit)
    }

    pub fn credit(e: Env, sac: Address) -> i128 {
        e.storage().persistent().get(&Key::Credit(sac)).unwrap_or(0)
    }

    pub fn next_nonce(e: Env) -> u64 {
        e.storage().instance().get(&Key::Nonce).unwrap_or(0)
    }

    pub fn pulled(e: Env) -> bool {
        e.storage().instance().has(&Key::Pulled)
    }
}

#[cfg(test)]
mod test;
