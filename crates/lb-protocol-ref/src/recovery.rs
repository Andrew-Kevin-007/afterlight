//! Reference-only authority transition. Trust in the supplied ledger export
//! and the time of compromise is external to this model.
use crate::{Checkpoint, Key, Signer};
use lb_crypto::ContextInputs;
use sha2::{Digest, Sha256};
use stellar_xdr::{AccountEntry, AccountId, Limits, PublicKey, ReadXdr, SignerKey, Uint256};

#[derive(Clone, Copy)]
pub struct Anchor {
    pub network: Key,
    pub account: Key,
    pub ledger: u32,
    pub digest: Key,
}
pub struct Snapshot {
    anchor: Anchor,
    signers: Vec<Signer>,
    master: u8,
    high: u8,
}
pub fn digest(network: Key, ledger: u32, entry: &[u8]) -> Key {
    Sha256::new()
        .chain_update(b"AFTERLIGHT/CHECKPOINT/v1")
        .chain_update(network)
        .chain_update(ledger.to_be_bytes())
        .chain_update(entry)
        .finalize()
        .into()
}
impl Snapshot {
    /// The independent pin must include the network and export ledger, as
    /// neither is encoded in a Stellar AccountEntry.
    pub fn import(pin: Anchor, raw: &[u8], first_break: u32) -> Result<Self, &'static str> {
        if pin.ledger == 0
            || pin.ledger > first_break
            || raw.len() > 16384
            || digest(pin.network, pin.ledger, raw) != pin.digest
        {
            return Err("untrusted checkpoint");
        }
        let entry = AccountEntry::from_xdr(
            raw,
            Limits {
                depth: 32,
                len: 16384,
            },
        )
        .map_err(|_| "invalid entry")?;
        let AccountId(PublicKey::PublicKeyTypeEd25519(Uint256(key))) = entry.account_id;
        if key != pin.account {
            return Err("wrong checkpoint account");
        }
        let mut signers = Vec::new();
        for s in entry.signers.iter() {
            let weight = u8::try_from(s.weight).map_err(|_| "invalid weight")?;
            signers.push(match &s.key {
                SignerKey::Ed25519(k) => Signer::Ed25519(k.0, weight),
                SignerKey::HashX(k) => Signer::HashX(k.0, weight),
                SignerKey::PreAuthTx(k) => Signer::PreAuthTx(k.0, weight),
                SignerKey::Ed25519SignedPayload(_) => continue,
            });
        }
        let snapshot = Self {
            anchor: pin,
            signers,
            master: entry.thresholds.0[0],
            high: entry.thresholds.0[3],
        };
        snapshot
            .checkpoint()
            .assess(first_break, &[])
            .map_err(|_| "invalid signer set")?;
        Ok(snapshot)
    }
    pub fn checkpoint(&self) -> Checkpoint<'_> {
        Checkpoint {
            ledger: self.anchor.ledger,
            account: self.anchor.account,
            master_weight: self.master,
            high_threshold: self.high,
            signers: &self.signers,
        }
    }
    pub fn claim(&self, signer: Key, target: Target) -> ContextInputs {
        ContextInputs {
            network_id: self.anchor.network,
            succession: target.registry,
            account: self.anchor.account,
            signer,
            config_hash: self.anchor.digest,
            successor_hash: target.successor,
            recovery_epoch: target.epoch,
            migration_nonce: target.nonce,
        }
    }
}

#[derive(Clone, Copy)]
pub struct Target {
    pub registry: Key,
    pub successor: Key,
    pub epoch: u32,
    pub nonce: u64,
}

/// Only the delegation changes. Holdings remain the exact current value, even
/// when the checkpoint was taken before a loss. One transition per exercise.
pub struct Retired<T> {
    account: Key,
    holdings: T,
    target: Target,
    delegated: Option<Key>,
}
impl<T> Retired<T> {
    pub fn new(account: Key, holdings: T, target: Target) -> Self {
        Self {
            account,
            holdings,
            target,
            delegated: None,
        }
    }
    pub fn holdings(&self) -> &T {
        &self.holdings
    }
    pub fn delegated(&self) -> Option<Key> {
        self.delegated
    }
    pub fn recover(
        &mut self,
        snapshot: &Snapshot,
        proofs: &[(Key, &[u8])],
    ) -> Result<(), &'static str> {
        if self.delegated.is_some()
            || self.account != snapshot.anchor.account
            || proofs.is_empty()
            || proofs.len() > 21
        {
            return Err("wrong account or consumed claim");
        }
        let mut keys = Vec::new();
        for (key, bytes) in proofs {
            if keys.contains(key) {
                return Err("duplicate signer");
            }
            lb_proof::verify(bytes, &snapshot.claim(*key, self.target))?;
            keys.push(*key);
        }
        if snapshot
            .checkpoint()
            .assess(snapshot.anchor.ledger, &keys)
            .map_err(|_| "invalid authority")?
            .shortfall()
            != 0
        {
            return Err("insufficient weight");
        }
        self.delegated = Some(self.target.successor);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use stellar_xdr::{Thresholds, WriteXdr};
    #[test]
    fn pin_covers_ledger_network_and_account() {
        let entry = AccountEntry {
            thresholds: Thresholds([1, 1, 1, 1]),
            ..Default::default()
        };
        let bytes = entry.to_xdr(Limits::none()).expect("fixture");
        let pin = Anchor {
            network: [1; 32],
            account: [0; 32],
            ledger: 10,
            digest: digest([1; 32], 10, &bytes),
        };
        let snapshot = Snapshot::import(pin, &bytes, 10).expect("valid snapshot");
        for changed in [
            Anchor { ledger: 9, ..pin },
            Anchor {
                network: [2; 32],
                ..pin
            },
            Anchor {
                account: [1; 32],
                ..pin
            },
        ] {
            assert!(Snapshot::import(changed, &bytes, 10).is_err());
        }
        assert!(Snapshot::import(pin, &bytes, 9).is_err());
        let mut state = Retired::new(
            pin.account,
            0,
            Target {
                registry: [1; 32],
                successor: [3; 32],
                epoch: 1,
                nonce: 1,
            },
        );
        assert!(
            state
                .recover(&snapshot, &[(pin.account, &[0; 144])])
                .is_err()
        );
        assert!(state.delegated().is_none());
    }

    /// The checkpoint, target and proof of the published Testnet run.
    fn recorded() -> (Snapshot, Target, Vec<u8>) {
        let report: serde_json::Value =
            serde_json::from_str(include_str!("../../../out/example/report.json"))
                .expect("published report");
        let claim = &report["claim"];
        let bytes =
            |name: &str| hex::decode(claim[name].as_str().expect("hex text")).expect("hex digits");
        let id = |name: &str| Key::try_from(bytes(name)).expect("32 bytes");
        let ledger = |name: &str| claim[name].as_u64().expect("ledger") as u32;
        let pin = Anchor {
            network: Sha256::digest(b"Test SDF Network ; September 2015").into(),
            account: id("account"),
            ledger: ledger("ledger"),
            digest: id("checkpoint"),
        };
        let target = Target {
            registry: id("registry"),
            successor: id("successor"),
            epoch: 1,
            nonce: 1,
        };
        let snapshot = Snapshot::import(pin, &bytes("entry"), ledger("firstBreak"))
            .expect("published checkpoint");
        (snapshot, target, bytes("proof"))
    }

    #[test]
    fn a_recorded_proof_delegates_once_and_leaves_holdings_alone() {
        let (snapshot, target, proof) = recorded();
        let account = snapshot.anchor.account;
        let mut state = Retired::new(account, 7, target);
        state
            .recover(&snapshot, &[(account, &proof)])
            .expect("the owner's proof");
        assert_eq!(state.delegated(), Some(target.successor));
        assert_eq!(state.holdings(), &7);
        assert!(state.recover(&snapshot, &[(account, &proof)]).is_err());
    }

    #[test]
    fn a_recorded_proof_serves_no_other_claim() {
        let (mut snapshot, target, proof) = recorded();
        let account = snapshot.anchor.account;
        let refuses = |snapshot: &Snapshot, account, target, proofs: &[(Key, &[u8])]| {
            let mut state = Retired::new(account, (), target);
            assert!(state.recover(snapshot, proofs).is_err());
            assert_eq!(state.delegated(), None);
        };
        let one: &[(Key, &[u8])] = &[(account, &proof)];
        let thief = Target {
            successor: [9; 32],
            ..target
        };
        refuses(&snapshot, account, thief, one);
        refuses(&snapshot, [9; 32], target, one);
        refuses(&snapshot, account, target, &[one[0], one[0]]);
        refuses(&snapshot, account, target, &[]);
        snapshot.high = snapshot.master + 1;
        refuses(&snapshot, account, target, one);
    }
}
