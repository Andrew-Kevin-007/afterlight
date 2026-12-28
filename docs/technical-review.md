# Technical review on Stellar Testnet

Start a [fresh payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#consent), [registry](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#registryRun) or [agent run](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#agentRun). Each creates a separate disposable environment after you confirm. Keep the tab open. Recovery needs a Chromium browser with WebCrypto ML-DSA-65. Use only Testnet funds. Never provide a private key.

For command-line checks, use Node 26 from the repository root and the dependencies pinned in [drill/package-lock.json](../drill/package-lock.json). If needed, run `npm ci --prefix drill --ignore-scripts --no-audit --no-fund`. Public Testnet transactions require available contracts, Friendbot and Stellar infrastructure. If a response times out, check the last transaction hash and current state before retrying. A preflight response cannot establish ledger inclusion.

## 1. Can an employee collect without Afterlight?

**Writes to Testnet.** This [isolation test](../drill/portable-live.mjs) closes the operator browser and preview server. Another profile opens the standalone file, reads the pending recovery, pays invoice B and checks the paid bit. The Node client checks the transfer separately. Set `AFTERLIGHT_BROWSER` to your Chromium executable if necessary.

```sh
node drill/build-site.mjs
node drill/portable-build.mjs
node drill/portable-live.mjs --testnet
```

To use another client on your own payroll, copy Ben’s public link during recovery and follow the [CLI collection instructions](../portable/README.md). The [SDK](../portable/continuity.mjs) still needs Stellar access, a fee payer, valid storage, funding and an open settlement window. This proves independent collection. It does not demonstrate restoring an owner’s recovery material after device loss.

## 2. Does a second payroll import fund the same debt twice?

**The first command writes to Testnet. The second checks the new receipt.**

```sh
node drill/commitments.mjs --testnet
node drill/commitments.mjs verify out/commitments.receipt.json
```

For custom inputs, open the [live registry](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#registryRun). Use three distinct public test IDs of 1–32 uppercase letters, digits, underscores or hyphens and a whole amount of 1–1,500 test XLM per invoice. The v2 receipt uses ASCII IDs padded on the right with zeros to 32 bytes. The verifier reconstructs the calls using these exact terms. The original v1 fixture keeps its original repeated-byte encoding. Download the new receipt and pass its path to the same CLI verifier.

Inspect the [registry](../contracts/commitments/src/lib.rs) and [event verifier](../web/verify-commitments.mjs). The first import funds A and B. After A settles, importing B, C and A funds only C. Retrying A transfers zero. The final import adds zero principal. Network fees still apply. The eight included transactions do not include a changed-terms refusal.

The registry uses immutable terms and persistent IDs within one escrow contract. The [recovery account](../contracts/account/src/lib.rs) still identifies payroll by row. These are separate contracts. Reusing an ID in a different registry gives no duplicate protection. Versioned corrections and cross-application recovery of an interrupted import remain open.

## 3. Which actions does the operator control?

**Writes to Testnet.** In fresh payroll, inspect the first payment, initiate recovery, then let a second browser collect Ben’s invoice or have the operator retry. Refresh the original tab using its collection check, continue to activation, retry old requests and verify the downloaded run against Stellar. Compare the fee source and transfer events with the [receipt verifier](../web/verify-account.mjs). The [relay race](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) is a separate run. Start a fresh race and compare both outcomes with the single transfer.

The [incident controller](../web/incident.js) fixes the two amounts, the first payment and the order of recovery steps. It does not offer arbitrary fault injection, selection of any invoice at any step or per-call state diffs. The live journal compares successive operator snapshots. One step can include multiple transactions. Grant signing happens locally.

To exercise both the custom registry and payroll in a real browser, build the site and run `node scripts/testnet-check.mjs --testnet`. This writes to disposable Testnet accounts, reads the live conditions after the first invoice, then finishes the handover and verifies the receipt.

## 4. Can a second agent finish a payment?

**Writes to Testnet.** Run `node integrations/agent/demo.mjs --testnet` for actual HTTP requests to a [loopback service](../integrations/agent/service.mjs). Compare the two payment sources and recovery order in the [seven-record verifier](../web/verify-service.mjs). The [browser client](../web/agent-live.mjs) uses local worker messages. Both settle two fixed 1 XLM invoices on Stellar. The report contents and responses are application observations.

The 25 XLM discretionary limit belongs to the controller. Neither agent inherits that budget. There is no external merchant, x402 or MPP interoperability, or transfer of an open-ended spending policy between providers.

## 5. Can the operator certify continuity in advance?

**Read-only.** [Check an existing payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#audit) with a public payday link. A fresh payroll fills this field automatically. The [reader](../web/payday.mjs) verifies the contract code, reads account and contract state at a common ledger, and checks the expected exit signer, funding and allowance, expiry and storage lifetimes. Storage lifetimes are sampled separately. Contract getters use Stellar RPC simulation for reads. No simulated payment is counted as executed. Export the JSON to inspect individual invoices, epoch, authority and the observed ledgers. A failed read clears the previous verdict.

Use `node drill/lifetime.mjs --demo` for the shared deployment or `node drill/lifetime.mjs payroll.json` for a downloaded payroll receipt saved as `payroll.json`. The [inspector](../drill/lifetime.mjs) reads storage from Testnet. To inspect the rows and expiry separately, substitute Ben’s public link in `node drill/portable-client.mjs read "LINK"` using the [portable client](../drill/portable-client.mjs).

Storage availability alone cannot establish signer access, possession of recovery material or future service availability. There is no unified, independently verified report for every failure scenario.

## 6. How much headroom exists?

**Read-only on Stellar.** Run `node drill/benchmarks.mjs --testnet` to check prior transaction histories, read the current instruction ceiling and time local grant issuance. See [measurements and method](benchmarks.md). The independent recovery declared 363,615,873 instructions against a sampled ceiling of 400,000,000. That left 36,384,127 instructions at that sample. The declaration does not measure CPU consumption.

Only two of the 1,000 locally signed grants reached Stellar in that payroll. A two-relay race cannot establish sustained throughput. Recovery cost across grant counts, full payroll restoration after archival and performance under sustained contention remain unmeasured. Missing historical records after a network reset leave the historical check unresolved.
