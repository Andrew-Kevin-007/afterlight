#!/usr/bin/env bash
# Deploy each measurement contract to testnet and invoke it once (gate 1a, 1b, 1c, 1e).
# Needs: the built Wasm, the public arguments written by the harness tests (G1_ARGS_DIR),
# and a funded CLI identity named gate1. Usage: testnet/run.sh > testnet/hashes.tsv
set -euo pipefail
source ${TOOLS_DIR:?set TOOLS_DIR to the toolchain folder}/env.sh
cd "$(dirname "$0")/.."
args=${G1_ARGS_DIR:-"$TOOLS_DIR/tmp/gate1/args"}
log=${TOOLS_DIR:?set TOOLS_DIR to the toolchain folder}/tmp/gate1/cli.log
net=(--source gate1 --network testnet)

# Transaction hashes the CLI reported for the last command, oldest first.
hashes() { grep -o 'Signing transaction: [0-9a-f]\{64\}' "$log" | awk '{print $3}'; }

deploy() { # name -> contract id on stdout
  local id
  id=$(stellar contract deploy --wasm "target/wasm32v1-none/release/g1_$1.wasm" "${net[@]}" 2>"$log") || { cat "$log" >&2; return 1; }
  printf 'deploy\t%s\t%s\t%s\n' "$1" "$id" "$(hashes | paste -sd,)" >&3
  echo "$id"
}

invoke() { # label id fn [--arg file]...
  local label=$1 id=$2 fn=$3 flags=()
  shift 3
  while (($#)); do flags+=("$1-file-path" "$args\\$2"); shift 2; done
  stellar contract invoke --id "$id" "${net[@]}" --send=yes -- "$fn" "${flags[@]}" >/dev/null 2>"$log" || { cat "$log" >&2; return 1; }
  printf 'invoke\t%s\t%s\t%s\n' "$label" "$id" "$(hashes | tail -1)" >&3
}

exec 3>&1
mldsa=$(deploy mldsa)
for set in 44 65 87; do
  invoke "mldsa$set" "$mldsa" "verify$set" --pk "mldsa$set-pk" --msg msg --sig "mldsa$set-sig" --ctx ctx
done
invoke mldsa65x3 "$mldsa" committee --pks committee-pks.json --msg msg --sigs committee-sigs.json --ctx ctx
seedcheck=$(deploy seedcheck)
invoke seedcheck "$seedcheck" check --seed rfc8032-seed --pk rfc8032-pk
slhdsa=$(deploy slhdsa)
invoke slhdsa "$slhdsa" verify --pk slh-pk --msg msg --sig slh-sig
lms=$(deploy lms)
for w in w4 w8; do invoke "lms-$w" "$lms" verify --pk "lms-$w-pk" --msg msg --sig "lms-$w-sig"; done
proofarg=$(deploy proofarg)
invoke proofarg "$proofarg" submit --proof proof
