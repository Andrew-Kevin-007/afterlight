//! Bounded JSON protocol for the testnet runner. A proving request starts with
//! exactly 32 binary seed bytes on stdin, never in JSON, argv or the report.
use lb_crypto::{VerdictInputs, verdict_preimage};
use lb_protocol_ref::recovery::{Anchor, Retired, Snapshot, Target};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::{self, Read};
use stellar_xdr::{AccountEntry, Limits, ReadXdr, Uint256};
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, &'static str>;
fn bytes(v: &Value) -> Result<Vec<u8>> {
    hex::decode(v.as_str().ok_or("expected hex")?).map_err(|_| "bad hex")
}
fn id(v: &Value) -> Result<[u8; 32]> {
    bytes(v)?.try_into().map_err(|_| "expected 32 bytes")
}
fn number(v: &Value) -> Result<u32> {
    v.as_u64()
        .and_then(|n| n.try_into().ok())
        .ok_or("expected u32")
}
fn entry(v: &Value) -> Result<AccountEntry> {
    AccountEntry::from_xdr(
        bytes(v)?,
        Limits {
            depth: 32,
            len: 16384,
        },
    )
    .map_err(|_| "bad XDR account entry")
}

pub fn run(mode: &str) -> Result<()> {
    let mut input = io::stdin().lock();
    let mut seed = Zeroizing::new([0u8; 32]);
    if mode == "prove" {
        input
            .read_exact(&mut *seed)
            .map_err(|_| "missing drill seed")?;
    }
    let mut raw = Vec::new();
    input
        .take(524289)
        .read_to_end(&mut raw)
        .map_err(|_| "stdin")?;
    if raw.len() > 524288 {
        return Err("request too large");
    }
    let v: Value = serde_json::from_slice(&raw).map_err(|_| "bad request")?;
    let network = Sha256::digest(super::TESTNET.as_bytes()).into();
    let account = id(&v["account"])?;
    let registry = id(&v["registry"])?;
    if mode == "inspect" {
        let p = lb_chain::Freeze {
            network,
            registry,
            protected: Uint256(account),
            trigger: Uint256(id(&v["trigger"])?),
            canary: Uint256(id(&v["canary"])?),
            sequence: v["sequence"]
                .as_str()
                .and_then(|s| s.parse().ok())
                .ok_or("bad sequence")?,
        };
        let digest = lb_chain::inspect(
            &p,
            &bytes(&v["envelope"])?,
            &entry(&v["protectedEntry"])?,
            &entry(&v["triggerEntry"])?,
            i64::from(number(&v["reserve"])?),
        )
        .map_err(|reason| {
            eprintln!("Freeze refused {reason:?}");
            "failed inspection"
        })?;
        println!("{}", json!({"hash":hex::encode(digest)}));
        return Ok(());
    }
    let anchor = Anchor {
        network,
        ledger: number(&v["ledger"])?,
        account,
        digest: id(&v["checkpoint"])?,
    };
    let snapshot = Snapshot::import(anchor, &bytes(&v["entry"])?, number(&v["firstBreak"])?)?;
    let target = Target {
        registry,
        successor: id(&v["successor"])?,
        epoch: 1,
        nonce: 1,
    };
    let claim = snapshot.claim(account, target);
    let proof = if mode == "prove" {
        lb_proof::prove(&seed, &claim)?
    } else {
        bytes(&v["proof"])?
    };
    drop(seed);
    let statement_hash = lb_proof::verify(&proof, &claim)?;
    let proof_hash = Sha256::digest(&proof).into();
    let verdict = Sha256::digest(verdict_preimage(&VerdictInputs {
        network_id: network,
        contract: registry,
        claim_id: 1,
        statement_hash,
        proof_hash,
        valid: true,
        expiry_ledger: number(&v["expiry"])?,
    }));
    let mut result = json!({"proofHash":hex::encode(proof_hash),"verdict":hex::encode(verdict),"statement":hex::encode(statement_hash)});
    if mode == "prove" {
        result["proof"] = Value::String(hex::encode(&proof));
    }
    if mode == "recover" {
        let balances = v["holdings"]
            .as_object()
            .ok_or("missing current holdings")?;
        let mut retired = Retired::new(account, balances, target);
        let proofs = [(account, proof.as_slice())];
        retired.recover(&snapshot, &proofs)?;
        if retired.recover(&snapshot, &proofs).is_ok() {
            return Err("replay accepted");
        }
        result["reference"] = json!({"delegated":hex::encode(retired.delegated().ok_or("missing successor")?),"holdings":retired.holdings(),"replayRejected":true});
    }
    println!("{result}");
    Ok(())
}
