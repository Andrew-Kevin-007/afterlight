# Afterlight

**Change the key. Keep the account.** Afterlight lets a Stellar payment operator answer a concrete question. If someone copies the signing key, can we cut off that key and still make the next payment?

![Afterlight landing page and recorded Stellar Testnet transaction log](docs/afterlight-banner.png)

## How to run

Use Node.js 26 and npm from the repository root. No wallet, environment variables, private keys or paid services are required for the browser demos.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs && node drill/preview.mjs
```

The [product film](docs/art-direction.md) shows past Testnet receipts. Open [Afterlight](http://127.0.0.1:4191/). The [console](http://127.0.0.1:4191/dashboard) shows two **completed Testnet runs**. Select a ledger to inspect the transaction or recheck the included hashes against Horizon. Use **New run** to create a fresh account. The public address check only reads Testnet.

| Try | What to check |
| --- | --- |
| [Part 1 · Guided handover](http://127.0.0.1:4191/demo) | Send 1 XLM. Switch keys. Check that the retired key still produces a valid signature while Stellar refuses the payment. Compare all three attempts after the backup pays. |
| [Part 2 · Your challenge](http://127.0.0.1:4191/demo#challenge) | Pick 1 to 5 XLM. Compare both payments and check the preapproved transaction hash against the actual switch. Download the public receipt. |
| [Post-quantum recovery](http://127.0.0.1:4191/demo#lifeboat) | Try the separate Soroban experiment with a browser supporting WebCrypto ML-DSA-65. Freeze the account, recover the approved 10 XLM at a new address and spend 8 XLM from it. |

All three flows submit actual Stellar Testnet transactions after consent. Test XLM has no monetary value. Signing keys are disposable and live in one tab. **Never send funds here.** Reloading abandons the keys. A network failure stops the flow. Check the last confirmed transaction before starting over.

## What the ledger proves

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
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

The browser checks require local Chromium, Edge or Chrome. Set `AFTERLIGHT_BROWSER` for a custom path. These additional commands **write public Testnet transactions** using fresh disposable accounts.

```sh
node scripts/live-handover.mjs --testnet
node scripts/live-lifeboat.mjs --testnet
node drill/lifeboat-gate.mjs --testnet ef825470f78ac7adae3e69d29aea29f2ae0204922582c14d1392be1185b9b3d1
```

For the contract build use Stellar CLI 30.0.1 and Rust 1.100.1 with wasm32v1-none. Run `stellar contract build --manifest-path spikes/gate4-lifeboat/contract/Cargo.toml --locked`. After a Testnet reset an authorized operator can append `--upload-built` to the gate command to upload the matching module.

## Architecture and prior work

[Implementation and review plan](docs/superpowers/plans/2026-12-21-live-handover.md) · [Static deployment](docs/deployment.md) · [Signer analysis SDK](docs/sdk.md) · [Original freeze and committee evidence](docs/verification.md)

The earlier policy tools at `/review` include explicitly labelled models. The archived exercise at `/drill` left the original funds locked. Neither supplies outcomes to the live handover or recovery paths. The [original recovery plan](docs/superpowers/plans/2026-12-17-afterlight.md) documents the native Rust CLI, historical checkpoint and committee evidence.
