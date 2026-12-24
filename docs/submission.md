# Afterlight / Lose the key. Keep payday.

[Watch the captioned 60-second walkthrough](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-payroll.webm) · [Download the recording](../web/afterlight-payroll.webm)

**Live site:** https://afterlight-stellar.afterlight-stellar.workers.dev
**Source:** https://github.com/Andrew-Kevin-007/afterlight

## Who it is for

Teams that pay people from a Stellar account and cannot stop paying when a key leaks.

## Pitch

Imagine your payroll key leaks after the first employee gets paid. Freezing everything leaves the second employee waiting. Leaving the key active risks the treasury. Afterlight separates two decisions. Who can choose a new payment? Who can finish an invoice the owner already approved?

Try it on Stellar Testnet. Spend through a copied key. Give 1,000 apps access and watch them share one budget. Start recovery after the first invoice clears. Retry both invoices while spending is frozen. The contract skips the paid invoice and delivers the other one. Then pay again from the original address with the new key.

The [recorded recovery](https://stellar.expert/explorer/testnet/tx/fd57d2c9dc1c14f62da77c8a64ed4504d5b1adbf4f9d35f5d2feb6bf8daf05f6) and [final payment](https://stellar.expert/explorer/testnet/tx/e3a10fec217bbd9bf1a48f4b5450729427ac0526bb8ab03fcd02da7c74580132) come from a different run than the downloadable sample receipt. The film uses twelve captures of the live application with network waits shortened. To reproduce it, build the site, set `AFTERLIGHT_CAPTURE=payroll` when running `node scripts/live-account.mjs --testnet --payroll`, then run `node scripts/record-tour.mjs --pitch`.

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

The verification reads public Testnet records. RPC keeps them for seven days, then the checker uses Horizon and the results saved in the receipt. The final command writes public disposable transactions. The [receipt](../web/payroll.receipt.json) includes public addresses and hashes. Only 13 transactions were included. The original key refusal happened before ledger inclusion. The validator checks the specific trace, including fixed recipients and transfer events. Local grant counts are client observations. A Testnet reset would remove the records.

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

This experiment requires advance preparation. Any caller can execute approved payroll at once until expiry. A business that approves duplicate rows creates two obligations. Only the relay retry of an identical row is idempotent. Temporary receiver tabs must stay open. An opt-in non-exportable replacement key can survive navigation in IndexedDB on the same browser profile. This requires the original proof file. Storage eviction, other profile users and scripts running on this origin remain risks. No production lock, independent backup, financial guarantee or audit is claimed. Public wallet review is read-only. Additional experiments follow.

## Earlier experiments • Change the key. Keep the account.

Someone copied the key your team uses to send payments. You still have it. So do they. How do you make their copy useless and still send the next payment?

Afterlight lets Stellar payment operators run two real Testnet experiments on disposable accounts. Both require advance preparation. No wallet installation or mainnet funds are needed.

## What to try

1. Open the live demo. Send a payment, retire the original signer and try that key again while there is still enough money. The browser verifies the signature locally. Stellar refuses the payment because the key has zero weight. Pay with the backup and compare the three attempts.
2. Open **Your challenge**. Choose an amount and repeat with fresh keys. Check the signed envelopes and committed transaction using the receipt verifier.
3. Open **Post-quantum recovery** in a browser with WebCrypto ML-DSA-65. Freeze the account and use the contract to recover the approved 10 XLM to a new address. It started with 5 XLM. Send 8 XLM to prove the recovered money can move.

## What to inspect

The first route uses a separate trigger account and a signed payload to preauthorize one precise change. The second combines a HashX-gated freeze, a limited native Stellar Asset Contract allowance and ML-DSA checks on Soroban. The original address in this second path stays frozen. The payment from the destination uses ordinary Stellar authorization.

The console separates included transactions from a refusal at submission. Only included transactions have explorer links. The [README](../README.md) covers reproduction and [Gate 4 evidence](../drill/lifeboat-gate.receipt.json) includes the contract address and all recorded ledger numbers.

An attacker who acts before the switch may still win. This is experimental Testnet software. Independent custody, recovery after closing the tab and mainnet operation are outside this release.
