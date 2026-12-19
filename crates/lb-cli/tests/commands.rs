use serde_json::{Value, json};
use std::io::Write;
use std::process::{Command, Output, Stdio};

fn cli(mode: &str, input: &[u8]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_afterlight"))
        .arg(mode)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("CLI");
    child
        .stdin
        .take()
        .expect("stdin")
        .write_all(input)
        .expect("request");
    child.wait_with_output().expect("response")
}
fn report() -> Value {
    serde_json::from_str(include_str!("../../../out/example/report.json"))
        .expect("recorded testnet run")
}

#[test]
fn live_fixture_distinguishes_valid_and_removed_authority() {
    let data = report();
    let allowed = cli("inspect", data["inspection"].to_string().as_bytes());
    assert!(allowed.status.success());
    let response: Value = serde_json::from_slice(&allowed.stdout).expect("response JSON");
    let freeze = data["transactions"]
        .as_array()
        .expect("transactions")
        .iter()
        .find(|step| step["step"] == "Freeze protected account")
        .expect("freeze");
    assert_eq!(response["hash"], freeze["hash"]);
    let removed = cli("inspect", data["removed"].to_string().as_bytes());
    assert!(!removed.status.success());
    assert!(String::from_utf8_lossy(&removed.stderr).contains("MissingAuthorization"));
}

#[test]
fn malformed_claims_fail_without_echoing_stdin() {
    let data = report();
    let mut claim = data["checkpoint"].clone();
    claim["firstBreak"] = data["firstBreak"].clone();
    claim["successor"] = data["enrolledControl"].clone();
    claim["proof"] = json!("00".repeat(160));
    for mode in ["recover", "verify"] {
        let out = cli(mode, claim.to_string().as_bytes());
        assert!(!out.status.success());
        assert!(out.stdout.is_empty());
        assert!(String::from_utf8_lossy(&out.stderr).contains("malformed proof"));
    }
    let input = [
        &b"discard-this-drill-input-1234567"[..],
        claim.to_string().as_bytes(),
    ]
    .concat();
    let out = cli("prove", &input);
    assert!(!out.status.success());
    assert!(!String::from_utf8_lossy(&out.stderr).contains("discard-this"));
    assert!(out.stdout.is_empty());
}
#[test]
fn rejects_oversized_input_and_unknown_actions() {
    assert!(!cli("verify", &vec![b' '; 524289]).status.success());
    assert!(!cli("mainnet", &[]).status.success());
    assert!(cli("replay", &[]).status.success());
}

#[test]
fn recorded_stark_verifies_and_cannot_be_redirected() {
    let data = report();
    let mut claim = data["claim"].clone();
    claim["holdings"] = data["after"][1].clone();
    let valid = cli("recover", claim.to_string().as_bytes());
    assert!(valid.status.success());
    let result: Value = serde_json::from_slice(&valid.stdout).expect("recovery response");
    assert_eq!(result["reference"], data["reference"]);
    for field in ["successor", "registry"] {
        let mut changed = claim.clone();
        changed[field] = json!("00".repeat(32));
        let refused = cli("verify", changed.to_string().as_bytes());
        assert!(!refused.status.success());
        assert!(String::from_utf8_lossy(&refused.stderr).contains("proof rejected"));
    }
}
