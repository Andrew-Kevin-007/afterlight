# Verification and trust

## What the drill establishes

The issuer requires approval and can revoke it. The protected classic account
has a preauthorized transaction signer bound to an exact freeze envelope.
A separate trigger account supplies the sequence. A signed payload
precondition binds the canary key to this network and registry.

The inspector rebuilds the envelope and checks fresh account entries collected
in one RPC call. It rejects altered operations, missing authority, an uncovered
signer, a changed trigger sequence or insufficient trigger reserves. There is
a race between inspection and inclusion. A failed transaction can consume a
preauthorization. A silent attacker can remove that authorization before anyone
triggers a freeze. A compromised trigger key can cause premature lockout.

The contract binds enrollment to the original account signature, network,
registry and successor key hash. Confirmation also binds the trigger signature.
A different key or second confirmation is rejected. The recorded refusals for
these two cases are RPC simulations. They have no transaction hashes.

## Who can recover

[REFERENCE IMPLEMENTATION] The enrollment model assumes a trusted pre-break
checkpoint and a master with enough weight to authorize enrollment alone.
The classic account signature might already be compromised before enrollment.
The ledger number cannot establish when that happened. The model retires
Ed25519 and assigns the confirmed successor only to the enrolled address.
It preserves current holdings, including an empty balance. The new authority
exists only in memory. No private successor key is retained.

[COMMITTEE] The optional native path binds an Ed25519 seed proof to a network,
registry, account, signer, checkpoint digest, successor, epoch and nonce.
The demo uses the master signer, epoch 1 and nonce 1 per fresh deployment.
Two out of three local ML-DSA keys attest to a statement and proof digest
with an expiry. The contract checks the context, signer, signatures, quorum
and one-use state. It does not verify the STARK or authenticate a ledger
export. Committee dishonesty or unavailability can defeat this path. The
pre-enrollment confirmation and committee receipt are separate records.
The drill uses the same successor for both. Neither grants classic authority.

The native reference accepts distinct signer proofs weighted by the trusted
checkpoint. HashX, signed payloads and preauthorized transactions contribute no
weight. Never accept a recovery claimant's self-supplied ledger snapshot as a
trust anchor. The drill takes a local snapshot from testnet RPC. Its offline
archive can demonstrate consistency, not independent ledger consensus.

## Checks

```sh
cargo fmt --all --check
cargo clippy --workspace --locked --all-targets -- -D warnings
cargo test --workspace --locked
node --test drill/report.test.mjs
node drill/proof-check.mjs
python scripts/mutations.py
python scripts/contract_mutations.py
python scripts/scan.py
```

Build the release CLI first. The proof check needs 6 GiB free and exits 2
when that memory is unavailable. It uses a fresh synthetic account and makes
no network requests. The scanner checks tracked paths and local Git history
for common credential formats. It is a limited check, not a security audit.
The first mutation script runs a baseline and six specific checkpoint policy
changes. The second plants 27 faults in the account contract's spending and
recovery rules and 8 in the succession model. The tests must notice each one.
The manual Linux workflow also targets 80% Rust workspace line coverage.

### Windows GNU coverage

On 17 December the Windows GNU debug build exercised 427 of 461 mapped
production lines (92.62%). Both installed compilers lacked the LLVM profiling
runtime. The local fallback uses Python-enabled GDB and GNU objdump on PATH.
Run `python scripts/coverage_gnu.py` after fetching the locked dependencies.
It collects DWARF statement lines for the root workspace's Rust source files
and counts each line once across test binaries and the replay, inspect and
recover commands. Inline test modules, integration test source, JavaScript and
the separate Soroban workspace are excluded. Code with no emitted statement
location cannot be measured this way. The result is specific to this debug
build. LLVM coverage is a separate measurement and has not been run here.

See the [security review notes](security-review.md) for the trust assumptions
and the remaining independent review scope.

## Contract build

```sh
stellar contract build --manifest-path contracts/recovery/Cargo.toml
```

The deployed artifact in `contracts/dist/` has SHA-256
`58383a4f7f5047441f5ba25502c3590b5250f1078edb243adb5d9fd51fe1bedf`.
Testnet can reset and records can expire. Rebuild and review any new artifact
before updating the pinned hash in the runner and archive verifier.

The original [design](superpowers/specs/2026-12-16-lifeboat-design.md) includes
longer-term ideas. The shipped exercise focuses on classic account containment.
The experimental smart wallet, production monitoring, hosted relay and network
protocol upgrade are outside this release.
