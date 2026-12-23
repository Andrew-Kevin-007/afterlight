// Two isolated processes. The first exits before the receiver makes any ledger writes.
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {receiver} from '../web/continuity.mjs';
import {createAccountRun} from '../web/account.mjs';
import {prove} from '../web/account-proof.mjs';
import {check} from '../web/account-keys.mjs';
globalThis.StellarSdk=sdk;
if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Requires --testnet');
if(process.send){
  const [request]=await once(process,'message');
  const wasm=readFileSync(new URL('../web/pokos_web.wasm',import.meta.url));
  const run=createAccountRun({sdk,payroll:true,proof:(seed,ctx)=>prove(wasm,seed,ctx)});
  let next='start';
  while(next!=='recover')next=(await run.run(next)).next;
  process.send(await run.pair(request),()=>process.disconnect());
}else{
  const device=await receiver(sdk);
  const child=fork(new URL(import.meta.url),['--testnet'],{windowsHide:true});
  let packet;
  child.once('message',data=>packet=data);
  child.send(device.request);
  const [status]=await once(child,'exit');
  check(status===0&&packet);
  console.log('Original process closed.');
  const steps=[];
  const owner=await device.resume(packet,row=>{
    console.log(row.step,row.ledger,row.hash);
    steps.push(row.step);
  },()=>{});
  check(owner===packet.owner&&steps.length===5&&steps[1]==='Invoice A skipped'&&steps[2]==='Invoice B paid');
  console.log('Recovered',owner);
}
