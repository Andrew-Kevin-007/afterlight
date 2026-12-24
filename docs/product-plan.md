# Afterlight product and launch plan

> Historical plan from 18 December for the earlier signer review. See the [README](../README.md) for the current product. The wallet review now uses a [server login](deployment.md#wallet-service).

**Before a signer leaves the team, can the remaining keys still pay customers and replace that signer?** Afterlight helps Stellar wallet operators answer both questions, test their prediction on disposable accounts and leave evidence for the next review.

All targets below are proposed release criteria. Adoption and reliability have yet to be measured.

## What makes the product useful

[LOBSTR Vault](https://vault.lobstr.co/) already describes adding a second signer, spreading approvals across devices and replacing a lost phone. An operator still needs to know whether their particular keys live on separate devices and whether the same people can authorize both payments and signer changes. A public ledger can show the rules. Only the operator knows which keys fail together.

Let the operator combine those two sources in the browser. Keep the device map local. Show both sides of the same incident and let the operator put the arithmetic to a public test using fresh keys. Recheck the real account after changing custody through the operator’s normal process. The product earns repeat use if this answers a real rotation decision faster and with fewer mistakes than manual review.

## The first repeatable job

Start with operations leads maintaining classic Stellar accounts. Give the lead a review they can bring to a key rotation, an access incident or a quarterly controls meeting.

1. Open `/review` for the sample or `/dashboard` for a public G address. Record the network and observation time. Show active signer weights and the thresholds each action requires.
2. Group keys held together. Mark devices unavailable or exposed. Calculate what trusted and exposed groups can each authorize. Explain which keys are essential and which can act alone. A lost key is unavailable to the team. Loss alone does not establish attacker control.
3. With explicit consent, test the selected weights on Stellar testnet. Compare a one-stroop payment and a signer-authority operation with their predicted outcomes. Keep errors separate from rejected authorizations.
4. Export or print the review. Optionally keep one baseline in this browser. Recheck the same address and network after rotation. Highlight signer additions, removals, weight changes and threshold changes. Flag a network mismatch instead of comparing unrelated accounts.

## The 90-second judging demonstration

| Time | Demonstrate | Evidence |
| --- | --- | --- |
| 0–25 s | Start with three equal keys. Payments need two, signer changes need three. Lose one device. | The team can pay but cannot replace the missing key. Start a disposable test. |
| 25–55 s | In a second tab, show the same three keys with two on one laptop. Expose it. | The laptop alone meets the payment threshold. No threshold both blocks that device and survives its loss. Return to the confirmed payment and rejected signer change. |
| 55–90 s | Open the separate freeze exercise. Contrast the successful freeze with the attacker who removed the signer first. | The [recorded report](../out/example/report.json) and [transaction archive](../out/example/transactions.json) show 1,000 LFUND preserved in place. Spending remains disabled. |

If the network is slow, show the recorded exercise with its date and leave the live test pending. [Stellar testnet resets](https://developers.stellar.org/docs/learn/fundamentals/networks) can invalidate old explorer links. Demonstrate the offline checks in [verification](verification.md). A browser rehearsal on 18 December confirmed [a payment at ledger 6310723](https://stellar.expert/explorer/testnet/tx/d6d86856dce0814e2dce2cd695f3dc628f491af06df54de13022077886d300c9). The separate signer-change attempt returned `op_bad_auth`. A rejection at submission has no confirmation ledger. The distinguishing claim to test with judges is whether predicting, rehearsing and documenting one decision improves on a manual signer inventory.

## Architecture and trust boundaries

| Boundary | Design and failure policy |
| --- | --- |
| Read-only review | Horizon receives the selected address. Validate network, account, distinct keys and weights. Exclude other signer types visibly. A public snapshot cannot prove independent key custody. Model one group per active key and one device event at a time when assessing feasible thresholds. Overlapping backups require separate scenarios. |
| Authorization model | Count active Ed25519 weights under Stellar’s [signature rules](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig). For a self-sourced transaction also check the low threshold. [Transaction and operation sources](https://developers.stellar.org/docs/learn/fundamentals/transactions/operations-and-transactions) can differ. Threshold sufficiency does not guarantee settlement. |
| Testnet rehearsal | Pass only 1–8 weights, selected indices and medium/high thresholds. Generate disposable keys. A separate payer satisfies source authorization. Reassert the existing master weight to exercise signer-change authority. Disclose that the numeric pattern becomes public and could identify an unusual policy. |
| Evidence and privacy | Optional in-tab proof of key possession. No server login, analytics, paid infrastructure or mainnet signing. Keep the baseline optional and erasable. Treat it as an editable local record. Warn that exported addresses reveal relationships. Never request private keys. |
| Recovery research | The native exercise verifies a seed proof off-chain. One operator controls both committee members. The [testnet receipt](https://stellar.expert/explorer/testnet/tx/82da74bf6efb1fb2e38ade51611c34b6538e8d2daa9871cbc8a539112e722a46) records their verdict. Spending restoration remains a reference model subject to [independent review](security-review.md). |

## Validation and release decisions

- **17–21 December 2026.** Test weighted combinations against exhaustive small fixtures. Cover disabled masters, zero thresholds, malformed input, stale responses and inconsistent networks. Block release on any incorrect authorization claim, secret disclosure or mainnet submission path.
- **22–25 December.** Run at least 12 disposable rehearsals spanning both approvals and denials. Require every conclusive result to agree with the model. Record outages separately. If fewer than 10 complete, keep the read-only review available and mark the live test unavailable until retested.
- **26–28 December.** Ask five consenting operators to complete the sample without coaching. Target four correct explanations within three minutes and zero assumptions that a real account changed. Fix confusing wording, test the [deployment checklist](deployment.md), freeze the build and target owner submission on 28 December.
- **29 December.** Reserve for deadline checks and urgent corrections. Confirm the official countdown and public-source requirements on [DoraHacks](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) before the internal cutoff. The [saved brief](research/facts-and-sources.md) is historical.

## After the event

Interview ten wallet or treasury leads about their last actual rotation, review time, mistakes and budget owner. Compare a manual review with Afterlight on equivalent sample configurations. Alternate task order. Collect consented timings and explanations without account addresses.

Only pilot team reporting if three teams repeat a review within 30 days and two identify a buyer willing to evaluate a paid pilot. Require zero increases in incorrect conclusions and target a 25% reduction in median review time. Otherwise improve the individual workflow first. Shared storage would require a separate privacy design, access controls, deletion tests and an independent security review.
