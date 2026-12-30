[![Afterlight](docs/afterlight-brand.png)](https://afterlight-stellar.afterlight-stellar.workers.dev/)

# Freeze the key. Keep payday.

**Afterlight is a payment continuity protocol on Stellar. A Soroban contract separates permission to create a payment from permission to deliver one.** When recovery begins, the contract blocks new spending by the daily key and its apps. A relay can still deliver an eligible payment to the recipient fixed at approval.

[Watch the Full Orbit demo](https://youtu.be/H93pFK9fLrY) · [How to run](#how-to-run) · [Reviewer guide](AGENTS.md) · [Market context](#market-context) · [Payment flow](#payment-flow) · [Contract IDs](#deployed-contracts)

Consider a payroll interrupted after Alice gets paid. Someone copied the payroll key. The operator starts recovery, Ben collects from another browser, and the operator retries the same batch. Neither person gets paid twice. The replacement key then pays from the same Stellar address.

[**Inspect all 32 Testnet records**](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet) · [**Break the treasury**](https://afterlight-stellar.afterlight-stellar.workers.dev/incident) · [**Race two relays**](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) · [**Verify the ledger**](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) · [**Watch 60 seconds**](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-incident.webm)

Stellar Hacks · Full Orbit | Stellar Testnet | [CI](https://github.com/Andrew-Kevin-007/afterlight/actions/workflows/checks.yml) | [Apache 2.0](LICENSE)

> No wallet or deposit required for the guided demos. Use a current Chromium browser with WebCrypto ML-DSA-65 for live recovery. Keep the tab open. Never enter a secret or send real funds. Mainnet review is read-only.

## What Afterlight does

The core test is whether a treasury can **refuse a new instruction and honor an old commitment in the same recovery window**. In the [independent run](web/independent.receipt.json), a second fee account delivered 150 test XLM while the replacement controller was still waiting. The recipient never needed the payroll signing key.

| Question | Where to look | Passing result |
| --- | --- | --- |
| Did the freeze actually take effect? | [Ledger walkthrough](#one-payroll-from-start-to-finish) | Flexible spending falls to zero while 150 test XLM remains payable. |
| Could two successful calls pay twice? | [Relay race](#two-relays-one-invoice) | Count asset transfers. One call pays and the retry returns false. |
| Does a second application recognize a paid invoice? | [Named invoices](#what-survives-a-file-reimport) | The same registry recognizes the same ID and terms even after reordering. |
| Can another client finish the job? | [Standalone client and CLI](portable/README.md) | A separate fee payer submits the fixed payment without access to the operator session. |

## Market context

The first users are finance teams paying recurring batches on Stellar and the developers who build their payout tools. If an operator leaves or a device is lost halfway through a run, finance needs to decide which invoices can still clear, which have already cleared and which require a new approval. A balance alone cannot answer those questions.

### Why use Afterlight instead of a payment broker?

Consider a broker that stores approved instructions in its own database and signs each transfer at dispatch. If its signer goes offline, a recipient needs the broker to resume dispatch. With Afterlight, the approved terms are already on Stellar. A recipient can bring the public reference to another client and use a different fee account. This shifts responsibility to the treasury at approval time. A mistaken recipient cannot be corrected by the relay.

| If the requirement is… | A simpler starting point | What the Afterlight experiment adds |
| --- | --- | --- |
| Replace a lost signer | A backup signer or multisig | Test what delegated apps can spend during the handover and whether their shared limit survives it. |
| Make one payment claimable | A Stellar claimable balance | Fix a payroll batch, protect the outstanding reserve against discretionary spending and let any fee payer deliver a row. |
| Run bulk disbursements | A payroll or disbursement platform | Give a second client enough public information to finish eligible payments during an operator outage. Scheduling, compliance and payroll calculation stay upstream. |

The product hypothesis is that teams will rehearse a signer loss **before** payday. A pilot can compare their current process with Afterlight on the same interrupted batch. Record time to the last transfer, missed and duplicate payments, fees, and how many steps still require the original operator. [Pilot protocol](docs/pilot.md) · [Commercial assumptions](docs/pricing-and-funding.md). The Testnet runs demonstrate feasibility. Customer demand and willingness to pay remain open questions.

## Start here

**Technical reviewers** · [One treasury, two browsers, three named invoices](https://afterlight-stellar.afterlight-stellar.workers.dev/incident/?live=1#linked) · [Run directly on Testnet](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1) · [Inspect a public payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#audit) · [Run the six technical checks](docs/technical-review.md). This entry point skips the replay and the failure model. It never substitutes recorded data if a call fails.

**Read the chain without a wallet.** Run `node drill/portable-client.mjs trace-ids drill/linked.reference.json` with the drill dependencies installed. The file contains only public identifiers and terms. The client fetches each settlement and checks where the money went. Testnet history can expire.

**Try the handoff.** Pay one ID, start recovery and save the public invoices. Reopen the file in a second browser at **Named invoices**. Pay another ID and retry the first. Refresh in the original tab, activate the replacement and settle the last ID. The same treasury funds the escrow and sets up its recovery controller before locking. The file contains no keys. [How to reproduce this with two isolated profiles](docs/technical-review.md#reopen-a-batch-during-recovery).

[Open the Testnet explorer](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet). No login, wallet or faucet required. Choose **Check all 32 saved records** to compare five receipts with bundled ledger data on your device. Expand any transaction to inspect the evidence. Select the **Check … with Stellar** button for an independent read of that experiment’s public history. Both paths are read-only. [How verification works and what it cannot prove](docs/archive.md).

For a hands-on run, [edit a payroll file locally](https://afterlight-stellar.afterlight-stellar.workers.dev/incident#reimport), [send three IDs to a fresh Testnet registry](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#registryRun), or [run two payment agents](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#agentRun). The browser service exchanges 402 and 200 messages with a worker. The CLI rotates access credentials on a loopback HTTP service using a custom Afterlight charge method. Stellar records the payments and recovery steps. Report delivery is checked by the client.

[Open the incident](https://afterlight-stellar.afterlight-stellar.workers.dev/incident). The first seven steps replay an interrupted payroll. Choose **Check all 14 with Stellar** to verify the complete run, or [**Run a fresh Testnet incident**](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#consent) to create your own. In the recorded run, Ben got paid **15 seconds after the freeze and 55 seconds before the replacement key activated**. [Reproduce the timing and fees](docs/benchmarks.md). The [original payroll film](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-payroll.webm) shows a separate operator-only run.

| What if… | Test it | What the evidence establishes |
| --- | --- | --- |
| Afterlight itself disappears? | [Standalone relay](https://afterlight-stellar.afterlight-stellar.workers.dev/incident#proofs) · [SDK](portable/README.md) | We closed the operator browser and blocked Afterlight in a separate profile. A saved HTML file delivered [150 test XLM](https://stellar.expert/explorer/testnet/tx/0caad35dc468b571caeef108812a3fe317df361a6aab199168e18a88a2600e99). The ledger verifies the payment. The [browser harness](drill/portable-live.mjs) tests the outage. |
| The payroll file gets imported again? | [Reorder and retry](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#registryRun) · [Rust registry](contracts/commitments/README.md) | A second import funded only the new ID. Importing all three again added zero principal. The [eight transactions](web/commitments.receipt.json) use a separate escrow contract. |
| A payment agent gets replaced? | [Two agents](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#agentRun) · [Run the service](integrations/agent/README.md) | A local HTTP 402 service sold two reports. A new fee account delivered the second payment while new spending was frozen. [Seven transactions](web/service.receipt.json) verify the Stellar steps. |
| A dependency fails tomorrow? | [Continuity report](https://afterlight-stellar.afterlight-stellar.workers.dev/incident#model) | Select a failure at any step and export a conditional assessment. These six scenarios are projections based on the displayed state. |

### More ways to try it

| If you want to… | Open | What to check |
| --- | --- | --- |
| See the incident in a minute | [Captioned film](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-incident.webm) | Watch who can spend during the handover. Network waits are shortened. |
| Check the result without signing | [Independent collection](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) | Verify the records, then move the replay slider. Invoice B clears between recovery and activation. |
| Test duplicate payment yourself | [Relay race](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) | Start a fresh race or choose **Verify a recorded race**. Compare the two transaction results with the transfer events. |
| Play the operator | [Interrupted payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll) | Pay A, begin recovery, open B in another browser and collect. Refresh the operator view, retry both rows and activate the replacement. |
| Bring a test batch | [Custom payday](https://afterlight-stellar.afterlight-stellar.workers.dev/payday) | Fix up to 32 rows, share collection links and export payment status. The guided recovery demo uses two rows. |

[Ledger walkthrough](#one-payroll-from-start-to-finish) · [Architecture](#how-afterlight-works) · [Local setup](#run-locally) · [Contract IDs](#deployed-contracts) · [Tests](#check-the-build) · [Limits](#trust-and-limits)

## Payment flow

Two implementations answer different questions. Identify the contract before interpreting a receipt.

| | Guided payroll | Named invoices in the linked treasury |
| --- | --- | --- |
| Where is the money? | The classic Stellar account grants an expiring allowance to the payroll contract. | The treasury transfers the principal into a separate registry before locking the original signer. |
| What does the relay supply? | `settle(row)` with a zero-based index | `settle(id)` with a 32-byte identifier |
| What prevents another payout? | One paid bit per row, up to 32 rows per contract | Persistent status per ID in that registry. Reusing an ID with different terms fails. |
| What happens at expiry? | An unpaid row cannot draw after its expiry ledger. The related funds were never moved into escrow. | Through the expiry ledger the recipient can still be paid. Afterwards anyone can trigger `refund(id)` back to the treasury. |
| What is outside the guarantee? | A second batch can approve the same debt again. | A different ID or registry can represent the same debt twice. The issuer must preserve its IDs. |

### Follow one named invoice across two browsers

1. **Prepare.** In [the linked incident](https://afterlight-stellar.afterlight-stellar.workers.dev/incident/?live=1#linked), the treasury funds three named invoices and prepares its recovery controller. The controller and registry share the owner. Each has its own contract address.
2. **Interrupt.** Settle the first ID and start recovery. The browser checks the proof context against the controller before submitting. After acceptance, the linked demo checks epoch 1, pending recovery and zero available discretionary spending.
3. **Hand off.** Export the public reference and keep the first tab open for activation. A second profile reads the reference, checks the network and both Wasm hashes, then compares registry terms and controller state at one ledger. [Reference and snapshot checks](web/linked.mjs)
4. **Resume.** Deliver the second ID during the wait. Retry the first ID. Inspect the recipient, asset, amount and transfer count. A successful transaction alone cannot distinguish a new transfer from a harmless retry.
5. **Finish.** After both the time and ledger thresholds pass, call `finish` in the first profile and settle the third ID. The replacement controls future spending. No step in activation disburses an invoice automatically.

For an independent read, run `node drill/portable-client.mjs trace-ids drill/linked.reference.json` after [setup](#how-to-run). That command uses the bundled example. Substitute your exported file to trace your own run. [Review the handoffs](AGENTS.md#critical-handoffs) · [Troubleshoot a mismatch](AGENTS.md#troubleshooting)

## One payroll from start to finish

The following receipt uses the **two-row allowance** path. Its ledgers and fees belong to a separate run from the three named invoices above.

A payroll operator needs two different powers. **Choosing a payment** requires authority over the account. **Delivering an approved payment** requires only a row number and someone willing to pay the network fee. Afterlight lets the operator switch off the first power while keeping the second available.

Follow the [two-browser receipt](web/independent.receipt.json) on [one account](https://stellar.expert/explorer/testnet/account/GALRJI5LXZRMH3F7BQDYFWVD2JTVDYZRWD2AIL2SYHCLYB7L62GZTDTQ). The browser created disposable accounts in ledger [6,461,946](https://stellar.expert/explorer/testnet/tx/40525398fd4340ec88ed99db254e7257d2018ecf3e57537c8b322309cdb20397) and configured the shared limit in [6,461,947](https://stellar.expert/explorer/testnet/tx/8210087ef71b62fd756947cbfa46b0b6e40f3d111fe6b66ad37978c50212da0d). Select any ledger number to inspect the transaction. Amounts are in test XLM. The last two columns show what the contract still allows, separate from the account balance.

| Ledger | What happened | Flexible limit left¹ | Approved and unpaid |
| --- | --- | ---: | ---: |
| [6,461,949](https://stellar.expert/explorer/testnet/tx/118e931fa874310cc833f15ea7f59dbc27d11cb6f57ffb4bb2b36a35285b5021) | Original signer disabled. Two invoices of 150 each | 100 | 300 |
| [6,461,951](https://stellar.expert/explorer/testnet/tx/423f152831c2fffac47ce11f712acf28d7d5ba5fdf6f4dc0c996acc2a0cbf96c) → [6,461,953](https://stellar.expert/explorer/testnet/tx/ba0bca90b95eea486832afbfe71ffc8bc070e8933b22d374a186cedd679d8d64) | Daily key spends 10. App 1 spends 1 | 89 | 300 |
| [6,461,954](https://stellar.expert/explorer/testnet/tx/c9d45e53e9a98a11fdb7315c5c1bfac53605ff1c0119dd867dc1b102a2f5296c) | Invoice A settles | 89 | 150 |
| [6,461,957](https://stellar.expert/explorer/testnet/tx/3360c40006efb2f8c2a8e7f84f09b3f2bfcad3a62eab28c6da0ea54321f81bd1) | Ownership proof accepted. Epoch changes from 0 to 1 | **0** | **150** |
| [6,461,960](https://stellar.expert/explorer/testnet/tx/e55cccadde560e3a96146614a249bbe48175914be8f9eb630a72646238f6b2c6) | Another fee account settles B while the replacement waits | **0** | **0** |
| [6,461,962](https://stellar.expert/explorer/testnet/tx/d2283dfc221d2d1dfc47702df4521139f387d02c9d77e30af18178a67966699b) → [6,461,963](https://stellar.expert/explorer/testnet/tx/edd99f54cd47d328be9afc831a40e622b30ecb35d80a486b58c30e5350c27541) | Operator retries A and B. Both return false | 0 | 0 |
| [6,461,971](https://stellar.expert/explorer/testnet/tx/56ecaa73b4b6819eb90f9e80de4db0e910926a5f03d710897980529b951ed45c) | Replacement activates | 89 | 0 |
| [6,461,972](https://stellar.expert/explorer/testnet/tx/2cf2a82b3b6a5ac3011e5ba94e339114f40a591378b08f28fa645328a51f198d) → [6,461,973](https://stellar.expert/explorer/testnet/tx/13adc57a1e6732b0c617256783250772ab02eba9ba9441913e65325d216ab34f) | Old daily request and unused app grant 1,000 fail | 89 | 0 |
| [6,461,974](https://stellar.expert/explorer/testnet/tx/d8acb57e34af97186b8ad84bf44f3322545da67386d784bc14d27962960c7715) | Replacement spends 1 from the original address | **88** | 0 |

¹ Remaining discretionary authority through this contract. The receipt includes client snapshots. The [verifier](web/verify-account.mjs) checks the transaction evidence and rebuilds the replay. It cannot rule out unrelated approvals on the account.

**Check the arithmetic.** The two invoices paid out 300 in total. Flexible payments used 10 + 1 + 1. The account went from 1,000 to 688, and 88 remained available for flexible payments. Recovery preserved the 11 already spent before the freeze.

[Compare the operator-only run](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#payroll-proof) · [Download its receipt](web/payroll.receipt.json) · [Read the reproduction notes](docs/submission.md)

## Two relays, one invoice

[Race two relays on Testnet](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) or choose **Verify a recorded race** for the read-only version. The live test creates one disposable 150 XLM invoice and submits it concurrently from two fee accounts in the same browser. It checks the settlement events, native transfer and recipient balance change. Both calls can succeed while only one transfers money.

In [ledger 6,462,252](web/race.receipt.json), [A skipped](https://stellar.expert/explorer/testnet/tx/016a82ecb0cbfd9604ca952511b66d0017fad11f06763eeb32f0bf0fe5a61658) and [B paid](https://stellar.expert/explorer/testnet/tx/ab7fc066a2a69991d03a747c0b476c21f386a689adebde0866726252d1f4c8dd). The recorded verifier checks these two calls and their outcomes. It does not reconstruct historical balances or prove submission timing. New races can land in different ledgers. Separate batches have separate payment records.

The [race verifier](web/verify-account.mjs) requires two distinct transaction sources, two valid calls to the same row and exactly one paid result. It compares the return values with the settlement and native transfer events. The live runner also reads the paid mask, remaining reserve and recipient balance. If either submission cannot be confirmed, the page withholds a verdict. Check the original batch before retrying.

## What survives a file reimport?

The [registry prototype](contracts/commitments/src/lib.rs) changes the payment identity to **registry address + issuer-assigned 32-byte ID**. One treasury and one asset are fixed at construction. A treasury-authorized import of up to 32 rows transfers only the additional principal into escrow. Each ID fixes a recipient, amount, opening ledger and expiry ledger. Matching terms reuse the existing record. A conflict rejects the whole import.

| Operation in the [Testnet registry](https://stellar.expert/explorer/testnet/contract/CBZQZJRWLXPSQGL7JXPR7T5HV2EG76BNN4JCQO3CG4OFTEB7QJRKEL33) | New funding | Paid out | Outstanding |
| --- | ---: | ---: | ---: |
| Import A, B | 300 | 0 | 300 |
| Pay A | 0 | 150 | 150 |
| Import B, C, A | 150 | 0 | 300 |
| Retry A | 0 | 0 | 300 |
| Pay B and C | 0 | 300 | 0 |
| Reimport C, A, B | 0 | 0 | 0 |

The [local 1,000-obligation test](docs/benchmarks.md#reimport-after-a-partial-payout) pays half, reverses the input, changes the batch size, and settles the remainder. It uses the native Soroban test host.

All amounts in the live table are test XLM. The three IDs intentionally share a recipient and amount. An earlier RPC preflight rejected a changed amount for A. Fresh runs omit this probe. Anyone can settle a funded ID during its window or trigger a refund to the original treasury after expiry. Terminal records remain in persistent storage and require lifecycle management. A different ID or registry can create a second obligation. **The registry is a separate prototype.** The guided recovery account uses an allowance and a paid mask, with no cross-batch guarantee.

## How Afterlight works

```mermaid
flowchart LR
    D["Daily key and app grants"] -->|Signed order| A["Soroban account"]
    W["Browser prover"] -->|Bound proof| A
    A -->|Check recovery| V["STARK verifier"]
    V --> C["Constraints"]
    V --> P["Periodic columns"]
    R["Anyone with the invoice link"] -->|"settle(row)"| A
    G["Prepared Stellar G account"] -->|Expiring allowance| S["Native Stellar Asset Contract"]
    A -->|transfer_from| S
    S -->|XLM| B["Approved recipient"]
```

### Why the payment can survive the key

1. **Prepare the account.** The owner approves up to 32 payments in one asset, fixing each recipient and amount. The classic G account holds the funds, grants the Soroban account a temporary allowance and disables its original signer. Each demo starts fresh. [Deployment](web/account-deployment.mjs) · [Constructor](contracts/account/src/lib.rs#L81)
2. **Protect the reserve.** The payroll build checks discretionary debits against the outstanding obligations, reported balance and allowance. A lifetime cap prevents time or a new controller from refilling the flexible budget. An oversized payroll order fails. The standard account demo instead queues larger orders. [Spending rules](contracts/account/README.md) · [Exposure calculation](web/exposure.mjs)
3. **Revoke by epoch.** The daily controller and delegated apps use ML-DSA-65 signatures. Grants carry limits, counters and expiry. The demo signs 1,000 grants locally and exercises the first and last on Stellar. Recovery advances the epoch once, invalidating the old grants without iterating over them. [Signed messages](contracts/account/src/bind.rs) · [Browser session](web/account.mjs)
4. **Recover on Stellar.** A dedicated [browser worker](web/account-proof-worker.mjs) checks the prover digest and generates a STARK proving knowledge of the original secret. The proof binds the account, network, contract, epoch label and replacement key. The [verifier](contracts/stark-verifier/verifier/src/lib.rs) uses two helper contracts in one transaction. The payroll path needs no committee. While activation waits, a one-time stop code can refuse recovery, retain the daily key and permanently disable proof recovery.
5. **Settle atomically.** The [Rust entry point](contracts/account/src/lib.rs#L452) accepts only a row index. For an unpaid, unexpired row, it sets one bit in a 32-bit mask, reduces the reserve and calls `transfer_from`. A failed transfer rolls the changes back. A paid row returns `false`. For two invoices, the mask goes from `00` to `01` to `11`. A retry leaves it at `11`.

The payment identity is **(contract address, row index)**. Two identical rows are two obligations. Approving the same invoice in another batch can pay it again. Anyone can trigger an approved payment immediately, through the expiry ledger. The operator must check the batch before committing it.

### What verification costs

Both payroll receipts show B settling **55 seconds before activation**. Run the two read-only commands below to reproduce these measurements.

| Verified trace | Included transactions | Proof bytes | Declared instructions | Recovery fee | Fees across trace |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Independent collection](web/independent.receipt.json) | 14 | 96,637 | 363,615,873 | 0.0536439 | 0.1067678 |
| [Operator retry](web/payroll.receipt.json) | 13 | 96,477 | 363,239,378 | 0.1299919 | 0.3131869 |

Fees are in test XLM, with 10,000,000 stroops per XLM. The trace counts exclude the original key's pre-inclusion refusal. Declared instructions include headroom. The [transaction reader](web/account-transport.mjs) extracts the proof size, declared resources and charged fee. Historical Testnet fees do not predict production costs. [Standard account measurements](contracts/account/README.md#what-the-experiment-measured) cover a separate build and run.

### Where to inspect the implementation

| Layer | Source | What to inspect |
| --- | --- | --- |
| Signatures and proof inputs | [Shared Rust formats](crates/lb-crypto) · [Key handling](web/account-keys.mjs) · [Prover](web/account-proof.mjs) | Which values each authorization binds |
| Payroll and recovery | [Account contract](contracts/account/src/lib.rs) · [Verifier contracts](contracts/stark-verifier) | Which checks execute on Stellar |
| Public collection | [Payday](web/payday.mjs) · [Testnet transport](web/account-transport.mjs) | How a relay pays fees without holding the payroll key |
| Evidence | [Receipt verification](web/verify-account.mjs) · [History tests](drill/receipt-history.test.mjs) | Envelope hashes, call arguments, outcomes, events and incomplete history |
| Delivery | [Site builder](drill/build-site.mjs) · [Worker](service) · [Deployment](docs/deployment.md) | How the browser app is built and served |

### Deployed contracts

| Contract | Testnet address |
| --- | --- |
| Payroll account of the [sample receipt](web/payroll.receipt.json) | [`CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4`](https://stellar.expert/explorer/testnet/contract/CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4) |
| Proof verifier | [`CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH`](https://stellar.expert/explorer/testnet/contract/CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH) |
| Verifier constraints | [`CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN`](https://stellar.expert/explorer/testnet/contract/CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN) |
| Verifier periodic columns | [`CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK`](https://stellar.expert/explorer/testnet/contract/CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK) |

Each guided recovery run deploys its own account contract and shares the three verifier contracts. The Wasm hashes and upload transactions are in the [payroll](drill/payroll-deploy.receipt.json) and [standard account](drill/account-deploy.receipt.json) manifests.

## How to run

**Hosted demo** · [Inspect the saved evidence](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet) without a wallet, or [start a fresh disposable Testnet run](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1). The latter writes to public Testnet after confirmation. Use fictitious data. No Mainnet funds are needed.

### Run locally

From a clean checkout, use Node 26 and npm. Rust, a Stellar CLI identity and a Cloudflare account are unnecessary for the static preview.

~~~sh
git clone https://github.com/Andrew-Kevin-007/afterlight.git
cd afterlight
~~~

With Node 26, run these commands from the project root. No environment variables or account credentials are required.

~~~sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/preview.mjs
~~~

Open [the incident](http://127.0.0.1:4191/incident) for the replay or [the evidence explorer](http://127.0.0.1:4191/testnet) for the five saved receipts. The preview binds to `127.0.0.1:4191` and serves the built files. Rebuild after source changes. Stop with Ctrl+C.

| Run mode | Dependencies and configuration |
| --- | --- |
| Saved evidence | Once the site is built, checking bundled records needs no external credentials. Run `node --test drill/receipt-history.test.mjs` for an offline check. |
| Live verification | Public Testnet RPC or Horizon history. No wallet, API key or fee account required for reads. |
| Fresh recovery | Testnet funding via Friendbot, available contract code and a current Chromium browser with WebCrypto ML-DSA-65. Keep the operator tab open. |
| Automated browser isolation | Set `AFTERLIGHT_BROWSER` to the Chromium executable if discovery fails. See [the isolation test](docs/technical-review.md#1-can-an-employee-collect-without-afterlight). |

To verify the recorded experiments without submitting transactions, use another shell.

~~~sh
node drill/payroll.mjs verify web/independent.receipt.json
node drill/payroll.mjs verify web/payroll.receipt.json
node drill/portable-client.mjs verify web/standalone.receipt.json
node drill/commitments.mjs verify web/commitments.receipt.json
node integrations/agent/demo.mjs --verify
node drill/benchmarks.mjs --testnet
~~~

Use the replay slider after verification to step through each transaction. Watch spending freeze while B changes from approved to paid. The replay uses checked operations and omits ambiguous or incomplete sequences.

The verifier reads the selected transactions, decodes their operations, checks the contract and asset, matches transfer events and checks each retry. An unavailable original transfer is partial evidence. A different transaction source does not prove who operated a device. A Testnet reset can remove historical records.

For an offline check of the saved history and altered receipts, run `node --test drill/receipt-history.test.mjs` after installing the drill dependencies. When RPC history expires, the online checker can use Horizon and match saved outcomes to ledger commitments. Horizon can confirm inclusion and failure but may lack a specific contract error code.

### Run your own payday

Open [`/payday`](https://afterlight-stellar.afterlight-stellar.workers.dev/payday), or run the same flow from the terminal. Both paths write public Testnet transactions.

```sh
node drill/payday.mjs --testnet
```

Paste names, addresses and amounts, up to 32 payments. The contract fixes them and the account's own key is switched off. Each person gets a link that checks the ledger and lets them collect their pay without the company. The check rebuilds the one change the account still permits and confirms that it waits until payday closes. It cannot see approvals the account gave to other contracts before setup.

A [recorded run](https://stellar.expert/explorer/testnet/contract/CBDCEYPK4G7TDIDRTCPJP7FO4QYLOLQ7MTZWFVJHTUTBLYHY3NYC2T4D) paid three new addresses once each through relays that held no company key. A repeated request paid nothing.

## More live experiments

| Question | What to do |
| --- | --- |
| Would losing a device stop my team? | [Sign in with a wallet](https://afterlight-stellar.afterlight-stellar.workers.dev/wallet). Select the keys stored together. Save the public settings file and compare it after rotation. Mainnet access is read-only. |
| Can one app lose access while others keep working? | [Try app isolation](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=1). Send a signed request above one app's cap, then pay with another app. |
| Can 1,000 app keys spend more than one? | [Try account recovery](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=2). Spend from the shared limit, queue a larger payment and cut off all old permissions with one proof. |
| Can I forge the recovery proof? | Run account recovery or interrupted payroll. While the new key waits, choose **Change one byte of your proof**. The live verifier contract accepts your proof and refuses the changed copy. This is a read-only check and leaves no ledger entry. |
| Can payroll survive a stolen key? | [Interrupt payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll). Approve two 150 XLM invoices, pay A, start recovery and retry both. A is skipped and B settles while discretionary spending is frozen. |
| Can I finish on a second device? | [Prepare a receiver](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=receiver) before closing the first device. Save its key if you need to reload. Keep the bound proof file separately. |
| What if the original browser is gone? | [Prepare a standby browser](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=standby) and [set up an independent exit](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=exit) on a fresh account. Copy the exit code before losing access. A classic backup signer can activate after the short allowance expires. |

**Safety.** Never send real funds or enter a wallet secret. Mainnet custody is disabled. Each Testnet exercise uses a separate account. A saved browser key can be used by anyone controlling that profile and lost if site data is cleared. Neither recovery path works without advance preparation. See the [security review and open release issues](docs/security-review.md).

## Trust and limits

- **Preparation is essential.** Recovery assumes the original secret survives. The demo keeps temporary keys together in one browser. Reloading discards unsaved keys. A stored key depends on the security of that browser profile.
- **Scope is limited.** Existing approvals, other signers, liabilities, network reserves and expiry can affect spendability. Settled payments cannot be reversed. The app cannot detect a copied key automatically.
- **Evidence has boundaries.** Addresses and amounts are public. A transaction source establishes which account submitted a call. It cannot establish a human identity, physical device or the exact time a user clicked. Testnet history can disappear.
- **Experimental custody.** ML-DSA-65 and a hash-based proof are components of this design. Classic Stellar signers and exit paths still use Ed25519. There is no end-to-end quantum security claim, independent audit or Mainnet custody. [Open issues](docs/security-review.md) · [Verification notes](docs/verification.md)
- **Product stage.** The intended users are teams that run recurring Stellar payouts. A useful pilot would measure time to finish an interrupted batch, duplicate transfers and the cost of restoring control. [Pricing and demand remain hypotheses](docs/pricing-and-funding.md).

## Technical appendix

The following experiments use separate accounts. Their receipts illustrate different trust assumptions.

<details>
<summary>Account recovery, queued payments and the stop code</summary>

### A spending limit that survives recovery

The [account contract](contracts/account/README.md) controls a temporary allowance from a freshly created G address. Its original signer has weight zero. A daily ML-DSA-65 key and every app it authorizes share a rolling instant limit in the standard challenge. The separate payroll contract uses a fixed non-refilling budget. The app grants each have a counter, expiry and cumulative 5 XLM cap. The browser generates and signs **1,000 distinct grants locally**. The recorded run exercises the first and the last on the network.

The [first app paid](https://stellar.expert/explorer/testnet/tx/eb526b884e5379f11474ceb18a540c0b90e716f00da9c877b8e791c513199b54) from the same budget as the daily key. A [300 XLM request waited](https://stellar.expert/explorer/testnet/tx/f0d9aca803f0b050e168774e2262bc9873db448996880031faf063c511b223c6). [One proof](https://stellar.expert/explorer/testnet/tx/53a5bab3195e11e8afbf17fcc7760b2b7cecefa68a30f740c163774aae9596b1) changed the epoch and froze spending. After activation, the [old daily request](https://stellar.expert/explorer/testnet/tx/79eba1e4664af44ee36726abac5f75b3c83442301fec99a70278fb9186774b1e) and [unused app request](https://stellar.expert/explorer/testnet/tx/831ef6f244ce9bbf6e58cc4ced0dccbca6fe547e932a6a0d8cde759d03728c81) failed with contract error 5. The [replacement paid](https://stellar.expert/explorer/testnet/tx/04c764c0f5d48a92e220d35df695611d3f0de46a63fbc3853b3d2a6f510938c6) from the original address. **88 XLM** remained in the instant budget.

In a separate run [300 XLM left first](https://stellar.expert/explorer/testnet/tx/31d57a128fff5831146942e4c2b6dd0b7e0e67da22913b10441f59998eda65e7). The [later recovery](https://stellar.expert/explorer/testnet/tx/d9050e97aad4de44632002c5eb02139292ec159b0a4751b3824c6f5c6e88c85d) stopped future use of the keys. The recipient kept all 311 XLM already sent. A separate [stop-code run](https://stellar.expert/explorer/testnet/tx/dd4d6ca995da273626dcf6a692653e15dc15cdcee92338de9ffdf4f763493716) restored the previous daily key and permanently disabled proof recovery.

See the [architecture, renewal tests and build instructions](contracts/account/README.md) and [public deployment manifest](drill/account-deploy.receipt.json). This experimental design needs setup before loss. It cannot automatically detect a copied key, stop independent pre-existing approvals or reverse a settled payment. No audit, quantum-security guarantee or mainnet support is claimed.

</details>

<details>
<summary>Standby exit, Freighter and browser recovery</summary>

### Independent standby exit

If the backup is a separately recoverable Testnet wallet, choose **Verify a Testnet wallet instead** during setup. Keep the public address and exit code off the original device. [Activate from a clean browser](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=relay) after expiry. Anyone can relay the exact preapproved change. Only the selected signer can authorize new payments. If every copy of that key is gone, the relay cannot replace it.

In the three-browser test we deleted the [setup profile after locking](https://stellar.expert/explorer/testnet/tx/66b5ce552ae2a29b1d6e80ffa60f8d38cde1acc63d4f990d7d844e19dfeb2f23). A fresh browser [activated the signer](https://stellar.expert/explorer/testnet/tx/b396b9eddff312949dec62c99267552447022b6d7e3bf4a25636ec50fdc9f45a) with no private key. The standby browser then [paid from the original account](https://stellar.expert/explorer/testnet/tx/9eeb124ae9511fb2c59795c6a4443eab7f2f9d224f8963fc4becddee15aabe78). This run used a surviving browser key.

We repeated this with a real wallet extension, Freighter 5.55.0, on 24 December. Once the [original key was off](https://stellar.expert/explorer/testnet/tx/a1986969d57c29faa7235fa807a9aad7e0d656242ff3bdadcbd4f9c1f632a8f9), the extension was removed, reinstalled and restored from its recovery phrase. The [backup went active](https://stellar.expert/explorer/testnet/tx/cedf0980cfb786095e2c9f439bca5e3845f928ebd7aad86e622ad38847070cd5), and the restored wallet [paid 2 test XLM from the original address](https://stellar.expert/explorer/testnet/tx/7dcb1cad6b69f3bae0fd3256741d69190db8078c6c53105646d361dd01539f71). It was one person on one computer, minutes apart. A short script asked the wallet to sign that payment, because Afterlight had no screen for it then.

It does now. Once the backup is active, the same page offers **Send … test XLM to my wallet**. Afterlight asks the wallet for a Testnet payment of the spendable balance to that same wallet. `node scripts/live-return.mjs --testnet` runs the whole path with a stand-in wallet and [returned 998.5 test XLM](https://stellar.expert/explorer/testnet/tx/7ccefa2f0d6211d117e6e0c5897bd43a258f034d921e1ac7f0b0b208c502403c). The button has not yet been used with a real Freighter wallet.

In the two-browser run, the [original signer was disabled](https://stellar.expert/explorer/testnet/tx/c45fbeaeb2a99e4efb87b827f20d31801b1635dd792314e58325265c918c6eef). The test destroyed the first browser profile and reloaded the second. After expiry, Stellar [installed the standby signer](https://stellar.expert/explorer/testnet/tx/b758bb67055b115bf99fb28c94c64ce8910ad2a9b42a65855f0264019885091b). The signer [sent 2 test XLM from that same address](https://stellar.expert/explorer/testnet/tx/9c64878057124f9d0579411c8811a4ad872936047b65b975543b051e90928c95) to create a disposable destination account.

The standby key is an ordinary Ed25519 signer with full authority once activated. This exercise assumes a surviving second browser, a matching exit code and a valid preauthorized transaction. Read [Stellar's signer documentation](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig) before evaluating this tradeoff.

</details>

<details>
<summary>Contract storage, expiry and restoration</summary>

### Check contract storage

Stellar archives contract storage that nobody extends. `node drill/lifetime.mjs web/payroll.receipt.json` compares a receipt's stated expiry with its live Testnet account contract and three verifier contracts, and checks every Wasm hash. `node drill/lifetime.mjs --demo` reports the code that each new public run loads. Exit code 2 means the storage is archived, close to lapsing or too short for the receipt, or that the receipt's spending approval has ended, as it has for this sample. Use a fresh receipt after a Testnet reset.

The optional `--extend-testnet` and `--restore-testnet` flags spend disposable test XLM. Both split the work into several transactions. Restoring writes every entry: a dormant payroll account and its verifiers hold 300,052 bytes, and one Testnet transaction may write 132,096. Extension aims for 90 days and is held back by its rent, because one transaction can pay at most 429 XLM. If 90 days cost more, it buys less time. A repeated run continues where the last one stopped. Neither renews token allowances. Treat the expiry field as a claim from the file. This check cannot establish current spending authority.

</details>

<details>
<summary>Classic signer handover and bounded recovery to a new address</summary>

[Guided handover](https://afterlight-stellar.afterlight-stellar.workers.dev/demo) · [Custom challenge](https://afterlight-stellar.afterlight-stellar.workers.dev/demo#challenge) · [Frozen account](https://afterlight-stellar.afterlight-stellar.workers.dev/demo#lifeboat)

### Same address, different signer

In a browser run, [the account approved a specific change](https://stellar.expert/explorer/testnet/tx/d57177882ebced21e94ba26e958d9f3978a866b709b08157de49dab40c51bfca), [paid 2.75 XLM](https://stellar.expert/explorer/testnet/tx/7ba66a1e6322e57b8f1fb0970bedbf59a884c279fdde23ff7ca5170d4bd7e746), [switched keys](https://stellar.expert/explorer/testnet/tx/934b02b986db216c8a6a5167f8877094b55927975c4e236ac98b561fc8f287f2) and [paid another 2.75 XLM](https://stellar.expert/explorer/testnet/tx/977c73d3bf8ac07a2f9f9daa6c70ecfb518ab7e17826e9fa6b908a912a3d0c8b). Compare the sender, recipient and signatures. The old key’s intervening attempt received `tx_bad_auth` before ledger inclusion. That response has no explorer record.

The [handover](web/handover.mjs) preauthorizes one SetOptions transaction with a signed-payload condition. A separate trigger account supplies the sequence number, leaving the payment account free to transact. A single operation retires the master key and installs the selected backup. Both are classic Ed25519 keys. An attacker who acts first can still spend or remove the authorization.

Open a completed download in the [receipt checker](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#verifyReceipt) on another device running Afterlight or use `node drill/verify-handover.mjs path/to/receipt.json`. The file stays local. The [verifier](web/verify-handover.mjs) requests six public records from Horizon, decodes transaction envelopes and checks signatures, amounts, account identities and the committed switch. The refusal cannot be independently authenticated from the file.

### Recovery to a new address

The [experimental contract](spikes/gate4-lifeboat/contract/src/lib.rs) and [browser and Node protocol](web/lifeboat.mjs) give the contract a bounded allowance through the native Stellar Asset Contract. A separate HashX-gated freeze disables spending. The contract checks ML-DSA-65 signatures for activation and for the destination-bound claim. The allowance, freeze, transfer and claim are separate steps. Interruption or expiry can leave funds locked.

In the [Gate 4 receipt](drill/lifeboat-gate.receipt.json), the [freeze](https://stellar.expert/explorer/testnet/tx/c32a070c8e0bce071ca104cea64aa705874206172324341297fc1b89e3135db7) left 16.9993170 XLM. The [contract received 10 XLM](https://stellar.expert/explorer/testnet/tx/4c54cb90d23929b417b8060adba02306e9991f8b6ecf483138a5a2547e1e76fa), leaving **6.9993170 XLM locked**. The [claim](https://stellar.expert/explorer/testnet/tx/7522d52705f7a079a196a63c39c2542885047d9ce67d4c769fd3d502c6b14ae1) increased the new account from 5 to 15 XLM. It [sent 8 XLM](https://stellar.expert/explorer/testnet/tx/bc3d55b0ab76f475554a3a53f633e9f91b157fce3fb09c55e15b4fad5211d7b9), more than it initially held. The additional CLI replay check was an RPC preflight only. The destination uses ordinary Stellar signing.

The browser verifies the deployed Wasm against the pinned SHA-256 digest. Testnet history and contract data can expire. The experiment requires a secure context and compatible browser. No mainnet custody, independent device isolation, automatic protection or security audit is claimed.

</details>

<details>
<summary>Historical freeze drill and simulated capabilities</summary>

### Historical freeze experiment

```sh
cargo run --release -p lb-cli -- drill --network testnet
```

Run it from the repository root with Rust 1.93 or newer, Node.js 26 and a network connection. It needs no wallet, key, environment variable or payment. The first run also installs the pinned npm packages. The drill creates fresh Testnet accounts and prints a transaction hash for every step the ledger included.

1. **Prepare before the theft.** Two of three funded accounts approve a freeze in advance.
2. **The keys are stolen.** The ordinary account is emptied. The protected one is frozen with its balance intact. The third loses its funds because the thief removes its approval first.
3. **Prove who owns the frozen account.** A post-quantum key confirms control and a native proof shows knowledge of the original secret.

The ownership proof needs free memory: 6 GB, or 4.5 GB on Windows with 6 GB left to commit. With less, the drill says so and stops after the key confirmation. The full record is saved under `out/`. This drill leaves the frozen funds locked. The guided payroll run is the one that keeps paying from the same address.

### Simulated parts, trust and limits

- **Simulated.** No cryptography is broken. Drill keys play the thief, and a drill key releases the freeze. Both are labelled `[SIMULATED CAPABILITY]` or `[DRILL KEY]`. There is no public detector for a broken key.
- **Committee.** In the drill, two of three committee keys attest that they checked the proof. One operator runs all three on one machine, so this shows the mechanism and gives no independent assurance. A dishonest or absent committee defeats that path. The payroll contract needs no committee, because its verifier contracts check the proof on the ledger.
- **Reference model.** The drill's last step, giving a frozen classic account a new owner, runs locally and is labelled `[REFERENCE IMPLEMENTATION]`. The frozen account waits until Stellar supports such a recovery.
- **Silent thief.** Someone who uses a copied key before anyone notices can spend within the limits, or remove a prepared freeze. Settled payments stay settled.
- **Not finished.** No independent audit, no Mainnet custody, no real-wallet run of the return button and no restored payroll account after its storage lapsed. See [verification and trust](docs/verification.md) and the [security review](docs/security-review.md).

</details>

## Check the build

Use Rust 1.93 or newer, Node 26 and Python 3. [CI](.github/workflows/checks.yml) also enforces 80% line coverage for the root Rust workspace. The account contract has its own Cargo workspace.

Some JavaScript tests call the native prover, so build it first.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
cargo build --locked --release -p lb-cli
node --test drill/*.test.mjs
node drill/build-site.mjs
node drill/release-check.mjs
node drill/renewals-check.mjs drill/renewals.receipt.json --offline
node scripts/browser-test.mjs
node scripts/testnet-check.mjs
# Optional read-only check against public Testnet history
node scripts/testnet-check.mjs --verify
# Optional local Soroban benchmark with pinned Wasm artifacts (docs/scale.md)
node drill/scale.mjs
cargo test --manifest-path contracts/account/Cargo.toml --locked --lib
cargo test --manifest-path contracts/commitments/Cargo.toml --locked --lib
node scripts/incident-check.mjs
node drill/portable-build.mjs
node drill/portable-live.mjs --smoke
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
python scripts/mutations.py
python scripts/contract_mutations.py
python scripts/scan.py
```

The two mutation scripts plant 41 faults and fail if the tests miss one. They cover 6 in the checkpoint policy, 27 in the spending and recovery rules of the account contract, and 8 in the succession model.

The portable build writes `out/afterlight-relay.html` and prints its SHA-256 digest. The local smoke check opens that file without a network connection. Build it before running the standalone Testnet test below. The browser checks require local Chromium, Edge or Chrome. Set `AFTERLIGHT_BROWSER` for a custom path. These additional commands **write public Testnet transactions** using fresh disposable accounts.

```sh
node scripts/incident-check.mjs --testnet
node drill/portable-live.mjs --testnet
node drill/commitments.mjs --testnet
node integrations/agent/demo.mjs --testnet
node scripts/live-account.mjs --testnet
node scripts/live-account.mjs --testnet --payroll
node scripts/live-account.mjs --testnet --independent
node drill/live-account.mjs --testnet
node drill/live-account.mjs --testnet --release
node drill/live-account.mjs --testnet --guard
node drill/live-account.mjs --testnet --refuse
node scripts/live-exit.mjs --testnet
node drill/renewals.mjs --testnet
node drill/renewals.mjs --testnet --miss-first
node drill/renewals.mjs --testnet --full
node drill/restored-exit.mjs --testnet
node scripts/live-handover.mjs --testnet
node scripts/live-lifeboat.mjs --testnet
node drill/lifeboat-gate.mjs --testnet ef825470f78ac7adae3e69d29aea29f2ae0204922582c14d1392be1185b9b3d1
```

For the contract build use Stellar CLI 30.0.1 and Rust 1.100.1 with wasm32v1-none. Run `stellar contract build --manifest-path spikes/gate4-lifeboat/contract/Cargo.toml --locked`. After a Testnet reset an authorized operator can append `--upload-built` to the gate command to upload the matching module.

## Integration and evaluation

Start with the [JavaScript relay SDK](portable/continuity.mjs) and its [CLI consumer](drill/portable-client.mjs). The standalone file includes the SDK, its pinned Stellar dependency and license notices. It can collect an approved invoice when the website is gone. It still needs Stellar connectivity, a public invoice reference, usable storage, an unexpired allowance and a fee payer. Account recovery also requires surviving credentials. Closing a disposable operator session loses unsaved keys.

The [agent example](integrations/agent/README.md) uses deterministic clients and a custom HTTP 402 exchange on loopback. It does not implement x402 or MPP. A separate demonstration of the registry uses escrow. Neither demo establishes production availability, independent organizational control or adoption.

[Run a usability trial](docs/pilot.md) · [Share public feedback](https://github.com/Andrew-Kevin-007/afterlight/issues/new?template=pilot.yml) · [Benchmark the release](docs/benchmarks.md)

## Further reading

[Implementation and review plan](docs/superpowers/plans/2026-12-21-live-handover.md) · [Deployment](docs/deployment.md) · [Signer analysis SDK](docs/sdk.md) · [Original freeze and committee evidence](docs/verification.md)

The earlier policy tools at `/review` include explicitly labelled models. The archived exercise at `/drill` left the original funds locked. Neither supplies outcomes to the live handover or recovery paths. The [original recovery plan](docs/superpowers/plans/2026-12-17-afterlight.md) documents the native Rust CLI, historical checkpoint and committee evidence.

## Contributors

- [Kevin Andrew](https://github.com/Andrew-Kevin-007) created and maintains Afterlight.
- [OpenAI Codex](https://github.com/codex) contributed as an AI coding assistant to the [Testnet relay race and receipt verification](https://github.com/Andrew-Kevin-007/afterlight/commit/1182671), browser tests and [technical walkthrough](https://github.com/Andrew-Kevin-007/afterlight/commit/75079ab).

## License

[Apache-2.0](LICENSE). The recovery prover adapts [ed25519-pokos](https://github.com/solana-program/ed25519-pokos-program) and the verifier contracts follow [Plonky3](https://github.com/Plonky3/Plonky3). See [NOTICE](NOTICE). Report a vulnerability as described in [SECURITY.md](SECURITY.md).
