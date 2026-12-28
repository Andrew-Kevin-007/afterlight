import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {client,fund,network,server} from './chain.mjs';
import {hex,sha} from './native.mjs';
import {registryWasm,verifyCommitments} from '../web/verify-commitments.mjs';
import {runRegistry} from '../web/registry-run.mjs';

// Optional bootstrap for a new Testnet. The browser never uploads code.
async function upload(){
  const wasm=readFileSync(new URL('../contracts/commitments/target/wasm32v1-none/release/afterlight_commitments.wasm',import.meta.url));
  assert.equal(hex(sha(wasm)),registryWasm,'Build the pinned registry with stellar contract build first');
  assert.equal((await server.getNetwork()).passphrase,network);
  const payer=sdk.Keypair.random();
  await fund(payer);
  const chain=client(payer,(step,data)=>console.log(step,data.ledger,data.hash));
  await chain.invoke('Upload registry',sdk.Operation.uploadContractWasm({wasm}));
}

const [mode,path,...extra]=process.argv.slice(2);
if(mode==='--testnet'&&!extra.length&&(path===undefined||path==='--upload-built')){
  if(path==='--upload-built')await upload();
  globalThis.StellarSdk=sdk;
  const receipt=await runRegistry(sdk,message=>console.log(message));
  mkdirSync(new URL('../out/',import.meta.url),{recursive:true});
  writeFileSync(new URL('../out/commitments.receipt.json',import.meta.url),JSON.stringify(receipt,null,2)+'\n');
  console.log(receipt.contract);
  console.log('Recipient gained 450 test XLM. Public receipt saved to out/commitments.receipt.json');
}else if(mode==='verify'&&path&&!extra.length){
  const receipt=JSON.parse(readFileSync(path,'utf8'));
  const {results,totalXlm}=await verifyCommitments(sdk,receipt);
  console.log('Pinned Testnet deployment and seven calls matched.');
  for(const r of results)console.log(r.ledger,r.step,r.xlm+' test XLM');
  console.log(totalXlm+' test XLM delivered across three distinct IDs.');
}else throw Error('Use --testnet for a new registry or verify receipt.json to check public evidence.');
