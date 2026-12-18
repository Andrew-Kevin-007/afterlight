import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {milestones} from '../web/timeline.mjs';

const report=()=>JSON.parse(readFileSync(new URL('../out/example/report.json',import.meta.url),'utf8'));
test('recorded timeline binds the freeze and rejection to the real events',()=>{
  const data=report();
  const rows=milestones(data);
  assert.equal(rows.length,7);
  assert.equal(rows[3].event.ledger,6295425);
  assert.equal(rows[4].event.code,'tx_bad_auth');
  assert.equal(rows[4].event.hash,undefined);
  assert.equal(rows[6].event.ledger,6295433);
  assert.deepEqual(milestones({...data,status:'interrupted'}),[]);
  assert.deepEqual(milestones({...data,status:'running'}),[]);
});
for(const [name,breakIt] of [
  ['wrong network',r=>r.network='unknown'],
  ['changed balance',r=>r.after[1].LFUND='0.0000000'],
  ['changed account',r=>r.after[1].address=r.after[0].address],
  ['unfrozen key',r=>r.after[1].active=1],
  ['duplicate event',r=>r.transactions.push(r.transactions[10])],
  ['missing freeze',r=>r.transactions.splice(9,1)],
  ['unsupported rejection',r=>r.transactions[10].code='tx_bad_seq'],
  ['fake rejection receipt',r=>r.transactions[10].ledger=6295425],
  ['transaction order',r=>r.transactions.reverse()],
  ['duplicate confirmation',r=>r.transactions[9].hash=r.transactions[0].hash],
  ['fake successor',r=>r.mode='browser'],
])test('timeline refuses '+name,()=>{
  const data=report();
  breakIt(data);
  assert.throws(()=>milestones(data));
});
