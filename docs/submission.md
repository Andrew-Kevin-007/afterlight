# Afterlight

**An emergency freeze drill for Stellar custodians who need to preserve an existing account and its issuer-approved trustline.**

## The problem

A custodian suspects a signing key is compromised. Moving the tokens to
a new address may require the issuer to authorize another trustline.
Can the custodian keep the assets at the original address and stop the old
key from spending them? How much does the order of operations matter?

## What we built

Afterlight runs three accounts through the same incident on Stellar testnet.
Each starts with 1,000 LFUND. Two accounts install a preauthorized freeze
that requires a signed trigger. One also registers a post-quantum successor
with a Soroban contract before the incident.

The ordinary account loses all its LFUND. On the second, the freeze executes
in time. Stellar rejects a payment from the compromised key and the authorized
trustline survives. On the third, the attacker removes the freeze signer
first and transfers the tokens away. That failure shows operators exactly
where the protection ends.

A custody team can use the drill to rehearse its response, inspect which
signer changes defeat containment, and decide who should hold the trigger.

## Walkthrough

[Watch the silent demo](afterlight.webm) or open the [dashboard](../out/example/index.html) locally.

| Time | What to look for |
| --- | --- |
| 0:00 | Compare the three starting balances and signer arrangements. |
| 0:06 | Only one account still holds 1,000 LFUND. |
| 0:13 | The pre-enrolled successor proves control of its ML-DSA-65 key. |
| 0:19 | Follow the four ledger receipts from enrollment to quorum. |
| 0:29 | Inspect confirmed operations, then the two failed submissions. |
| 0:41 | Review the four simulation refusals separately from ledger history. |

## What the evidence establishes

[DRILL KEY] [SIMULATED CAPABILITY] Disposable keys signed the attacker
transactions. No cryptographic break occurred.

[COMMITTEE] One operator ran both members. A native verifier checked seed
knowledge off-chain. The contract checked the two ML-DSA signatures.
The [quorum receipt](https://stellar.expert/explorer/testnet/tx/82da74bf6efb1fb2e38ade51611c34b6538e8d2daa9871cbc8a539112e722a46)
records that decision.

[REFERENCE IMPLEMENTATION] Spending remains locked. A local model explores
delegation after Ed25519 retirement. An independent security review and a
protocol change would be needed before relying on that recovery path.

[Run the drill](../README.md#how-to-run) · [Verify evidence](../README.md#verify-the-evidence) · [Review assumptions](security-review.md)
