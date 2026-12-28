# What interrupted payroll cost on Testnet

In two recorded runs, the last invoice settled **15 seconds after recovery began and 55 seconds before the replacement activated**. These intervals come from ledger close times. They exclude time spent preparing the proof before submission.

## Reproduce the measurements

From the repository root, use Node 26 and the [drill dependencies](../drill/package-lock.json). Both commands print JSON. Neither submits transactions.

```sh
node drill/benchmarks.mjs --testnet
node drill/benchmarks.mjs --offline
```

The [runner](../drill/benchmarks.mjs) calls the [receipt verifier](../web/verify-account.mjs), reads network configuration and times local permission issuance. The online command uses Testnet RPC and Horizon to check both payroll runs and the relay race. Its output includes the transaction hash, close time, ledger and charged fee for each payroll step. A Testnet reset can remove history.

Offline mode substitutes [operator](../drill/fixtures/payroll-horizon.json) and [race](../drill/fixtures/race-horizon.json) Horizon fixtures. It verifies envelopes and outcomes against those saved results. The independent run and current network limit require network access. The operator fixture has no close times, so the runner reports ledger deltas with null seconds.

## Timeline and proof size

| Measurement | [Operator](../web/payroll.receipt.json) | [Independent relay](../web/independent.receipt.json) |
| --- | ---: | ---: |
| Included transactions | 13 | 14 |
| Account creation to invoice A | 30 s | 40 s |
| Recovery to invoice B | 15 s | 15 s |
| Invoice B to activation | 55 s | 55 s |
| Recovery to activation | 70 s | 70 s |
| First to last included record | 130 s | 140 s |
| Recovery proof bytes | 96,477 | 96,637 |
| Declared recovery instructions | 363,239,378 | 363,615,873 |
| Writable footprint entries in recovery | 1 | 1 |
| Instructions below sampled ceiling | 36,760,622 | 36,384,127 |

The [configuration read](../web/proof-check.mjs) returned 400,000,000 instructions per transaction at Testnet ledger 6,475,368. The independent recovery declared 90.90% of that ceiling. A declaration includes headroom. It does not measure actual CPU execution. The runner compares each historical declaration with the limit at the time of the read. Configuration can change.

## Fees by operation

Amounts below are stroops. Ten million stroops equal one test XLM. The pre-inclusion refusal has no ledger fee in these records. Included failures and skipped calls do incur fees. The dash marks a call that did not occur.

| Ledger operation | Operator | Independent relay |
| --- | ---: | ---: |
| Create disposable accounts | 600 | 600 |
| Deploy and approve payroll | 1,545,204 | 340,939 |
| Disable original signer | 100 | 100 |
| Daily controller payment | 41,195 | 24,782 |
| Delegated app payment | 139,874 | 57,805 |
| Settle A | 11,630 | 11,630 |
| Submit recovery proof | 1,299,919 | 536,439 |
| Settle B | 12,536 | 12,537 |
| Retry A | 2,032 | 2,032 |
| Retry B | — | 2,032 |
| Activate replacement | 4,687 | 4,687 |
| Refused daily request | 19,552 | 19,553 |
| Refused app request | 34,030 | 34,031 |
| Replacement payment | 20,510 | 20,511 |
| **Total** | **3,131,869** | **1,067,678** |

The runs used different dates and network conditions. The fee difference cannot be attributed to the relay architecture. These totals cover only the listed transactions. They exclude the value transferred and do not forecast Mainnet costs.

## Two relays requesting one row

In [ledger 6,462,252](../web/race.receipt.json), [one source](https://stellar.expert/explorer/testnet/tx/ab7fc066a2a69991d03a747c0b476c21f386a689adebde0866726252d1f4c8dd) paid the fixed 150 test XLM and incurred 11,574 stroops in fees. The [other source](https://stellar.expert/explorer/testnet/tx/016a82ecb0cbfd9604ca952511b66d0017fad11f06763eeb32f0bf0fe5a61658) transferred zero and incurred 11,105 stroops. The verifier checks both transaction sources and the single native transfer. This one pair of calls establishes neither sustained throughput nor exact submission timing.

## Local grant issuance

The runner generates an ephemeral daily key and performs one warm-up issuance. Each measured batch calls [issueGrants](../web/account-keys.mjs) with fresh ML-DSA-65 app keys. It creates, signs and checks each permission sequentially. The timer excludes daily-key creation, ledger calls and proof generation.

| Grants | Three samples in ms | Median in ms |
| ---: | --- | ---: |
| 1 | 1.40, 1.41, 1.23 | 1.40 |
| 10 | 15.13, 16.58, 13.60 | 15.13 |
| 100 | 156.11, 143.58, 137.36 | 143.58 |
| 1,000 | 1,387.96, 1,358.06, 1,445.82 | 1,387.96 |

Recorded on Node v26.15.0, Windows x64, Intel Core i7-12650H. Scheduling, hardware and runtime affect these figures. In the guided payroll runs only the first and last grants reached Stellar. These measurements do not establish that 1,000 simultaneous on-chain payments are feasible.

## Reimport after a partial payout

The [Soroban host test](../contracts/commitments/src/tests.rs) creates 1,000 distinct IDs in **one registry**. It imports in groups of 32, settles the 500 odd IDs, reverses the file and imports in groups of 17. The second import adds zero principal. Resubmitting every row produces 500 skips and 500 transfers. The recipient ends with all 1,000 base units. Escrow and treasury balances end at zero.

```sh
cargo test --locked --manifest-path contracts/commitments/Cargo.toml --lib a_thousand_reordered_obligations
```

This exercises 91 imports and 1,500 settlement calls in a local native host with mocked authorization. It measures reconciliation correctness. It does not establish network throughput or the cost of submitting those transactions on Stellar. The [live Testnet trace](../contracts/commitments/README.md) uses three distinct IDs, one recipient and eight included transactions. The repeated settlement and final reimport each declared zero writable entries.

## Storage and operational limits

The [storage review](security-review.md) documented 300,052 bytes across a dormant payroll account and verifier entries against then-observed transaction limits of 132,096 bytes written and 200,000 read. A [restore declaring 132,096 bytes](https://stellar.expert/explorer/testnet/tx/e776723e9b9d685fdf982a5fc207b96805c82f64648071034a97cbe3e940d6b9) succeeded. Three transactions restored older project entries under a forced lower ceiling. The review did not demonstrate restoration of a fully archived payroll account. Restoring storage cannot renew an expired asset allowance.

These storage observations come from earlier experiments. The benchmark command does not perform a restore. Use `node drill/lifetime.mjs --demo` to inspect current demo storage without extending it.
