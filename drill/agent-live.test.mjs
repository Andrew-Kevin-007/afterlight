import assert from 'node:assert/strict';
import test from 'node:test';
import {unit} from '../web/account-keys.mjs';
import {meter,purchase,quote} from '../web/agent-meter.mjs';

const identity={owner:'operator',contract:'treasury',expires:100,staff:['merchant A','merchant B']};
const paid=ledger=>({confirmed:true,ledger,owner:identity.owner,expires:identity.expires,flexible:0n,
  epoch:1,recovery:'Pending',owed:0n,rows:identity.staff.map(to=>({to,paid:true,amount:unit}))});

test('concurrent requests share the first completed reading for one paid obligation',async()=>{
  const resolvers=[];
  const request=meter(identity,()=>new Promise(resolve=>resolvers.push(resolve)));
  const a=request(1),b=request(1);
  resolvers[1](paid(9));
  const first=await b;
  resolvers[0](paid(8));
  assert.equal(first.body.ledger,9);
  assert.deepEqual(await a,first);
  assert.deepEqual(await request(1),first);
});

test('an unpaid reading requires a fresh ledger check after relay submission',async()=>{
  let reads=0,payments=0;
  const request=meter(identity,async()=>{
    const view=paid(++reads);
    if(!payments){
      view.rows[1].paid=false;
      view.owed=unit;
    }
    return view;
  });
  const approval=quote(identity,1);
  const result=await purchase(approval,request,async(contract,index)=>{
    assert.equal(contract,identity.contract);
    assert.equal(index,1);
    payments++;
    return {paid:true,ledger:2};
  });
  assert.deepEqual(result.statuses,[402,200]);
  assert.equal(result.report.recovery,'Pending');
  assert.equal(result.report.flexibleStroops,'0');
  assert.equal(reads,2);
  assert.equal(payments,1);
});

test('another invoice cannot substitute its paid reading for the requested row',async()=>{
  const request=meter(identity,async()=>paid(9));
  await assert.rejects(purchase(quote(identity,1),()=>request(0),()=>{}),/outside approval/);
  assert.equal((await request(-1)).status,404);
});
