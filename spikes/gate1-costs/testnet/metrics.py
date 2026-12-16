"""Read on-chain resources for the transactions listed in a hashes TSV.

Usage: python -I testnet/metrics.py testnet/hashes.tsv   (with env.sh sourced)
"""
import base64
import json
import subprocess
import sys

COLUMNS = ("tx", "label", "cpu_insn", "mem_byte", "tx_bytes", "declared_insn", "write_byte",
           "fee_charged", "hash")


def fetch(tx_hash: str, what: str, output: str = "json") -> str:
    args = ["stellar", "tx", "fetch", *([what] if what else []), "--hash", tx_hash,
            "--network", "testnet", "--output", output]
    return subprocess.run(args, check=True, capture_output=True, text=True, encoding="utf-8").stdout.strip()


def row(kind: str, label: str, tx_hash: str) -> dict:
    events = json.loads(fetch(tx_hash, "events"))["diagnostic_events"]
    metrics = {}
    for event in events:
        body = event["event"]["body"]["v0"]
        if body["topics"] and body["topics"][0].get("symbol") == "core_metrics":
            metrics[body["topics"][1]["symbol"]] = int(body["data"]["u64"])
    envelope = json.loads(fetch(tx_hash, ""))
    tx = envelope["tx"]["tx"]
    return {
        "tx": kind,
        "label": label,
        "cpu_insn": metrics.get("cpu_insn"),
        "mem_byte": metrics.get("mem_byte"),
        "tx_bytes": len(base64.b64decode(fetch(tx_hash, "", "xdr"))),
        "declared_insn": tx["ext"]["v1"]["resources"]["instructions"],
        "write_byte": metrics.get("ledger_write_byte"),
        "fee_charged": int(json.loads(fetch(tx_hash, "result"))["fee_charged"]),
        "hash": tx_hash,
    }


def main() -> None:
    print("\t".join(COLUMNS))
    with open(sys.argv[1], encoding="utf-8") as lines:
        for line in lines:
            kind, label, _contract, hashes = line.rstrip("\n").split("\t")
            # A deploy is "upload code, then create instance"; an already uploaded code
            # leaves only the create.
            found = hashes.split(",")
            names = ("upload", "create")[-len(found):] if kind == "deploy" else ("invoke",)
            for name, tx_hash in zip(names, found, strict=True):
                record = row(name, label, tx_hash)
                print("\t".join(str(record[c]) for c in COLUMNS), flush=True)


if __name__ == "__main__":
    main()
