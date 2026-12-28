# Checking saved Testnet records

[Open the explorer](https://afterlight-stellar.afterlight-stellar.workers.dev/testnet) and choose **Check all 32 saved records**. Select an experiment and choose the **Check … with Stellar** button to compare it with public history. No account is required.

Each of the five recordings has two ways to check the evidence. The live check queries public Stellar Testnet services. The local check compares the published receipts with [32 bundled Horizon records](../web/archive-data.mjs) using the same operation and event verifiers.

| Recording | Transactions | What the verifier matches |
| --- | ---: | --- |
| [Interrupted payroll](../web/independent.receipt.json) | 14 | A separate fee account delivered B during recovery. Both operator retries transferred zero. Two old requests failed on the ledger. |
| [Standalone relay](../web/standalone.receipt.json) | 1 | The second row settled with one native transfer of 150 test XLM. |
| [Repeated import](../web/commitments.receipt.json) | 8 | The treasury funded only new IDs and delivered 450 test XLM. The final import funded zero. |
| [Agent replacement](../web/service.receipt.json) | 7 | Two distinct fee accounts executed approved payments on opposite sides of the recovery request. |
| [Concurrent submissions](../web/race.receipt.json) | 2 | Two sources submitted the same row. One call transferred funds. The other skipped payment. |

## What local verification means

The [dedicated worker](../web/archive-worker.mjs) loads the SDK, verifier modules, saved records and five receipts from the build. It serves known transaction hashes from memory through the existing Horizon code path. Unknown hashes fail locally. The worker does not sign, submit, call public RPC or change the page's network behavior. It closes after one check.

The [shared checks](../web/archive-checks.mjs) decode envelopes, recompute transaction hashes, compare saved invocation outcomes to result commitments and inspect the relevant operations and events. The archive stores the transaction hash, ledger, close time, success flag and XDR envelope and result. Each experiment also has a digest pin covering the saved fields, including fees and timestamps. This helps catch accidental changes to a fixture. The code and the data are distributed together. Anyone able to replace both could replace the pins too.

**A local match establishes internal consistency only.** It cannot establish independent ledger inclusion, current balances, contract availability, device identities, local HTTP responses or whether a browser was closed. Horizon history can show contract failure without the original RPC diagnostic. A Testnet reset can make live checks unavailable. Keep local and live results separate.

## Reproduce

With Node 26 and the pinned drill dependencies installed, run the checks without contacting Stellar.

```sh
node --test drill/archive.test.mjs
```

For a local browser run, first build the site. The browser can load the static files from localhost while external HTTPS access is blocked.

```sh
node drill/build-site.mjs
node drill/preview.mjs
```

On a page served by that build, the following browser console command returns five summaries and a list of ledger records for each match.

```js
const {checkArchive} = await import('/archive.mjs');
const results = await checkArchive();
console.table(results.map(({label, count, matched}) => ({label, count, matched})));
```

To refresh the tracked fixtures deliberately, run `node drill/archive-refresh.mjs --testnet`. This reads the public transaction hashes in the receipts, discards unrelated fields and replaces the archive only after obtaining 32 distinct records. Review any changed rows against public history before updating digest pins. Repeat the offline tests after any change.
