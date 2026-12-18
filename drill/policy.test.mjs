import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deviceRisks,customPolicy,evaluate,windowFor,sample,baseline,changes} from '../web/policy.mjs';

test('paying can succeed after signer changes are blocked',()=>{
  const states=['lost','available','available'];
  const a=sample(), outcome=evaluate(a,states);
  assert.equal(outcome.team.payments.canAuthorize,true);
  assert.equal(outcome.team.changes.canAuthorize,false);
  assert.equal(outcome.exposed.payments.canAuthorize,false);
  assert.deepEqual(outcome.policy,{weights:[1,1,1],available:[1,2],medium:2,high:3});
  assert.ok(evaluate(a,states,2).team.changes.canAuthorize);
  assert.equal(a.limits.high_threshold,3);
  assert.throws(()=>evaluate(a,states,256));
  assert.throws(()=>evaluate(a,['lost']));
});
test('exposed keys are counted together but never counted for the trusted team',()=>{
  const plan=evaluate(sample(),['exposed','exposed','lost']);
  assert.equal(plan.exposed.payments.canAuthorize,true);
  assert.equal(plan.exposed.changes.canAuthorize,false);
  assert.equal(plan.team.availableWeight,0);
  assert.deepEqual(plan.policy.available,[]);
});
test('one-loss, one-theft window agrees with all candidate thresholds and all individual losses',()=>{
  for(const weights of [[1,1,1],[1],[1,1],[3,1,1],[1,2,2],[90,90,90],[126,128,130],[255,255,255]]){
    const a=sample();
    a.keys=a.keys.slice(0,weights.length).map((s,i)=>({...s,weight:weights[i]}));
    const window=windowFor(a);
    for(let t=1;t<=255;t++){
      const works=weights.every(w=>w<t&&weights.reduce((n,x)=>n+x,0)-w>=t);
      assert.equal(t>=window.min&&t<=window.max,works);
    }
  }
});
test('baseline strips extraneous data and refuses unrelated or older versions',()=>{
  const a={...sample(),network:'public',ledger:9,observed:new Date().toISOString(),balances:[1]};
  a.keys[0].notes='sensitive';
  const b=baseline(a);
  assert.ok(!('balances' in b)&&!('notes' in b.keys[0]));
  assert.equal(changes(b,a).changed,false);
  assert.throws(()=>changes(b,{...a,network:'test'}));
  assert.throws(()=>changes(b,{...a,ledger:8}));
  assert.throws(()=>baseline(sample()));
  assert.ok(changes(b,{...a,ledger:10,keys:a.keys.slice(1)}).changed);
});

test('three equal signers can collapse to one exposed laptop and one remaining key',()=>{
  const config=sample();
  assert.deepEqual(windowFor(config),{min:2,max:2,possible:true});
  const devices=[0,0,1];
  assert.deepEqual(windowFor(config,devices),{min:3,max:1,possible:false});
  const outcome=evaluate(config,['exposed','exposed','available'],undefined,devices);
  assert.equal(outcome.team.payments.canAuthorize,false);
  assert.equal(outcome.exposed.payments.canAuthorize,true);
  assert.equal(outcome.exposed.changes.canAuthorize,false);
  assert.deepEqual(outcome.exposedPolicy,{weights:[1,1,1],available:[0,1],medium:2,high:3});
  assert.deepEqual(outcome.policy,{weights:[1,1,1],available:[2],medium:2,high:3});
  assert.throws(()=>evaluate(config,['lost','available','available'],undefined,devices),/shared/);
  for(const wrong of [[0,1,3], [0,1.5,2], ['a','b','c'], [0,0], Array(3)])assert.throws(()=>windowFor(config,wrong));
});

test('device threshold bounds agree with every loss and exposure in a custom policy',()=>{
  for(const weights of [[1,1,1],[1,2,4],[255,1,20,3],[120,100,48,28,17,5,2,1]]){
    const config=customPolicy(weights,0,2,1);
    const sorted=[...weights].sort((a,b)=>b-a);
    for(let n=1;n<=weights.length;n++){
      const devices=weights.map((_,i)=>i%n);
      const range=windowFor(config,devices);
      const sums=Array.from({length:n},(_,j)=>sorted.reduce((w,x,i)=>w+(devices[i]===j?x:0),0));
      const sum=sums.reduce((w,x)=>w+x,0);
      for(let t=1;t<=255;t++)assert.equal(t>=range.min&&t<=range.max,sums.every(w=>w<t&&sum-w>=t));
    }
  }
});
test('custom examples reject invalid numbers, weights and identifiers',()=>{
  for(const weights of [[],[1,0],[1,-1],[256],[0.5],['1'],Array(2),Array(9).fill(1)])
    assert.throws(()=>customPolicy(weights,1,2,3));
  assert.throws(()=>customPolicy([1,1],1,'2',3));
  assert.throws(()=>customPolicy([1],1,1,256));
  assert.throws(()=>baseline(customPolicy([1],1,1,1)));
});

test('device review separates remaining approvals from a thief’s approvals',()=>{
  const both={pay:true,change:true};
  const none={pay:false,change:false};
  const payment={pay:true,change:false};
  assert.deepEqual(deviceRisks(sample(),[0,0,2]),[
    {device:0,count:2,remaining:none,stolen:payment},
    {device:2,count:1,remaining:payment,stolen:none},
  ]);
  assert.deepEqual(deviceRisks(customPolicy([2,1,1],1,2,3),[1,1,1]),[
    {device:1,count:3,remaining:none,stolen:both},
  ]);
  assert.throws(()=>deviceRisks(sample(),[0,2]));
});
