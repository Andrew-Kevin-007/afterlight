# Afterlight security review notes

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

## Independent review scope

Before any production use, have an independent reviewer inspect the
checkpoint trust source, disabled and rotated keys, conflicting successor
claims, committee custody, signer consumption after a failed freeze, registry
expiry and loss of keys during enrollment. Review the exact Wasm digest and
pinned proof dependency. Keep any production release blocked until those
findings are resolved.
