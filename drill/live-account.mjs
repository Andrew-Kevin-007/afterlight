import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {createAccountRun} from '../web/account.mjs';
import {prove} from '../web/account-proof.mjs';

if (process.argv[2] !== '--testnet' || ![undefined,'--refuse','--release','--guard','--payroll'].includes(process.argv[3])) {
  throw Error('Usage: node drill/live-account.mjs --testnet [--refuse|--release|--guard|--payroll]');
}
globalThis.StellarSdk = sdk;
const wasm = readFileSync(new URL('../web/pokos_web.wasm',import.meta.url));
const session = createAccountRun({sdk,payroll:process.argv[3]==='--payroll',guard:process.argv[3]==='--guard',proof:(seed,ctx)=>prove(wasm,seed,ctx),
  onEvent:({step,result,ledger,hash})=>console.error(step,result,ledger??'',hash??'')});
let action = 'start';
try {
  while (!['done','cancelled','isolated'].includes(action)) {
    if (action === 'finish' && process.argv[3] === '--refuse') action = 'refuse';
    const state = await session.run(action);
    console.error(action,'ledger',state.ledger,'upper bound',String(state.atRisk),'grants',state.issued);
    action = state.next === 'recover' && !state.released && process.argv[3] === '--release' ? 'release' : state.next;
  }
  console.log(JSON.stringify(session.receipt(),null,2));
} catch (error) {
  const first = error.message?.split('\n')[0];
  console.error('Stopped at', action, error.name, error.cause?.code ?? '');
  if (first?.length < 165 && !/\w{36}|[{}]/.test(first)) console.error(first);
  console.error(error.stack?.split('\n').filter(line=>/^\s+at /.test(line)).slice(0,5)
    .map(line=>line.match(/[\w.-]+\.(?:m?js):\d+:\d+/)?.[0]));
  process.exitCode=1;
}
