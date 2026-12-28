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

## How the service meters access

1. The [service](service.mjs) binds to a random loopback port. A temporary bearer token limits access to this demonstration. Each `GET /v1/reports/0` or `GET /v1/reports/1` requests one reading.
2. For an approved unpaid row, the server returns HTTP 402 with the exact public payment terms. The agent compares every field with the owner's approval before relaying `settle(row)`. The HTTP response cannot select a new destination.
3. The agent retries the request. The server reads [pinned contract state](../../web/payday.mjs) directly from Testnet. It checks the owner, row terms, paid bit, storage, account lock, reserve and expiry. A client-supplied transaction hash never grants access.
4. A confirmed payment unlocks HTTP 200 with the ledger, epoch, recovery state, discretionary authority and outstanding commitments. A subsequent request returns the same cached reading. An inconclusive initial ledger check returns HTTP 503.

## Evidence and boundaries

The [read-only verifier](../../web/verify-service.mjs) checks transaction envelopes, deployed code, constructor terms, signer change, settlement events, native transfers and recovery order. It uses saved outcome bytes checked against Stellar's result commitments if RPC history has rolled off. Testnet resets can remove the records entirely.

The two reports, HTTP statuses, retry behavior and restored spending snapshot are observations of the live program. The ledger independently establishes the two distinct transaction sources, payment amounts, recipients and ordering. It cannot establish physical device separation or prove every intervening operation.

The agents are deterministic clients on one device. This example uses a custom exchange over Afterlight's Stellar settlement contract. It does not implement x402 or MPP. The two invoices authorize immediate settlement by anyone. Access to this demonstration's reports is session-local, and the report cache disappears on shutdown. Production merchant authentication, durable entitlements, Mainnet custody and autonomous provider selection are outside this example.
