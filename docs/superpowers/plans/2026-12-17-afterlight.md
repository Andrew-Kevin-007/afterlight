# Afterlight recovery plan

Give a Stellar custodian a repeatable exercise for a classic account holding
an issuer-authorized asset. Show who can still authorize recovery, what a
freeze preserves and what is already lost.

This order supersedes the [original backlog](2026-12-16-lifeboat.md).
Keep its interface details and the [design](../specs/2026-12-16-lifeboat-design.md).
Preserve the versioned `LIFEBOAT/` domains and `lb-*` packages so the
[recorded experiments](../../gates/results.md) remain reproducible.

## 1. Assess a checkpoint offline

- [x] Check shared layouts against the recorded freeze trigger.
- [x] Count distinct eligible Ed25519 keys at a trusted checkpoint. Test
  rotated keys, disabled masters, duplicates and insufficient weight.
- [ ] Decode account entries from a trusted ledger export. Reject the wrong
  network, account or ledger. Report the source and unresolved trust assumptions.

## 2. Contain a compromise on testnet

- [x] Reconstruct the gate 2 freeze in Rust and match both recorded preauthorizations.
  Run `cargo run --locked -p lb-cli -- replay` for the offline evidence check.
- [x] Inspect unsigned envelopes against account entries and reject stale signer
  sets, unexpected operations, sequence changes and insufficient trigger reserves.
- [ ] Fetch fresh same-ledger account entries and network settings. Verify the
  trigger signature before submitting on testnet. Recheck state after inclusion
  because a failed transaction can consume the preauthorization.
- [ ] Compare an ordinary account, a successful freeze and a signer removed
  before the trigger. Record transaction results, balances and trustlines.

## 3. Demonstrate ownership and recovery limits

- [ ] Bind seed proofs to the account, checkpoint configuration, network,
  successor, epoch and nonce. Reject tampering, replay and mixed claims.
- [ ] Distinguish native verification and committee attestations from testnet
  execution. Only the protocol reference may model restoring authority.
- [ ] Apply recovery to current state. Preserve surviving trustlines and never
  restore spent balances. Show how a compromised checkpoint can mislead.

## 4. Package the exercise

- [ ] Run from a clean checkout. Publish a local report with verifiable
  evidence and explicit simulation labels. Check secrets, coverage and
  mutation results before release. Keep the dashboard and extra signers
  behind the working recovery exercise in priority.
