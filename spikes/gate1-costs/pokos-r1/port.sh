#!/usr/bin/env bash
# Gate 1d: copy the verify path of the pinned PoKoS crate into a Soroban contract crate.
# Usage: port.sh [clone_dir]   then build in <clone_dir>/wasmverify
set -euo pipefail
commit=b86c9a2c86524e8c0c9f8e23f3acafb2061ac20b
here=$(cd "$(dirname "$0")" && pwd)
clone=${1:-${TOOLS_DIR:?set TOOLS_DIR to the toolchain folder}/src/g1-pokos}
[ -d "$clone/.git" ] || git clone -q https://github.com/solana-program/ed25519-pokos-program "$clone"
git -C "$clone" checkout -q "$commit"
out=$clone/wasmverify
mkdir -p "$out/src"
cp "$here/Cargo.toml" "$out/"
cp "$here/src/lib.rs" "$out/src/"
mkdir -p "$out/tests" && cp "$here/measure.rs" "$out/tests/"
mkdir -p "$clone/prover/examples"
cp "$here/fixtures.rs" "$clone/prover/examples/g1_fixtures.rs"
# The prover crate is std: give its files the alloc names the prelude no longer has.
use_alloc() { awk '!done && !/^\/\/!/ { print "use alloc::{vec, vec::Vec};"; done = 1 } { print }'; }
use_alloc < "$clone/prover/src/stark/encoding.rs" > "$out/src/encoding.rs"
# config.rs: drop the prover-only OS randomness and the test-only settings profile.
sed -e 's/Self::Fresh => rand::make_rng(),/Self::Fresh => unreachable!("verify only"),/' \
    "$clone/prover/src/stark/config.rs" | sed -e '/^#\[cfg(test)\]$/{N;/\nmod security;/d}' | use_alloc > "$out/src/config.rs"
cp "$clone/Cargo.lock" "$out/Cargo.lock"
