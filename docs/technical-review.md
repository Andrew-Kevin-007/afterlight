# Technical review on Stellar Testnet

Start with [one treasury and named invoices](https://afterlight-stellar.afterlight-stellar.workers.dev/incident/?live=1#linked). For the other paths, start a [fresh payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#consent), [registry](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#registryRun) or [agent run](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#agentRun). Each creates a separate disposable environment after you confirm. Keep the tab open. Recovery needs a Chromium browser with WebCrypto ML-DSA-65. Use only Testnet funds. Never provide a private key.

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

### Reopen a batch during recovery

**Read-only check, no faucet needed.** Run `node drill/portable-client.mjs trace-ids drill/linked.reference.json`. The [public reference](../drill/linked.reference.json) contains identifiers and terms only. The client must obtain statuses and original transfers from Stellar. In the browser run the first ID paid at ledger 6,498,572. Recovery began at 6,498,577. A separate browser [paid the second at 6,498,581](https://stellar.expert/explorer/testnet/tx/d4ced87102fc9107edf0450ce247352f45321798882fd847467f6d0703c0e791) and retried the first with zero transfers. The replacement was active at 6,498,589. The third paid at 6,498,591. A fresh trace matched the three invoices with three native transfers. Historical RPC availability is limited. If the network loses the records, create a new run below.

In [Named invoices](https://afterlight-stellar.afterlight-stellar.workers.dev/incident/?live=1#linked), the same disposable G account first deploys and funds the registry, then deploys the recovery account. The owner imports the first two IDs, then all three in a different order, then all three again. The runner checks that principal debited equals two invoices, one invoice, and zero. The sponsored transactions leave 1,000 test XLM in the treasury. Its discretionary limit is 100. Funding completes before the original signer is disabled. This is a composition of two deployed contracts, with no new controller permission to withdraw escrow.

1. Pay one ID, start recovery and save the public JSON. Keep the first tab open for activation.
2. Open the same tool in a separate browser and load that file. The [reader](../web/linked.mjs) pins both Wasm hashes, checks that both contracts name the same owner and verifies the three IDs, recipient, amounts and windows against a common ledger. It ignores the file’s transaction history. Check the registry and treasury addresses against a trusted copy. The file does not authenticate who issued it.
3. Pay another ID from the second browser. Retry the first one. The relay checks the operation result and the exact number, direction and amount of native transfers. Each submission can consume fees.
4. Refresh in the first tab. Activate the replacement and pay the last ID. The second browser cannot obtain the replacement key from this public file. Choose **Trace transfers on Stellar** to reconstruct paid or refunded IDs across browsers. The reader queries registry events and checks each original transaction, method, ID, native transfer, recipient, amount and fee. This requires available RPC history. The file contains the last 40 local attempts and 20 observations, plus the most recent reconciliation if downloaded immediately after tracing. The CLI equivalent is `node drill/portable-client.mjs trace-ids afterlight-invoices.json`.

A second application can also use the public file without the website. Read it with `node drill/portable-client.mjs read-ids afterlight-invoices.json`. Check the expected registry, ID, recipient and whole XLM amount against your original records. Only then use `node drill/portable-client.mjs --settle-id-testnet afterlight-invoices.json REGISTRY ID RECIPIENT WHOLE_XLM`. The relay uses a new disposable fee payer. It cannot choose a different destination or amount.

Run `node scripts/linked-check.mjs --testnet` after building the site for the [two-profile test](../scripts/linked-check.mjs). It publishes fresh Testnet transactions.

Reopening reconciles existing funded IDs. It cannot add obligations after the signer lock or correct an immutable ID. A new ID or registry can create another obligation. The original [row-based payroll](../contracts/account/src/lib.rs) remains a distinct flow. The named registry has its own escrow and expiry. A payout still needs a funded fee payer and live storage.

## 3. Which actions does the operator control?

**Writes to Testnet.** In fresh payroll, inspect the first payment, initiate recovery, then let a second browser collect Ben’s invoice or have the operator retry. Refresh the original tab using its collection check, continue to activation, retry old requests and verify the downloaded run against Stellar. Compare the fee source and transfer events with the [receipt verifier](../web/verify-account.mjs). The [relay race](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) is a separate run. Start a fresh race and compare both outcomes with the single transfer.

Named invoices allows individual retries and payments on either side of activation. The original [incident controller](../web/incident.js) fixes the two amounts, the first payment and the order of recovery steps. It does not offer arbitrary fault injection, selection of any invoice at any step or per-call state diffs. The live journal compares successive operator snapshots. One step can include multiple transactions. Grant signing happens locally.

To exercise both the custom registry and payroll in a real browser, build the site and run `node scripts/testnet-check.mjs --testnet`. This writes to disposable Testnet accounts, reads the live conditions after the first invoice, then finishes the handover and verifies the receipt.

## 4. Can a second agent finish a payment?

**Writes to Testnet.** Run `node integrations/agent/demo.mjs --testnet` for actual HTTP requests to a [loopback service](../integrations/agent/service.mjs). Compare the two payment sources and recovery order in the [seven-record verifier](../web/verify-service.mjs). The [browser client](../web/agent-live.mjs) uses local worker messages. Both settle two fixed 1 XLM invoices on Stellar. The report contents and responses are application observations.

The CLI rotates a service credential after recovery. Its HTTP challenge binds a public invoice and the service checks the settlement before returning a report. The old credential must receive HTTP 403. The replacement receives access to the remaining 1 test XLM invoice from a total of 2. This is service authorization. Public callers can still execute the fixed on-chain payments. Neither agent inherits the controller’s 25 XLM discretionary limit. The loopback service uses MPP HTTP envelopes with a custom `afterlight` method. There is no external merchant or support for generic Stellar MPP transfers. See [wire format and boundaries](../integrations/agent/README.md).

## 5. Can the operator certify continuity in advance?

**Read-only.** [Check an existing payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/incident?live=1#audit) with a public payday link. A fresh payroll fills this field automatically. The [reader](../web/payday.mjs) verifies the contract code, reads account and contract state at a common ledger, and checks the expected exit signer, funding and allowance, expiry and storage lifetimes. Storage lifetimes are sampled separately. Contract getters use Stellar RPC simulation for reads. No simulated payment is counted as executed. Export the JSON to inspect individual invoices, epoch, authority and the observed ledgers. A failed read clears the previous verdict.

Use `node drill/lifetime.mjs --demo` for the shared deployment or `node drill/lifetime.mjs payroll.json` for a downloaded payroll receipt saved as `payroll.json`. The [inspector](../drill/lifetime.mjs) reads storage from Testnet. To inspect the rows and expiry separately, substitute Ben’s public link in `node drill/portable-client.mjs read "LINK"` using the [portable client](../drill/portable-client.mjs).

Storage availability alone cannot establish signer access, possession of recovery material or future service availability. The [report](../web/continuity-audit.mjs) includes seven dependency assessments, proof verifier lifetimes and the observed account state. Load its v2 JSON in another browser to fetch the latest state and compare it with the saved values. Matching values cannot authenticate an earlier read. A changed value can indicate either an edited file or a real change on Stellar.

## 6. How much headroom exists?

**Read-only on Stellar.** Run `node drill/benchmarks.mjs --testnet` to check prior transaction histories, read the current instruction ceiling and time local grant issuance. See [measurements and method](benchmarks.md). The independent recovery declared 363,615,873 instructions against a sampled ceiling of 400,000,000. That left 36,384,127 instructions at that sample. The declaration does not measure CPU consumption.

Only two of the 1,000 locally signed grants reached Stellar in that payroll. A two-relay race cannot establish sustained throughput. The [local Wasm benchmark](scale.md) compares recovery across issued and exercised grant counts and measures serialized account storage. Run `node drill/scale.mjs` with the pinned build artifacts. Full payroll restoration after archival and sustained public-network throughput remain unmeasured. Missing historical records after a network reset leave the historical check unresolved.
