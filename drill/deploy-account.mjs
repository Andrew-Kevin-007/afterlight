// Publishes the account code and one shared verifier on Testnet. No key is persisted.
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {transport} from '../web/lifeboat-transport.mjs';
import {check, hex, random32} from '../web/account-keys.mjs';
import {submitContract} from '../web/account-fees.mjs';
import {submitClassic} from '../web/handover.mjs';

const accountOnly = process.argv.slice(2).join(' ') === '--testnet --upload-built --account-only';
if (!accountOnly && process.argv.slice(2).join(' ') !== '--testnet --upload-built') {
  throw Error('Usage: node drill/deploy-account.mjs --testnet --upload-built');
}
const chain = transport(sdk);
const files = {
  account:'account/dist/afterlight_account.wasm',
  periodic:'stark-verifier/dist/pokos_periodic.wasm',
  constraints:'stark-verifier/dist/pokos_constraints.wasm',
  verifier:'stark-verifier/dist/pokos_verifier.wasm',
};
const artifacts = Object.entries(files).map(([name,file]) => {
  const wasm = readFileSync(new URL('../contracts/' + file, import.meta.url));
  check(wasm.length <= 131072 && WebAssembly.validate(wasm));
  return {name, wasm, hash:sdk.hash(wasm)};
});
const receipt = {network:chain.network, hashes:{}, instances:{}, transactions:[]};
if (accountOnly) {
  const previous = JSON.parse(readFileSync(new URL('./account-deploy.receipt.json',import.meta.url)));
  check(previous.network === chain.network);
  for (const item of artifacts.slice(1)) check(hex(item.hash) === previous.hashes[item.name]);
  receipt.hashes = previous.hashes;
  receipt.instances = previous.instances;
  receipt.transactions = previous.transactions.filter(t => t.step !== 'upload account');
}
let stage = 'network';
try {
  check((await chain.server.getNetwork()).passphrase === chain.network);
  const payer = sdk.Keypair.random();
  const address = new sdk.Address(chain.id(payer));
  stage = 'funding';
  await chain.fund(payer);
  globalThis.StellarSdk = sdk;
  let topups = 0;
  async function ensureFunds(fee) {
    const {values:[account]} = await chain.entries([payer]);
    let balance = account.balance;
    while (balance < fee + 20000000n) {
      check(++topups <= 8, 'Testnet deployment budget exhausted.');
      const donor = sdk.Keypair.random();
      await chain.fund(donor);
      const {values:[funded]} = await chain.entries([donor]);
      const tx = chain.build(donor,funded.seqNum,[sdk.Operation.accountMerge({destination:chain.id(payer)})]);
      tx.sign(donor);
      const result = await submitClassic(tx);
      balance = (await chain.entries([payer],result.ledger)).values[0].balance;
    }
  }
  async function invoke(step,op) {
    const done = await submitContract(sdk,chain,payer,payer,op,{limit:400000000000n,ensureFunds});
    const event = {hash:done.txHash,ledger:done.ledger,result:'success'};
    receipt.transactions.push({step,...event});
    console.error(step, event.ledger, event.hash);
    return done;
  }
  for (const {name,wasm,hash} of artifacts) {
    if (accountOnly && name !== 'account') continue;
    stage = 'upload ' + name;
    const result = await invoke(stage, sdk.Operation.uploadContractWasm({wasm}));
    check(hex(sdk.scValToNative(result.returnValue)) === hex(hash));
    receipt.hashes[name] = hex(hash);
    check(hex(sdk.hash(await chain.server.getContractWasmByHash(hash))) === hex(hash));
    if (name === 'account') continue;
    stage = 'deploy ' + name;
    const constructorArgs = name === 'verifier'
      ? ['periodic','constraints'].map(k => new sdk.Address(receipt.instances[k]).toScVal()) : [];
    const created = await invoke(stage, sdk.Operation.createCustomContract({
      address, wasmHash:hash, salt:random32(), constructorArgs,
    }));
    receipt.instances[name] = sdk.Address.fromScVal(created.returnValue).toString();
    console.error(name, receipt.instances[name]);
  }
  console.log(JSON.stringify(receipt,null,2));
} catch (error) {
  console.error(error.stack?.split('\n').filter(line=>/^\s+at /.test(line)).slice(0,5)
    .map(line=>line.match(/[\w.-]+\.(?:m?js):\d+:\d+/)?.[0]));
  const detail = error.message?.split('\n')[0];
  if (detail?.length < 160 && !/\w{36}|[{}]/.test(detail)) console.error(detail);
  console.error('Stopped at',stage,error.name,error.cause?.code ?? '',error.message?.match(/(Error\(\w+, [#\w]+\)|HTTP \d+|Unexpected testnet state|inconsistent evidence|Testnet response did not match)/)?.[0] ?? 'unconfirmed');
  process.exitCode = 1;
}
