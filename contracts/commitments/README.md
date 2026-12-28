# A payroll file can be replaced. An invoice keeps its identity.

The treasury funds invoices A and B and the relay pays A. A second file arrives in the order **B, C, A**. B still has funds, C is new and A has already been paid. The second file costs the treasury only C's amount. A third file containing all three obligations costs zero in new deposits.

This is a separate Stellar Testnet contract. The original [account contract](../account/README.md) settles fixed rows from an allowance during recovery. This prototype **escrows** the approved amount in a registry and identifies each obligation across imports. It has no discretionary controller or recovery mechanism. Both paths have independent receipts.

## Verify the run

Run from the repository root with Node 26. The first command installs the pinned JavaScript dependencies. The second checks the recorded contract and seven calls against public Testnet history. The last exercises the verifier offline with [saved transaction envelopes and results](../../drill/commitments.fixture.json).

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/commitments.mjs verify web/commitments.receipt.json
node --test drill/commitments.test.mjs
```

The [public receipt](../../web/commitments.receipt.json) covers [one registry](https://stellar.expert/explorer/testnet/contract/CBZQZJRWLXPSQGL7JXPR7T5HV2EG76BNN4JCQO3CG4OFTEB7QJRKEL33), one treasury, one relay and one recipient. A, B and C deliberately share the same amount and recipient. The three IDs are distinct 32-byte values filled with the ASCII byte for their respective letter.

| Ledger | Operation | Into escrow | To recipient | Writable entries | Fee in stroops |
|---|---|---:|---:|---:|---:|
| [6475321](https://stellar.expert/explorer/testnet/tx/b6c6ea4d36a599b0676ea1816af12ea475b178a344cfbe297c5d930d86868cee) | Deploy | 0 | 0 | 1 | 27,359 |
| [6475322](https://stellar.expert/explorer/testnet/tx/3dc93f5a02b4696c22801326cc6422f1b5bf8f8429bdbe8c33092d9695c7b78a) | Fund A, B | 300 | 0 | 4 | 177,179 |
| [6475323](https://stellar.expert/explorer/testnet/tx/47e26a9a1a8c0c0de9ca23192eefb4cd71081b02c7049d33a3dd7d9e3996f68b) | Pay A | 0 | 150 | 3 | 8,120 |
| [6475324](https://stellar.expert/explorer/testnet/tx/ebec67218bdfc61b90ce4494fcc9babac56249b98a0974d60de373d334371f13) | Import B, C, A | **150** | 0 | 3 | 45,928 |
| [6475325](https://stellar.expert/explorer/testnet/tx/02adb2cbe9a1440e6c8051a0933ae3596099705d4261adf00a35c5fd4e7d7774) | Retry A | 0 | **0** | **0** | 1,895 |
| [6475326](https://stellar.expert/explorer/testnet/tx/9066f1b847471fb78a79892b8fa3ad4abec2bd462335cba961f2081c73237d0e) | Pay B | 0 | 150 | 3 | 8,120 |
| [6475327](https://stellar.expert/explorer/testnet/tx/42413d04509ef5e98ec6b4a6abdd61a82b8c0ec49b9b556172ef018f2de371a9) | Pay C | 0 | 150 | 3 | 8,120 |
| [6475328](https://stellar.expert/explorer/testnet/tx/80bee66a4ed52f13d17f3709cb5154ecce935656bdaabec6f2849e63728eafe9) | Import C, A, B | **0** | 0 | **0** | 5,219 |

Amounts are in test XLM. The eight transactions cost 0.0281940 test XLM in total. A no-op still costs the caller a network fee. Writable entries count the declared Soroban read-write footprint. Faucet funding, account creation and [code upload](https://stellar.expert/explorer/testnet/tx/8740e37390e95fd8c3557f8f322b9a178915c52cbebe540e8cf537c7b1044ef4) are outside this trace.

The [verifier](../../web/verify-commitments.mjs) checks network, transaction hashes, deployment Wasm hash, constructor arguments, sources, exact ordered call arguments, ledger order, fees and committed operation outcomes. It matches each changed ID against registry events and each transfer against the native asset contract, source, destination and amount. Horizon can supply the envelope and result after RPC history expires. A Testnet reset may remove both sources.

## Reproduce on Testnet

These commands create disposable accounts and write public transactions using the previously uploaded module, then check the new receipt.

```sh
node drill/commitments.mjs --testnet
node drill/commitments.mjs verify out/commitments.receipt.json
```

The [runner](../../web/registry-run.mjs) checks the recipient balance delta and verifies eight included transactions. The defaults send 450 test XLM across three IDs. The live browser path accepts three distinct test IDs and a whole amount per payment. Its receipt binds those terms to the calls. A historical preflight for conflicting terms is excluded from fresh runs. Both fee accounts are controlled by one process.

## Contract interface

| Function | Who calls it | Result |
|---|---|---|
| `__constructor(treasury, asset)` | Treasury signs | Permanent treasury and token contract |
| `config()` | Anyone | Treasury and asset addresses |
| `fund(rows)` | Treasury signs full import and authorizes the token debit | Sum of newly escrowed amounts in base units |
| `lookup(id)` | Anyone | Optional record with fixed terms and status |
| `settle(id)` | Anyone | Pays the fixed recipient from opening through expiry, inclusive |
| `refund(id)` | Anyone | Returns unsettled funds to the original treasury strictly after expiry |

Each import contains 1–32 pairs of a nonzero `BytesN<32>` ID and `Terms { recipient: Address, amount: i128, opens: u32, expires: u32 }`. Both dates are ledger numbers. A positive debit cannot exceed the classic asset range. The treasury signs through Soroban authorization. The native asset contract holds the registry's token balance.

An ID progresses from absent to `Funded`, then either `Paid` or `Refunded`. Terminal records remain in persistent storage. Identical rows anywhere in a batch or across imports debit once. A conflicting row rejects the entire import, including earlier writes in the same invocation. A failed token transfer rolls back the state change. Retrying either closing function on a terminal ID returns false. Contract errors are 1 invalid import, 2 conflicting terms, 3 unknown ID, 4 too early and 5 expired. Other failures such as missing authorization and rejected token transfers propagate from the host.

The guarantee depends on reusing the same registry and business ID. Preserve a stable mapping in the issuing system. Avoid names or other personal information in public IDs. A new ID or registry can pay the same economic debt again. There is no in-place editing, early cancellation, automatic expiration sweep or upgrade path. An expired record requires a caller to submit the refund. Archived entries may require restoration. The demo pins native Testnet XLM. The contract trusts the asset selected at deployment to implement exact transfers, and a nonstandard token could invalidate the funding model. Do not send assets directly to the registry or use real funds.

## Build and test

Use Rust 1.93 or newer and the account workspace's platform requirements. The recorded module was built with Rust 1.100.1, the wasm32v1-none target and Stellar CLI 30.0.1.

```sh
cargo fmt --manifest-path contracts/commitments/Cargo.toml --check
cargo clippy --locked --manifest-path contracts/commitments/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path contracts/commitments/Cargo.toml --lib
stellar contract build --manifest-path contracts/commitments/Cargo.toml --locked
```

The optimized module was 5,706 bytes with SHA-256 `c4823a05de5116f318be36295fb487e5620affbbf3aaab36126d4db1afc13a5a`. After a reset, an authorized operator can use `node drill/commitments.mjs --testnet --upload-built` to publish the matching binary on Testnet and start a new run. The [host tests](src/tests.rs) use simulated authorization and a local Stellar Asset Contract, including a 32-row import. The live trace covers three IDs. This prototype is unaudited.

## Rehearse a different import

Open [Edit and retry a batch](https://afterlight-stellar.afterlight-stellar.workers.dev/incident#reimport). This [local model](../../web/reimport.mjs) starts after A has been paid. Edit the draft rows, reverse the order, change A or add a new ID. Preview shows the new deposit before committing. Pay individual rows or advance beyond the fixed payment window and refund unpaid rows. Download the JSON reconciliation for balances, ID states and action history.

The simulation uses short uppercase labels for stable IDs and recipients, one fixed window and exact amounts down to a stroop. It assumes sufficient funds and successful authorization. It performs no Stellar calls, signatures or storage checks. The [cross-check](../../drill/reimport.test.mjs) decodes the actual input rows from all seven recorded calls, maps the recipient to PAYEE, checks the settlement window and compares every simulated amount against verified transfers. Run `node --test drill/reimport.test.mjs` offline.
