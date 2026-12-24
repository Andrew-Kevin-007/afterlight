"""Plant faults in the recovery and spending rules and require the tests to notice each one.

Every fault is compiled into one copy of the sources behind a switch, so each crate builds once and
the same test binary runs per fault. `{on}` in a replacement is true only while its fault is active.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
SWITCH = """
#[cfg(test)]
pub(crate) fn fault(id: u32) -> bool {
    extern crate std;
    std::env::var("AFTERLIGHT_FAULT").is_ok_and(|v| v.parse() == Ok(id))
}
"""
LIB, BOOK, BIND = ("contracts/account/src/" + name for name in ("lib.rs", "book.rs", "bind.rs"))
MODEL = "crates/lb-protocol-ref/src/recovery.rs"
# (what the fault does, file, original, replacement)
ACCOUNT = [
    ("a pending recovery does not freeze spending", LIB,
     "if matches!(self.recovery, Recovery::Pending(_)) {\n            Err(",
     "if !{on} && matches!(self.recovery, Recovery::Pending(_)) {\n            Err("),
    ("requests of an old epoch still count", LIB, "if epoch != account.epoch {", "if !{on} && epoch != account.epoch {"),
    ("the epoch does not advance", BIND, "self.epoch += 1;", "self.epoch += u32::from(!{on});"),
    ("recovery finishes without the wait", LIB, "if !is_over(&e, pending.ready_time, pending.ready_ledger) {",
     "if !{on} && !is_over(&e, pending.ready_time, pending.ready_ledger) {"),
    ("the replacement key is not installed", LIB, "account.key = pending.key;", "if !{on} { account.key = pending.key; }"),
    ("a proof for another key is accepted", LIB,
     "Err(Ok(Refusal::ContextMismatch)) => return Err(Failure::OtherContext),",
     "Err(Ok(Refusal::ContextMismatch)) if {on} => {}\n            Err(Ok(Refusal::ContextMismatch)) => return Err(Failure::OtherContext),"),
    ("a failing verifier counts as a proof", LIB, "_ => return Err(Failure::ProofRefused),",
     "_ if {on} => {}\n            _ => return Err(Failure::ProofRefused),"),
    ("the replacement key need not sign", LIB, "verify(&e, &key, RECOVER, &context, &possession);",
     "if !{on} { verify(&e, &key, RECOVER, &context, &possession); }"),
    ("recovery accepts the key it should retire", LIB, "if key == account.key {", "if !{on} && key == account.key {"),
    ("any stop code cancels a recovery", LIB, "!= account.stop {", "!= account.stop && !{on} {"),
    ("proofs work again after a stop", LIB, "account.recovery = Recovery::Off;",
     "account.recovery = if {on} { Recovery::On } else { Recovery::Off };"),
    ("a paid invoice is paid again", LIB, "let paid = batch.paid & bit == 0;", "let paid = {on} || batch.paid & bit == 0;"),
    ("an invoice settles after its expiry", LIB, "if e.ledger().sequence() > batch.expires {",
     "if !{on} && e.ledger().sequence() > batch.expires {"),
    ("invoice funds can be spent freely", LIB, ".saturating_sub(self.reserved)",
     ".saturating_sub(if {on} { 0 } else { self.reserved })"),
    ("the payroll budget refills itself", LIB, "batch.remaining -= amount;", "if !{on} { batch.remaining -= amount; }"),
    ("a signed payment can be replayed", LIB, "if nonce != expected {", "if !{on} && nonce != expected {"),
    ("the daily nonce stays put", LIB, "        self.nonce += 1;", "        self.nonce += u64::from(!{on});"),
    ("the daily signature is not checked", LIB, "verify(e, &self.key, tag, digest, signature);",
     "if !{on} { verify(e, &self.key, tag, digest, signature); }"),
    ("a revoked app still pays", LIB, "if used.revoked {", "if !{on} && used.revoked {"),
    ("an app's earlier spending is forgotten", LIB, "used.spent += order.amount;",
     "if !{on} { used.spent += order.amount; }"),
    ("a request above the cap keeps the app connected", LIB, "used.revoked = true;", "used.revoked = !{on};"),
    ("apps ignore the shared limit", LIB, "if order.amount > book.left() {\n            return Err(",
     "if !{on} && order.amount > book.left() {\n            return Err("),
    ("spending does not use up the daily limit", BOOK, "self.spent.push_back((now, sum + amount));",
     "self.spent.push_back((now, if {on} { sum } else { sum + amount }));"),
    ("the limit refills early", BOOK, "hour + REMEMBERED < now", "hour + (if {on} { REMEMBERED - 1 } else { REMEMBERED }) < now"),
    ("cancelled payments stay in the queue", BOOK, "self.first = self.next;", "if !{on} { self.first = self.next; }"),
    ("a queued payment is released twice", BOOK, "if payment.released {", "if !{on} && payment.released {"),
    ("one clock is enough for a release", BOOK,
     "e.ledger().timestamp() >= ready_time && e.ledger().sequence() >= ready_ledger",
     "e.ledger().timestamp() >= ready_time && ({on} || e.ledger().sequence() >= ready_ledger)"),
]
SUCCESSION = [
    ("an unpinned checkpoint is trusted", MODEL, "|| digest(pin.network, pin.ledger, raw) != pin.digest",
     "|| (!{on} && digest(pin.network, pin.ledger, raw) != pin.digest)"),
    ("a checkpoint of another account is trusted", MODEL, "if key != pin.account {", "if !{on} && key != pin.account {"),
    ("a claim can be used twice", MODEL, "if self.delegated.is_some()", "if (!{on} && self.delegated.is_some())"),
    ("a claim moves another account", MODEL, "|| self.account != snapshot.anchor.account",
     "|| (!{on} && self.account != snapshot.anchor.account)"),
    ("one signer counts twice", MODEL, "if keys.contains(key) {", "if !{on} && keys.contains(key) {"),
    ("the proof is not checked", MODEL, "lb_proof::verify(bytes, &snapshot.claim(*key, self.target))?;",
     "if !{on} { lb_proof::verify(bytes, &snapshot.claim(*key, self.target))?; }"),
    ("too little weight is enough", MODEL, ".shortfall()\n            != 0", ".shortfall()\n            != 0 && !{on}"),
    ("the wrong successor is installed", MODEL, "self.delegated = Some(self.target.successor);",
     "self.delegated = Some(if {on} { self.account } else { self.target.successor });"),
]
SUITES = [
    ("Account contract", ACCOUNT, LIB, "contracts/account/Cargo.toml", "contracts/account/target"),
    ("Succession model", SUCCESSION, "crates/lb-protocol-ref/src/lib.rs", "crates/lb-protocol-ref/Cargo.toml", "target"),
]


def plant(work, faults, switch):
    for id, (name, path, old, new) in enumerate(faults, 1):
        file = work / path
        source = file.read_text(encoding="utf-8")
        if source.count(old) != 1:
            raise SystemExit(f"Review stale fault: {name}")
        file.write_text(source.replace(old, new.replace("{on}", f"crate::fault({id})")), encoding="utf-8")
    with (work / switch).open("a", encoding="utf-8") as file:
        file.write(SWITCH)


def build(work, manifest, target):
    # The dependencies come from the ordinary build directory. Only the planted copy compiles again.
    result = subprocess.run(
        ["cargo", "test", "--locked", "--lib", "--no-run", "--message-format=json", "--manifest-path", work / manifest],
        env={**os.environ, "CARGO_TARGET_DIR": str(root / target)}, capture_output=True, text=True, encoding="utf-8")
    if result.returncode:
        raise SystemExit("The planted sources do not compile.\n" + result.stderr[-3000:])
    return [m["executable"] for m in map(json.loads, result.stdout.splitlines()) if m.get("executable")][-1]


def run(exe, id):
    env = {k: v for k, v in os.environ.items() if k != "AFTERLIGHT_FAULT"}
    if id:
        env["AFTERLIGHT_FAULT"] = str(id)
    command = [exe, "--test-threads=2"]
    try:
        return subprocess.run(command, env=env, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=300)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(command, None, "", "")


def check(work, suite):
    title, faults, _, manifest, target = suite
    exe = build(work, manifest, target)
    baseline = run(exe, 0)
    if baseline.returncode != 0 or "test result: ok" not in baseline.stdout:
        raise SystemExit(f"{title}: the tests fail without a fault.\n" + baseline.stdout[-2000:])
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda id: run(exe, id), range(1, len(faults) + 1)))
    missed = [fault[0] for fault, r in zip(faults, results)
              if r.returncode != 101 or "test result: FAILED" not in r.stdout]
    print(f"{title} mutations caught {len(faults) - len(missed)} of {len(faults)}")
    for name in missed:
        print("  Missed:", name)
    return not missed


(root / "target").mkdir(exist_ok=True)
with TemporaryDirectory(dir=root / "target") as tmp:
    work = Path(tmp)
    skip = shutil.ignore_patterns("target", "dist")
    for folder in ("crates", "contracts/account"):
        shutil.copytree(root / folder, work / folder, ignore=skip)
    for file in ("Cargo.toml", "Cargo.lock", "out/example/report.json"):
        (work / file).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(root / file, work / file)
    for _, faults, switch, _, _ in SUITES:
        plant(work, faults, switch)
    with ThreadPoolExecutor(len(SUITES)) as pool:
        passed = list(pool.map(lambda suite: check(work, suite), SUITES))
sys.exit(0 if all(passed) else 1)
