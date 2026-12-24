# Afterlight account

## Payroll build

The payroll module is pinned separately in drill/payroll-deploy.receipt.json. Its final constructor argument is an owner-authorized list of up to 32 (recipient, amount) rows for a single asset. For a nonempty batch, the lifetime flexible budget starts at the daily limit. Each discretionary transfer consumes both limits. An oversized order fails. No timer or epoch restores the lifetime budget. Discretionary debits preserve the outstanding reserve against the reported token balance and allowance. Other approvals, network reserves and liabilities can affect actual spendability.

An invoice ID is the contract and row number. Anyone can relay it immediately through the allowance's expiry ledger. Each fixed payment survives controller recovery and cannot be vetoed by the daily key. The paid mask and transfer commit together. Duplicate submissions return false without another transfer. Two separately approved rows are separate obligations even if identical. The contract cannot deduplicate a business invoice approved twice. The exposure field describes discretionary authority only in payroll mode. Inspect payroll.reserved separately.

The previously deployed non-payroll modules use the older constructor and remain pinned for the existing demo and receipts.

One contract guards one Stellar account `G…`. The owner disables the original signer and gives
this contract an allowance on each selected asset. These rules cover the contract's spending.
Separate signers or pre-existing allowances require their own checks.

- **Daily limit.** Payments signed by the daily key, and by every permission it has given out,
  share one rolling 24-hour limit per asset.
- **Waiting.** A larger payment waits. Anyone can release it once its time has come.
- **Recovery.** A proof that you know the secret behind `G…` freezes everything at once and ends
  every waiting payment and every permission. After the wait the replacement key takes over.
- **Stop code.** While a recovery waits, a one-time code refuses it. The daily key keeps working
  and recovery by proof is switched off for good.

Testnet only, unaudited. Interface version 2. Version 1 receipts remain readable.

Automatic disconnect is opt-in at creation. Both signatures, the grant, the expiry and the next counter must pass validation. A single request above the full cap disconnects that permission only. A request within its original cap that exceeds the remaining balance of the grant, or exceeds the shared budget, fails without revoking access. Other grants to the same app are independent. Revocation needs the signed request to reach the ledger.

## What runs where

| Component | Responsibility |
| --- | --- |
| [Session](../../web/account.mjs) | Generate temporary keys and 1,000 signed permits, exercise the first, reserve the last for a retry and check balances after each action. |
| [Worker](../../web/account-proof-worker.mjs) | Verify the prover file digest. Transfer a disposable seed into a new worker to prove knowledge for this particular account, contract, network, epoch label and replacement key. Clear the Wasm memory and terminate the worker. |
| [Account](src/lib.rs) | Check ML-DSA-65 signatures, per-permission counters and limits, and a budget shared across permissions. Keep a separate queue for larger daily-key requests. |
| [Verifier](../stark-verifier/verifier/src/lib.rs) | Check the submitted proof in one transaction using the periodic and constraint helpers. The deployment pins are in [the manifest](../../drill/account-deploy.receipt.json). |
| [Exposure](../../web/exposure.mjs) | Require consistent revisions, ledgers, asset-specific queue pages and totals. Combine instant capacity with ready payments, capped by contract allowance and balance. Missing evidence for other spending paths leaves the overall account total unknown. |
| [Receipt checker](../../web/verify-account.mjs) | Fetch public transactions from Testnet RPC, compare transaction hashes, decode operations and check the payment events and specific failure code. After RPC drops its history, read Horizon and match each saved result to the hash in the ledger. Horizon shows that a refused call failed, without its error code. Local grant counts and pre-inclusion refusals are observations of the original client. |

The browser only accepts freshly created Testnet accounts. The visitor does not supply a wallet, a secret, an arbitrary contract or a relay URL. The demo discards keys on reload. Its stop code lives alongside the daily key for this exercise. A real deployment would need separate storage and independent security review. Anyone with a valid stop code can keep the daily key in control during a pending recovery.

### What the experiment measured

The [recorded recovery](https://stellar.expert/explorer/testnet/tx/53a5bab3195e11e8afbf17fcc7760b2b7cecefa68a30f740c163774aae9596b1) carried a 96,957-byte proof. The transaction declared 364,240,555 instructions, seven read-only entries and one writable entry. The sponsor paid 45.7370392 test XLM. These are historical Testnet values. Declared instructions include headroom. The verifier-only host test measures actual execution separately.

The epoch update invalidates old grants without enumerating them. The next book read advances the queue cursor to the end. Native tests prepared 3 and 200 waiting payments in separate calls, advanced the epoch and checked each old ID. Those tests exercise the book in Soroban's local host. The public challenge queues one large payment. It signs 1,000 distinct grant messages in the browser and submits two of those grants to Stellar.

### Short renewal and exit experiment

The browser trial preauthorizes an exact exit after its short allowance expires. Its exit key is temporary. The separate [renewal runner](../../drill/renewals.mjs) adds two dated transaction hashes for the native asset contract's `approve` operation before setting the original key's weight to zero. Their spender, amount, expiry and sequence are fixed. The transactions use a disposable fee sponsor.

On the [locked account](https://stellar.expert/explorer/testnet/tx/9a6b2247548806d665e30f9b2220cf699c69aa29cfcff224b75f3628026f51a0) an early note received `txTooEarly`. The [first renewal](https://stellar.expert/explorer/testnet/tx/5308107c6af12da0c1ccf323a35a92d9d3bf6378afbe1e80561b24c9d222ba78) granted 1 test XLM. Replay received `txBadSeq`. A [payment exhausted the allowance](https://stellar.expert/explorer/testnet/tx/14184f70c6b94ea9888ac20e861448ef9cd94bf682bba4262a818391ccd92914). The [second renewal](https://stellar.expert/explorer/testnet/tx/b30be598daa3ef38899dd53b5eb5ffa29ddbd73697fa94df6d8723aa718b8876) preserved 99 of the 100 XLM instant budget. After expiry an [independent exit](https://stellar.expert/explorer/testnet/tx/c8b5899d4429fc2bd29050d74089f2378ff2a2f2480cb1b6da631faa59bb1459) added a fresh classic signer. It [paid from that G address](https://stellar.expert/explorer/testnet/tx/ecd93efcfaed72e20aec4c91d967ae28ef77f4737ca5b6ea0578a559cc2cb090).

In the missed-window run, the [expired first note](https://stellar.expert/explorer/testnet/tx/19251aa1c7681c4c25b306049556af1bc79f63273eb51e80f1b34b2145e09898) failed after inclusion. It consumed its sequence and signer. The [second note](https://stellar.expert/explorer/testnet/tx/bea0f2325203380b827f4b2a79cb6c14d51b309164a6cf0df47483ced178c2ed) succeeded. The [exit](https://stellar.expert/explorer/testnet/tx/ef07cf76172701297521f43487eda70d54675618e3099a15f66f6b1bf0559e3c) and [payment](https://stellar.expert/explorer/testnet/tx/9f77b79fc79a62cfd1a23882f62e74c9f28f49d1d3f7e6a5800ad7f7ac08b6a0) both succeeded.

A longer run filled all 20 additional signer slots. After [the lock](https://stellar.expert/explorer/testnet/tx/2df0a40c11cce3e458d6f468fc81ed152481ca4e8d33e41d20566f80e2e42330), 19 renewals ran in order over about ten minutes. The [exit](https://stellar.expert/explorer/testnet/tx/dac2639eb8423954306663c90d8ecd9e011e2e824912948fc18abc623eea3457) and a [payment from the original address](https://stellar.expert/explorer/testnet/tx/1d4d45bef5c27a617cc251fdb6e5624fdacc720ac9597db7a9cc733077114e93) followed. `node drill/renewals-check.mjs drill/renewals.receipt.json` checks the public envelopes against the hashes in the lock.

The exit in this experiment follows the renewal sequences. A missing transaction or a rejection before inclusion can block later sequences. Recovery of an archived payroll account on the network, protocol and resource-price changes, long-term custody and a multi-year schedule remain unverified. No renewal notes are distributed to visitors.

## Build and check

Use Rust 1.100.1, the wasm32v1-none target and Stellar CLI 30.0.1 for matching output. These are separate Cargo workspaces. Run the commands from the repository root. The prover build runs inside its own directory to pick up its target configuration.

```sh
(cd contracts/account && stellar contract build --locked --out-dir dist)
(cd contracts/stark-verifier && stellar contract build --locked --package pokos-periodic --out-dir dist)
(cd contracts/stark-verifier && stellar contract build --locked --package pokos-constraints --out-dir dist)
(cd contracts/stark-verifier && stellar contract build --locked --package pokos-verifier --profile small --out-dir dist)
(cd contracts/stark-prover && cargo build --locked --release -p pokos-web --target wasm32v1-none)
cargo test --manifest-path contracts/account/Cargo.toml --locked --lib
cargo test --manifest-path contracts/stark-verifier/Cargo.toml --locked --test release -- --nocapture
node --test drill/account.test.mjs
```

`node drill/contracts-check.mjs` compares these builds with the hashes used by the payroll account and the verifiers, and with the browser module. It does not compare the standard account deployment. It reports a verifier whose functions are only in another order as the same program. The Wasm export and entropy interface belongs to a separate vendored prover workspace. Its native memory boundary needs independent review. See [NOTICE](../../NOTICE) and [the license](../stark-prover/LICENSE). The ordinary site build uses the packaged prover and never deploys contracts.

## Calls that change something

Anyone can submit them and pay the fee. What counts is the signature or proof inside.

| Call | Who must approve | Effect |
| --- | --- | --- |
| `__constructor(owner: Address, key: BytesN<1952>, stop: BytesN<32>, limits: Vec<(Address, i128)>, live_until: u32, wait: u32, verifier: Address, auto_disconnect: bool)` | `owner`, with its classic signature | Sets the rules and calls `approve(owner, contract, i128::MAX, live_until)` on every asset. |
| `pay(order: Order, signature: BytesN<3309>) -> Option<u32>` | daily key, tag `AFTERLIGHT/PAY/v1` | Within the limit: paid now, returns nothing. Above it: waits, returns its number. |
| `release(asset: Address, id: u32)` | nobody | Pays a waiting payment whose time has come. Once. |
| `spend(permission: Permission, permit: BytesN<3309>, order: Order, signature: BytesN<3309>) -> bool` | daily key signed `permit` (`AFTERLIGHT/PERMIT/v1`), the permission's key signed the order (`AFTERLIGHT/SPEND/v1`) | True means paid. False commits revocation with no transfer. A failed transaction commits neither. |
| `cancel(asset: Address, epoch: u32, nonce: u64, valid_until: u64, signature: BytesN<3309>)` | daily key, `AFTERLIGHT/CANCEL/v1` | Ends all waiting payments of one asset. |
| `revoke(permission: BytesN<32>, epoch: u32, nonce: u64, valid_until: u64, signature: BytesN<3309>)` | daily key, `AFTERLIGHT/REVOKE/v1` | Ends one permission. |
| `recover(proof: Bytes, key: BytesN<1952>, possession: BytesN<3309>) -> u64` | the secret of `owner` (proof) and the replacement key (`AFTERLIGHT/RECOVER/v1`) | Freezes the account, starts a new epoch, returns when `finish` is possible. |
| `finish()` | nobody | After the wait: the replacement key becomes the daily key. |
| `refuse(code: BytesN<32>)` | the stop code | Ends the pending recovery, starts a new epoch and switches recovery off for good. |

```text
Order      { epoch: u32, asset: Address, to: Address, amount: i128, nonce: u64, valid_until: u64 }
Permission { epoch: u32, asset: Address, key: BytesN<1952>, cap: i128, expires: u64, serial: u64 }
```

- **Amounts** are integers in the asset's smallest unit, from 1 to `i64::MAX`.
- **Durations** are seconds, **moments** are unix seconds (ledger close time). Only `live_until`
  is a ledger number, because the asset contract counts that way.
- `wait` is between 60 seconds and 30 days and applies to large payments and to recovery. A wait is
  over when its time has passed **and** at least `wait / 10` ledgers have closed, so an outage does
  not use up the owner's time to react.
- `valid_until` is at most one hour ahead.
- `nonce` is the exact next number of the signing key: `state().nonce` for the daily key,
  `used(id).nonce` for a permission. Each permission counts on its own, from 0.
- One to eight assets, fixed at setup, like their limits.

## Reads

Call them through simulation. Every answer names the ledger it was taken at.

| Call | Answer |
| --- | --- |
| `state() -> State` | `owner`, `key`, `stop`, `verifier`, `wait`, `assets`, `epoch: u32`, `label: BytesN<32>`, `nonce: u64`, `revision: u64`, `recovery`, `ledger: u32`, `time: u64` |
| `exposure(asset) -> Exposure` | `now`, `left`, `ready`, `waiting`, `next_ready: Option<u64>`, `daily`, `balance`, `allowance` (all `i128` unless noted), `first: u32`, `next: u32`, `epoch`, `revision`, `ledger`, `time` |
| `queue(asset, from: u32, count: u32) -> Page` | `payments: Vec<Payment>`, `first`, `next`, `epoch`, `revision`, `ledger`, `time`. At most 100 per page. |
| `used(id: BytesN<32>) -> Used` | `nonce: u64`, `spent: i128`, `revoked: bool` of a permission |
| `order(Order)`, `delegated(id, Order)`, `permission(Permission)`, `context(key)` `-> BytesN<32>` | The digest each approval signs, or a proof is bound to, in the current epoch. For checking a client's own bytes. |

```text
Recovery = On | Pending { key: BytesN<1952>, ready_time: u64, ready_ledger: u32 } | Off
Payment  { id: u32, to: Address, amount: i128, ready_time: u64, ready_ledger: u32, released: bool }
```

**The number.** `exposure(asset).now` is the most that can leave through this contract in the
ledger it names: `left + ready`, no more than `allowance` and `balance`, and 0 while a recovery is
pending. It does not know about spending routes outside this contract.

**Every waiting payment.** Read `queue` from `first` until you hold the numbers `first..next`
without a gap. The set is complete and current when every page and `exposure` show the same
`revision`, and the unreleased amounts add up to `ready + waiting`. Otherwise read again.

## Events

`paid`, `waiting`, `released`, `cancelled`, `revoked`, `recovering`, `recovered`, `refused`. The first
topic is the name. Payment events carry `asset` and `to` as topics.

## Errors

| Code | Name | Meaning |
| --- | --- | --- |
| 1 | `Setup` | A constructor argument is out of range |
| 2 | `Frozen` | A recovery is pending: nothing moves |
| 3 | `NotPending` | No recovery to finish or refuse |
| 4 | `Early` | The wait is not over |
| 5 | `Dead` | From an earlier epoch, or cancelled |
| 6 | `Nonce` | Not the next number of this key |
| 7 | `Expired` | Past `valid_until` or `expires`, or `valid_until` too far ahead |
| 8 | `Amount` | Not positive, or too large |
| 9 | `Recipient` | The account itself or this contract |
| 10 | `Asset` | Not one of this account's assets, or not the permission's |
| 11 | `OverLimit` | A permission asked for more than is left of the daily limit |
| 12 | `OverCap` | More than the permission's own cap |
| 13 | `Revoked` | The permission was revoked |
| 14 | `Unknown` | No waiting payment has this number |
| 15 | `Released` | Already paid |
| 16 | `SameKey` | The replacement is the current daily key |
| 17 | `ProofRefused` | The checker refused the proof |
| 18 | `OtherContext` | The proof was made for another account, epoch or replacement key |
| 19 | `Off` | Recovery by proof was switched off |
| 20 | `WrongCode` | Not the stop code |

A wrong ML-DSA signature fails inside the host as `Error(Crypto, InvalidInput)`, without a code.

## What is signed

Every digest is the SHA-256 of fields joined without separators. Integers are big-endian, an
address is one type byte (0 account, 1 contract) and its 32 bytes, `key#` is the SHA-256 of a public
key. Each starts with the same scope:

```text
scope       = network id (32) | contract (32) | owner key (32) | label (32)
order       = "AFTERLIGHT/PAY/v1"     | scope | epoch 4 | asset 32 | to 33 | amount 16 | nonce 8 | valid_until 8
delegated   = "AFTERLIGHT/SPEND/v1"   | scope | permission 32 | epoch 4 | asset 32 | to 33 | amount 16 | nonce 8 | valid_until 8
permission  = "AFTERLIGHT/PERMIT/v1"  | scope | epoch 4 | asset 32 | key# 32 | cap 16 | expires 8 | serial 8
cancel      = "AFTERLIGHT/CANCEL/v1"  | scope | epoch 4 | asset 32 | nonce 8 | valid_until 8
revoke      = "AFTERLIGHT/REVOKE/v1"  | scope | epoch 4 | permission 32 | nonce 8 | valid_until 8
context     = "AFTERLIGHT/RECOVER/v1" | scope | key# 32
next label  = "AFTERLIGHT/EPOCH/v1"   | label 32 | key# or stop code 32
```

The first label is 32 zero bytes. `recover` and `refuse` move to the next one, so everything signed
before is dead, and nobody can sign for an epoch that has not begun. ML-DSA-65 signs the 32-byte
digest with the same text as its context string. A permission's digest is its `id`.
