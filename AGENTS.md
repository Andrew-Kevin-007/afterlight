# Afterlight | Technical review guide

Stellar Hacks · Full Orbit · Stellar Testnet · [Project overview](README.md) · [Video walkthrough](https://youtu.be/H93pFK9fLrY)

**Can an employee receive a payment while the treasury has no active spending controller?** This guide follows one payment through the contract, the Stellar ledger and a second client. All write demonstrations use disposable Testnet accounts. Mainnet inspection is read-only.

## How to run

| Review path | Start here | Evidence |
| --- | --- | --- |
| Inspect the submitted run | [Evidence explorer](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet) → **Check all 32 saved records** | Five receipts checked against bundled history. No wallet or network submission. |
| Query Stellar independently | [Independent collection](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) or the CLI below | The public history available at review time. Missing records limit the conclusion. |
| Reproduce the handover | [Fresh named invoices](https://afterlight-stellar.afterlight-stellar.workers.dev/incident/?live=1#linked) → [two-browser procedure](README.md#payment-flow) | New public Testnet transactions after confirmation. Requires Friendbot, Stellar RPC and Chromium with WebCrypto ML-DSA-65. |

For a local review, run the following from the repository root with Node 26 and npm. The preview requires no environment variables, wallet or API keys.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/preview.mjs
```

Open [the local explorer](http://127.0.0.1:4191/testnet). In a second terminal, the first command tests saved evidence offline. The second queries public Testnet history for the two-row payroll.

```sh
node --test drill/receipt-history.test.mjs
node drill/payroll.mjs verify web/independent.receipt.json
```

## How to read the result

Follow [the original receipt](web/independent.receipt.json) in ledger order. The test fails if an additional transfer appears on retry, if the waiting controller can spend freely, or if activation replenishes the discretionary limit.

| Testnet ledger | Observation | Interpretation |
| --- | --- | --- |
| [6,461,957](https://stellar.expert/explorer/testnet/tx/3360c40006efb2f8c2a8e7f84f09b3f2bfcad3a62eab28c6da0ea54321f81bd1) | Recovery enters epoch 1 with 150 test XLM outstanding. | Flexible spending falls from 89 to zero. |
| [6,461,960](https://stellar.expert/explorer/testnet/tx/e55cccadde560e3a96146614a249bbe48175914be8f9eb630a72646238f6b2c6) | A second source pays the fee for invoice B. | Compare the asset transfer with the original terms. The principal comes from the treasury. |
| [6,461,962](https://stellar.expert/explorer/testnet/tx/d2283dfc221d2d1dfc47702df4521139f387d02c9d77e30af18178a67966699b) and [6,461,963](https://stellar.expert/explorer/testnet/tx/edd99f54cd47d328be9afc831a40e622b30ecb35d80a486b58c30e5350c27541) | Both retries return false. | Neither retry transfers principal. Relays can still incur fees. |
| [6,461,971](https://stellar.expert/explorer/testnet/tx/56ecaa73b4b6819eb90f9e80de4db0e910926a5f03d710897980529b951ed45c) | The replacement activates with 89 available. | The earlier 11 of discretionary spending still count against the original 100. |

The ledger establishes transaction order, source accounts and transfers. The [isolation harness](drill/portable-live.mjs) separately tests loss of the website. Neither proves the identity of the person operating a browser. The incident replay, failure projections and local benchmarks are labelled separately from fresh Testnet activity. [Evidence limits](docs/archive.md) · [Measurements](docs/benchmarks.md)

## Repository structure

Four component READMEs cover the main integration boundaries. Start with the one that owns the financial decision under review.

| Component guide | Implementation | Responsibility |
| --- | --- | --- |
| [Recovery account](contracts/account/README.md) | [Rust entry points](contracts/account/src/lib.rs) | Daily orders, grant usage, recovery and the payroll reserve |
| [Commitment registry](contracts/commitments/README.md) | [Registry contract](contracts/commitments/src/lib.rs) | Funding, identity conflicts, settlement windows and refunds |
| [Portable client](portable/README.md) | [Relay SDK](portable/continuity.mjs) | Inspect and collect without the operator website |
| [Agent service](integrations/agent/README.md) | [HTTP demonstration](integrations/agent/demo.mjs) | Custom HTTP 402 exchange between deterministic clients and a local service. Stellar verifies transfers. Service delivery is checked separately. |

The root [Rust workspace](crates/) includes [shared encodings](crates/lb-crypto/). The [Soroban contracts](contracts/) have separate workspaces. The [browser](web/), [Cloudflare Worker](service/) and [Node tools](drill/) provide the interface, delivery and test harnesses. [Experiments](spikes/) document earlier designs outside the workspace.

## Critical handoffs

Read the [payment flow](README.md#payment-flow) before modifying an interface. The table identifies the producer, consumer and observable condition at each boundary. H5 and H6 describe alternative settlement paths.

| Step | From → to | Required condition |
| --- | --- | --- |
| H1 · Approval | Treasury → payroll contract or registry | Fix the asset, recipient, amount and window. Keep the original row index or business ID for reconciliation. |
| H2 · Preparation | Classic account → Soroban | Verify the payroll allowance or funded escrow before disabling the original signer. A public reference contains no signing authority. |
| H3 · Recovery | [Browser prover](web/account-proof.mjs) → [verifier](contracts/stark-verifier/) | The replacement key and account context must match the proof. Proof generation alone leaves the controller unchanged. |
| H4 · Freeze | Account → delegated apps | Accepted recovery advances the epoch. Old grants fail and discretionary spending stays blocked while pending. |
| H5 · Row | Relay → payroll contract | A paid bit and reserve update accompany the asset transfer. Failed transfers roll back. A paid row returns false on retry. |
| H6 · ID | Relay → registry | A funded ID can become paid inside its window or refunded to the treasury after expiry. Both states are terminal. |
| H7 · Activation | Caller → account | Anyone may call `finish` once both [ledger and time conditions](contracts/account/src/book.rs) hold. Only the committed replacement takes control. |
| H8 · Reconciliation | Stellar → [receipt verifier](web/verify-account.mjs) | Match the contract call, outcome and asset movement before marking the invoice paid. Keep incomplete evidence visible. |

Recovery can also end through `refuse`. The stop code restores the prior daily controller, advances the epoch again and disables further proof recovery. This branch does not reactivate old app grants.

## Troubleshooting

Start with the last observable result. Save the public transaction hash and ledger, if available, before repeating any write.

| Symptom | First component to check | Next action |
| --- | --- | --- |
| Local preview returns 403 or 503 | [Preview server](drill/preview.mjs) | Use the exact host `127.0.0.1:4191` for 403. Rebuild the static site for 503. |
| Recovery cannot start | [Key creation](web/account-keys.mjs) and [proof worker](web/account-proof-worker.mjs) | Check browser ML-DSA-65 support and worker loading. Keep the original tab open to preserve temporary keys. |
| Funding or submission timed out | [Testnet transport](web/account-transport.mjs) | Separate a Friendbot failure from a submitted transaction. Query the hash and refresh contract state before considering another submission. |
| Read crossed ledgers | [Linked reader](web/linked.mjs) | Refresh the read. The client requires a consistent snapshot of both contracts. |
| Transaction succeeded but the recipient balance did not change | [Settlement](contracts/account/src/lib.rs) | Check the returned boolean, paid bit and transfer event. A retry can succeed without moving principal. |
| Import reports a conflict | [Registry](contracts/commitments/src/lib.rs) | Compare stored terms with the source invoice. Changing the ID to bypass the conflict can pay the same debt twice. |
| Activation is early | [Account clock](contracts/account/src/book.rs) | Compare the closed ledger and its timestamp with both readiness thresholds. Local wall time alone is insufficient. |
| Saved evidence passes and live history is missing | [Archive guide](docs/archive.md) | Report the saved result separately. Check retention or a Testnet reset, then run a new disposable example if fresh evidence is required. |

For a reproducible issue, include the route, browser or Node version, network, contract address, public hash and expected versus observed outcome. Omit private keys, recovery material and personal payroll data. Use [private security reporting](SECURITY.md) for vulnerabilities.

## Contributor requirements

Read the design in `docs/superpowers/specs/` and the plans in `docs/superpowers/plans/` before changing protocol behavior. `docs/gates/results.md` records the experiments.

### Build and test

Use Rust 1.93 or newer with edition 2024 and Node 26. Run commands from the repository root. The README lists the full set of checks. Before each commit run:

- `cargo fmt --check`
- `cargo clippy --workspace --all-targets -- -D warnings`
- `cargo test --workspace`
- `cargo test --locked --manifest-path contracts/account/Cargo.toml --lib` after a contract change
- `node --test drill/*.test.mjs`
- `python scripts/mutations.py` after a change to spending or recovery rules
- `python scripts/scan.py`

CI requires 80% line coverage of the root workspace.

### Style

- Plan the change first. Add no unneeded files, components or dependencies, and use free tools only.
- Follow rustfmt. Unsafe code is forbidden. Use `unwrap()` only in tests.
- Keep shared encodings in `lb-crypto`, with fixed-width fields in big-endian order. A layout change needs a test of the field order, the bytes and the total length.
- Give each test a descriptive `snake_case` name and group integration tests by behavior.

### Commits and pull requests

- Work on a branch. Keep commits focused, in the form `<type>: <description>`.
- A pull request explains the behavior change and lists the checks that ran. Flag changes to authorization or recovery for security review.

### Security

- Keep private keys, Testnet keys included, in `.afterlight/` (legacy `.lifeboat/`) or the Stellar CLI key store. Never put them in commits, logs or drill output.
- Never use Mainnet funds or a real account.
- Get the owner's approval before installing tools, pushing, publishing or deploying.
- Use the `cf` CLI for Cloudflare. The project has no Wrangler configuration.
