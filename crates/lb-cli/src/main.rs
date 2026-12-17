//! Reconstruct a historical testnet transaction locally. No signing or RPC.
mod bridge;
use lb_chain::Freeze;
use serde_json::Value;
use sha2::{Digest, Sha256};
use stellar_xdr::{AccountId, ContractId, Hash, PublicKey, SignerKey, Uint256};

const RECORD: &str = include_str!("../../../spikes/gate2-freeze/evidence-trigger.json");
const TESTNET: &str = "Test SDF Network ; September 2015";

fn key(v: &Value) -> Result<Uint256, &'static str> {
    let AccountId(PublicKey::PublicKeyTypeEd25519(k)) = v
        .as_str()
        .ok_or("missing address")?
        .parse()
        .map_err(|_| "invalid address")?;
    Ok(k)
}

fn replay(data: &Value) -> Result<String, &'static str> {
    if data["network"] != TESTNET {
        return Err("unexpected network");
    }
    let rows = data["evidence"].as_array().ok_or("missing evidence")?;
    let step = |name: &str| {
        rows.iter()
            .find(|r| r["step"] == name)
            .ok_or("missing step")
    };
    let setup = step("setup trigger")?;
    let state = step("ab armed state")?;
    let g = &state["G"];
    let t = &state["T"];
    let ContractId(Hash(registry)) = setup["contractId"]
        .as_str()
        .ok_or("missing registry")?
        .parse()
        .map_err(|_| "bad registry")?;
    let plan = Freeze {
        network: Sha256::digest(TESTNET.as_bytes()).into(),
        registry,
        canary: key(&setup["canaryP"])?,
        protected: key(&step("ab accounts")?["G"])?,
        trigger: key(&step("ab Tx1 create T")?["T"])?,
        sequence: t["sequence"]
            .as_str()
            .ok_or("missing sequence")?
            .parse()
            .map_err(|_| "bad sequence")?,
    };
    let tx = plan.build(&[]).map_err(|_| "invalid freeze template")?;
    let hash = tx.hash(plan.network).map_err(|_| "XDR hashing failed")?;
    let hex = Hash(hash).to_string();
    let signer = SignerKey::PreAuthTx(Uint256(hash)).to_string();
    let accepted = step("b F with only the trigger signature")?;
    if hex != "2566aeafe094de30ad9107c435236d63555f617c0a22f2e88b4b750ffe900939"
        || hex != step("ab Tx2 install pre-auth signer")?["freezeHash"]
        || accepted["hash"] != hex
        || accepted["result"] != "success"
        || accepted["signatures"] != 1
    {
        return Err("reconstructed hash or outcome differs from recorded freeze");
    }
    for (entry, expected, weight) in [(g, &plan.protected, 1), (t, &plan.trigger, 0)] {
        let keys = entry["signers"].as_array().ok_or("missing signer list")?;
        if keys.len() != 2
            || &key(&keys[0]["key"])? != expected
            || keys[0]["weight"] != weight
            || keys[1]["key"] != signer
            || keys[1]["weight"] != 1
        {
            return Err("armed signer mismatch");
        }
    }
    for name in [
        "a F without the trigger signature",
        "a+ F with wrong key",
        "a+ F with payload of another registry",
    ] {
        let reject = step(name)?;
        if reject["hash"] != hex
            || reject["codes"]["transaction"] != "tx_bad_auth"
            || reject["result"] != "rejected at submission"
        {
            return Err("trigger rejection differs from evidence");
        }
    }
    let after = &step("b state after F")?["G"];
    let balance = g["balances"]["XLM"].as_str().ok_or("missing balance")?;
    if after["balances"] != g["balances"]
        || after["signers"].as_array().map(Vec::len) != Some(1)
        || key(&after["signers"][0]["key"])? != plan.protected
        || after["signers"][0]["weight"] != 0
    {
        return Err("unexpected post-freeze state");
    }
    let ledger = accepted["ledger"].as_u64().ok_or("missing ledger")?;
    Ok(format!(
        "Afterlight  |  [TESTNET] [DRILL KEY]  Recorded freeze, offline replay
Account     {}
Transaction {hex}
Rebuilt XDR hash matches both installed pre-authorizations.
Recorded outcomes
  Missing signature, wrong key, wrong registry    rejected (tx_bad_auth)
  Trigger signature alone                         accepted at ledger {ledger}
  Master weight  1 -> 0      Balance unchanged    {balance} XLM
[LIMITATION] Frozen funds remain locked. No live ledger query or recovery performed.",
        g["signers"][0]["key"]
    ))
}

fn main() -> Result<(), &'static str> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [mode] if matches!(mode.as_str(), "inspect" | "prove" | "verify" | "recover") => {
            return bridge::run(mode);
        }
        [cmd, flag, network] if cmd == "drill" && flag == "--network" && network == "testnet" => {
            let result = std::process::Command::new("node")
                .arg("drill/run.mjs")
                .env(
                    "AFTERLIGHT_BIN",
                    std::env::current_exe().map_err(|_| "executable path")?,
                )
                .status()
                .map_err(|_| "Node required")?;
            return if result.success() {
                Ok(())
            } else {
                Err("drill failed")
            };
        }
        _ => {}
    }
    if !std::env::args_os()
        .skip(1)
        .eq([std::ffi::OsString::from("replay")])
    {
        return Err("Usage: afterlight replay | drill --network testnet");
    }
    println!(
        "{}",
        replay(&serde_json::from_str(RECORD).map_err(|_| "invalid evidence JSON")?)?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_gate_two() {
        let data = serde_json::from_str(RECORD).expect("fixture");
        let report = replay(&data).expect("original evidence");
        assert!(
            report.contains("2566aeafe094de30ad9107c435236d63555f617c0a22f2e88b4b750ffe900939")
        );
    }
    #[test]
    fn fails_if_evidence_changes() {
        for (from, to) in [
            ("26966394549567488", "26966394549567489"),
            ("9994.9999700", "bad-balance"),
            ("tx_bad_auth", "tx_success"),
        ] {
            let start = RECORD.find("ab armed state").expect("step");
            let record = format!(
                "{}{}",
                &RECORD[..start],
                RECORD[start..].replacen(from, to, 1)
            );
            let data = serde_json::from_str(&record).expect("fixture");
            assert!(replay(&data).is_err());
        }
    }
}
