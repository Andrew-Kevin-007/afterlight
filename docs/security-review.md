# Afterlight security review notes


## Internal release audit, 23 December 2026

**Decision.** Release the public read-only wallet review and disposable Testnet drills. Keep Mainnet account locks, spending and recovery disabled. This is a builder review. It does not certify cryptographic security, provide an independent audit or establish production custody readiness.

### Findings and fixes

| Finding | Change | Evidence and residual risk |
| --- | --- | --- |
| A browser-bound key can disappear with its profile. | A separate browser can relay the public, preauthorized signer change. Setup offers verification of a dedicated Testnet wallet. | A fresh third profile activated the backup without storing a key. A separate surviving browser paid. No end-to-end extension restore was tested. Losing every copy of the selected key is still fatal. |
| Storage could expire before a planned exit. | Check code hashes and storage lifetimes for the account and three verifier components before disabling the original signer. Require 100 ledgers of storage margin. | Eight entries were extended on Testnet. This operational buffer is a demo choice. It cannot guarantee availability. |
| A disabled master can sign an off-chain login. | Review remains read-only. Require positive master weight and a valid session for opt-in counts. Recheck the session after the Horizon read. | An inactive key now contributes zero to usage. Positive weight need not meet the spending threshold. Counts describe wallets and reviews only. |
| The SDK dependency tree pinned Axios 1.20.0. | Override Axios with 1.23.0 in the Node application and lockfile. | npm audit reported zero advisories after the change. The browser loads the separate default integrity-pinned SDK bundle. Local cargo-audit and llvm-cov were unavailable. |

### Evidence

- [Setup](https://stellar.expert/explorer/testnet/tx/66b5ce552ae2a29b1d6e80ffa60f8d38cde1acc63d4f990d7d844e19dfeb2f23), [public activation](https://stellar.expert/explorer/testnet/tx/b396b9eddff312949dec62c99267552447022b6d7e3bf4a25636ec50fdc9f45a) and [standby payment](https://stellar.expert/explorer/testnet/tx/9eeb124ae9511fb2c59795c6a4443eab7f2f9d224f8963fc4becddee15aabe78) came from three isolated browser profiles. The setup profile was destroyed before activation. The third profile used no private signer. The standby profile retained its own key.
- The [storage transaction](https://stellar.expert/explorer/testnet/tx/12ee70b3fddc2bb60486e2683afcd6d3bf2a85d5c3c7fb5416d613bdb7e3ec94) at ledger 6396849 covered eight entries. At ledger 6399363, all eight reported a lifetime through 6526849. The sample allowance still expires at 6399575. The restore command correctly skipped submission because nothing was missing. Actual restoration from archival remains untested. See [Stellar storage behavior](https://developers.stellar.org/docs/build/guides/storage/choosing-the-right-storage).
- Checked Rust formatting, Clippy and workspace tests, six account contract tests, 682 JavaScript tests, 12 local signer-policy predictions, six policy mutations, browser layouts and controls, native proof and replay checks, and archived transaction evidence. The first local native proof attempts lacked available memory. An isolated retry passed. The recorded payroll browser run verified 13 included transactions.

The first public deployment served the entire payroll recording for a range request. The corrected Cloudflare Worker route passed the published release check across all nine pages and 118 assets, including byte ranges. A regression test now checks the routing configuration and handling of every published video.

### Release blockers

1. Independent contract, proof and key custody review with remediation and retest.
2. Real-duration renewal, recovery after actual archival, interrupted sequences, fee changes and failed submissions. Storage extension does not renew asset authority. A preauthorized exit depends on its exact sequence.
3. Independent recovery credential custody, tested external wallet restoration and an exit client that can sign on behalf of the original address. A classic standby key has full authority after activation.
4. An existing-account migration and exit plan covering reserves, liabilities and unrelated authorizations. Demo limits apply only to spending through the specified contract. No irreversible Mainnet migration was attempted.

## Review handoff, 23 December 2026

Mainnet supports wallet message login and read-only signer review. Fixed payroll and replacement keys are limited to disposable Testnet accounts. No independent audit has been completed.

- Compare the account Wasm with drill/payroll-deploy.receipt.json. Review verifier pinning and proof binding in web/continuity.mjs and web/account.mjs. Run node drill/payroll.mjs verify web/payroll.receipt.json while RPC history remains available.
- Review transaction ordering. Equal invoice rows are independent approvals. Fixed rows are executable immediately, including while frozen. Check failed transfers cannot mark a row paid, discretionary spending cannot consume reserved amounts, and epoch changes retain spent budget.
- Run node scripts/live-device.mjs --testnet after building the site. It uses two browser profiles, leaves the receiver page, restores its request and closes the original browser before recovery. The final test payment is limited to the single expected daily nonce.
- The optional Testnet key is non-exportable through WebCrypto. Scripts on the same origin or users of this browser profile could still use it. Removing the stored record leaves existing tab handles alive. Test eviction, concurrent tabs and device loss. The original proof file is required.
- Check service/worker.mjs, web/login-message.mjs and web/onboard.js for consent, signature scope, expiry and logout. Settings downloads are unsigned local references. The comparison covers active Ed25519 signers, thresholds and other signer count only.

### Open before real custody

The 30-ledger Testnet exercise in scripts/live-exit.mjs covers loss of the first profile and a post-expiry payment. Its standby Ed25519 signer has full spending authority after activation. The exit depends on an unchanged sequence, a surviving standby profile, a usable transaction fee and an exit code saved in advance. It cannot rescue an already lost account. Validate total device loss, real-duration renewals, archival restoration and exit under failed or delayed submissions. Quantify external allowances and account liabilities before claiming a wallet-wide bound. Obtain independent review of contract, proof system, signer transitions and web origin. Record findings, remediation and retest evidence here.

## Earlier review

Reviewed 17 December 2026 for the disposable testnet exercise. This is an
implementation review by the builder. Independent production review remains open.

## Evidence and authorization

- **Envelope substitution.** Stellar transaction IDs exclude decorated
  signatures. A modified signature once passed the ID check. The archive
  verifier now checks the signature and hint for each ordinary transaction
  source and operation source. It checks the freeze's signed payload separately.
  A test changes signature bytes without changing the ID and requires rejection.
- **Wrong deployment.** The verifier recomputes the registry address from the
  signed deployment preimage, checks the executable against the uploaded Wasm
  and compares the account, canary and three committee keys.
- **False success.** The verifier rejects invented steps, relabeled simulation
  outcomes, duplicate transaction IDs and missing committee evidence. The
  archived result bytes and snapshots are local records. Confirm inclusion
  separately with Horizon while testnet history exists.
- **Proof reuse.** The testnet exercise generated a fresh seed proof. Changing
  the target or proof bytes failed local verification. The contract rejected
  duplicate committee indices and a second claim in RPC simulation. The
  reference model rejected reuse on the same in-memory state. Reconstructing
  the model resets that state.
- **Frozen funds.** The freeze intentionally removes spending authority. An
  early removal of its preauthorization defeats it. The recorded failed case
  demonstrates this race. No release of classic funds occurs in this project.

## Key custody and trust limits

Only use disposable accounts. Node creates the drill keys, signs locally and
passes a binary seed to a short-lived Rust child over stdin. Rust zeroizes
the input buffer. Copies in library internals, process memory, paging and
crash dumps can persist. Do not pass a wallet seed to these commands. Run
from a trusted checkout. The native executable and its environment are part
of the trust boundary.

All committee keys and the trigger are controlled by one operator. Two
signatures demonstrate threshold enforcement, with no operational independence.
The verifier depends on an externally trusted checkpoint. A committee can
attest a false statement or refuse to act. The pre-enrollment and proof
receipts are separate. The exercise checks that their successors agree.
The contract alone cannot settle conflicting successors or check a classic
account's historical signer configuration.

## Browser release review

The builder checked these boundaries on 19 December 2026. The browser test
uses an isolated extension simulation. Real-extension and independent review
remain open.

- A wallet message proves control of the address key at one point in time.
  The public ledger determines whether the key has weight. A disabled master
  key now produces an explicit warning, and an unsuccessful refresh marks
  permissions unconfirmed while preserving the earlier review.
- The signing SDK loads on demand. The build checks the exact published
  SHA-384 digest against the browser integrity pin. Confirm changes to both
  the lockfile and the pin in any SDK update.
- Before publishing, verify the [release checklist](deployment.md) and
  reproduce the signature cancellation, network change, wrong signer,
  replay, outage and disabled-key tests in `scripts/browser-test.mjs`.
  Check the static host serves the tested files without third-party scripts.
- For independent review, record reviewer, date, commit, environment, scope,
  findings, disposition and retest result. Omit private account material.
  A passing automated test cannot establish independent approval.

## Independent review scope

Before any production use, have an independent reviewer inspect the
checkpoint trust source, disabled and rotated keys, conflicting successor
claims, committee custody, signer consumption after a failed freeze, registry
expiry and loss of keys during enrollment. Review the exact Wasm digest and
pinned proof dependency. Keep any production release blocked until those
findings are resolved.
