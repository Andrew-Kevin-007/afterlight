// Runs offline: a wallet checks a pasted signer change before it shows a signing prompt.
//   node examples/check-before-signer-change.mjs
// It reads a saved Horizon record, builds the unsigned change the way a wallet would receive it, and prints
// the verdict. Nothing is signed, sent or read from a network.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fromHorizon, check, guardSignerChange} from '../drill/afterlight-sdk.mjs';

// The wallet already holds the Stellar SDK; here it comes from the repository's drill folder.
const stellar = createRequire(new URL('../drill/package.json', import.meta.url))('@stellar/stellar-sdk');
globalThis.StellarSdk = stellar;

const record = JSON.parse(readFileSync(new URL('../drill/fixtures/drift/account.json', import.meta.url), 'utf8'));
const account = fromHorizon(record, {network: 'test', observed: '2026-12-20T00:00:00.000Z'});
const held = account.keys.map(k => k.key);

console.log('Account check:', check(account).severity);

// A proposed change: raise the key-change threshold above the total signer weight, which no key set could meet.
const envelope = new stellar.TransactionBuilder(new stellar.Account(account.address, '1'), {fee: '100', networkPassphrase: stellar.Networks.TESTNET})
  .addOperation(stellar.Operation.setOptions({highThreshold: 9})).setTimeout(60).build().toXDR();

const verdict = guardSignerChange({account, envelope, network: 'test', availableKeys: held});
console.log('Verdict:', verdict.verdict, '| show a signing prompt:', verdict.showPrompt);
for (const reason of verdict.reasons) console.log(`  [${reason.level}] ${reason.text}`);
