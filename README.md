# Afterlight

![Afterlight. Lose a key. Can you still pay?](docs/banner.png)

**Signer assurance for Stellar.** Afterlight detects how a team's signer setup can fail, simulates every lost or stolen device, writes the smallest fix, blocks a signer change that would make things worse, rehearses the result on Stellar testnet, monitors for drift and exports evidence a reviewer can check.

It is built for Stellar teams that hold real money behind multisig: protocol treasuries, grant programs, anchors and payment operators. Vaults hold the money. Afterlight checks whether the team can survive losing, leaking or replacing a signer. It holds no funds and never signs for your accounts.

[Signer walkthrough](web/access.webm) · [Freeze walkthrough](web/freeze.webm) · [Hackathon pitch](docs/submission.md) · [SDK and CLI](docs/sdk.md) · [Security review](docs/security-review.md) · [Deploy the static app](docs/deployment.md) · [Pricing and funding hypothesis](docs/pricing-and-funding.md)

## The decision

Your finance lead loses a laptop. Three signers are listed on the account. Two signatures can approve payroll, but all three are needed to replace a signer. If the laptop held one key, payroll can still go out. If it held two, a thief may have enough weight to pay while the team cannot.

Stellar records keys and weights. Your team knows which keys share a device. Afterlight combines both in a private scenario and checks each operation separately.

## Try it in 90 seconds

Use Node.js 26 and npm from the repository root. The browser version needs no Rust toolchain, funded account or environment variable.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/preview.mjs
```

The preview serves the built site on `http://127.0.0.1:4191`. Every link below exists in the current pages.

| Open locally | Try this | Watch for |
| --- | --- | --- |
| [Landing page](http://127.0.0.1:4191/) | Move the three keys between devices in the compiler panel. | The tallies, attack paths and single points change with each move. |
| [Lost laptop](http://127.0.0.1:4191/review#laptop) | Switch a shared key to **Exposed**. | Both keys on the laptop change together. The thief can authorize a payment. |
| [Fix planner](http://127.0.0.1:4191/review#practice-000) | Open the practice layout and read the ranked fixes under the compiler results. | Each fix keeps the keys you hold at the high threshold. The transaction is unsigned. |
| [Signer-change firewall](http://127.0.0.1:4191/review#firewall) | Paste an unsigned set-options envelope or edit a proposed layout. | A change that strands your keys is blocked, a doubtful one warns. |
| [Wallet console](http://127.0.0.1:4191/dashboard) | Read a public G address, group keys by device, pick a loss or theft. | Both sides of the incident. Review the numbers before any testnet rehearsal. |
| [Freeze drill, recorded](http://127.0.0.1:4191/drill#proof) | Play the timeline, then filter by [Rejected](http://127.0.0.1:4191/drill#rejected). | The protected account keeps its issuer-approved balance. The old key fails. |
| [Guide](http://127.0.0.1:4191/docs) and [help](http://127.0.0.1:4191/support) | Read the limits and trust model. | What each result does and does not establish. |

## What it does

Each feature states what is real and what is a labelled model. `[SIMULATED CAPABILITY]` marks every output that is a model, not an observation.

### Tier A: close the loop for one review
- **Compiler** (`web/compiler.mjs`). Real engine. Checks every combination of lost and stolen devices (up to 12 devices, 4,096 combinations) against Stellar's signature rules for classic accounts and returns minimal attack paths, single points of failure and a proof when no threshold works. The device map is typed by you.
- **Ranked fixes and unsigned transaction** (`web/remedy.mjs`). Real engine. Bounded search for the smallest repair, ordered so every intermediate state stays legal and keeps your held keys at the high threshold. Output is an unsigned envelope, a decoded preview and a SEP-7 link. No generated fix has been submitted on testnet. Afterlight never signs or submits it.
- **Pre-signing firewall** (`web/firewall.mjs`). Real engine. Judges a proposed layout or a pasted set-options envelope as allow, warn or block. Other operations are listed as not judged.
- **Account assurance** (`web/network.mjs`). Real reads from Horizon: trustlines, issuer flags, home domain, sponsorship and non-Ed25519 signers shown by type. No balances stored, no prices.
- **Recurring drill schedule.** Local, public-only record in this browser.

### Tier B: watch, attest, prove
- **Drift monitoring** (`web/drift.mjs`, `drill/watch.mjs`). Real comparison of a saved baseline with the live account: signer, threshold, trustline and flag changes. The CLI can post to a Slack or Discord webhook you supply.
- **Signer attestation** (`web/attest.mjs`). Real signature checks of SEP-53 messages. It proves one key signed a one-use challenge at that moment. It does not prove who holds the device.
- **Organisation map** (`web/org.mjs`). People, devices and locations are labels you enter. They are not observed. Output is labelled `[SIMULATED CAPABILITY]`.
- **Readiness evidence report** (`web/evidence.mjs`). A transparent rubric and a content hash. It is not insurance, an audit or a certification. The hash shows the file is unchanged, not who made it.

### Tier C: model what comes next, embed what exists
- **Smart-account policy, SEP-30 recovery servers, key custody, post-quantum migration, vertical presets and AI-agent guardrails** (`web/soroban.mjs`, `recovery30.mjs`, `assurance-keys.mjs`, `pq.mjs`, `presets.mjs`, `agent-guard.mjs`). Models only. Each carries its assumptions and the simulated label. None verifies a contract, a device or a server.
- **SDK and CLI** (`drill/afterlight-sdk.mjs`, `drill/afterlight.mjs`). Real code over the same engine, for classic accounts. See [SDK and CLI](#sdk-and-cli).

### Tier D: rehearse the people side
- **Key ceremony, incident runbooks, training mode, guardian, inheritance and family-office templates, Safe and Squads import** (`web/ceremony.mjs`, `runbook.mjs`, `training.mjs`, `guardian.mjs`, `family-office.mjs`, `import-*.mjs`). Generated documentation and simulation. Nothing performs a ceremony, holds a key, signs or moves funds. Imports are one-way and list every feature that does not map.

### Freeze drill and recovery exercise
- **Browser freeze drill.** Real testnet transactions from fresh disposable accounts: an ordinary account, a protected account and an account whose attacker removed the freeze signer first.
- **Native ML-DSA exercise** (Rust). Real testnet transactions and a real contract. The attacker keys are disposable `[DRILL KEY]`s, the break detector is `[SIMULATED CAPABILITY]`, the approvers are a `[COMMITTEE]` run by one operator, and spending restoration is a `[REFERENCE IMPLEMENTATION]`. **The protected account remains frozen.**

## What happened on testnet

On 18 December 2026 a browser review read a disposable account with three equal keys. We modeled losing one and rehearsed the resulting two-key group with a fresh account. Stellar confirmed the [one-stroop payment in ledger 6318898](https://stellar.expert/explorer/testnet/tx/d85dcc9096474ed732d28b17adbed3953fbf82974b8406881f453cbfe3b2602b). The signer-setting operation returned `op_bad_auth`. A rejected submission has no confirmation ledger. These two receipts are the builder's record and are not archived as files in this repository.

![Freeze console comparing the ordinary, protected and attacker-first accounts](docs/console.png)

The recorded freeze drill gives three accounts 1,000 LFUND each. The issuer must approve each trustline. Timing determines whether the original address keeps the balance.

| Account | Incident | LFUND left |
| --- | --- | ---: |
| Ordinary | A compromised key transfers all tokens back to the issuer | 0 |
| Protected | The trigger permits the freeze and Stellar rejects the old key | 1,000 |
| Attacker first | The compromised key removes the freeze signer before the trigger | 0 |

## Wallet and data boundaries

- **Read a public address** to check signer weights without a wallet signature. Horizon receives the address. No real transaction is requested.
- **Verify a key** with the Varial (Freighter) browser extension. Confirm the origin and address on a one-use [SEP-53 message](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). Verification runs in this tab. It establishes possession of one key at that moment. It grants no session or spending authority.
- **Rehearse on testnet** only after reviewing the numbers. The rehearsal recreates up to eight active Ed25519 weights with disposable keys. A separate payer isolates operation authorization. A distinctive policy may be recognizable. The original account and its signer addresses are excluded from the mirror.
- **Keep records deliberately.** Device choices stay in the tab. Saving a baseline stores one public snapshot in this browser until removed. Printed reviews may reveal signer relationships. Never enter a seed or recovery phrase.

## SDK and CLI

`drill/afterlight-sdk.mjs` answers the review's questions from a script or a wallet: `check`, `simulate`, `fix`, `prepare`, `firewall`, `guardSignerChange`, `drift`, `evidence`, `verifyEvidence`, `fromHorizon` and `exitCode`. It does not sign, send, fetch or store anything. It is one file in this repository, not a published package and not a hosted API. Full reference: [docs/sdk.md](docs/sdk.md).

Run the wallet flow offline (no network):

```sh
node examples/check-before-signer-change.mjs
```

It reads a saved Horizon record, builds an unsigned change that raises the high threshold above the total weight, and prints `block`. Check a saved baseline from the command line, also with no network:

```sh
node drill/afterlight.mjs check --file drill/fixtures/sdk/baseline.json --org drill/fixtures/sdk/org-shared.json
```

Exit codes: 0 none or info, 2 medium, 3 high, 4 critical, 1 bad arguments, 5 could not check. The example above exits 3 because the shared device is a single point. Pass `--devices` or `--org` in CI, otherwise every key is assumed to be on its own device. With `--account G... --network test|public` the command makes one Horizon read.

Drift check for a cron job, one Horizon read:

```sh
node drill/watch.mjs --account G... --network test --baseline baseline.json
```

Webhook URLs are secrets: pass them as `AFTERLIGHT_SLACK_URL` or `AFTERLIGHT_DISCORD_URL` in the environment, not on the command line.

## How to run

Use current stable Rust (2024 edition), Node.js 26 and npm from the repository root. The recorded build used Rust 1.100.1 and Stellar CLI 30.0.1. The compiled contract is included. No Stellar CLI, API tokens, environment variables, mainnet funds or user keys are required. Environment variables are optional: `AFTERLIGHT_BROWSER` points the browser test at a local Chromium, Brave or Edge, and `AFTERLIGHT_DIE_GROTESK=1` selects a licensed font file you supply.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
cargo build --release --locked -p lb-cli
node drill/server.mjs
```

Open [the freeze console](http://127.0.0.1:4180/drill). Select **New testnet drill**, enable **Include the local registry and seed proof**, and select **Start drill**. Keep the server running while the worker requests free test funds, deploys the contract and reports events. Use **Recovery** to inspect the result. **Verify locally** checks report evidence and any archived transactions. **Export JSON** saves a copy of the selected report.

The local server binds to IPv4 loopback. Use the exact address above. Do not expose this single-user development server through a public proxy. It accepts one drill at a time with a minute between starts and a 15-minute timeout. Closing the tab leaves the worker running. Finished and interrupted reports live under `out/<run-id>/`. A testnet outage may require a fresh run. Press Ctrl+C after the drill to stop the server.

**CLI alternative** after setup

```sh
cargo run --release --locked -p lb-cli -- drill --network testnet
```

The runner obtains Friendbot funds, deploys a fresh registry, issues LFUND, enrolls a successor, arms two accounts and executes the incident. It saves public evidence and an interactive report under `out/<run-id>/`. An interrupted run keeps its partial JSON. Run again with new accounts after a service outage. The exercise intentionally discards disposable keys. Never use real funds.

[SIMULATED CAPABILITY] [DRILL KEY] The runner uses disposable signing keys to represent a future compromise. The transfers, freeze and successor confirmation are real Stellar testnet operations. A controlled drill key releases the trigger. A public cryptographic break detector is outside this implementation.

The native proof of seed knowledge uses two worker threads. It needs 6 GiB of free memory. On Windows the runner checks for 6 GiB of commit headroom and at least 4.5 GiB of physical memory available, allowing paging. On smaller machines the enrollment exercise still runs and reports the skipped proof explicitly. See [verification and trust](docs/verification.md) and the [security review notes](docs/security-review.md).

## Check a release

```sh
node --test drill/*.test.mjs
node drill/acceptance.mjs
node drill/release-check.mjs
cargo test --locked --workspace
```

On 20 December 2026 the 636 Node tests passed, the 12 local policy cases passed, the release check verified all 6 routes and every shipped asset (headers, video ranges, 404 handling), and the Rust workspace tests passed. `node scripts/browser-test.mjs` drives a real browser and needs a local Chromium, Brave or Edge. It was not part of that run. See [deployment checks](docs/deployment.md) for the live testnet batch (`node drill/acceptance.mjs --testnet`) and the HTTPS and wallet sign-off steps.

## Verify the evidence

```sh
node drill/verify.mjs
node drill/model.mjs
node drill/verify.mjs out/example/report.json --ledger
```

The first command checks signatures and transaction contents offline. The second prints the proposed post-retirement authority and surviving holdings. The last queries Horizon for ledger inclusion while history remains available. For a fresh run, pass its JSON path to `node drill/archive.mjs` once to store public XDR, then use `node drill/verify.mjs` with that path.

### Recorded testnet run, 17 December 2026

Run `1c32abb0-dac8-4772-9f65-abbad7bd76a2`, report status `complete`: 17 recorded steps, of which 11 are confirmed transactions, 2 were rejected at submission and 4 were refused in simulation (simulations have no hash). The files under [out/example](out/example) are the copies the site ships.

- Registry contract [CCSZHMS53O4F6XHIEU5SEUXCFHIRL23Z57NXFERXFMIEOB3KKKTBIKA5](https://stellar.expert/explorer/testnet/contract/CCSZHMS53O4F6XHIEU5SEUXCFHIRL23Z57NXFERXFMIEOB3KKKTBIKA5)
- Owner enrollment [2062300a…8e162](https://stellar.expert/explorer/testnet/tx/2062300a6d29fb9134c4c65127330f59cbc7b4d9b184442f43f8618c6068e162)
- Freeze [31edbf4f…f5943](https://stellar.expert/explorer/testnet/tx/31edbf4fc0b5de404e43e815a6fa6d61930a9f39fa45885745d79bde4c3f5943)
- ML-DSA confirmation [41c0b7a1…8ca54](https://stellar.expert/explorer/testnet/tx/41c0b7a139c07c8efd08b48fde2244db304028bcbedc448dea2b1ee534c8ca54)
- Committee quorum receipt [82da74bf…a46](https://stellar.expert/explorer/testnet/tx/82da74bf6efb1fb2e38ade51611c34b6538e8d2daa9871cbc8a539112e722a46)
- [Public report](out/example/report.json) · [Eleven envelopes and results](out/example/transactions.json) · [Offline report](out/example/index.html) · [Contract source](contracts/recovery/src/lib.rs) · [Silent walkthrough](docs/afterlight.webm)

The native proof in that run is a 65,433-byte seed-knowledge proof with two ML-DSA-65 attestations. The same operator ran both committee members. The contract verified their signatures. The native verifier checked the proof. Explorer links need a connection and testnet history can expire; the offline checks above do not.

The earlier feasibility experiment remains available through `cargo run --locked -p lb-cli -- replay`. Its transaction is separate from the exercise above.

## Trust assumptions and limitations

- **Committee.** `[COMMITTEE]` One operator ran both approving members in the recorded run. Committee dishonesty or unavailability can defeat the recovery path. The contract checks signatures and quorum. It does not verify the seed proof itself.
- **Self-reported maps.** Device, people and location maps are typed by the user. A wrong map gives a wrong answer. The model covers ordinary Ed25519 signers. Hash, pre-authorized and signed-payload signers are counted and flagged, never modelled.
- **Silent attackers.** An attacker who removes the freeze signer before anyone triggers it defeats the freeze. The recorded attacker-first account shows this.
- **Frozen accounts wait for protocol recovery.** After a freeze the account cannot spend. Restoring spending authority is a local `[REFERENCE IMPLEMENTATION]`. It needs an independent security review and a protocol change before anyone relies on it.
- **Authorization is not success.** Fees, sequence numbers, reserves, sponsorships and timing can still stop an operation.
- **No independent review yet.** The [security review notes](docs/security-review.md) are the builder's own.
- **Scope.** No mainnet signing, no custody, no seed import. Anything labelled `[SIMULATED CAPABILITY]` is a model.
