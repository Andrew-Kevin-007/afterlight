import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {families,cryptoDomains,plan} from '../web/pq.mjs';
import {milestones} from '../web/timeline.mjs';
import {compile} from '../web/compiler.mjs';
import {customPolicy} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {labels} from '../web/shapes.mjs';

const report=()=>JSON.parse(readFileSync(new URL('../out/example/report.json',import.meta.url),'utf8'));
const recorded=()=>milestones(report());
const s=customPolicy([1,1,1,1],1,2,3);
const sp=[{type:'sha256_hash',key:'a'.repeat(64),weight:1},{type:'preauth_tx',key:'b'.repeat(64),weight:1},
  {type:'ed25519_signed_payload',key:'P'+'A'.repeat(20),weight:1}];
const ids=assess(s).signers.map(x=>x.key);
const get=(r,id)=>r.steps.find(x=>x.id===id);
function rng(seed){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

test('families cover every signer type',()=>{
  const f=families(s,sp);
  assert.deepEqual(f.map(x=>x.family),['elliptic','elliptic','elliptic','elliptic','hash','preauth','elliptic']);
  assert.deepEqual(f.slice(0,4).map(x=>x.key),ids);
  assert.ok(f.every(x=>x.firstSeen===null));
  assert.throws(()=>families(s,[{type:'ed25519_public_key',key:'x'}]));
  assert.throws(()=>families(s,[{type:'sha256_hash',key:''}]));
  assert.throws(()=>families(s,'x'));
});
test('firstSeen is the earliest observation among the baselines',()=>{
  const b=(observed,keys,special=[])=>({observed,keys:keys.map(key=>({key})),special:special.map(key=>({key}))});
  const f=families(s,sp,[b('2026-12-02T00:00:00.000Z',[ids[0]]),b('2026-12-01T00:00:00.000Z',[ids[0],ids[1]],['a'.repeat(64)]),
    b('2026-12-03T00:00:00.000Z',[ids[1]])]);
  assert.equal(f[0].firstSeen,'2026-12-01T00:00:00.000Z');
  assert.equal(f[1].firstSeen,'2026-12-01T00:00:00.000Z');
  assert.equal(f[2].firstSeen,null);
  assert.equal(f[4].firstSeen,'2026-12-01T00:00:00.000Z');
  assert.throws(()=>families(s,[],[{observed:'yesterday',keys:[]}]));
});
test('cryptoDomains puts every elliptic item in one domain and every other item in its own',()=>{
  const d=cryptoDomains(families(s,sp));
  assert.deepEqual(d,[0,0,0,0,1,2,0]);
  assert.deepEqual(cryptoDomains([]),[]);
  assert.throws(()=>cryptoDomains([{family:'rsa'}]));
});
test('property: the engine reports the elliptic family as one single point',()=>{
  const next=rng(5);
  for(let i=0;i<60;i++){
    const n=2+Math.floor(next()*6),w=Array.from({length:n},()=>1+Math.floor(next()*3));
    const total=w.reduce((a,b)=>a+b,0),high=1+Math.floor(next()*total);
    const p=customPolicy(w,1,Math.min(high,1+Math.floor(next()*high)),high);
    const r=compile(p,cryptoDomains(families(p)));
    assert.deepEqual(r.changes.singlePoints.attack,[0]);
    assert.deepEqual(r.payments.singlePoints.attack,[0]);
    assert.deepEqual(r.changes.singlePoints.lockout,[0]);
  }
});

test('the rehearsal is done only with both confirmed milestones from the recorded drill',()=>{
  const r=plan(s,{milestones:recorded()}),step=get(r,'rehearsed');
  assert.equal(step.status,'done');
  assert.match(step.text,/\[DRILL KEY\] \[COMMITTEE\]/);
  assert.match(step.text,/not a migration of this account/);
  assert.equal(r.evidence.length,2);
  assert.deepEqual(r.evidence.map(e=>e.title),['Successor','Attestation']);
  assert.ok(r.evidence.every(e=>/^[0-9a-f]{64}$/.test(e.hash)&&e.ledger>0&&e.labels.join()===[labels.drill,labels.committee].join()));
  assert.ok(step.text.includes(r.evidence[0].hash)&&step.text.includes(String(r.evidence[1].ledger)));
});
test('a missing, partial, duplicated or unconfirmed milestone leaves the rehearsal to do',()=>{
  const all=recorded(),pick=t=>all.find(m=>m.title===t);
  const cases={none:[],'successor only':[pick('Successor')],'attestation only':[pick('Attestation')],
    duplicate:[...all,pick('Successor')],'no hash':all.map(m=>m.title==='Attestation'?{...m,event:{...m.event,hash:undefined}}:m),
    'bad ledger':all.map(m=>m.title==='Successor'?{...m,event:{...m.event,ledger:0}}:m),
    'rejected':all.map(m=>m.title==='Successor'?{...m,event:{...m.event,result:'rejected'}}:m),
    'unrelated':all.filter(m=>!['Successor','Attestation'].includes(m.title))};
  for(const [name,m] of Object.entries(cases)){
    const r=plan(s,{milestones:m});
    assert.equal(get(r,'rehearsed').status,'todo',name);
    assert.deepEqual(r.evidence,[],name);
  }
  assert.throws(()=>plan(s,{milestones:'x'}));
});
test('the browser freeze report has no successor, so it earns no rehearsal',()=>{
  const b=report();b.mode='browser';b.status='freeze confirmed';
  b.transactions=b.transactions.filter(t=>!['Prove successor key control','Record ML-DSA quorum receipt'].includes(t.step));
  b.transactions.forEach(t=>{if(t.step==='Install both gated freezes')t.step='Install gated freezes';
    if(t.step==='Ordinary loss and early removal of second freeze')t.step='Simulated compromise and signer removal';});
  assert.equal(get(plan(s,{milestones:milestones(b)}),'rehearsed').status,'todo');
});
test('recoverable-now does not claim a verdict compile() did not give',()=>{
  const keys=Array.from({length:13},(_,i)=>{
    const bytes=[48,...Array(32).fill(i+1)];
    let crc=0,bits=0,buffer=0,key='';
    for(const x of bytes){crc^=x<<8;for(let n=0;n<8;n++)crc=((crc<<1)^(crc&0x8000?0x1021:0))&0xffff;}
    bytes.push(crc&255,crc>>8);
    for(const x of bytes){buffer=(buffer<<8)|x;bits+=8;while(bits>=5){bits-=5;key+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[(buffer>>bits)&31];}buffer&=(1<<bits)-1;}
    return {key,type:'ed25519_public_key',weight:1};
  });
  const big={address:keys[0].key,network:'sample',other:0,limits:{low_threshold:1,med_threshold:1,high_threshold:1},keys};
  const r=get(plan(big,{devices:keys.map((_,i)=>i)}),'recoverable-now');
  assert.equal(r.status,'todo');
  assert.match(r.text,/More than 12 devices/);
  assert.doesNotMatch(r.text,/does not survive/);
  const unreachable=customPolicy([1,1],1,3,3);
  assert.match(get(plan(unreachable,{devices:[0,1]}),'recoverable-now').text,/cannot be met/);
});
test('no step is done for classic post-quantum signers, whatever the input',()=>{
  const r=plan(s,{special:sp,milestones:recorded(),devices:[0,1,2,3],contractAccount:true});
  for(const id of ['classic-pq-signers','ed25519-retirement'])assert.equal(get(r,id).status,'waiting');
  assert.deepEqual(r.steps.map(x=>x.id),['recoverable-now','contract-account-option','rehearsed','classic-pq-signers','ed25519-retirement']);
  assert.ok(r.steps.every(x=>x.source));
});
test('recoverable-now reads compile() on the given device map',()=>{
  assert.equal(get(plan(s,{devices:[0,1,2,3]}),'recoverable-now').status,'done');
  assert.equal(get(plan(s,{devices:[0,0,1,2]}),'recoverable-now').status,'todo');
  const none=get(plan(s),'recoverable-now');
  assert.equal(none.status,'todo');
  assert.match(none.text,/No device map/);
});
test('the contract-account step waits unless the team says otherwise',()=>{
  const a=get(plan(s),'contract-account-option');
  assert.equal(a.status,'waiting');
  assert.match(a.text,/CAP-87/);
  assert.match(a.text,/64 bytes/);
  assert.equal(get(plan(s,{contractAccount:true}),'contract-account-option').status,'done');
});
test('elliptic-only is high when the elliptic family can change keys, plus key sizes',()=>{
  const r=plan(s,{special:sp});
  const f=r.findings.find(x=>x.code==='elliptic-only');
  assert.equal(f.severity,'high');
  assert.match(f.text,/2 hash or pre-authorized signers are not modelled/);
  assert.match(r.findings.find(x=>x.code==='key-sizes').text,/1,952 \/ 3,309/);
  assert.equal(r.findings.find(x=>x.code==='key-sizes').severity,'info');
  assert.equal(r.format,'afterlight-pq');
});
test('no claim of safety or score appears anywhere in the report',()=>{
  const r=plan(s,{special:sp,milestones:recorded(),devices:[0,1,2,3]});
  assert.ok(!('score' in r));
  assert.doesNotMatch(JSON.stringify(r),/quantum[- ]safe|quantum[- ]proof|secure against/i);
});
test('a snapshot where changes are unreachable has no elliptic-only finding',()=>{
  const p={...s,limits:{low_threshold:1,med_threshold:2,high_threshold:9}};
  assert.ok(!plan(p).findings.some(f=>f.code==='elliptic-only'));
});

test('a special signer type must be a real type, never an inherited property name',()=>{
  for(const type of ['constructor','toString','__proto__'])
    assert.throws(()=>families(s,[{type,key:'x'}]),/Invalid signers or baselines/);
});
test('every baseline key and special item is checked, and none can throw a raw TypeError',()=>{
  const at='2026-01-01T00:00:00.000Z';
  const bad=[{keys:[null]},{keys:[{key:5}]},{keys:[{key:{}}]},{keys:[{key:''}]},{keys:['x']},{keys:[],special:[null]},{keys:[],special:[{key:5}]},{keys:[],special:'x'}];
  for(const b of bad)assert.throws(()=>families(s,[],[{observed:at,...b}]),/Invalid signers or baselines/,JSON.stringify(b));
  assert.ok(families(s,[],[{observed:at,keys:[{key:ids[0]}]}]).length);
});
test('a special signer may not repeat an active key or another special key',()=>{
  assert.throws(()=>families(s,[{type:'sha256_hash',key:ids[0]}]),/Invalid signers or baselines/);
  const one={type:'sha256_hash',key:'c'.repeat(64)};
  assert.throws(()=>families(s,[one,{...one,type:'preauth_tx'}]),/Invalid signers or baselines/);
});
test('plan refuses a missing snapshot, a non-object input, a non-boolean contractAccount and non-object milestones',()=>{
  assert.throws(()=>plan(null),/Invalid snapshot/);
  assert.throws(()=>plan('x'),/Invalid snapshot/);
  assert.ok(plan(s,null).steps.length,'null input means none');
  for(const v of ['no','yes',1,0,null,{}])assert.throws(()=>plan(s,{contractAccount:v}),/true or false/,String(v));
  assert.throws(()=>plan(s,{milestones:[null]}),/Invalid milestones/);
  assert.throws(()=>plan(s,{milestones:['x']}),/Invalid milestones/);
  assert.equal(get(plan(s,{contractAccount:false}),'contract-account-option').status,'waiting');
});
