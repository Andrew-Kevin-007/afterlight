# Afterlight

![Afterlight. Lose a key. Can you still pay?](docs/banner.png)

**A rehearsal space for Stellar account security.** Read a public account, model a missing or stolen device, then test the prediction with fresh keys on Stellar testnet.

[Signer walkthrough](web/access.webm) · [Freeze walkthrough](web/freeze.webm) · [Hackathon pitch](docs/submission.md) · [Security review](docs/security-review.md) · [Deploy the static app](docs/deployment.md)

## The decision

Your finance lead loses a laptop. Three signers are listed on the account. Two signatures can approve payroll, but all three are needed to replace a signer. If the laptop held one key, payroll can still go out. If it held two, a thief may have enough weight to pay while the team cannot.

Stellar records keys and weights. Your team knows which keys share a device. Afterlight combines both in a private scenario and checks each operation separately.

## Try it in 90 seconds

Use Node.js 26 and npm from the repository root. The browser version needs no Rust toolchain or funded account.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/preview.mjs
```

| Open locally | Try this | Watch for |
| --- | --- | --- |
| [Practice review](http://127.0.0.1:4191/review) | Start with one missing key. | Payment still meets its threshold. Replacing a signer falls short by one. |
| [Lost laptop](http://127.0.0.1:4191/review#laptop) | Switch either shared key to **Exposed**. | Both keys change together. The thief can authorize a payment. |
| [Wallet console](http://127.0.0.1:4191/dashboard) | Read your own public G address. Group keys stored together and select a loss or theft result. | Compare the two sides. Review the numeric testnet policy before submitting. |
| [Freeze drill](http://127.0.0.1:4191/drill#example) | Play the timeline. Inspect the old key’s next payment. | The protected account keeps its issuer-approved balance. The old key fails. |

### What happened on testnet

On 18 December 2026, a browser review read a disposable account with three equal keys. We modeled losing one and rehearsed the resulting two-key group with a fresh account. Stellar confirmed the [one-stroop payment in ledger 6318898](https://stellar.expert/explorer/testnet/tx/d85dcc9096474ed732d28b17adbed3953fbf82974b8406881f453cbfe3b2602b). The signer-setting operation returned `op_bad_auth`. A rejected submission has no confirmation ledger.

![Freeze console comparing the ordinary, protected and attacker-first accounts](docs/console.png)

The separate freeze drill gives three accounts 1,000 LFUND each. The issuer must approve each trustline. Timing determines whether the original address keeps the balance.

| Account | Incident | LFUND left |
| --- | --- | ---: |
| Ordinary | A compromised key transfers all tokens back to the issuer | 0 |
| Protected | The trigger permits the freeze and Stellar rejects the old key | 1,000 |
| Attacker first | The compromised key removes the freeze signer before the trigger | 0 |

### Wallet and data boundaries

- **Read a public address** to check signer weights without a wallet signature. Horizon receives the address. No real transaction is requested.
- **Verify a key** with the Varial (Freighter) browser extension. Confirm the origin and address on a one-use [SEP-53 message](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). Verification runs in this tab. It establishes possession of one key at that moment. It grants no session or spending authority.
- **Rehearse on testnet** only after reviewing the numbers. The rehearsal recreates up to eight active Ed25519 weights with disposable keys. A separate payer isolates operation authorization. A distinctive policy may be recognizable. The original account and its signer addresses are excluded from the mirror.
- **Keep records deliberately.** Device choices stay in the tab. Saving a baseline stores one public snapshot in this browser until removed. Printed reviews may reveal signer relationships. Never enter a seed or recovery phrase.

The browser freeze exercise ends after testing the old key. The native experiment also verifies a pre-enrolled ML-DSA-65 successor. **The protected account remains frozen.** Restoring spending authority is a local reference model.

### Offline replay

Open [the bundled HTML report](out/example/index.html) from a checkout or watch the [recorded native exercise](docs/afterlight.webm). No server is needed for the report. Explorer links require a connection and testnet history can expire.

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

Open [the freeze console](http://127.0.0.1:4180/drill). Select **New testnet drill**,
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

## Check a release

Run `node drill/acceptance.mjs` for the 12 local policy cases. After building
the site, run `node drill/release-check.mjs` to check routes, assets, response
headers and video playback ranges. See [deployment checks](docs/deployment.md)
for the live testnet batch and the HTTPS and wallet sign-off steps.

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
