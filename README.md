# Afterlight

**What can a Stellar custodian save if a signing key stops being trustworthy?**

Afterlight is a testnet incident drill for existing classic accounts. It compares
three accounts that each hold 1,000 LFUND, a test token whose issuer must
authorize each trustline. A freeze can preserve that authorization and the
balance at the original address. Timing determines whether it works.

[Open the recorded exercise locally](out/example/index.html) after cloning.
Switch between **Before** and **After**, then expand the recovery model and
transaction evidence. The page works offline without a wallet or build.

| Testnet account | Incident | LFUND left |
| --- | --- | ---: |
| Ordinary | A compromised key transfers all tokens back to the issuer | 0 |
| Armed in time | The trigger permits the freeze and Stellar rejects the old key | 1,000 |
| Attacker moved first | The compromised key removes the freeze signer before the trigger | 0 |

**The protected account is frozen.** Its pre-enrolled ML-DSA-65 successor
proved control on testnet. Classic spending access remains disabled. The
delegation shown in the report is a protocol reference implementation.

## How to run

Use current stable Rust (2024 edition), Node.js 26 and npm from the repository
root. The recorded build used Rust 1.100.1 and Stellar CLI 30.0.1. The compiled
contract is included. No Stellar CLI, API tokens, environment variables,
mainnet funds or user keys are required for the exercise.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
cargo build --release --locked -p lb-cli
```

**Run a fresh exercise** with one command after setup.

```sh
cargo run --release --locked -p lb-cli -- drill --network testnet
```

The runner obtains Friendbot funds, deploys a fresh registry, issues LFUND,
enrolls a successor, arms two accounts and executes the incident. It saves
public evidence and an interactive report under `out/<run-id>/`. An interrupted
run keeps its partial JSON. Run again with new accounts after a service outage.
The exercise intentionally discards disposable keys. Never use real funds.

[SIMULATED CAPABILITY] [DRILL KEY] The runner uses disposable signing keys to
represent a future compromise. The transfers, freeze and successor confirmation
are real Stellar testnet operations. A controlled drill key releases the trigger.
A public cryptographic break detector is outside this implementation.

With 6 GiB of free RAM or more the runner also attempts a native proof of seed
knowledge. On smaller machines the enrollment exercise still runs and reports
the skipped proof explicitly. The published example followed this smaller path.
See [verification and trust](docs/verification.md) for boundaries and tests.

## Verify the evidence

```sh
node drill/verify.mjs
node drill/model.mjs
node drill/verify.mjs out/example/report.json --ledger
```

The first command checks signatures and transaction contents offline. The
second prints the proposed post-retirement authority and surviving holdings.
The last queries Horizon for ledger inclusion while history remains available.
For a fresh run, pass its JSON path to `node drill/archive.mjs` once to store
public XDR, then use `node drill/verify.mjs` with that path.

### Recorded testnet run, 17 December 2026

- [Registry CCNU5E4C…IFCUPF](https://stellar.expert/explorer/testnet/contract/CCNU5E4CFUXR4LVGBLIG33XW4QORHGAZKIBMJPANIPXZG6G2S6IFCUPF)
- [Owner enrollment](https://stellar.expert/explorer/testnet/tx/28c79d35bdf9028ba4712d81630b2eab10350216eb5227385b0baa2c42b6c751) · [Freeze](https://stellar.expert/explorer/testnet/tx/4b16cae87e7f61e634fa124baeb33b38819f592206281eb9ea9cf58bfebbef3e) · [ML-DSA confirmation](https://stellar.expert/explorer/testnet/tx/3412d1396f05c59767cd7024ed2d6e130897bfc46e6559fb629a509afbbccb6d)
- [Public report](out/example/report.json) · [Ten envelopes and results](out/example/transactions.json) · [Contract source](contracts/recovery/src/lib.rs)

The earlier feasibility experiment remains available through
`cargo run --locked -p lb-cli -- replay`. Its transaction is separate from the exercise above.
