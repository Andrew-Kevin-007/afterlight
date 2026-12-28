# Afterlight / Freeze the key. Keep payday.

[**Inspect all 32 Testnet records**](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet) · [**Open the interactive incident**](https://afterlight-stellar.afterlight-stellar.workers.dev/incident) · [Watch the new 60-second film](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-incident.webm)

An operator retires a copied key between two approved payments. Move through the seven recorded steps, check all 14 transactions directly against Stellar, then try a fresh disposable payroll. The second recipient was paid 15 seconds after recovery began. The account kept its address and its spent budget.

**Three independent experiments** explore different failures. In the [outage test](../portable/README.md), a saved HTML file paid an invoice with the operator browser closed and Afterlight blocked. In the [registry test](../contracts/commitments/README.md), a reordered import charged only the new ID. In the [metered service](../integrations/agent/README.md), an automated client paid for a second report during the freeze. The registry has its own escrow and the service uses a custom local HTTP 402 exchange.

The new film combines ten browser captures of verified historical records across four runs. It has no live signing or uncut timing claim. Rebuild the site, run `node scripts/incident-check.mjs --verify --capture` and then `node scripts/record-tour.mjs --incident`. See the [performance report](benchmarks.md) for ledger intervals, grant issuance and costs.

[Original captioned payroll walkthrough](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-payroll.webm) · [Download the recording](../web/afterlight-payroll.webm)

**Live site:** https://afterlight-stellar.afterlight-stellar.workers.dev
**Source:** https://github.com/Andrew-Kevin-007/afterlight

## Who it is for

Teams that pay people from a Stellar account and cannot stop paying when a key leaks.

## Pitch

Imagine your payroll key leaks after the first employee gets paid. Freezing everything leaves the second employee waiting. Leaving the key active risks the treasury. Afterlight separates two decisions. Who can choose a new payment? Who can finish an invoice the owner already approved?

Try it on Stellar Testnet. Spend through a copied key. Give 1,000 apps access and watch them share one budget. Start recovery after the first invoice clears. Retry both invoices while spending is frozen. The contract skips the paid invoice and delivers the other one. Then pay again from the original address with the new key.

The [recorded recovery](https://stellar.expert/explorer/testnet/tx/fd57d2c9dc1c14f62da77c8a64ed4504d5b1adbf4f9d35f5d2feb6bf8daf05f6) and [final payment](https://stellar.expert/explorer/testnet/tx/e3a10fec217bbd9bf1a48f4b5450729427ac0526bb8ab03fcd02da7c74580132) come from a different run than the downloadable sample receipt. The film uses twelve captures of the live application with network waits shortened. To reproduce it, build the site, set `AFTERLIGHT_CAPTURE=payroll` when running `node scripts/live-account.mjs --testnet --payroll`, then run `node scripts/record-tour.mjs --pitch`.

## Independent collection

[Check the two-browser run](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) or [inspect its receipt](../web/independent.receipt.json). After A was paid, the owner started recovery. Another browser submitted B using a separate Testnet fee account. The operator refreshed the paid rows and retried both. Neither retry transferred money. This is a separate run from the film.

To reproduce it, open invoice B during recovery and collect before retrying the batch. Two public Testnet addresses can be supplied at setup. A funded address receives the invoice amount. A newly created address also gets 10 test XLM to open it. The operator tab must stay open. The optional receiver flow is separate from recipient collection.

With the site built and a compatible local browser, `node scripts/live-account.mjs --testnet --independent` drives two isolated browser profiles and writes real disposable Testnet transactions. The public receipt is saved under `out/`. For a read-only check run `node drill/payroll.mjs verify web/independent.receipt.json`.

## Live demonstration

[Run payroll on Testnet](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll) in a browser supporting WebCrypto ML-DSA-65. No wallet or deposit required.

A payroll operator approves two invoices at setup. A disposable daily key and 1,000 locally signed app permissions share one finite budget. The first invoice settles. Recovery removes discretionary access and invalidates the old requests. Retrying the batch skips the first invoice and pays the second before activation. The replacement pays from the same address. Fixed payroll does not grant its executor general withdrawal power.

## Reproduce it

Use Node 26. Run these commands from the repository root.

~~~sh
npm ci --prefix drill --ignore-scripts
node drill/payroll.mjs verify web/payroll.receipt.json
node drill/live-account.mjs --testnet --payroll
~~~

The verification reads public Testnet records. RPC keeps them for seven days, then the checker uses Horizon and the results saved in the receipt. The final command writes public disposable transactions. The [receipt](../web/payroll.receipt.json) includes public addresses and hashes. The original operator run has 13 included transactions. The independent run has 14. The original key refusal happened before ledger inclusion. The validator checks the specific trace, including fixed recipients and transfer events. Local grant counts are client observations. A Testnet reset would remove the records.

## Your own payday

[Enter your own people](https://afterlight-stellar.afterlight-stellar.workers.dev/payday). Each one gets a link that checks on the ledger whether their pay is locked in, and collects it without the company. The account's own key is switched off while payday is open. The page also names what it cannot see: permissions given to other contracts before setup.

## Deployed contracts

| Contract | Testnet address |
| --- | --- |
| Payroll account of the [sample receipt](../web/payroll.receipt.json) | [`CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4`](https://stellar.expert/explorer/testnet/contract/CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4) |
| Proof verifier | [`CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH`](https://stellar.expert/explorer/testnet/contract/CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH) |
| Verifier constraints | [`CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN`](https://stellar.expert/explorer/testnet/contract/CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN) |
| Verifier periodic columns | [`CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK`](https://stellar.expert/explorer/testnet/contract/CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK) |

Every run deploys its own account contract. The Wasm hashes and upload transactions are in the [payroll manifest](../drill/payroll-deploy.receipt.json).

## Independent worker and second device

A worker can execute invoice index 0 or 1 using a public payroll receipt. Running the command below sends a real disposable transaction. A paid invoice returns false. An unpaid one can pay only the recipient and amount in its owner-approved row.

~~~sh
node drill/payroll.mjs --settle-testnet web/payroll.receipt.json 1
node drill/device-test.mjs --testnet
~~~

The second command runs two processes. A public pairing key goes to the first process. It prepares a bound proof and exits. The receiver uses its own key, pays Testnet fees, completes payroll and activates the replacement. [See the browser instructions](https://afterlight-stellar.afterlight-stellar.workers.dev/docs#payroll).

## Limits

This experiment requires advance preparation. Any caller can execute approved payroll at once until expiry. A business that approves duplicate rows creates two obligations. Only the relay retry of an identical row is idempotent. Temporary receiver tabs must stay open. An opt-in non-exportable replacement key can survive navigation in IndexedDB on the same browser profile. This requires the original proof file. Storage eviction, other profile users and scripts running on this origin remain risks. No production lock, independent backup, financial guarantee or audit is claimed. Public wallet review is read-only. The independent escrow experiment has a different identity model and no proof-based controller recovery.
