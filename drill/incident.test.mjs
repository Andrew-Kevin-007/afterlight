import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incidentState,recording,report} from '../web/incident.mjs';
const sample=JSON.parse(readFileSync(new URL('../web/independent.receipt.json',import.meta.url)));
const frames=recording(sample);

test('independent settlement falls inside the freeze, before both zero-transfer retries',()=>{
  assert.deepEqual(frames.map(f=>f.flex),[89,0,0,0,89,89,88]);
  assert.deepEqual(frames.map(f=>f.reserve),[150,150,0,0,0,0,0]);
  assert.deepEqual(frames.map(f=>f.balance),[839,839,689,689,689,689,688]);
  assert.equal(frames[2].ledger,sample.independentSettlements[0].ledger);
  assert.equal(frames[6].rows.length,14);
});
test('a missing or ambiguous external payment cannot be replayed',()=>{
  for(const edit of [
    r=>r.independentSettlements.pop(),
    r=>r.independentSettlements[0].ledger=r.transactions[7].ledger,
    r=>r.independentSettlements[0].invoice=0,
    r=>r.snapshots.at(-1).balance='6870000000',
    r=>r.snapshots.at(-1).owner=r.to,
    r=>r.complete=false,
    r=>r.network='other',
  ]){
    const copy=structuredClone(sample);
    edit(copy);
    assert.throws(()=>recording(copy));
  }
});
test('the report rejects inconsistent balances and never exports private fields',()=>{
  const snap=sample.snapshots.find(r=>r.action==='recover');
  for(const edit of [{reserved:'0'},{atRisk:'1'},{balance:'-1'},{epoch:3},{paid:2}]){
    assert.throws(()=>incidentState({...snap,...edit}));
  }
  const result=report({...frames[1],testSecret:'do-not-copy'},'site','recording');
  assert.ok(!JSON.stringify(result).includes('do-not-copy'));
  assert.equal(result.snapshot.ledger,frames[1].ledger);
  assert.throws(()=>report(frames[1],'unknown','recording'));
});
test('scenario assumptions preserve paid rows, expiry and credential boundaries',()=>{
  const values=(i,f)=>report(frames[i],f,'recording').predictions.map(p=>p[1]);
  assert.deepEqual(values(1,'site'),['Frozen','Relay possible','Can finish']);
  assert.deepEqual(values(1,'lost'),['Frozen','Relay possible','Keys lost']);
  assert.deepEqual(values(0,'secret'),['Conditional','Relay possible','No new proof']);
  assert.deepEqual(values(0,'expiry'),['Expired','Expired','Conditional']);
  for(const f of ['storage','network']){
    assert.deepEqual(values(0,f),['Unavailable','Unavailable','Unavailable']);
    assert.equal(values(2,f)[1],'Already paid');
  }
});
