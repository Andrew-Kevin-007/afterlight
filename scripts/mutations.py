"""Run checkpoint tests on an isolated baseline and six deliberate policy mutations."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import subprocess

root = Path(__file__).resolve().parents[1]
crate = root / "crates/lb-protocol-ref"
policy = (crate / "src/lib.rs").read_text().replace("pub mod recovery;", "")
cases = (crate / "tests/checkpoint.rs").read_text().replace("use lb_protocol_ref::", "use super::")
changes = {
    "late_checkpoint": ("self.ledger > first_break", "false"),
    "duplicate_weight": ("!seen.insert(key)", "!seen.insert(key) && false"),
    "arbitrary_signer": ("candidates.contains(key)", "true"),
    "zero_weight": ("self.high_threshold.max(1)", "self.high_threshold"),
    "wrong_addition": ("weight +=", "weight ="),
    "off_by_one": ("self.signers.len() > 20", "self.signers.len() > 21"),
}
parts = []
for name in ["baseline", *changes]:
    variant = policy
    if name != "baseline":
        old, new = changes[name]
        if policy.count(old) != 1:
            raise SystemExit(f"Review stale mutation {name}")
        variant = policy.replace(old, new)
    parts.append(f"mod {name} {{\n{variant}\nmod tests {{\n{cases}\n}}\n}}")
(root / "target").mkdir(exist_ok=True)
with TemporaryDirectory(dir=root / "target") as tmp:
    source = Path(tmp) / "mutations.rs"
    source.write_text("\n".join(parts))
    exe = Path(tmp) / ("mutations.exe" if os.name == "nt" else "mutations")
    subprocess.run(["rustc", "--edition=2024", "--test", "-Awarnings", source, "-o", exe], check=True)
    result = subprocess.run([exe, "--test-threads=1"], capture_output=True, text=True)
    if result.returncode != 101 or "baseline::tests::" not in result.stdout or "test result: FAILED" not in result.stdout:
        raise SystemExit("Unexpected harness result " + result.stdout[-300:])
    failures = {line.split("::")[0] for line in result.stdout.splitlines() if line.endswith(" ... FAILED")}
    expected = {"test " + m for m in changes}
    if failures != expected:
        raise SystemExit("Unexpected survivors or baseline failure " + str(failures ^ expected))
    print("Checkpoint policy mutations caught", len(changes), "of", len(changes))
