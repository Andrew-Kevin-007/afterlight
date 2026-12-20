# Afterlight

**Signer assurance for Stellar.** Can your team still pay after losing a key? Can it replace that signer? Afterlight answers both, writes the smallest fix, blocks a signer change that would make things worse, and rehearses the answer on testnet without touching your account.

## The problem

A ledger can show three signers. It cannot tell you that two keys live on one laptop. Losing that device can put payroll out of reach. A thief who gets both keys might be able to pay from the account before the team can respond. Vaults hold the money. Nothing in the usual tools checks whether the team survives a lost, leaked or replaced signer.

## What it is

- **Detect and simulate.** A compiler checks every combination of lost and stolen devices (up to 4,096 for 12 devices) against Stellar's signature rules and returns minimal attack paths, single points of failure and a proof when no threshold can work.
- **Fix.** Ranked repairs, exported as an unsigned transaction with a decoded preview and a SEP-7 link. Afterlight never signs or submits it. No generated fix has been submitted on testnet.
- **Block.** A pre-signing firewall judges a proposed layout or a pasted envelope as allow, warn or block.
- **Rehearse.** Recreate the weights with disposable keys on testnet and compare a payment and a signer change with the predicted outcome. A separate freeze drill races an attacker against a pre-authorized freeze.
- **Monitor and prove.** Drift comparison against a saved baseline, SEP-53 signer attestation, an exportable evidence report with a content hash, and an SDK and CLI for wallets.
- **Model what comes next.** Smart-account policy, SEP-30 recovery, post-quantum migration, guardian and family-office templates, Safe and Squads import. These are models, labelled `[SIMULATED CAPABILITY]`.

## The demonstration

Run it locally with `npm ci --prefix drill --ignore-scripts --no-audit --no-fund`, `node drill/build-site.mjs`, then `node drill/preview.mjs` and open `http://127.0.0.1:4191`. Walkthrough videos: [signers](../web/access.webm) and [freeze](../web/freeze.webm).

1. **Landing page (`/`).** Move the three keys between devices in the compiler panel. The tallies and attack paths change with each move.
2. **Lost laptop (`/review#laptop`).** Remove one signer: payments still work, a signer change falls short. Put two keys on one device and switch it to Exposed. The thief alone can pay.
3. **Fix and firewall (`/review#practice-000`, `/review#firewall`).** Read the ranked fixes and the unsigned transaction preview. Paste a set-options envelope that raises the high threshold above the total weight and watch the firewall block it.
4. **Wallet console (`/dashboard`).** Read a public G address, group keys by device and pick a loss or theft. Optionally verify one key with a short-lived SEP-53 message.
5. **Testnet rehearsal.** Recreate the weights with disposable keys. In our 18 December test the [payment reached ledger 6318898](https://stellar.expert/explorer/testnet/tx/d85dcc9096474ed732d28b17adbed3953fbf82974b8406881f453cbfe3b2602b) and the signer-setting operation failed with `op_bad_auth`. These receipts are the builder's record and are not archived in this repository.
6. **Freeze race (`/drill#proof`, `/drill#rejected`).** All three test accounts start with 1,000 LFUND. The ordinary account and the one whose freeze signer was removed both empty. Only the account frozen in time keeps its tokens and issuer-approved trustline. The old signer's next payment fails.
7. **SDK (terminal).** `node examples/check-before-signer-change.mjs` prints a `block` verdict offline. `node drill/afterlight.mjs check --file drill/fixtures/sdk/baseline.json --org drill/fixtures/sdk/org-shared.json` exits 3.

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

The recorded run of 17 December 2026 (run `1c32abb0-dac8-4772-9f65-abbad7bd76a2`) has 11 confirmed testnet transactions, 2 submissions rejected by Stellar and 4 refusals in contract simulation. Registry contract: `CCSZHMS53O4F6XHIEU5SEUXCFHIRL23Z57NXFERXFMIEOB3KKKTBIKA5`. The [report](../out/example/report.json) and [archived envelopes](../out/example/transactions.json) verify offline with `node drill/verify.mjs`. Last checked 20 December: 643 Node tests, 12 local policy cases and the Rust workspace tests pass, and the release check verifies all 6 routes and every shipped asset.

[DRILL KEY] [SIMULATED CAPABILITY] Disposable keys signed the attacker transactions. No cryptographic break occurred.

[COMMITTEE] One operator ran both members. A native verifier checked seed knowledge off-chain. The contract checked the two ML-DSA signatures. The [quorum receipt](https://stellar.expert/explorer/testnet/tx/82da74bf6efb1fb2e38ade51611c34b6538e8d2daa9871cbc8a539112e722a46) records that decision.

[REFERENCE IMPLEMENTATION] Spending remains locked. A local model explores delegation after Ed25519 retirement. An independent security review and a protocol change would be needed before relying on that recovery path.

Not established: that the product has users, that any team would pay, or that a generated fix works on a live account. Device and organisation maps are typed by the user and are not observed. See [pricing and funding](pricing-and-funding.md) for the untested commercial hypothesis.

[Run the drill](../README.md#how-to-run) · [Verify evidence](../README.md#verify-the-evidence) · [Review assumptions](security-review.md)
