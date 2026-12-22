//! Turns a request into the digest that is signed. The bytes are laid out in `lb_crypto::account`.
use lb_crypto::Party;
use lb_crypto::account::{
    EndInputs, OrderInputs, PermissionInputs, Scope, cancel_preimage, delegated_preimage,
    next_label_preimage, order_preimage, permission_preimage, recover_preimage, revoke_preimage,
};
use soroban_sdk::address_payload::AddressPayload;
use soroban_sdk::{Address, Bytes, BytesN, Env};

use crate::types::{Account, Failure, Order, Permission};

fn sha256(e: &Env, bytes: &[u8]) -> BytesN<32> {
    e.crypto().sha256(&Bytes::from_slice(e, bytes)).to_bytes()
}

fn party(address: &Address) -> Option<(Party, [u8; 32])> {
    match address.to_payload()? {
        AddressPayload::AccountIdPublicKeyEd25519(key) => Some((Party::Account, key.to_array())),
        AddressPayload::ContractIdHash(hash) => Some((Party::Contract, hash.to_array())),
    }
}

/// The Ed25519 key of a classic account.
pub fn classic(address: &Address) -> Option<[u8; 32]> {
    party(address).and_then(|(party, key)| (party == Party::Account).then_some(key))
}

/// The id of a contract, which every asset is.
pub fn contract(address: &Address) -> Option<[u8; 32]> {
    party(address).and_then(|(party, id)| (party == Party::Contract).then_some(id))
}

impl Account {
    fn scope(&self, e: &Env) -> Result<Scope, Failure> {
        Ok(Scope {
            network_id: e.ledger().network_id().to_array(),
            contract: contract(&e.current_contract_address()).ok_or(Failure::Setup)?,
            owner: classic(&self.owner).ok_or(Failure::Setup)?,
            label: self.label.to_array(),
        })
    }

    pub fn order_digest(&self, e: &Env, order: &Order) -> Result<BytesN<32>, Failure> {
        Ok(sha256(
            e,
            &order_preimage(&self.scope(e)?, &order.inputs()?),
        ))
    }

    pub fn delegated_digest(
        &self,
        e: &Env,
        permission: &BytesN<32>,
        order: &Order,
    ) -> Result<BytesN<32>, Failure> {
        let preimage =
            delegated_preimage(&self.scope(e)?, &permission.to_array(), &order.inputs()?);
        Ok(sha256(e, &preimage))
    }

    pub fn permission_digest(
        &self,
        e: &Env,
        permission: &Permission,
    ) -> Result<BytesN<32>, Failure> {
        let inputs = PermissionInputs {
            epoch: permission.epoch,
            asset: contract(&permission.asset).ok_or(Failure::Asset)?,
            key_hash: key_hash(e, &permission.key).to_array(),
            cap: permission.cap,
            expires: permission.expires,
            serial: permission.serial,
        };
        Ok(sha256(e, &permission_preimage(&self.scope(e)?, &inputs)))
    }

    pub fn cancel_digest(
        &self,
        e: &Env,
        asset: &Address,
        nonce: u64,
        valid_until: u64,
    ) -> Result<BytesN<32>, Failure> {
        let subject = contract(asset).ok_or(Failure::Asset)?;
        let end = EndInputs {
            epoch: self.epoch,
            subject,
            nonce,
            valid_until,
        };
        Ok(sha256(e, &cancel_preimage(&self.scope(e)?, &end)))
    }

    pub fn revoke_digest(
        &self,
        e: &Env,
        permission: &BytesN<32>,
        nonce: u64,
        valid_until: u64,
    ) -> Result<BytesN<32>, Failure> {
        let end = EndInputs {
            epoch: self.epoch,
            subject: permission.to_array(),
            nonce,
            valid_until,
        };
        Ok(sha256(e, &revoke_preimage(&self.scope(e)?, &end)))
    }

    /// What a recovery proof is bound to and the replacement key signs.
    pub fn context(&self, e: &Env, key_hash: &BytesN<32>) -> Result<BytesN<32>, Failure> {
        Ok(sha256(
            e,
            &recover_preimage(&self.scope(e)?, &key_hash.to_array()),
        ))
    }

    /// Ends the epoch: nothing signed until now counts any more.
    pub fn next_epoch(&mut self, e: &Env, cause: &BytesN<32>) {
        self.epoch += 1;
        self.label = sha256(
            e,
            &next_label_preimage(&self.label.to_array(), &cause.to_array()),
        );
    }
}

impl Order {
    fn inputs(&self) -> Result<OrderInputs, Failure> {
        let (to, to_id) = party(&self.to).ok_or(Failure::Recipient)?;
        Ok(OrderInputs {
            epoch: self.epoch,
            asset: contract(&self.asset).ok_or(Failure::Asset)?,
            to,
            to_id,
            amount: self.amount,
            nonce: self.nonce,
            valid_until: self.valid_until,
        })
    }
}

pub fn key_hash(e: &Env, key: &BytesN<1952>) -> BytesN<32> {
    e.crypto().sha256(key.as_ref()).to_bytes()
}

/// Traps unless `key` signed `digest` for the purpose named by `tag`.
pub fn verify(
    e: &Env,
    key: &BytesN<1952>,
    tag: &[u8],
    digest: &BytesN<32>,
    signature: &BytesN<3309>,
) {
    e.crypto()
        .ml_dsa_65_verify(key, digest.as_ref(), signature, &Bytes::from_slice(e, tag));
}
