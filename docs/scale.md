# Recovery with exercised grants

With two invoices and one grant exercised, issuing another 99 unused permissions left the measured recovery cost unchanged. With 32 grants exercised the account held 33 ledger entries. Recovery verified the same ownership proof in every case and froze discretionary spending. The first invoice still settled once under the freeze, and 32 repeated requests each returned false.

## Reproduce locally

Use the four Stellar CLI builds under [Build and check](../contracts/account/README.md#build-and-check) to populate `contracts/account/dist` and `contracts/stark-verifier/dist`. Use the pinned Node dependencies in `drill`, Rust and Cargo. Run from the repository root.

```sh
node drill/scale.mjs
```

The [launcher](../drill/scale.mjs) checks all four Wasm hashes against [the deployed versions](../web/account-deployment.mjs). It decodes the [public recovery transaction](https://stellar.expert/explorer/testnet/tx/eb72deeb8e1548799b86ecbb32684cdfb43d97e95ce7c5e10470a101db4a986f) from the saved Horizon fixture and checks its hash, destination and method. It passes the 96,477-byte proof, replacement public key and possession signature to the [Soroban test](../contracts/account/tests/scale.rs). No Stellar access, wallet, private key file or proof generation is required. The test is opt-in because the compiled Wasm files are local build outputs.

## Local Soroban SDK 30.0.0 measurements

The last three columns are host instruction counts. The storage column counts serialized XDR ledger entries owned by the account contract immediately before recovery. It excludes Wasm, external token entries, TTL entries, transaction envelopes and rent.

| Issued | Exercised | Invoices | Entries | Storage bytes | Recovery | First settlement | Last retry |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 2 | 1 | 3,216 | 345,376,452 | 966,241 | 624,366 |
| 1 | 1 | 2 | 2 | 3,480 | 345,379,867 | 969,851 | 625,901 |
| 100 | 1 | 2 | 2 | 3,480 | 345,379,867 | 969,851 | 625,901 |
| 32 | 32 | 2 | 33 | 10,300 | 345,388,802 | 1,003,493 | 626,325 |
| 32 | 32 | 32 | 33 | 12,580 | 345,504,722 | 1,119,413 | 686,535 |

Each case starts with a clean local ledger using the public scope of the proof and synthetic token balances. The harness registers the actual Wasm account, verifier and both verifier dependencies. The Soroban host provides the Stellar asset contract for a local credit asset. A test daily key signs a distinct ML-DSA permission for each app. Every exercised grant spends one token base unit through the contract. The test checks the persistent entry count, epoch change, spending freeze, settlement results, final balances, activation and rejection of a pre-recovery request when grants exist. It never submits to a public network.

Recovery does not enumerate the outstanding permissions. Unused permits produce no persistent used-grant entries. Exercising more permits adds state, and growing the payroll increases the size of the instance that recovery writes. These samples do not establish a general upper bound. The recorded maximum recovery memory in these cases was 5,084,099 bytes.

A serial retry measures the cost of skipping a paid row. For observed concurrent submissions and fees, use [the two-relay Testnet benchmark](benchmarks.md). Host measurements omit transaction overhead and cannot predict congestion, throughput, restoration charges or inclusion under future ledger settings. The proof was reused to hold proof size and context constant. Generating proofs, elapsed recovery delays and network availability are outside this measurement.
