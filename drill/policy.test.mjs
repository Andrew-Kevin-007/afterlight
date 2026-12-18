import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluate,windowFor,sample,baseline,changes} from '../web/policy.mjs';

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
