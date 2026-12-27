# Afterlight

**Freeze the key. Keep payday.** A payroll operator loses control of a daily key after paying the first invoice. Can the second person still get paid without giving anyone permission to choose a new destination?

[Run the live test](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll) · [Verify the independent payment](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) · [Watch the one-minute recording](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-payroll.webm) · [Inspect the contract](contracts/account/src/lib.rs#L452)

Stellar Hacks Full Orbit · Stellar Testnet · No wallet or deposit required. Use a current Chromium browser with WebCrypto ML-DSA-65 for live recovery. The recorded receipts can be checked without making a key. Mainnet review is read-only. Never enter a secret or use real funds.

## Two relays, one invoice

[Race two relays on Testnet](https://afterlight-stellar.afterlight-stellar.workers.dev/payday?race=1) or choose **Verify a recorded race** for the read-only version. The live test creates one disposable invoice and submits it concurrently from two fee accounts in the same browser. It checks the settlement events, native transfer and recipient balance change. Both calls can succeed while only one transfers money.

In [ledger 6,462,252](web/race.receipt.json), [A skipped](https://stellar.expert/explorer/testnet/tx/016a82ecb0cbfd9604ca952511b66d0017fad11f06763eeb32f0bf0fe5a61658) and [B paid](https://stellar.expert/explorer/testnet/tx/ab7fc066a2a69991d03a747c0b476c21f386a689adebde0866726252d1f4c8dd). The recorded verifier checks these two calls and their outcomes. It does not reconstruct historical balances or prove submission timing. New races can land in different ledgers. Separate batches have separate payment records.

## Try to pay the same row twice

1. Create a test payroll with generated addresses or two different public Testnet addresses. Each invoice is 150 test XLM. Open the payment links under **Ledger evidence** to see the fixed recipients.
2. Act as the copied daily key. Spend 10, issue 1,000 local app permissions and spend 1 through the first app. Both draw from a single 100 XLM budget.
3. Pay A and start recovery. Watch flexible spending fall from 89 to zero. Approved B is still payable.
4. Open B on a second browser and collect. Return to the operator, check the status and retry both rows. The contract skips both. If you skip the second browser, the operator delivers B instead.
5. Activate the replacement. Two old requests fail and the new key sends 1 from the original G address. The 11 already spent stays spent. Verify and download your receipt.

| Inspect the evidence | What to look for |
|---|---|
| [Independent collection](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#independent-proof) · [JSON](web/independent.receipt.json) | A [separate transaction source settles B](https://stellar.expert/explorer/testnet/tx/e55cccadde560e3a96146614a249bbe48175914be8f9eb630a72646238f6b2c6) while the replacement waits. The operator retries both rows. |
| [Operator retry](https://afterlight-stellar.afterlight-stellar.workers.dev/dashboard#payroll-proof) · [JSON](web/payroll.receipt.json) | A retry sends zero. B is paid 55 seconds before activation. |
| [Custom payday](https://afterlight-stellar.afterlight-stellar.workers.dev/payday) | Paste up to 32 rows and export their status. This separate setup provides an optional exit after expiry. The guided proof recovery above supports two rows. |

## Run locally

With Node 26, run these commands from the project root. No environment variables or account credentials are required.

~~~sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/preview.mjs
~~~

Open [the live test](http://127.0.0.1:4191/protect?jury=payroll). To check the two recorded runs without submitting transactions, use another shell.

~~~sh
node drill/payroll.mjs verify web/independent.receipt.json
node drill/payroll.mjs verify web/payroll.receipt.json
~~~

Use the replay slider after verification to step through each transaction. Watch spending freeze while B changes from approved to paid. The replay uses checked operations and omits ambiguous or incomplete sequences.

The verifier reads the selected transactions, decodes their operations, checks the contract and asset, matches transfer events and checks each retry. An unavailable original transfer is partial evidence. A different transaction source does not prove who operated a device. A Testnet reset can remove historical records.

## Why a payroll operator would use this

The decision to approve a payment can survive a change in who controls the account. Afterlight keeps the money in a prepared classic account, uses a temporary native asset allowance, and lets a relay supply only a row number. The owner chooses the address and amount in advance. The [client reconciles](web/account.mjs#L8) the paid bitmap, unpaid reserve, flexible spending and account balance, including payments another relay completed. A new batch has a separate set of obligations.

The design assumes a copied daily key and a surviving original secret. The test keeps temporary keys in one tab. It cannot rescue an unprepared wallet, revoke unrelated approvals or reverse settled payments. Addresses and amounts are public. This is experimental software with [open security and custody issues](docs/security-review.md).

## How it works

A limited key does the daily paying. The account's original secret stays out of daily use. If someone copies the limited key, you prove you hold the original without showing it. A Stellar contract checks the proof, stops the old keys and hands over to a new one after a short wait. Payroll that was already approved can still be paid until it expires, once each.

| Under the hood | On Stellar | In code |
| --- | --- | --- |
| **A STARK proof, checked on Stellar.** A STARK proves you know a secret without revealing it. This one is 96,477 bytes. Checking it reserves 363 million of the 400 million instructions Testnet allows in one transaction, split across three contracts. No server or committee decides whether it is valid. | [Transaction](https://stellar.expert/explorer/testnet/tx/eb72deeb8e1548799b86ecbb32684cdfb43d97e95ce7c5e10470a101db4a986f) | [stark-verifier/verifier](contracts/stark-verifier/verifier/src/lib.rs#L57) |
| **Post-quantum building blocks.** A large quantum computer could forge today's Stellar signatures. The proof relies on hashes instead. The daily and replacement keys sign with ML-DSA-65, a NIST standard built to resist that attack. Here the replacement key pays 1 XLM. | [Transaction](https://stellar.expert/explorer/testnet/tx/ec04fd338ad55753f4c4837d12dccb787cbf2fc6359aa292fb4b63f3e63c4381) | [account](contracts/account/src/bind.rs#L148) |
| **1,000 app keys cut off at once.** Every app key is tied to the account's current epoch, a version number. Recovery raises it once, so nobody has to cancel keys one by one. We then tried key 1,000. The failed transaction is Stellar refusing it. | [Transaction](https://stellar.expert/explorer/testnet/tx/dcb48e6ab9b89cc6eba809300c5c024c0ea3440e6bff1ba53d85bf30f28a183b) | [account](contracts/account/src/lib.rs#L582) |
| **One transfer per approved row.** The paid mark and the transfer happen together or not at all. Retrying invoice A sent 0 XLM. | [Transaction](https://stellar.expert/explorer/testnet/tx/ccd130039acb1b89e2e05907038826a4a0eb9afe60e0d144688427bbbd45231b) | [account](contracts/account/src/lib.rs#L452) |

The proof system builds on Plonky3 and ed25519-pokos (see [NOTICE](NOTICE)). The account contract, the payroll rules and the split into Stellar verifier contracts are ours. CI plants 41 faults in the policy, the account contract and the recovery model, and fails if the tests miss one ([contract faults](scripts/contract_mutations.py), [policy faults](scripts/mutations.py)). Everything here runs on Testnet. There is no independent audit yet.

## Try it

| Question | What to do |
| --- | --- |
| Would losing a device stop my team? | [Sign in with a wallet](https://afterlight-stellar.afterlight-stellar.workers.dev/wallet). Select the keys stored together. Save the public settings file and compare it after rotation. Mainnet access is read-only. |
| Can one app lose access while others keep working? | [Try app isolation](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=1). Send a signed request above one app's cap, then pay with another app. |
| Can 1,000 app keys spend more than one? | [Try account recovery](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=2). Spend from the shared limit, queue a larger payment and cut off all old permissions with one proof. |
| Can I forge the recovery proof? | Run account recovery or interrupted payroll. While the new key waits, choose **Change one byte of your proof**. The live verifier contract accepts your proof and refuses the changed copy. This is a read-only check and leaves no ledger entry. |
| Can payroll survive a stolen key? | [Interrupt payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll). Approve two 150 XLM invoices, pay A, start recovery and retry both. A is skipped and B settles while discretionary spending is frozen. |
| Can I finish on a second device? | [Prepare a receiver](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=receiver) before closing the first device. Save its key if you need to reload. Keep the bound proof file separately. |
| What if the original browser is gone? | [Prepare a standby browser](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=standby) and [set up an independent exit](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=exit) on a fresh account. Copy the exit code before losing access. A classic backup signer can activate after the short allowance expires. |

**Safety.** Never send real funds or enter a wallet secret. Mainnet custody is disabled. Each Testnet exercise uses a separate account. A saved browser key can be used by anyone controlling that profile and lost if site data is cleared. Neither recovery path works without advance preparation. See the [security review and open release issues](docs/security-review.md).

## Independent standby exit

If the backup is a separately recoverable Testnet wallet, choose **Verify a Testnet wallet instead** during setup. Keep the public address and exit code off the original device. [Activate from a clean browser](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=relay) after expiry. Anyone can relay the exact preapproved change. Only the selected signer can authorize new payments. If every copy of that key is gone, the relay cannot replace it.

In the three-browser test we deleted the [setup profile after locking](https://stellar.expert/explorer/testnet/tx/66b5ce552ae2a29b1d6e80ffa60f8d38cde1acc63d4f990d7d844e19dfeb2f23). A fresh browser [activated the signer](https://stellar.expert/explorer/testnet/tx/b396b9eddff312949dec62c99267552447022b6d7e3bf4a25636ec50fdc9f45a) with no private key. The standby browser then [paid from the original account](https://stellar.expert/explorer/testnet/tx/9eeb124ae9511fb2c59795c6a4443eab7f2f9d224f8963fc4becddee15aabe78). This run used a surviving browser key.

We repeated this with a real wallet extension, Freighter 5.55.0, on 24 December. Once the [original key was off](https://stellar.expert/explorer/testnet/tx/a1986969d57c29faa7235fa807a9aad7e0d656242ff3bdadcbd4f9c1f632a8f9), the extension was removed, reinstalled and restored from its recovery phrase. The [backup went active](https://stellar.expert/explorer/testnet/tx/cedf0980cfb786095e2c9f439bca5e3845f928ebd7aad86e622ad38847070cd5), and the restored wallet [paid 2 test XLM from the original address](https://stellar.expert/explorer/testnet/tx/7dcb1cad6b69f3bae0fd3256741d69190db8078c6c53105646d361dd01539f71). It was one person on one computer, minutes apart. A short script asked the wallet to sign that payment, because Afterlight had no screen for it then.

It does now. Once the backup is active, the same page offers **Send … test XLM to my wallet**. Afterlight asks the wallet for one thing only: a Testnet payment of the spendable balance to that same wallet. `node scripts/live-return.mjs --testnet` runs the whole path with a stand-in wallet and [returned 998.5 test XLM](https://stellar.expert/explorer/testnet/tx/7ccefa2f0d6211d117e6e0c5897bd43a258f034d921e1ac7f0b0b208c502403c). The button has not yet been used with a real Freighter wallet.

In the two-browser run, the [original signer was disabled](https://stellar.expert/explorer/testnet/tx/c45fbeaeb2a99e4efb87b827f20d31801b1635dd792314e58325265c918c6eef). The test destroyed the first browser profile and reloaded the second. After expiry, Stellar [installed the standby signer](https://stellar.expert/explorer/testnet/tx/b758bb67055b115bf99fb28c94c64ce8910ad2a9b42a65855f0264019885091b). The signer [sent 2 test XLM from that same address](https://stellar.expert/explorer/testnet/tx/9c64878057124f9d0579411c8811a4ad872936047b65b975543b051e90928c95) to create a disposable destination account.

The standby key is an ordinary Ed25519 signer with full authority once activated. This exercise assumes a surviving second browser, a matching exit code and a valid preauthorized transaction. Read [Stellar's signer documentation](https://developers.stellar.org/docs/learn/fundamentals/transactions/signatures-multisig) before evaluating this tradeoff.

### Check contract storage

Stellar archives contract storage that nobody extends. `node drill/lifetime.mjs web/payroll.receipt.json` compares a receipt's stated expiry with its live Testnet account contract and three verifier contracts, and checks every Wasm hash. `node drill/lifetime.mjs --demo` reports the code that each new public run loads. Exit code 2 means the storage is archived, close to lapsing or too short for the receipt, or that the receipt's spending approval has ended, as it has for this sample. Use a fresh receipt after a Testnet reset.

The optional `--extend-testnet` and `--restore-testnet` flags spend disposable test XLM. Both split the work into several transactions. Restoring writes every entry: a dormant payroll account and its verifiers hold 300,052 bytes, and one Testnet transaction may write 132,096. Extension aims for 90 days and is held back by its rent, because one transaction can pay at most 429 XLM. If 90 days cost more, it buys less time. A repeated run continues where the last one stopped. Neither renews token allowances. Treat the expiry field as a claim from the file. This check cannot establish current spending authority.

## Payroll evidence

[Invoice A](https://stellar.expert/explorer/testnet/tx/aa5538f5ed3f23e5cdd9717fc955d07d886fdc9f8562207d9f18a2c2973942ba) / [Recovery](https://stellar.expert/explorer/testnet/tx/eb72deeb8e1548799b86ecbb32684cdfb43d97e95ce7c5e10470a101db4a986f) / [A skipped](https://stellar.expert/explorer/testnet/tx/ccd130039acb1b89e2e05907038826a4a0eb9afe60e0d144688427bbbd45231b) / [B paid](https://stellar.expert/explorer/testnet/tx/7d956e54007ae687a7c78855148671ed9823eeb4ccfa49aba5bbf013d0292305) / [Independent retry skipped](https://stellar.expert/explorer/testnet/tx/322a90b34825ad8e7ee9bfaadbbf482265cfc33f0294510e12ed90085ad96162).

With Node 26 and the drill dependencies installed, verify the public receipt with `node drill/payroll.mjs verify web/payroll.receipt.json`. This checks the 13 included calls in that trace. Testnet RPC keeps seven days of history. After that the checker reads Horizon, and each result saved in the receipt must match the hash that Stellar recorded. The CLI can also relay an already approved invoice from an independently funded disposable Testnet account. See [the operating instructions](docs/submission.md).

A second payroll run, [its receipt](drill/payroll-lapse.receipt.json), was saved on 24 December and nothing extends it. Its account contract stays live until ledger 6533994, about 31 December. After that, `node drill/lifetime.mjs drill/payroll-lapse.receipt.json` reports the account as archived. Restoring it has not been run yet.

### Deployed contracts

| Contract | Testnet address |
| --- | --- |
| Payroll account of the [sample receipt](web/payroll.receipt.json) | [`CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4`](https://stellar.expert/explorer/testnet/contract/CCL5M6ONAX5QBXDR4JDPUSNXI2TW3QYEF5DHZ6YHDQ4UWPOZ7BDI6VU4) |
| Proof verifier | [`CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH`](https://stellar.expert/explorer/testnet/contract/CB6PL6KVMJEG445HYHCXPMAILM2APL77U4AERINVBTWJ6QGLGSWKONAH) |
| Verifier constraints | [`CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN`](https://stellar.expert/explorer/testnet/contract/CC2XCJHKL6L3F7FJBGFKXBWB4UNAMDN557BUJEVRKBW7ZWE3Y52HLTFN) |
| Verifier periodic columns | [`CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK`](https://stellar.expert/explorer/testnet/contract/CDJ4N7W3BWAVPBKSZR4APWTQU54IMAJJ7WTJEDYM6C5SWGF5TCT7OFWK) |

Every run deploys its own account contract and shares the three verifier contracts. The Wasm hashes and upload transactions are in the [payroll](drill/payroll-deploy.receipt.json) and [standard account](drill/account-deploy.receipt.json) manifests.

## How to run

### Historical freeze experiment

```sh
cargo run --release -p lb-cli -- drill --network testnet
```

Run it from the repository root with Rust 1.93 or newer, Node.js 26 and a network connection. It needs no wallet, key, environment variable or payment. The first run also installs the pinned npm packages. The drill creates fresh Testnet accounts and prints a transaction hash for every step the ledger included.

1. **Prepare before the theft.** Two of three funded accounts approve a freeze in advance.
2. **The keys are stolen.** The ordinary account is emptied. The protected one is frozen with its balance intact. The third loses its funds because the thief removes its approval first.
3. **Prove who owns the frozen account.** A post-quantum key confirms control and a native proof shows knowledge of the original secret.

The ownership proof needs free memory: 6 GB, or 4.5 GB on Windows with 6 GB left to commit. With less, the drill says so and stops after the key confirmation. The full record is saved under `out/`. This drill leaves the frozen funds locked. The payroll run below is the one that keeps paying from the same address.

### Run your own payday

Open [`/payday`](https://afterlight-stellar.afterlight-stellar.workers.dev/payday), or run the same flow from the terminal:

```sh
npm ci --prefix drill --ignore-scripts
node drill/payday.mjs --testnet
```

Paste names, addresses and amounts, up to 32 payments. The contract fixes them and the account's own key is switched off. Each person gets a link that checks the ledger and lets them collect their pay without the company. The check rebuilds the one change the account still permits and confirms that it waits until payday closes. It cannot see approvals the account gave to other contracts before setup.

A [recorded run](https://stellar.expert/explorer/testnet/contract/CBDCEYPK4G7TDIDRTCPJP7FO4QYLOLQ7MTZWFVJHTUTBLYHY3NYC2T4D) paid three new addresses once each through relays that held no company key. A repeated request paid nothing.

### Browser demo

[Explore two additional app permission tests](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=1). Disconnect one app and keep another paying, then recover a separate account with 1,000 app permissions. Use **Verify on Stellar** at the end of each part. Download each receipt before changing pages. [Read the walkthrough](https://afterlight-stellar.afterlight-stellar.workers.dev/docs#jury).

The public Worker serves a read-only Mainnet wallet review at `/wallet`. A one-use wallet signature starts a 15-minute session. The server checks the signed origin, address, consent and expiry. Opt-in totals at `/api/usage` count unique wallet addresses and successful reviews. They do not establish unique people. Local static previews lack the authentication backend. See [deployment](docs/deployment.md).

For everyday app access, choose **Try automatic disconnect with 3 apps** at `/protect`. In the live Testnet run [app 1 paid](https://stellar.expert/explorer/testnet/tx/31a0bbec2acf4e112ab57cafab4ed757b0e089742119b6e331f52bd9e63b3d72), [a signed request above its cap disconnected it](https://stellar.expert/explorer/testnet/tx/c31b0cc62753582dd484004431e7ec3d7341b91454bfb13664c4b9755993eda1) and [app 2 paid in the next ledger](https://stellar.expert/explorer/testnet/tx/40d2109da368acb7d5ee09ae48685d539ac01eb62f3ca42ed5a7f49bb6c64757). Testnet recovery and Mainnet review are separate.

Use Node.js 26 and npm from the repository root. No wallet, environment variables, private keys or paid services are required for the browser demos.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs && node drill/preview.mjs
```

Open [Afterlight](http://127.0.0.1:4191/) or go straight to the [live challenge](http://127.0.0.1:4191/protect). Use a secure context and a browser with WebCrypto ML-DSA-65 for the full challenge. The [one-minute film](web/afterlight-payroll.webm) replays a completed session ([capture notes](docs/art-direction.md)). In the [console](http://127.0.0.1:4191/dashboard), choose **Check records with Stellar** to read the actual transactions, or **New run** to start from scratch.

| Try | What to check |
| --- | --- |
| [1,000-key challenge](http://127.0.0.1:4191/protect) | Watch 100 → 90 → 89 XLM. Give 1,000 keys access. Recover before a queued 300 XLM leaves. Try two old requests and pay again from the original address. |
| [Try the other outcome](http://127.0.0.1:4191/protect) | Start again. Wait for the payment to become eligible, then release it before recovery. Compare what the recipient keeps. |
| [Part 1 · Guided handover](http://127.0.0.1:4191/demo) | Send 1 XLM. Switch keys. Check that the retired key still produces a valid signature while Stellar refuses the payment. Compare all three attempts after the backup pays. |
| [Part 2 · Your challenge](http://127.0.0.1:4191/demo#challenge) | Pick 1 to 5 XLM. Compare both payments and check the preapproved transaction hash against the actual switch. Download the public receipt. |
| [Frozen account](http://127.0.0.1:4191/demo#lifeboat) | Try the separate Soroban experiment with a browser supporting WebCrypto ML-DSA-65. Freeze the account, recover the approved 10 XLM at a new address and spend 8 XLM from it. |

The live flows submit actual Stellar Testnet transactions after consent. Test XLM has no monetary value. Test keys are temporary unless you explicitly save a receiver or standby key. Reloading discards unsaved keys. A network failure stops the flow. Check the last confirmed transaction before starting over.

## What the ledger proves

### A spending limit that survives recovery

The [account contract](contracts/account/README.md) controls a temporary allowance from a freshly created G address. Its original signer has weight zero. A daily ML-DSA-65 key and every app it authorizes share a rolling instant limit in the standard challenge. The separate payroll contract uses a fixed non-refilling budget. The app grants each have a counter, expiry and cumulative 5 XLM cap. The browser generates and signs **1,000 distinct grants locally**. The recorded run exercises the first and the last on the network.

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

## Simulated parts, trust and limits

- **Simulated.** No cryptography is broken. Drill keys play the thief, and a drill key releases the freeze. Both are labelled `[SIMULATED CAPABILITY]` or `[DRILL KEY]`. There is no public detector for a broken key.
- **Committee.** In the drill, two of three committee keys attest that they checked the proof. One operator runs all three on one machine, so this shows the mechanism and gives no independent assurance. A dishonest or absent committee defeats that path. The payroll contract needs no committee, because its verifier contracts check the proof on the ledger.
- **Reference model.** The drill's last step, giving a frozen classic account a new owner, runs locally and is labelled `[REFERENCE IMPLEMENTATION]`. The frozen account waits until Stellar supports such a recovery.
- **Silent thief.** Someone who uses a copied key before anyone notices can spend within the limits, or remove a prepared freeze. Settled payments stay settled.
- **Not finished.** No independent audit, no Mainnet custody, no real-wallet run of the return button and no restored payroll account after its storage lapsed. See [verification and trust](docs/verification.md) and the [security review](docs/security-review.md).

## Check the build

Some JavaScript tests call the native prover, so build it first.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
cargo build --locked --release -p lb-cli
node --test drill/*.test.mjs
node drill/build-site.mjs
node drill/release-check.mjs
node drill/renewals-check.mjs drill/renewals.receipt.json --offline
node scripts/browser-test.mjs
cargo test --manifest-path contracts/account/Cargo.toml --locked --lib
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
python scripts/mutations.py
python scripts/contract_mutations.py
```

The last two plant faults and fail if the tests miss one: 6 in the checkpoint policy, 27 in the spending and recovery rules of the account contract, and 8 in the succession model.

The browser checks require local Chromium, Edge or Chrome. Set `AFTERLIGHT_BROWSER` for a custom path. These additional commands **write public Testnet transactions** using fresh disposable accounts.

```sh
node scripts/live-account.mjs --testnet
node scripts/live-account.mjs --testnet --independent
node drill/live-account.mjs --testnet
node drill/live-account.mjs --testnet --release
node drill/live-account.mjs --testnet --guard
node drill/live-account.mjs --testnet --refuse
node scripts/live-exit.mjs --testnet
node drill/renewals.mjs --testnet
node drill/renewals.mjs --testnet --miss-first
node drill/renewals.mjs --testnet --full
node drill/restored-exit.mjs --testnet
node scripts/live-handover.mjs --testnet
node scripts/live-lifeboat.mjs --testnet
node drill/lifeboat-gate.mjs --testnet ef825470f78ac7adae3e69d29aea29f2ae0204922582c14d1392be1185b9b3d1
```

For the contract build use Stellar CLI 30.0.1 and Rust 1.100.1 with wasm32v1-none. Run `stellar contract build --manifest-path spikes/gate4-lifeboat/contract/Cargo.toml --locked`. After a Testnet reset an authorized operator can append `--upload-built` to the gate command to upload the matching module.

## Architecture and prior work

[Implementation and review plan](docs/superpowers/plans/2026-12-21-live-handover.md) · [Deployment](docs/deployment.md) · [Signer analysis SDK](docs/sdk.md) · [Original freeze and committee evidence](docs/verification.md)

The earlier policy tools at `/review` include explicitly labelled models. The archived exercise at `/drill` left the original funds locked. Neither supplies outcomes to the live handover or recovery paths. The [original recovery plan](docs/superpowers/plans/2026-12-17-afterlight.md) documents the native Rust CLI, historical checkpoint and committee evidence.

## License

[Apache-2.0](LICENSE). The recovery prover adapts [ed25519-pokos](https://github.com/solana-program/ed25519-pokos-program) and the verifier contracts follow [Plonky3](https://github.com/Plonky3/Plonky3). See [NOTICE](NOTICE). Report a vulnerability as described in [SECURITY.md](SECURITY.md).
