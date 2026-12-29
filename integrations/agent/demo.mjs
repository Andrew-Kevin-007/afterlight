import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {check,hex} from '../../web/account-keys.mjs';
import {prove} from '../../web/account-proof.mjs';
import {runAgent} from '../../web/agent-live.mjs';
import {verifyService} from '../../web/verify-service.mjs';
import {serveCharge,ledgerVerifier} from './service.mjs';

const sdk=createRequire(new URL('../../drill/package.json',import.meta.url))('@stellar/stellar-sdk');
globalThis.StellarSdk=sdk;

async function run(){
  const wasm=readFileSync(new URL('../../web/pokos_web.wasm',import.meta.url));
  check(hex(sdk.hash(wasm))==='52446d4763af1c5be0a28e7c31c7844fc05d257fc5432465ff790678e7ea6a2c');
  const serve=(identity,read)=>serveCharge(identity,read,ledgerVerifier(sdk,identity));
  return runAgent(sdk,{serve,progress:message=>console.error(message),prove:(seed,context)=>prove(wasm,seed,context),
    onEvent:({step,result,ledger,hash})=>console.error(step,result,ledger??'',hash??''),
    onReport:report=>console.error('HTTP 402 → 200',report.recovery,'flexible stroops',report.flexibleStroops)});
}

if(process.argv.length!==3||!['--testnet','--verify'].includes(process.argv[2])){
  console.error('Usage: node integrations/agent/demo.mjs --testnet | --verify');
  process.exitCode=1;
}else{
  try{
    const live=process.argv[2]==='--testnet';
    const {receipt,verified}=live?await run():{verified:await verifyService(sdk,
      JSON.parse(readFileSync(new URL('../../web/service.receipt.json',import.meta.url))))};
    console.error(verified.count+' Testnet transactions verified.');
    console.log(JSON.stringify(live?receipt:verified,null,2));
  }catch(error){
    // RPC exceptions may carry signed envelopes. Emit only the stage and error class.
    console.error('Unconfirmed run.',error.name,error.stack?.match(/demo\.mjs:\d+:\d+/)?.[0]??'');
    process.exitCode=1;
  }
}
