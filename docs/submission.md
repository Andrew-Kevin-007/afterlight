# Afterlight

**Can your team still pay after losing a key? Can it replace that signer?** Afterlight helps a Stellar account holder answer both questions and test the answer without changing the account.

## The problem

A ledger can show three signers. It cannot tell you that two keys live on one laptop. Losing that device can put payroll out of reach. A thief who gets both keys might be able to pay from the account before the team can respond.

## The demonstration

1. [Open the three-key example](../web/access.webm). Remove one signer. Payments still work, while a signer change falls short. Put the two remaining keys on one device and test a theft.
2. In the wallet console, read a public G address or prove possession of a key with a short-lived signed message. Assign keys to devices privately. Pick a single-device loss or theft to inspect both sides.
3. Recreate the weights with disposable keys. In our 18 December test, the [payment reached ledger 6318898](https://stellar.expert/explorer/testnet/tx/d85dcc9096474ed732d28b17adbed3953fbf82974b8406881f453cbfe3b2602b) and the signer-setting operation failed with `op_bad_auth`.
4. [Follow the freeze race](../web/freeze.webm). All three test accounts start with 1,000 LFUND. The ordinary account and the one whose freeze signer was removed both empty. Only the account frozen in time keeps its tokens and issuer-approved trustline. The old signer’s next payment fails.

The public app performs no mainnet transactions. A full native exercise adds evidence of successor control. Spending remains disabled.

## Offline native replay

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
