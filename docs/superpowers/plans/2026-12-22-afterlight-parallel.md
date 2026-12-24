# Afterlight • One account, one spending limit

**Working agreement for 22–28 December.** Keep the [live handover](2026-12-21-live-handover.md) available until the replacement passes its own Testnet checks. Read the [approved design](../specs/2026-12-16-lifeboat-design.md), [recovery plan](2026-12-17-afterlight.md) and [gate results](../../gates/results.md) before changing protocol behavior. This is an experimental path for disposable Stellar Testnet accounts. It does not authorize a mainnet lock.

> How much can all these keys spend right now?

Show the amount, the account and the ledger together. Let the visitor make a payment, give other keys access, queue a larger payment, take back control and retry. End with a **successful payment from the same G address**. Show what already left throughout the run. Recovery cannot undo a settled transfer.

## Ownership

**Handoff update, Dec 22.** Both workstreams are now integrated on `feat/afterlight-exposure`. The original split below is historical. See the [account interface, build and measured limitations](../../../contracts/account/README.md) and [Testnet evidence](../../../README.md#what-the-ledger-proves). The browser experiment is scoped to a disposable native-asset account. The renewal and exit experiments run separately. No public website deployment or mainnet launch is part of this handoff. A public site was deployed later; see the README.

| Owner | Files | First delivery |
| --- | --- | --- |
| Opus • contract and proof | `contracts/account/**`, `contracts/stark-verifier/**`, prover sources under `contracts/`, `crates/lb-crypto/**` for shared layouts, root Cargo files if needed, `web/account-proof*.mjs`, `web/account-keys*.mjs` and their worker sources | Reproducible verifier build, public contract interface, one valid disposable browser proof and a rejection test. Deliver these before delegation. |
| Astra • architecture, network and product | `web/account.mjs`, `web/account-transport.mjs`, `web/exposure.mjs`, remaining web files, `drill/**`, `scripts/**`, build, CI, receipts, README and this plan | Exposure rules and tests, fresh-account setup, renewal and exit experiments, browser flow and independent ledger checks. Own all Testnet submissions and integration. |

Work on `feat/afterlight-protocol` (Opus) and `feat/afterlight-exposure` (Astra) from the shared planning commit. Commit only owned paths. Exchange local commit IDs after each delivery. Keep the original scratch files and test snapshots intact. Avoid blanket staging, cross-branch edits, private material, generated test snapshots and copied build trees. No deployment or public push as part of this split.

## First exchange

1. **Opus** puts a short interface table and build command in `contracts/account/README.md` before completing the implementation. Include argument and return types, duration units, error codes, events, build profiles, artifact paths and hashes. Start with the prototype's `state`, `order`, `context`, `pay`, `release`, `recover`, `finish` and `refuse`. Specify how to read remaining instant capacity and identify every current waiting payment. The prototype's `state()` alone omits both. A missing or stale page must be detectable.
2. **Opus** supplies the browser proof and signing adapters. Use opaque in-memory key handles. Give Astra public keys, signatures, proofs, context bytes and public test vectors. State what gets transferred to the worker. No secret in a URL, server request, receipt, log, browser storage or repository. Never ask a visitor for a funded wallet secret.
3. **Astra** owns the browser session methods `open`, `lock`, `pay`, `release`, `recover`, `finish`, `refuse` and `state`. Add delegation after its contract tests pass. One adapter translates the contract interface for the entire site and runner. Return public evidence with each action, including network, G address, contract, asset, result, transaction hash when available, ledger when included, and the refreshed state. Reconcile an unknown submission before retrying.
4. **Both** check one real payment and one recovery context byte for byte across Rust and JS. Pin network, account, contract, epoch, action and replacement key where applicable. Version an incompatible change explicitly. No separate client-side encoding guessed from the UI.

## What the number means

**Astra** computes a conservative upper bound for one asset at one confirmed ledger. **Opus** enforces the shared instant budget and invalidates old authorizations in contract state. Use integer base units throughout. Send decimal strings over JSON. Display XLM for native Testnet payments. Keep other assets separate.

- Assume the daily key and all its delegates are compromised. Count remaining shared instant capacity once, plus every distinct, unreleased, current-epoch payment already eligible for release. Count an eligible renewal in the available allowance if it can expand spending at that ledger. Bound the managed result by the effective allowance and available funds.
- Add independently usable spending routes only once, then cap the total at available funds. A fresh, controlled demo account allows a complete history. For an existing account with unverifiable prior approvals, signers or other paths, show **Account total unknown**. An independently verified Afterlight-only figure may remain visible with that label. No green zero for missing evidence.
- Require consistent ledger, account, asset and epoch across reads. Refresh on a new ledger, pending action or expiry. Show the next release separately. An immediate amount says nothing about tomorrow. Test a rolling 24-hour instant limit across the boundary before making a daily claim. Delayed releases are a separate spending path.
- Preserve spending history through recovery and renewal. A replacement key inherits the remaining instant budget. Test duplicate payment IDs, retries and release races. A settled payment must never be counted as pending or executed twice.

| Example at a confirmed ledger | Expected result with ample funds and allowance |
| --- | --- |
| Fresh account with 100 XLM instant capacity, no other routes | At most 100 XLM |
| 10 XLM paid and 1,000 valid grants sharing the budget | At most 90 XLM |
| Another 300 XLM waiting, before eligibility | At most 90 XLM now, 300 XLM waiting |
| Same order ready and unreleased, unchanged instant budget | At most 390 XLM now |
| Recovery confirmed first, all those routes disabled | 0 XLM through the old permissions, 10 XLM already sent |
| Same recovery with an independent 25 XLM approval | Up to 25 XLM remains exposed if that is the only additional route |
| Missing approval history or inconsistent read | Account total unknown |

## Parallel schedule and acceptance

| Target | Opus | Astra | Evidence needed to continue |
| --- | --- | --- | --- |
| Dec 22 | Check the six-file verifier patch on the isolated copy. Build the helpers and verifier, pin dependencies, publish the interface locally. | Test exposure arithmetic and uncertainty. Prepare disposable Testnet funding, signer inspection, allowance expiry and exit checks independently of the verifier. | A clean build and a client-readable interface. Root Cargo tests alone do not exercise the nested workspaces. |
| Dec 23 | Deliver browser proof generation and one-key account contract. Include valid, stale and wrong-context tests. | Verify a browser-made proof on Testnet, check a rejection and record the actual cost. Begin the page with live account data. Run the short-expiry renewal experiment separately. | A confirmed verifier transaction and a reason for rejection. If verification fails, keep the working demo live and diagnose before promising recovery. |
| Dec 24 | Enforce shared spending, waiting, one-use release, epoch change, cooldown, finish and stop-code behavior. Check replay after finish and refusal. | Verify the lock on a disposable account, pay 10, queue a larger payment, recover, retry, finish and pay again from G. Capture before and after state. | A fresh run with ledger evidence. Test release first and recovery first. Keep the completed debit in the first case. |
| Dec 25 | Add independent grants with unique IDs, per-grant counters, asset scope, cumulative cap and expiry. Enforce the global budget across all of them. | Issue and count real grants. Try distinct delegates before and after recovery, including one previously unused. Check a separate account where the stop code is used. | Prove two keys can use their own first counter. Prevent collisions in queue IDs, cap bypass, replay, reactivation and expiry errors. |
| Dec 26 | Measure recovery with 3 and 200 waiting payments and separately with 1,000 grants. Test local archival and restoration. | Finish the live permission view, receipt verification, independent exit, phone and accessibility checks. | Report counts issued, tested and settled separately. Record actual reads, writes, fees and timing. Label local results as local. |
| Dec 27–28 | Reproduce builds from clean sources, document provenance and fix contract defects. | Review both branches, run the combined tests twice from fresh accounts, verify the film and update the landing page, README and judge instructions. | Keep only demonstrated claims. Ship the smaller verified flow if scale or long-term renewal remains open. |

## Three independent recovery checks

1. **Taking control.** Confirm the classic master weight, thresholds, signers, contract identity and allowance after setup. Reject stale permissions and payments during recovery and after completion. A zero during the wait is only a freeze. A new payment from the original address proves restored spending.
2. **Stopping an unwanted recovery.** The scratch `refuse` path restores the old daily key and disables further proofs. Show that consequence. Test an independent safe exit before claiming the owner can escape a compromised secret. Keep the stop code apart from the daily key. Do not describe the safety file as harmless.
3. **Returning after expiry.** Test a single renewal after the master has weight zero, then two in sequence, a missed window, a failed included renewal, allowance exhaustion, replay and exit. Verify the note cannot pay anyone, change spender, refresh the spending limit or revive a revoked grant. Check the full proposed schedule against signer slots, reserves, sequence and expiry constraints. A normal prior signature alone is insufficient evidence. [Stellar distinguishes transaction preauthorization from contract authorization entries](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig). Test [archived contract state](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival) separately. A short allowance expiry does not prove years of unattended recovery.

## Release checks

- Run `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace` before each commit. Run the corresponding contract checks inside each changed nested workspace and verify the actual Wasm builds. Check coverage for the workspace and report gaps.
- Test desktop and phone layouts, keyboard, reduced motion, slow network, refresh, fee failure, unsupported browser and retry. Show preflight rejection, submission rejection and included failure separately. Never render a local test or a recorded run as a live result.
- Keep the account and ledger visible while the permissions change. Use real counts and timings. Remove unsupported claims about quantum security, unlimited recovery, money returned or four years of renewals. Preserve the existing demo and its receipt verifier until the new run passes.
