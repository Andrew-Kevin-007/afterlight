#![no_std]
#![cfg_attr(target_arch = "wasm32", forbid(unsafe_code))]

use soroban_sdk::{
    Address, BytesN, Env, Vec, contract, contracterror, contractevent, contractimpl, contracttype,
    symbol_short, token::TokenClient,
};

type Id = BytesN<32>;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub recipient: Address,
    pub amount: i128,
    pub opens: u32,
    pub expires: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    Funded,
    Paid,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub terms: Terms,
    pub status: Status,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Failure {
    Invalid = 1,
    Conflict = 2,
    Unknown = 3,
    Early = 4,
    Expired = 5,
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub id: BytesN<32>,
    pub terms: Terms,
}

#[contractevent]
pub struct Closed {
    #[topic]
    pub id: BytesN<32>,
    pub status: Status,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    pub fn __constructor(e: Env, treasury: Address, asset: Address) {
        treasury.require_auth();
        e.storage()
            .instance()
            .set(&symbol_short!("config"), &(treasury, asset));
    }

    pub fn config(e: Env) -> (Address, Address) {
        e.storage()
            .instance()
            .get(&symbol_short!("config"))
            .expect("initialized")
    }

    pub fn lookup(e: Env, id: BytesN<32>) -> Option<Record> {
        e.storage().persistent().get(&id)
    }

    /// The treasury approves the entire import. Persistent records outlive the batch
    /// and are never deleted, even after payment or refund. Return the new escrow debit.
    pub fn fund(e: Env, rows: Vec<(BytesN<32>, Terms)>) -> Result<i128, Failure> {
        if !(1..=32).contains(&rows.len()) {
            return Err(Failure::Invalid);
        }
        let (treasury, asset) = Self::config(e.clone());
        treasury.require_auth();
        let registry = e.current_contract_address();
        let mut debit = 0i128;
        for (id, terms) in rows {
            if let Some(previous) = Self::lookup(e.clone(), id.clone()) {
                if previous.terms != terms {
                    return Err(Failure::Conflict);
                }
                continue;
            }
            if terms.amount <= 0
                || terms.recipient == registry
                || terms.opens > terms.expires
                || terms.expires < e.ledger().sequence()
                || id == BytesN::from_array(&e, &[0; 32])
            {
                return Err(Failure::Invalid);
            }
            debit = debit
                .checked_add(terms.amount)
                .filter(|n| *n <= i64::MAX as i128)
                .ok_or(Failure::Invalid)?;
            let record = Record {
                terms: terms.clone(),
                status: Status::Funded,
            };
            e.storage().persistent().set(&id, &record);
            Funded { id, terms }.publish(&e);
        }
        if debit != 0 {
            TokenClient::new(&e, &asset).transfer(&treasury, &registry, &debit);
        }
        Ok(debit)
    }

    /// A relay chooses only the identifier. The execution ledger selects the eligible path.
    pub fn settle(e: Env, id: BytesN<32>) -> Result<bool, Failure> {
        close(e, id, false)
    }

    pub fn refund(e: Env, id: BytesN<32>) -> Result<bool, Failure> {
        close(e, id, true)
    }
}

fn close(e: Env, id: Id, refund: bool) -> Result<bool, Failure> {
    let mut record = Registry::lookup(e.clone(), id.clone()).ok_or(Failure::Unknown)?;
    if record.status != Status::Funded {
        return Ok(false);
    }
    let now = e.ledger().sequence();
    let (treasury, asset) = Registry::config(e.clone());
    let to = if refund {
        if now <= record.terms.expires {
            return Err(Failure::Early);
        }
        record.status = Status::Refunded;
        treasury
    } else {
        if now < record.terms.opens {
            return Err(Failure::Early);
        }
        if now > record.terms.expires {
            return Err(Failure::Expired);
        }
        record.status = Status::Paid;
        record.terms.recipient.clone()
    };
    e.storage().persistent().set(&id, &record);
    TokenClient::new(&e, &asset).transfer(&e.current_contract_address(), &to, &record.terms.amount);
    Closed {
        id,
        status: record.status,
    }
    .publish(&e);
    Ok(true)
}

#[cfg(test)]
mod tests;
