# Afterlight

Afterlight helps Stellar custodians rehearse what happens to a classic account
when its signing key becomes unsafe. Can an outsider freeze a healthy account?
If a freeze succeeds, who could recover it?

## Replay a recorded freeze

Use Rust 1.93 or newer from the repository root. No wallet, environment
variables, testnet funds or private keys are required.

```sh
cargo run --locked -p lb-cli -- replay
```

The replay rebuilds a freeze transaction in Rust from the
[JavaScript experiment's recorded inputs](spikes/gate2-freeze/evidence-trigger.json).
It checks the transaction hash against both installed preauthorizations.
The recorded testnet run rejected three attempts with missing or incorrect
signatures. With the trigger signature alone, the same transaction succeeded
at ledger 6278614. The account retained 9,994.9999700 XLM and lost spending access.

The replay checks local evidence for consistency. It does not contact Stellar,
verify historical signatures or submit transactions. The
[inspector](crates/lb-chain/src/lib.rs) separately checks an unsigned envelope
against trusted account entries. Its tests cover signer drift, sequence changes,
unexpected operations and insufficient trigger funds. An attacker who removes
the preauthorization before the trigger can still prevent a freeze.

## Assess recovery weight

```sh
cargo run --locked -p lb-protocol-ref --example assess
```

The example uses a synthetic account with a disabled master key and two
additional signers. The master contributes zero weight. The first signer
contributes two and the second adds one, meeting the required three.
Repeated candidates count once. Even a zero threshold requires positive
weight in this model.

## What the result means

The calculation assumes a trusted checkpoint and hypothetical control of
the listed keys. It cannot detect changes made before that checkpoint.
It does not verify ownership, freeze funds or restore access.

The [experiments](docs/gates/results.md) cover separate testnet and native
checks. A frozen classic account would still need protocol support to regain
access. Recovery would not reverse transfers.

See the [recovery plan](docs/superpowers/plans/2026-12-17-afterlight.md)
for the next milestones. Run `cargo test --locked --workspace` to check
the replay, freeze checks, signer rules and shared byte layouts.
