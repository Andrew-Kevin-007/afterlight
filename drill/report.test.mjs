import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { verifyReport } from './verify.mjs';
import { render } from './render.mjs';

const load = name => readFileSync(new URL('../out/example/' + name,import.meta.url),'utf8');
const original = JSON.parse(load('report.json'));
test('the published view matches the inspected report',()=>{
  assert.equal(render(original).replaceAll('\r\n','\n'),load('index.html').replaceAll('\r\n','\n'));
});
test('replay exposes ledger receipts separately from rejected and simulated actions',()=>{
  const html = render(original);
  assert.doesNotMatch(html,/@@\w+@@|<script\b|<iframe\b/i);
  const table = html.split('<tbody>')[1].split('</tbody>')[0];
  for (const [group,count] of [['confirmed',11],['simulated',4],['rejected',2]]) {
    const rows = table.split('</tr>').filter(row=>row.includes('class="'+group+'"'));
    assert.equal(rows.length,count);
    for (const row of rows) assert.equal(row.includes('/testnet/tx/'),group==='confirmed');
  }
  for (const t of original.transactions.filter(t=>t.result==='success')) {
    assert.ok(table.includes('/testnet/tx/'+t.hash));
  }
});
test('evidence cannot inject markup into the offline view',()=>{
  const report = structuredClone(original);
  report.started='<script>XX';
  assert.ok(!render(report).includes('<script>'));
});
for (const field of ['triggerSignature','enrollment','successorKey','confirmation','enrolledControl']) {
  test('reject altered ' + field,()=>{
    const copy=structuredClone(original);
    copy[field]=(copy[field].startsWith('0')?'1':'0')+copy[field].slice(1);
    assert.throws(()=>verifyReport(copy));
  });
}
for (const [label,mutate] of Object.entries({
  missing: r=>r.transactions.pop(),
  injected: r=>r.transactions.push({step:'extra',result:'success'}),
  ambiguous: r=>r.enrollment+='0',
  falseInclusion: r=>r.transactions.find(t=>t.step==='Substituted key refused').ledger=1,
  wrongStatus: r=>r.transactions.find(t=>t.step==='Old key attempts payment').result='success',
  replay: r=>r.transactions[1].hash=r.transactions[0].hash,
  network: r=>r.network='other',
  balance: r=>r.after[1].LFUND='0.0000000',
  authorization: r=>r.after[1].authorized=false,
  stale: r=>r.checkpoint.ledger=r.firstBreak+1,
  trigger: r=>r.inspection.sequence='5',
  threshold: r=>r.after[1].weight=1,
  mislabel: r=>r.status='enrolled successor confirmed',
  proof: r=>r.claim.proof=r.claim.proof.slice(0,-4),
  quorum: r=>r.signatures[1]=r.signatures[0],
  expiry: r=>r.claim.expiry+=1,
  mix: r=>r.claim.account=r.removed.account,
  successor: r=>r.claim.successor='00'.repeat(32),
  replacement: r=>r.removed=r.inspection,
})) test('reject altered evidence / '+label,()=>{
  const copy=structuredClone(original);
  mutate(copy);
  assert.throws(()=>verifyReport(copy));
});

import { inspectArchive } from './evidence.mjs';
test('inspect XDR operation contents and reject substituted or relabeled evidence',()=>{
  const archive = JSON.parse(load('transactions.json'));
  inspectArchive(original,archive);
  const altered=structuredClone(original);
  altered.issuer=original.canary;
  assert.throws(()=>inspectArchive(altered,archive));
  const records=Object.values(archive);
  records[0].envelope=records[1].envelope;
  assert.throws(()=>inspectArchive(original,archive));
});

import { modelDelegation } from './model.mjs';
test('reference retirement delegates only the enrolled account and never reverses a loss',()=>{
  const modeled=modelDelegation(original);
  assert.deepEqual(modeled.map(a=>a.successor),[null,original.enrolledControl,null]);
  assert.deepEqual(modeled.map(a=>a.holdings.LFUND),original.after.map(a=>a.LFUND));
  assert.deepEqual(modeled.map(a=>a.address),original.after.map(a=>a.address));
  assert.ok(modeled.every(a=>a.ed25519Retired && a.holdings.authorized));
});

test('reject a corrupted envelope signature even when the transaction ID is unchanged',()=>{
  const archive=JSON.parse(load('transactions.json'));
  const first=archive[original.transactions[0].hash];
  const wire=Buffer.from(first.envelope,'base64');
  wire[wire.length-1]^=1;
  first.envelope=wire.toString('base64');
  assert.throws(()=>inspectArchive(original,archive),/unverified transaction signature/);
});
