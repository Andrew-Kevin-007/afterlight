# Afterlight

Afterlight helps Stellar custodians rehearse what happens to a classic account
when its signing key becomes unsafe. The first exercise asks which keys could
meet the account's recovery threshold at a trusted ledger checkpoint.

## Run the offline exercise

Use Rust 1.93 or newer from the repository root. No wallet, environment
variables, testnet funds or private keys are required.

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
the signer rules and shared byte layouts.
