# Afterlight

**Lose the key. Keep payday.** [Try interrupted payroll on Stellar Testnet](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll). A payment operator approves two 150 XLM invoices. A worker submits the first. After recovery starts, another attempt skips the first and pays the second. Only the replacement can make a new discretionary payment. This is an experimental Testnet integration with a temporary allowance. Mainnet review is read-only.

[Invoice A](https://stellar.expert/explorer/testnet/tx/aa5538f5ed3f23e5cdd9717fc955d07d886fdc9f8562207d9f18a2c2973942ba) / [Recovery](https://stellar.expert/explorer/testnet/tx/eb72deeb8e1548799b86ecbb32684cdfb43d97e95ce7c5e10470a101db4a986f) / [A skipped](https://stellar.expert/explorer/testnet/tx/ccd130039acb1b89e2e05907038826a4a0eb9afe60e0d144688427bbbd45231b) / [B paid](https://stellar.expert/explorer/testnet/tx/7d956e54007ae687a7c78855148671ed9823eeb4ccfa49aba5bbf013d0292305) / [Independent retry skipped](https://stellar.expert/explorer/testnet/tx/322a90b34825ad8e7ee9bfaadbbf482265cfc33f0294510e12ed90085ad96162).

With Node 26 and the drill dependencies installed, verify the public receipt with `node drill/payroll.mjs verify web/payroll.receipt.json`. This checks the 13 included calls in that trace. The CLI can also relay an already approved invoice from an independently funded disposable Testnet account. See [the operating instructions](docs/submission.md).

**A thousand keys. One spending limit.** How much can a stolen key spend? Try taking 10 test XLM, issue 1,000 app permissions and request 300 more. Then use one proof to close every old permission and pay again from the same Stellar address.

![Afterlight landing page and recorded Stellar Testnet transaction log](docs/afterlight-banner.png)

[Open Afterlight](https://afterlight-stellar.afterlight-stellar.workers.dev) · [Try the Testnet challenge](https://afterlight-stellar.afterlight-stellar.workers.dev/protect) · [Review a Mainnet wallet](https://afterlight-stellar.afterlight-stellar.workers.dev/wallet)

## How to run

[Start the two-part jury demo](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=1). Disconnect one app and keep another paying, then recover a separate account with 1,000 app permissions. Use **Verify on Stellar** at the end of each part. Download each receipt before changing pages. [Read the walkthrough](https://afterlight-stellar.afterlight-stellar.workers.dev/docs#jury).

The public Worker serves a read-only Mainnet wallet review at `/wallet`. A one-use wallet signature starts a 15-minute session. The server checks the signed origin, address, consent and expiry. Opt-in totals at `/api/usage` count unique wallet addresses and successful reviews. They do not establish unique people. Local static previews lack the authentication backend. See [deployment](docs/deployment.md).

For everyday app access, choose **Try automatic disconnect with 3 apps** at `/protect`. In the live Testnet run [app 1 paid](https://stellar.expert/explorer/testnet/tx/31a0bbec2acf4e112ab57cafab4ed757b0e089742119b6e331f52bd9e63b3d72), [a signed request above its cap disconnected it](https://stellar.expert/explorer/testnet/tx/c31b0cc62753582dd484004431e7ec3d7341b91454bfb13664c4b9755993eda1) and [app 2 paid in the next ledger](https://stellar.expert/explorer/testnet/tx/40d2109da368acb7d5ee09ae48685d539ac01eb62f3ca42ed5a7f49bb6c64757). Testnet recovery and Mainnet review are separate.

Use Node.js 26 and npm from the repository root. No wallet, environment variables, private keys or paid services are required for the browser demos.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs && node drill/preview.mjs
```

Open [Afterlight](http://127.0.0.1:4191/) or go straight to the [live challenge](http://127.0.0.1:4191/protect). Use a secure context and a browser with WebCrypto ML-DSA-65 for the full challenge. The [product film](docs/art-direction.md) replays a completed session. In the [console](http://127.0.0.1:4191/dashboard), choose **Check records with Stellar** to read the actual transactions, or **New run** to start from scratch.

| Try | What to check |
| --- | --- |
| [1,000-key challenge](http://127.0.0.1:4191/protect) | Watch 100 → 90 → 89 XLM. Give 1,000 keys access. Recover before a queued 300 XLM leaves. Try two old requests and pay again from the original address. |
| [Try the other outcome](http://127.0.0.1:4191/protect) | Start again. Wait for the payment to become eligible, then release it before recovery. Compare what the recipient keeps. |
| [Part 1 · Guided handover](http://127.0.0.1:4191/demo) | Send 1 XLM. Switch keys. Check that the retired key still produces a valid signature while Stellar refuses the payment. Compare all three attempts after the backup pays. |
| [Part 2 · Your challenge](http://127.0.0.1:4191/demo#challenge) | Pick 1 to 5 XLM. Compare both payments and check the preapproved transaction hash against the actual switch. Download the public receipt. |
| [Frozen account](http://127.0.0.1:4191/demo#lifeboat) | Try the separate Soroban experiment with a browser supporting WebCrypto ML-DSA-65. Freeze the account, recover the approved 10 XLM at a new address and spend 8 XLM from it. |

The live flows submit actual Stellar Testnet transactions after consent. Test XLM has no monetary value. Signing keys are disposable and live in one tab. **Never send funds here.** Reloading abandons the keys. A network failure stops the flow. Check the last confirmed transaction before starting over.

## What the ledger proves

### A spending limit that survives recovery

The [account contract](contracts/account/README.md) controls a temporary allowance from a freshly created G address. Its original signer has weight zero. A daily ML-DSA-65 key and every app it authorizes share a rolling instant limit. The app grants each have a counter, expiry and cumulative 5 XLM cap. The browser generates and signs **1,000 distinct grants locally**. The recorded run exercises the first and the last on the network.

The [first app paid](https://stellar.expert/explorer/testnet/tx/eb526b884e5379f11474ceb18a540c0b90e716f00da9c877b8e791c513199b54) from the same budget as the daily key. A [300 XLM request waited](https://stellar.expert/explorer/testnet/tx/f0d9aca803f0b050e168774e2262bc9873db448996880031faf063c511b223c6). [One proof](https://stellar.expert/explorer/testnet/tx/53a5bab3195e11e8afbf17fcc7760b2b7cecefa68a30f740c163774aae9596b1) changed the epoch and froze spending. After activation, the [old daily request](https://stellar.expert/explorer/testnet/tx/79eba1e4664af44ee36726abac5f75b3c83442301fec99a70278fb9186774b1e) and [unused app request](https://stellar.expert/explorer/testnet/tx/831ef6f244ce9bbf6e58cc4ced0dccbca6fe547e932a6a0d8cde759d03728c81) failed with contract error 5. The [replacement paid](https://stellar.expert/explorer/testnet/tx/04c764c0f5d48a92e220d35df695611d3f0de46a63fbc3853b3d2a6f510938c6) from the original address. **88 XLM** remained in the instant budget.

In a separate run [300 XLM left first](https://stellar.expert/explorer/testnet/tx/31d57a128fff5831146942e4c2b6dd0b7e0e67da22913b10441f59998eda65e7). The [later recovery](https://stellar.expert/explorer/testnet/tx/d9050e97aad4de44632002c5eb02139292ec159b0a4751b3824c6f5c6e88c85d) stopped future use of the keys. The recipient kept all 311 XLM already sent. A separate [stop-code run](https://stellar.expert/explorer/testnet/tx/dd4d6ca995da273626dcf6a692653e15dc15cdcee92338de9ffdf4f763493716) restored the previous daily key and permanently disabled proof recovery.

See the [architecture, renewal tests and build instructions](contracts/account/README.md) and [public deployment manifest](drill/account-deploy.receipt.json). This experimental design needs setup before loss. It cannot automatically detect a copied key, stop independent pre-existing approvals or reverse a settled payment. No audit, quantum-security guarantee or mainnet support is claimed.

### Same address, different signer

In a browser run, [the account approved a specific change](https://stellar.expert/explorer/testnet/tx/d57177882ebced21e94ba26e958d9f3978a866b709b08157de49dab40c51bfca), [paid 2.75 XLM](https://stellar.expert/explorer/testnet/tx/7ba66a1e6322e57b8f1fb0970bedbf59a884c279fdde23ff7ca5170d4bd7e746), [switched keys](https://stellar.expert/explorer/testnet/tx/934b02b986db216c8a6a5167f8877094b55927975c4e236ac98b561fc8f287f2) and [paid another 2.75 XLM](https://stellar.expert/explorer/testnet/tx/977c73d3bf8ac07a2f9f9daa6c70ecfb518ab7e17826e9fa6b908a912a3d0c8b). Compare the sender, recipient and signatures. The old key’s intervening attempt received `tx_bad_auth` before ledger inclusion. That response has no explorer record.

The [handover](web/handover.mjs) preauthorizes one SetOptions transaction with a signed-payload condition. A separate trigger account supplies the sequence number, leaving the payment account free to transact. A single operation retires the master key and installs the selected backup. Both are classic Ed25519 keys. An attacker who acts first can still spend or remove the authorization.

Open a completed download in the [receipt checker](http://127.0.0.1:4191/dashboard#verifyReceipt) on another device running Afterlight or use `node drill/verify-handover.mjs path/to/receipt.json`. The file stays local. The [verifier](web/verify-handover.mjs) requests six public records from Horizon, decodes transaction envelopes and checks signatures, amounts, account identities and the committed switch. The refusal cannot be independently authenticated from the file.

### Recovery to a new address

The [experimental contract](spikes/gate4-lifeboat/contract/src/lib.rs) and [browser and Node protocol](web/lifeboat.mjs) give the contract a bounded allowance through the native Stellar Asset Contract. A separate HashX-gated freeze disables spending. The contract checks ML-DSA-65 signatures for activation and for the destination-bound claim. The allowance, freeze, transfer and claim are separate steps. Interruption or expiry can leave funds locked.

In the [Gate 4 receipt](drill/lifeboat-gate.receipt.json), the [freeze](https://stellar.expert/explorer/testnet/tx/c32a070c8e0bce071ca104cea64aa705874206172324341297fc1b89e3135db7) left 16.9993170 XLM. The [contract received 10 XLM](https://stellar.expert/explorer/testnet/tx/4c54cb90d23929b417b8060adba02306e9991f8b6ecf483138a5a2547e1e76fa), leaving **6.9993170 XLM locked**. The [claim](https://stellar.expert/explorer/testnet/tx/7522d52705f7a079a196a63c39c2542885047d9ce67d4c769fd3d502c6b14ae1) increased the new account from 5 to 15 XLM. It [sent 8 XLM](https://stellar.expert/explorer/testnet/tx/bc3d55b0ab76f475554a3a53f633e9f91b157fce3fb09c55e15b4fad5211d7b9), more than it initially held. The additional CLI replay check was an RPC preflight only. The destination uses ordinary Stellar signing.

The browser verifies the deployed Wasm against the pinned SHA-256 digest. Testnet history and contract data can expire. The experiment requires a secure context and compatible browser. No mainnet custody, independent device isolation, automatic protection or security audit is claimed.

## Check the build

```sh
node --test drill/*.test.mjs
node drill/release-check.mjs
node scripts/browser-test.mjs
cargo test --manifest-path contracts/account/Cargo.toml --locked --lib
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

The browser checks require local Chromium, Edge or Chrome. Set `AFTERLIGHT_BROWSER` for a custom path. These additional commands **write public Testnet transactions** using fresh disposable accounts.

```sh
node scripts/live-account.mjs --testnet
node drill/live-account.mjs --testnet
node drill/live-account.mjs --testnet --release
node drill/live-account.mjs --testnet --guard
node drill/live-account.mjs --testnet --refuse
node drill/renewals.mjs --testnet
node drill/renewals.mjs --testnet --miss-first
node scripts/live-handover.mjs --testnet
node scripts/live-lifeboat.mjs --testnet
node drill/lifeboat-gate.mjs --testnet ef825470f78ac7adae3e69d29aea29f2ae0204922582c14d1392be1185b9b3d1
```

For the contract build use Stellar CLI 30.0.1 and Rust 1.100.1 with wasm32v1-none. Run `stellar contract build --manifest-path spikes/gate4-lifeboat/contract/Cargo.toml --locked`. After a Testnet reset an authorized operator can append `--upload-built` to the gate command to upload the matching module.

## Architecture and prior work

[Implementation and review plan](docs/superpowers/plans/2026-12-21-live-handover.md) · [Static deployment](docs/deployment.md) · [Signer analysis SDK](docs/sdk.md) · [Original freeze and committee evidence](docs/verification.md)

The earlier policy tools at `/review` include explicitly labelled models. The archived exercise at `/drill` left the original funds locked. Neither supplies outcomes to the live handover or recovery paths. The [original recovery plan](docs/superpowers/plans/2026-12-17-afterlight.md) documents the native Rust CLI, historical checkpoint and committee evidence.
