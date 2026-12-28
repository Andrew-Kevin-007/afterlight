import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {unit,network} from '../web/account-keys.mjs';
import {verifyService} from '../web/verify-service.mjs';
import {purchase,quote,serve} from '../integrations/agent/service.mjs';

const identity={contract:'fixed',owner:'treasury',staff:['merchant-A','merchant-B'],expires:900};
const view=()=>({confirmed:true,owner:identity.owner,expires:identity.expires,ledger:42,
  epoch:1,recovery:'Pending',flexible:0n,owed:unit,
  rows:identity.staff.map((to,i)=>({to,amount:unit,paid:i===0}))});

test('a fresh agent pays during recovery and retrieving its receipt does not charge again',async t=>{
  const state=view();
  const service=await serve(identity,async()=>state);
  t.after(service.close);
  const approval=quote(identity,1);
  let payments=0;
  const pay=async(contract,row)=>{
    assert.deepEqual([contract,row],['fixed',1]);
    payments++;
    state.ledger++;
    state.rows[row].paid=true;
    state.owed=0n;
    return {paid:true,ledger:state.ledger};
  };
  const paid=await purchase(approval,service.request,pay);
  assert.deepEqual(paid.statuses,[402,200]);
  assert.equal(paid.report.flexibleStroops,'0');
  assert.equal(paid.report.unpaidStroops,'0');
  state.ledger++;
  const retry=await purchase(approval,service.request,pay);
  assert.deepEqual(retry.statuses,[200]);
  assert.deepEqual(retry.report,paid.report);
  assert.equal(payments,1);
  assert.equal((await service.request(2)).status,404);
});

test('a changed charge is refused before relay submission',async()=>{
  const approval=quote(identity,0);
  let calls=0;
  for(const [field,value] of Object.entries(approval)){
    const changed={...approval,[field]:String(value)+'x'};
    await assert.rejects(purchase(approval,async()=>({status:402,body:changed}),()=>{calls++;}),
      /outside approval/);
  }
  assert.equal(calls,0);
  assert.throws(()=>quote(identity,2));
});

test('a relay receipt alone cannot unlock an unpaid report',async t=>{
  const service=await serve(identity,async()=>view());
  t.after(service.close);
  await assert.rejects(purchase(quote(identity,1),service.request,async()=>({paid:true,ledger:43})),
    /No confirmed report/);
});

test('unconfirmed terms and unreadable network state return no reading or payment request',async t=>{
  const wrong=view();
  wrong.rows[0].to='other';
  const attempts=[wrong,{...view(),confirmed:false},{...view(),owner:'other'},
    {...view(),expires:1000},{...view(),rows:[{...view().rows[0],amount:unit+1n},view().rows[1]]}];
  const service=await serve(identity,async()=>{
    if(!attempts.length)throw Error('internal network detail');
    return attempts.shift();
  });
  t.after(service.close);
  const count=attempts.length+1;
  for(let i=0;i<count;i++){
    const answer=await service.request(0);
    assert.equal(answer.status,503);
    assert.deepEqual(answer.body,{error:'Cannot confirm the payment on Testnet.'});
  }
});

// Public Horizon envelopes/results from the same seven Testnet records. No RPC
// responses are supplied, forcing each saved result to match its on-chain hash.
test('recorded service payments bracket recovery and different terms or evidence fail verification',async t=>{
  const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));
  const receipt=read('../web/service.receipt.json');
  const transactions=read('./agent-service-horizon.json');
  class Server {
    async getNetwork(){return {passphrase:network};}
    async getTransaction(){return {status:'NOT_FOUND'};}
  }
  t.mock.method(globalThis,'fetch',async url=>{
    const tx=transactions.find(tx=>url==='https://horizon-testnet.stellar.org/transactions/'+tx.hash);
    return tx?Response.json(tx):new Response(null,{status:404});
  });
  const verify=r=>verifyService({...sdk,rpc:{Server}},r);
  const result=await verify(receipt);
  assert.equal(result.count,7);
  assert.notEqual(result.first.source,result.second.source);
  assert.deepEqual([result.first,result.recovery,result.second,result.activation].map(r=>r.ledger),
    [6475293,6475296,6475299,6475309]);
  for(const change of [
    r=>r.identity.staff.reverse(),
    r=>r.identity.expires++,
    r=>r.identity.exit=r.identity.owner,
    r=>r.events[4].outcome=r.events[6].outcome,
    r=>r.events[6].hash=r.events[4].hash,
    r=>r.events[5].ledger=r.events[6].ledger,
    r=>r.events[3].hash=r.events[1].hash,
  ]){
    const altered=structuredClone(receipt);
    change(altered);
    await assert.rejects(verify(altered));
  }
});
