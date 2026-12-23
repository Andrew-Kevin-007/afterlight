# Afterlight security review notes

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
