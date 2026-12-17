# Afterlight

**Check who can authorize a Stellar payment and rehearse a signing key compromise.**

Afterlight reads classic Stellar signer weights directly from Horizon. Its
browser drill runs on testnet with disposable accounts. It compares
three accounts that each hold 1,000 LFUND, a test token whose issuer must
authorize each trustline. A freeze can preserve that authorization and the
balance at the original address. Timing determines whether it works.

[Run the app](#how-to-run) · [Offline replay](out/example/index.html) · [Watch the replay walkthrough](docs/afterlight.webm) · [Read the pitch](docs/submission.md)

![Afterlight landing page with painted hands and rotating gold medallions](docs/home.png)

**Try the console with Node.js 26.** From the repository root, run
`npm ci --prefix drill --ignore-scripts`, then `node drill/server.mjs`.
Open [Afterlight](http://127.0.0.1:4180/). Choose **Check an account** for
a public G address, or **Try a testnet drill** for an independent rehearsal.
The [static deployment guide](docs/deployment.md) covers Pages and Vercel.
The [native setup](#how-to-run) adds the registry and seed proof.

![Testnet drill console showing the protected balance and event history](docs/console.png)

### Offline replay

After cloning, open `out/example/index.html` in a browser. No wallet, build
or server is needed. Select **Setup**, **Freeze** and **Successor** to follow
the incident. Under **Evidence**, filter for **Rejected** to find the old
key’s failed payment. Switch to **Confirmed** to inspect the freeze receipt.
Explorer links require a connection. The standalone HTML and video replay a recorded run.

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
node drill/server.mjs
```

Open [the console](http://127.0.0.1:4180/dashboard). Select **New drill**,
enable **Include the local registry and seed proof**, and select **Start drill**.
Keep the server running while the worker requests free
test funds, deploys the contract and reports events. Use **Recovery** to
inspect the result. **Verify locally** checks report evidence and any archived
transactions. **Export JSON** saves a copy of the selected report.

The local server binds to IPv4 loopback. Use the exact address above. Do
not expose this single-user development server through a public proxy.
It accepts one drill at a time with a minute between starts and a 15-minute
timeout. Closing the tab leaves the worker running. Finished and interrupted
reports live under `out/<run-id>/`. A testnet outage may require a fresh run.
Press Ctrl+C after the drill to stop the server.

**CLI alternative** after setup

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

The native proof of seed knowledge uses two worker threads. It needs 6 GiB
of free memory. On Windows the runner checks for 6 GiB of commit headroom
and at least 4.5 GiB of physical memory available, allowing paging.
On smaller machines the enrollment exercise still runs and reports
the skipped proof explicitly. The published example includes
a 65,433-byte proof, two ML-DSA-65 attestations and an [on-chain quorum receipt](https://stellar.expert/explorer/testnet/tx/82da74bf6efb1fb2e38ade51611c34b6538e8d2daa9871cbc8a539112e722a46).
The same operator ran both committee members. The contract verified their
signatures. The native verifier checked the proof.
See [verification and trust](docs/verification.md) and the [security review notes](docs/security-review.md).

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

- [Registry CCSZHMS5…TBIKA5](https://stellar.expert/explorer/testnet/contract/CCSZHMS53O4F6XHIEU5SEUXCFHIRL23Z57NXFERXFMIEOB3KKKTBIKA5)
- [Owner enrollment](https://stellar.expert/explorer/testnet/tx/2062300a6d29fb9134c4c65127330f59cbc7b4d9b184442f43f8618c6068e162) · [Freeze](https://stellar.expert/explorer/testnet/tx/31edbf4fc0b5de404e43e815a6fa6d61930a9f39fa45885745d79bde4c3f5943) · [ML-DSA confirmation](https://stellar.expert/explorer/testnet/tx/41c0b7a139c07c8efd08b48fde2244db304028bcbedc448dea2b1ee534c8ca54)
- [Public report](out/example/report.json) · [Eleven envelopes and results](out/example/transactions.json) · [Contract source](contracts/recovery/src/lib.rs)

The earlier feasibility experiment remains available through
`cargo run --locked -p lb-cli -- replay`. Its transaction is separate from the exercise above.
