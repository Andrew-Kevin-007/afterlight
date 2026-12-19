import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {due,empty,evidence,exportLog,load,log,save,schedule,storageKey} from '../web/drills.mjs';

const report=()=>JSON.parse(readFileSync(new URL('../out/example/report.json',import.meta.url),'utf8'));
const day=86400000;
const storage=()=>{
  const items=new Map();
  return {items,getItem:k=>items.has(k)?items.get(k):null,setItem:(k,v)=>items.set(k,String(v))};
};
const run=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const hash=n=>n.toString(16).padStart(64,'0');
const browser=(n,started,status='freeze confirmed')=>({run:run(n),started,status,mode:'browser',
  network:'Test SDF Network ; September 2015',issuer:'G'+'A'.repeat(55),
  before:[{LFUND:'1000.0000000'}],after:[{LFUND:'0.0000000'}],
  transactions:status==='interrupted'?[]:[{step:'Create disposable accounts',result:'success',hash:hash(n),ledger:10+n},
    {step:'Old key attempts payment',result:'rejected at submission',attemptedHash:hash(n+1),code:'tx_bad_auth'}]});

test('a recorded drill becomes public receipts only',()=>{
  const data=report(),entry=evidence(data);
  const confirmed=data.transactions.filter(t=>t.result==='success');
  assert.deepEqual(Object.keys(entry).sort(),['at','receipts','refused','run','status']);
  assert.equal(entry.run,data.run);
  assert.equal(entry.at,data.started);
  assert.equal(entry.status,'complete');
  assert.deepEqual(entry.receipts,confirmed.map(({hash,ledger})=>({hash,ledger})));
  assert.equal(entry.receipts.length,11);
  assert.equal(entry.refused,6);
  const text=JSON.stringify(entry);
  assert.doesNotMatch(text,/LFUND|balance|seed|secret|S[A-Z2-7]{55}/i);
  for(const field of ['issuer','contract','committee','successorKey','before','after','canary'])
    assert.ok(!text.includes(JSON.stringify(data[field]).slice(1,30)),field);
});

for(const [name,change] of Object.entries({
  'running drill':r=>{r.status='running';},
  'unknown status':r=>{r.status='done';},
  'mainnet report':r=>{r.network='Public Global Stellar Network ; September 2015';},
  'bad run id':r=>{r.run='run-1';},
  'bad start time':r=>{r.started='2026-12-17';},
  'bad hash':r=>{r.transactions[0].hash='A'.repeat(64);},
  'duplicate hash':r=>{r.transactions[1].hash=r.transactions[0].hash;},
  'ledger order':r=>{r.transactions[0].ledger=r.transactions[1].ledger+1;},
  'zero ledger':r=>{r.transactions[0].ledger=0;},
  'passed without receipts':r=>{r.transactions=r.transactions.filter(t=>t.result!=='success');},
  'missing transactions':r=>{delete r.transactions;},
}))test('evidence refuses '+name,()=>{
  const data=report();
  change(data);
  assert.throws(()=>evidence(data));
});

test('only passed drills set the next due date',()=>{
  const start=Date.parse('2026-12-01T10:00:00.000Z');
  let state=schedule(empty(),30);
  assert.deepEqual(due(state,start),{last:null,next:null,overdue:true});
  state=log(state,browser(1,new Date(start).toISOString()));
  assert.deepEqual(due(state,start+29*day),{last:'2026-12-01T10:00:00.000Z',next:'2026-12-31T10:00:00.000Z',overdue:false});
  assert.equal(due(state,start+30*day).overdue,true);
  state=log(state,browser(2,new Date(start+5*day).toISOString(),'interrupted'));
  assert.equal(due(state,start+29*day).next,'2026-12-31T10:00:00.000Z');
  assert.equal(state.entries[1].receipts.length,0);
  state=schedule(state,7);
  assert.equal(due(state,start).next,'2026-12-08T10:00:00.000Z');
  assert.throws(()=>log(state,browser(1,new Date(start).toISOString())),/already/);
  for(const days of [0,366,1.5,'30',null])assert.throws(()=>schedule(state,days));
});

test('logs stay ordered, capped and independent from earlier states',()=>{
  const first=empty();
  let state=first;
  for(let n=150;n>=1;n--)state=log(state,browser(n,new Date(Date.UTC(2026,0,1)+n*day).toISOString()));
  assert.equal(first.entries.length,0);
  assert.equal(state.entries.length,100);
  assert.equal(state.entries[0].run,run(51));
  assert.equal(state.entries.at(-1).run,run(150));
  assert.ok(state.entries.every((e,i,all)=>!i||all[i-1].at<=e.at));
});

test('storage round-trips and refuses tampered or secret-bearing data',()=>{
  const store=storage();
  assert.deepEqual(load(store),empty());
  const state=log(schedule(empty(),14),report());
  save(state,store);
  assert.deepEqual(load(store),state);
  const saved=JSON.parse(store.items.get(storageKey));
  for(const tamper of [
    s=>{s.entries[0].secret='S'+'A'.repeat(55);},
    s=>{s.seed='S'+'A'.repeat(55);},
    s=>{s.entries[0].receipts[0].balance='1000.0000000';},
    s=>{s.entries[0].receipts[0].hash='x';},
    s=>{s.entries.push(s.entries[0]);},
    s=>{s.entries.unshift({...s.entries[0],run:run(9),at:'2027-01-01T00:00:00.000Z'});},
    s=>{s.entries[0].refused=-1;},
    s=>{s.entries[0].status='running';},
    s=>{s.entries[0].receipts=[];},
    s=>{s.every=0;},
    s=>{s.every=366;},
    s=>{s.version=2;},
    s=>{s.entries={};},
  ]){
    const copy=structuredClone(saved);
    tamper(copy);
    store.items.set(storageKey,JSON.stringify(copy));
    assert.throws(()=>load(store),/invalid/);
  }
  store.items.set(storageKey,'{');
  assert.throws(()=>load(store),/invalid/);
  assert.throws(()=>save({...state,extra:1},store));
});

test('export carries the schedule, next due date and receipts as JSON',()=>{
  const state=log(schedule(empty(),30),report());
  const exported=JSON.parse(exportLog(state,Date.parse('2026-12-19T00:00:00.000Z')));
  assert.deepEqual(exported,{format:'afterlight-drill-log',version:1,network:'Test SDF Network ; September 2015',
    exported:'2026-12-19T00:00:00.000Z',every:30,last:report().started,next:'2027-01-16T09:45:29.500Z',overdue:false,
    entries:state.entries});
});
