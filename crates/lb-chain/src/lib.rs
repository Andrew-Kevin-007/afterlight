//! Prepare and inspect unsigned classic freeze transactions offline (design 6.4).
use lb_crypto::freeze_trigger_preimage;
use sha2::{Digest, Sha256};
use stellar_xdr::*;

/// Trusted arming parameters, supplied independently of the submitted envelope.
pub struct Freeze {
    pub network: [u8; 32],
    pub registry: [u8; 32],
    pub canary: Uint256,
    pub protected: Uint256,
    pub trigger: Uint256,
    /// Sequence of the dedicated trigger account before the freeze.
    pub sequence: i64,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    Malformed,
    Template,
    WrongAccount,
    Sequence,
    TriggerAuthority,
    Reserve,
    MissingAuthorization,
    UncoveredSigner,
    UnknownSigner,
}

impl Freeze {
    /// Match the gate 2 SDK transaction byte for byte. Leave room for the
    /// installed preauthorization in the protected account's 20 signer slots.
    pub fn build(&self, removals: &[SignerKey]) -> Result<Transaction, Refusal> {
        if self.trigger == self.protected
            || self.canary == self.trigger
            || self.canary == self.protected
            || removals.len() > 19
        {
            return Err(Refusal::Template);
        }
        if self.sequence < 0 {
            return Err(Refusal::Sequence);
        }
        let payload = Sha256::digest(freeze_trigger_preimage(&self.network, &self.registry));
        let extra = SignerKey::Ed25519SignedPayload(SignerKeyEd25519SignedPayload {
            ed25519: self.canary.clone(),
            payload: payload.to_vec().try_into().map_err(|_| Refusal::Template)?,
        });
        let op = |options| Operation {
            source_account: Some(MuxedAccount::Ed25519(self.protected.clone())),
            body: OperationBody::SetOptions(options),
        };
        let mut operations = vec![op(SetOptionsOp {
            master_weight: Some(0),
            ..Default::default()
        })];
        for (i, key) in removals.iter().enumerate() {
            if removals[..i].contains(key) || key == &SignerKey::Ed25519(self.protected.clone()) {
                return Err(Refusal::Template);
            }
            operations.push(op(SetOptionsOp {
                signer: Some(Signer {
                    key: key.clone(),
                    weight: 0,
                }),
                ..Default::default()
            }));
        }
        Ok(Transaction {
            source_account: MuxedAccount::Ed25519(self.trigger.clone()),
            fee: 1000 * operations.len() as u32,
            seq_num: SequenceNumber(self.sequence.checked_add(1).ok_or(Refusal::Sequence)?),
            cond: Preconditions::V2(PreconditionsV2 {
                time_bounds: Some(TimeBounds::default()),
                extra_signers: vec![extra].try_into().map_err(|_| Refusal::Template)?,
                ..Default::default()
            }),
            operations: operations.try_into().map_err(|_| Refusal::Template)?,
            ..Default::default()
        })
    }
}

fn id(key: &Uint256) -> AccountId {
    AccountId(PublicKey::PublicKeyTypeEd25519(key.clone()))
}

/// Inspect a stored unsigned envelope against two independently fetched account
/// entries from the same ledger. Passing does not verify a trigger signature,
/// network fee conditions or ledger freshness. No transaction is submitted.
pub fn inspect(
    p: &Freeze,
    bytes: &[u8],
    g: &AccountEntry,
    t: &AccountEntry,
    base_reserve: i64,
) -> Result<[u8; 32], Refusal> {
    const MAX_BYTES: usize = 16 * 1024;
    if bytes.len() > MAX_BYTES {
        return Err(Refusal::Malformed);
    }
    let TransactionEnvelope::Tx(env) = TransactionEnvelope::from_xdr(
        bytes,
        Limits {
            depth: 32,
            len: MAX_BYTES,
        },
    )
    .map_err(|_| Refusal::Malformed)?
    else {
        return Err(Refusal::Template);
    };
    if !env.signatures.is_empty() {
        return Err(Refusal::Template);
    }
    let tx = env.tx;
    let mut removals = Vec::new();
    for op in tx.operations.iter().skip(1) {
        let OperationBody::SetOptions(options) = &op.body else {
            return Err(Refusal::Template);
        };
        removals.push(
            options
                .signer
                .as_ref()
                .ok_or(Refusal::Template)?
                .key
                .clone(),
        );
    }
    // Equality checks every field, including optional threshold/flag changes.
    if tx != p.build(&removals)? {
        return Err(Refusal::Template);
    }
    if g.account_id != id(&p.protected) || t.account_id != id(&p.trigger) {
        return Err(Refusal::WrongAccount);
    }
    if t.seq_num.0 != p.sequence {
        return Err(Refusal::Sequence);
    }
    let hash = tx.hash(p.network).map_err(|_| Refusal::Malformed)?;
    let authorization = SignerKey::PreAuthTx(Uint256(hash));
    if t.thresholds.0 != [0, 1, 1, 1]
        || t.signers.len() != 1
        || t.signers[0].key != authorization
        || t.signers[0].weight != 1
    {
        return Err(Refusal::TriggerAuthority);
    }
    // Only support the dedicated trigger account created by the drill.
    // Reject other obligations instead of guessing its spendable balance.
    if t.num_sub_entries != 1 || base_reserve <= 0 {
        return Err(Refusal::Reserve);
    }
    if let AccountEntryExt::V1(v) = &t.ext
        && (v.liabilities.selling != 0
            || matches!(&v.ext, AccountEntryExtensionV1Ext::V2(x)
                if x.num_sponsoring != 0 || x.num_sponsored != 0))
    {
        return Err(Refusal::Reserve);
    }
    let needed = base_reserve
        .checked_mul(3)
        .and_then(|n| n.checked_add(i64::from(tx.fee)))
        .ok_or(Refusal::Reserve)?;
    if t.balance < needed {
        return Err(Refusal::Reserve);
    }
    let required = u32::from(g.thresholds.0[3].max(1));
    if !g
        .signers
        .iter()
        .any(|s| s.key == authorization && s.weight >= required)
    {
        return Err(Refusal::MissingAuthorization);
    }
    for signer in &g.signers {
        if signer.key == authorization {
            continue;
        }
        if matches!(signer.key, SignerKey::PreAuthTx(_) | SignerKey::HashX(_)) {
            return Err(Refusal::UnknownSigner);
        }
        if !removals.contains(&signer.key) {
            return Err(Refusal::UncoveredSigner);
        }
    }
    Ok(hash)
}
