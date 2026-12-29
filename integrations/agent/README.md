# Buy a report while the controller is frozen

A metered service sells two readings of a Stellar treasury, one test XLM each. The owner fixes the two invoice recipients and amounts in advance. An automated client buys the first report. The owner starts proof recovery. A fresh client buys the second report while the controller's discretionary authority is zero.

[Try the browser experiment](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#agentRun) in Chromium with WebCrypto ML-DSA-65. Keep the tab open through activation. Each fresh run makes public Stellar Testnet transactions.

The [browser and CLI](../../web/agent-live.mjs) share the same payment and recovery flow. In the browser a disposable [Web Worker](../../web/agent-meter.mjs) receives public invoice information and checks the contract directly through Testnet RPC. It returns local 402 and 200 messages. The CLI sends actual HTTP requests to a loopback server. Neither version contacts an outside merchant.

## Run it

Use Node 26 at the repository root with the existing drill dependencies. If needed, install them with `npm ci --prefix drill --ignore-scripts --no-audit --no-fund`.

| Command | Effect |
| --- | --- |
| `node --test drill/agent-live.test.mjs drill/agent-service.test.mjs` | Offline checks for the meter, loopback HTTP server and captured public Horizon records |
| `node integrations/agent/demo.mjs --verify` | Read seven public Testnet records for the [saved example](../../web/service.receipt.json) |
| `node integrations/agent/demo.mjs --testnet` | Write fresh public Testnet transactions, generate a recovery proof and check the resulting records |
| `node drill/build-site.mjs` then `node drill/agent-live-browser.mjs --testnet` | Repeat the live experiment in a fresh local Chromium profile using the browser worker |

The live command needs Friendbot, Testnet RPC and the deployed Testnet contracts. Allow several minutes for ledger closes and recovery. The program prints progress and public transaction IDs to stderr, then a JSON receipt to stdout. No wallet or environment variables are required. If the run stops, inspect the last confirmed transactions before starting a new one. Every run creates a separate disposable treasury.

## What happened in the recorded run

| Ledger | Event | Flexible spending observed |
| --- | --- | ---: |
| [6,475,293](https://stellar.expert/explorer/testnet/tx/bb768d5dc61a06b95a44497fe404ee60dc00e78bf4b97acd30dce9e88c564ee9) | First agent pays 1 test XLM and receives the first report | 25 XLM |
| [6,475,296](https://stellar.expert/explorer/testnet/tx/77377ca71a44adbd0f0ae6bb6d3d7f09aece67124d2328854be7a75baa2d6845) | Stellar accepts the owner's recovery proof | 0 XLM |
| [6,475,299](https://stellar.expert/explorer/testnet/tx/f327f9bfa278164bf7f9e2d05e1b2a5871fec107f1ff1037f20f43024026b88a) | A different fee account pays 1 test XLM for the second report | 0 XLM |
| [6,475,309](https://stellar.expert/explorer/testnet/tx/9f0b98416f36ddd533755e27d7812bb4a1e43d7746aa5aa09ae9b8e0210c325c) | Replacement activates on the original treasury | 25 XLM |

The agents may trigger two fixed payments. Neither receives the controller's separate 25 XLM budget. The initial treasury balance is 40 test XLM. The live runner checks the final balance is 38, both rows are marked paid and the outstanding reserve is zero. Separate accounts pay transaction fees.

## How the current HTTP service meters access

The CLI uses the MPP [HTTP challenge](https://mpp.dev/protocol/challenges), [credential](https://mpp.dev/protocol/credentials) and [receipt](https://mpp.dev/protocol/receipts) envelope with a **private `afterlight` charge method**. A general [Stellar MPP charge](https://github.com/stellar/ecosystem-resources/blob/main/agentic-payments/README.md) uses a token transfer. This service requires a successful `settle(row)` invocation on the pinned payroll contract. An off-the-shelf Stellar charge client or x402 facilitator cannot pay it. The browser worker has no HTTP credentials or rotation. The saved example predates rotation.

1. The [service](service.mjs) binds to a random loopback port. The first client receives an ephemeral access token scoped to invoice 0. Its GET receives HTTP 402 and a `WWW-Authenticate: Payment` challenge. The server checks the current contract, lock, reserve, recipient and expiry via [Testnet RPC](../../web/payday.mjs). The client compares the complete charge against its local approval.
2. The first client pays a fixed 1 test XLM invoice. Its next GET carries `Authorization: Payment` with the original challenge and settlement hash and ledger. The server checks the envelope hash, operation, return value, exact native transfer and new paid bit before returning HTTP 200 with a `Payment-Receipt`. The client checks the receipt reference against its payment.
3. Only the owner-side orchestrator can rotate service access. Rotation requires a fresh ledger showing the first invoice paid, the second unpaid, a pending recovery in epoch 1, zero flexible spending and exactly 1 test XLM reserved. The old token gets HTTP 403. A new client can request only invoice 1. It must use a different fee account. The server checks both the remaining reserve and its reduction to zero.
4. A second redemption of a consumed credential gets HTTP 403. The current client can retrieve its cached reading without paying again. This cache exists only in memory. An incomplete ledger check never serves a fresh report. If the activation-time read is interrupted the runner can retry that read twice. It never resubmits a payment based on that error.

## Evidence and boundaries

The [read-only verifier](../../web/verify-service.mjs) checks transaction envelopes, deployed code, constructor terms, signer change, settlement events, native transfers and recovery order. It uses saved outcome bytes checked against Stellar's result commitments if RPC history has rolled off. Testnet resets can remove the records entirely.

The new CLI receipt includes `policy.limitStroops` (20,000,000), `perRequestStroops` and `inheritedStroops` (10,000,000 each), and `retiredStatus` (403). The service access limit is backed by the two fixed invoices. The ledger independently establishes distinct transaction sources, amounts, recipients and ordering. HTTP credentials, report delivery, retries, and the discretionary spending snapshot are application observations.

The two agents run on one device. Rotation revokes access to this service. Anyone can still relay either funded obligation to its original destination while its window remains open. No client can redirect the payment or inherit arbitrary discretionary authority. The receipt binds a fixed obligation to an HTTP challenge through server-side checks. The challenge itself is not embedded in the on-chain transaction. Durable cross-server entitlements, generic merchant integration and Mainnet custody are outside this example.
