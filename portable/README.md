# Collect a payment with the operator offline

The [standalone relay](https://afterlight-stellar.afterlight-stellar.workers.dev/afterlight-relay.txt) is a single HTML file with its JavaScript, Stellar SDK and licenses embedded. Use **Download standalone relay** on [Payday](https://afterlight-stellar.afterlight-stellar.workers.dev/payday) or save the linked text as `afterlight-relay.html`. Open the saved file in a current Chromium browser.

You need access to Stellar Testnet. Afterlight can be offline. Collection uses public Soroban RPC and Friendbot. Checking a saved transfer uses Testnet Horizon. The file never contacts the host in a pasted link.

## Try the recorded case without signing

Open **Check a saved transfer** in the file and choose [standalone.receipt.json](../web/standalone.receipt.json). The checker reconstructs the transaction from Horizon, checks the hash and the invocation result commitment, then decodes the settlement and native transfer events. It should show payment 2, 150 test XLM and ledger 6,475,336.

| Ledger | Evidence from the same contract |
| --- | --- |
| 6,475,319 | [Invoice A settled](https://stellar.expert/explorer/testnet/tx/648e68fcf0a9cb995b50df426ff4a163adbc5d0c7547de12ee3ab761acd51fc6) |
| 6,475,322 | [The operator started recovery](https://stellar.expert/explorer/testnet/tx/fb7e8124b32a3524b7d22f7e49ba1115f1dcfe157111c3f2790efb0043c005ea) |
| 6,475,336 | [A separate fee account settled invoice B](https://stellar.expert/explorer/testnet/tx/0caad35dc468b571caeef108812a3fe317df361a6aab199168e18a88a2600e99) for a fee of 12,536 stroops |

The last transaction is what the transfer receipt verifies. The [browser test](../drill/portable-live.mjs) observed recovery pending and the original operator browser closed before collection. A ledger cannot prove who closed a browser or whether a website was available. The ledger threshold for activation was 6,475,328. This run did not request activation. It is distinct from the [14-transaction walkthrough](../web/independent.receipt.json).

## Reproduce the isolation test

1. Save the relay file first. Use a **fresh disposable Testnet run** of [interrupted payroll](https://afterlight-stellar.afterlight-stellar.workers.dev/protect?jury=payroll). Never enter a wallet secret. Continue until A has settled and recovery has begun.
2. Copy the public link to invoice B. Closing the original operator browser discards its unsaved keys, including the replacement. Only do this on a throwaway run intended to end after B settles.
3. Close the operator browser. Open the saved HTML on a different browser profile or device. Paste the public link, choose **Read Stellar** and compare the recipient and amount with the approved invoice.
4. Choose **Collect 150 test XLM**. Save the transfer receipt. Check the same link again. The row should show paid with no further collection button.

The automated version closes the first isolated browser process, its temporary profile and the original preview server. It then opens a fresh profile at a `file://` URL, blocks HTTP and Workers sites, checks recovery status, collects B and re-reads the paid bit. A content security policy only permits connections to the three named Testnet services. The Node client independently checks the transfer through Horizon and reads the final state from RPC.

Run from the repository root with Node 26 and Chromium, Chrome or Edge. Set `AFTERLIGHT_BROWSER` if needed.

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
node drill/portable-build.mjs
node --test drill/portable.test.mjs
node drill/portable-live.mjs --smoke
node drill/portable-live.mjs --verify
node drill/portable-client.mjs verify web/standalone.receipt.json
```

The build prints a SHA-256 digest for comparison with the downloaded file. The smoke test blocks external HTTPS. The last two checks read the published transaction. To **submit new public Testnet transactions** and write a new receipt under `out/portable-transfer.json`, run the following command.

```sh
node drill/portable-live.mjs --testnet
```

## Integrate with another application

The [ES module](continuity.mjs) uses the same pinned Stellar SDK as the site. The [Node example](../drill/portable-client.mjs) imports the module directly without starting a web server. It accepts a full public payday URL or its fragment. Quote links in a shell. A final `.2` selects the second row. The SDK returns zero-based row indexes, and amounts are integer stroops.

```js
import * as sdk from '@stellar/stellar-sdk';
import {continuity} from '../portable/continuity.mjs';

const client = continuity(sdk);
const view = await client.read(publicLink);
const invoice = view.rows[0];
if (view.confirmed && !invoice.paid && operatorApproved) {
  const result = await client.collect(invoice.link, {
    to: expectedRecipient,
    amount: 1_500_000_000n,
  });
  if (result.status === 'paid') await client.verify(result.receipt);
}
```

The application supplies the link, expected terms and explicit consent. The CLI equivalents are `node drill/portable-client.mjs read "LINK"` and `node drill/portable-client.mjs --collect-testnet "ROW_LINK" RECIPIENT STROOPS`. The latter can submit a payment. It prints a JSON receipt or an already-paid status. Check the same row after a timeout. A failed response can accompany a successful transfer.

**Scope.** The read checks network, payroll Wasm, original signer and exact exit authorization, reserve, allowance, expiry and storage lifetime. The collector generates a temporary fee account and submits only the selected row. Funding can change after inspection. Other approvals can exist. An identical row in a new batch is a separate obligation. Public addresses and amounts remain visible. The independent file cannot recover a missing key, extend an allowance or restore archived storage. Testnet resets or unavailable history may prevent re-verification.
