// Opt-in release exercise. Public, synthetic policies only. No input addresses or seeds.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import * as sdk from '@stellar/stellar-sdk';
import {customPolicy,evaluate} from '../web/policy.mjs';
import {rehearse} from '../web/rehearsal.mjs';

// Weights are descending, matching the order shown in the review. The last
// two booleans are independently specified payment and signer-change answers.
const cases=[
  [[1,1,1],[0,1],2,3,true,false],
  [[1,1,1],[0],2,3,false,false],
  [[1,1,1],[0,1,2],2,3,true,true],
  [[2,1,1],[0],2,3,true,false],
  [[2,1,1],[1,2],3,2,false,true],
  [[3,2,1],[1,2],3,4,true,false],
  [[4,3,2,1],[0,1,2,3],5,7,true,true],
  [[1],[],0,0,false,false],
  [[1],[0],0,0,true,true],
  [[255,1],[0],255,255,true,true],
  [[2,2,2],[0,1],5,4,false,true],
  [[8,7,6,5,4,3,2,1],[2,3,4,5,6,7],21,22,true,false],
];

const live=process.argv[2]==='--testnet';
assert.ok(!process.argv[2]||live,'Use --testnet for public disposable rehearsals');
const first=Number(process.argv[3]??1);
assert.ok(Number.isInteger(first)&&first>=1&&first<=cases.length&&(!process.argv[3]||live)&&!process.argv[4],
  'Optional first case must be 1 through 12 after --testnet');
globalThis.StellarSdk=sdk;
const checks=cases.map(([weights,available,medium,high,pay,change])=>{
  const snapshot=customPolicy(weights,1,medium,high);
  const {team,policy}=evaluate(snapshot,weights.map((_,i)=>available.includes(i)?'available':'lost'));
  assert.deepEqual([team.payments.canAuthorize,team.changes.canAuthorize],[pay,change]);
  return {policy,expected:[pay,change]};
});
if(!live)console.log(checks.length+' local predictions passed. No network requests.');
let next=0,passed=0;
if(live)for(const [index,{policy,expected}] of checks.entries()){
  const run=index+1;
  if(run<first)continue;
  if(Date.now()<next)await wait(next-Date.now());
  next=Date.now()+60000;
  let result;
  try{
    result=await rehearse(policy);
  }catch(error){
    // A wrong prediction or an explicit rate limit halts the whole batch.
    const message=error.message;
    if(message.includes('differed')||message.includes('limit reached'))throw Error(message);
    console.log(JSON.stringify({run,status:'inconclusive'}));
    if(run-first+1-passed>2)break;
    continue;
  }
  assert.deepEqual(result.tests.map(t=>t.authorized),expected);
  const receipt=t=>t.hash?{ledger:t.ledger,hash:t.hash}:{code:t.code};
  console.log(JSON.stringify({run,status:'matched',configured:receipt(result.setup[1]),results:result.tests.map(receipt)}));
  passed++;
}
if(live){
  console.log('Matched',passed,'of',checks.length-first+1,'requested testnet cases.');
  if(passed!==checks.length-first+1)process.exitCode=1;
}
