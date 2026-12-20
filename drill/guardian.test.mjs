import {test} from 'node:test';
import assert from 'node:assert/strict';
import {templates,entries,inherit,referenceTime} from '../web/guardian.mjs';
import * as soroban from '../web/soroban.mjs';
import * as recovery from '../web/recovery30.mjs';
import {compile} from '../web/compiler.mjs';
import {customPolicy} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {labels,severities} from '../web/shapes.mjs';

function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
const by=id=>templates().find(t=>t.id===id);
const classic=(weights,low,med,high,pre=[{type:'preauth_tx',key:'H1',weight:high}],other=pre.length)=>
  ({...customPolicy(weights,low,med,high),other,special:pre});

test('four templates in a fixed order, fresh each call, each labelled with assumptions',()=>{
  const t=templates();
  assert.deepEqual(t.map(x=>x.id),['social-recovery','inheritance-delay','sep30-recovery','classic-preauth-inheritance']);
  assert.deepEqual(t.map(x=>x.model),['smart','smart','sep30','classic-preauth']);
  assert.deepEqual(entries.map(e=>e.id),t.map(x=>x.id));
  assert.ok(entries.every(e=>e.kind==='guardian'&&e.label));
  for(const x of t){
    assert.equal(x.label,labels.simulated);
    assert.ok(x.assumptions.length>=4&&x.steps.length>=4&&x.holders.length>=4,x.id);
    assert.ok(x.findings.every(f=>severities.includes(f.severity)&&f.code&&f.text),x.id);
  }
  t[0].findings.length=0;t[0].holders.pop();
  assert.ok(templates()[0].findings.length>0&&templates()[0].holders.length===4);
  assert.deepEqual(templates(),templates());
});
test('social recovery: recoverable, the recovery is cancellable, no single device changes rules',()=>{
  const t=by('social-recovery'),op=n=>t.reading.ops.find(o=>o.op===n);
  assert.deepEqual(t.reading,soroban.simulate(soroban.parse({format:'afterlight-smart-policy',version:1,
    signers:[{id:'owner',scheme:'webauthn-p256',weight:2,device:0},...['g1','g2','g3'].map((id,i)=>({id,scheme:'ed25519',weight:1,device:i+1}))],
    rules:[{id:'pay',context:'payment',signers:['owner'],threshold:1,limit:{asset:'native',amount:'500.0000000',periodHours:24}},
      {id:'admin',context:'admin',signers:['owner','g1','g2','g3'],threshold:3},
      {id:'recover',context:'recovery',signers:['g1','g2','g3'],threshold:2,delayHours:72}]})));
  assert.equal(t.reading.recoverable,true);
  assert.equal(op('recovery').cancellable,true);
  assert.deepEqual(op('admin').singlePoints.attack,[]);
  assert.equal(op('payment').bounded,true);
  assert.equal(t.steps.find(s=>s.id==='simulate').verdict,'allow');
  assert.ok(t.findings.some(f=>f.code==='admin-needs-two')&&t.findings.some(f=>f.code==='recovery-cancellable'));
});
test('inheritance delay: the heir is a single attack point on recovery and the delay is cancellable',()=>{
  const t=by('inheritance-delay'),r=t.reading.ops.find(o=>o.op==='recovery');
  assert.deepEqual(r.singlePoints.attack,[4]);
  assert.equal(r.cancellable,true);
  assert.deepEqual(t.reading.ops.find(o=>o.op==='admin').singlePoints.attack,[]);
  assert.ok(t.reading.recoverable);
  const codes=t.findings.map(f=>f.code);
  for(const c of ['heir-alone','delay-starts-on-action','no-heartbeat'])assert.ok(codes.includes(c),c);
  assert.match(t.findings.find(f=>f.code==='delay-starts-on-action').text,/no on-chain heartbeat/);
  assert.match(t.findings.find(f=>f.code==='heir-alone').text,/2160 hours \(90 days\) and is cancellable/);
});
test('sep30: every scenario is shown as recovery30.simulate returns it, collusion included',()=>{
  const t=by('sep30-recovery');
  const again=recovery.simulate(t.snapshot,[1,2,3].map(i=>({key:t.snapshot.keys[i].key,name:`Recovery server ${'ABC'[i-1]}`,
    identities:[{method:'email',verified:new Date(referenceTime-(30+(i-1)*10)*864e5).toISOString()}]})),referenceTime);
  assert.deepEqual(t.reading,again);
  assert.deepEqual(t.reading.scenarios.map(s=>s.id),['device-lost','server-down','identity-stale','server-malicious','servers-collude','device-stolen']);
  assert.equal(t.reading.scenarios.find(s=>s.id==='servers-collude').attacker.changes,true);
  assert.ok(t.findings.some(f=>f.code==='servers-collude'));
  assert.ok(t.snapshot.network==='sample');
  assert.ok(t.reading.assumptions.length);
});
test('classic inheritance: after equals compile() of the hand-built layout and before reports the pre-auth signer',()=>{
  const t=by('classic-preauth-inheritance'),r=t.reading,s=t.snapshot;
  assert.deepEqual(r.before,compile(s));
  assert.equal(r.before.unmodelled.count,1);
  const manual=compile({...s,other:0,special:[],keys:[...s.keys,{key:customPolicy(Array(8).fill(1),1,1,1).keys[3].key,type:'ed25519_public_key',weight:2}]});
  assert.deepEqual(r.after,manual);
  assert.equal(r.after.unmodelled.count,0,'H consumes its pre-authorised signer');
  assert.equal(r.preauthWeight,2);
  assert.equal(r.format,'afterlight-inheritance');
  assert.equal(r.label,labels.simulated);
  for(const code of ['anyone-can-submit','failed-burns-signer','thief-removes-signer','heir-acts-alone','checking-in-rearms'])
    assert.ok(r.findings.some(f=>f.code===code),code);
  assert.ok(r.findings.every(f=>f.code!=='preauth-too-light'));
  assert.match(r.findings.find(f=>f.code==='anyone-can-submit').text,/gate 2/);
  assert.match(r.findings.find(f=>f.code==='failed-burns-signer').text,/CAP-28/);
});
test('the time-bound assumption is always returned, and no output states it as confirmed',()=>{
  const rand=rng(4242);
  for(let i=0;i<60;i++){
    const n=1+Math.floor(rand()*5),w=Array.from({length:n},()=>1+Math.floor(rand()*3)),sum=w.reduce((a,b)=>a+b),
      high=1+Math.floor(rand()*sum),med=1+Math.floor(rand()*high),low=1+Math.floor(rand()*med);
    const r=inherit(classic(w,low,med,high,[{type:'preauth_tx',key:'H',weight:1+Math.floor(rand()*4)}]),1+Math.floor(rand()*3));
    const a=r.assumptions.find(x=>/lower time bound/.test(x));
    assert.ok(a&&/No gate in this repository tested that; confirm/.test(a));
  }
  assert.ok(by('classic-preauth-inheritance').assumptions.some(x=>/lower time bound/.test(x)));
});
test('inherit on 300 random layouts matches direct compile() and the pre-auth weight rule',()=>{
  const rand=rng(20261222),pool=customPolicy(Array(8).fill(1),1,1,1).keys.map(k=>k.key);
  for(let i=0;i<300;i++){
    const n=1+Math.floor(rand()*6),w=Array.from({length:n},()=>1+Math.floor(rand()*3)),sum=w.reduce((a,b)=>a+b),
      high=1+Math.floor(rand()*sum),med=1+Math.floor(rand()*high),low=1+Math.floor(rand()*med),
      pw=1+Math.floor(rand()*5),hw=1+Math.floor(rand()*4),extra=Math.floor(rand()*2);
    const s=classic(w,low,med,high,[{type:'preauth_tx',key:'H',weight:pw}],1+extra),r=inherit(s,hw);
    const heirKey=pool.find(k=>!s.keys.some(x=>x.key===k));
    const after={...s,other:s.other-1,special:[],keys:[...s.keys,{key:heirKey,type:'ed25519_public_key',weight:hw}]};
    assert.deepEqual(r.before,compile(s),i);
    assert.deepEqual(r.after,compile(after),i);
    assert.equal(r.preauthWeight,pw);
    assert.equal(r.findings.some(f=>f.code==='preauth-too-light'),pw<high,`${i} pw ${pw} high ${high}`);
    assert.equal(r.findings.some(f=>f.code==='preauth-weight-ok'),pw>=high);
    const at=assess(after).signers.findIndex(x=>x.key===heirKey);
    const alone=!r.after.tooLarge&&['payments','changes'].some(a=>r.after[a].singlePoints.attack.includes(at));
    assert.equal(r.findings.some(f=>f.code==='heir-acts-alone'),alone,i);
    assert.equal(r.findings.some(f=>f.code==='heir-needs-others'),!alone);
    assert.deepEqual(r.findings.map(f=>severities.indexOf(f.severity)),r.findings.map(f=>severities.indexOf(f.severity)).sort((a,b)=>b-a));
  }
});
test('inherit refuses input it cannot judge',()=>{
  const ok=classic([1,1,1],1,2,2);
  assert.doesNotThrow(()=>inherit(ok,1));
  const bad=[
    [{...ok,special:[],other:0},1],[{...ok,special:undefined},1],[{...ok,other:0},1],
    [{...ok,special:[{type:'sha256_hash',key:'X',weight:1}]},1],
    [{...ok,special:[{type:'preauth_tx',key:'',weight:2}]},1],[{...ok,special:[{type:'preauth_tx',key:'H',weight:0}]},1],
    [{...ok,special:[{type:'preauth_tx',key:'H',weight:256}]},1],[{...ok,special:[{type:'preauth_tx',key:'H',weight:1.5}]},1],
    [{...ok,special:[{type:'preauth_tx',key:'H'.repeat(81),weight:1}]},1],[{...ok,special:[{type:'other',key:'H',weight:1}]},1],
    [{...ok,special:[null]},1],[{...ok,special:Array(21).fill({type:'preauth_tx',key:'H',weight:1}),other:21},1],
    [ok,0],[ok,256],[ok,1.5],[ok,'2'],[ok,NaN],[ok,undefined],
    [classic(Array(8).fill(1),1,2,3),1],[{...ok,limits:{low_threshold:300,med_threshold:1,high_threshold:1}},1],
  ];
  for(const [s,w] of bad)assert.throws(()=>inherit(s,w),Error,JSON.stringify([s.special,s.other,w]));
});
test('a pre-auth signer below the high threshold is reported as a high finding',()=>{
  const r=inherit(classic([1,1,1],1,2,3,[{type:'preauth_tx',key:'H',weight:2}]),1);
  const f=r.findings.find(x=>x.code==='preauth-too-light');
  assert.equal(f.severity,'high');
  assert.equal(r.findings[0].severity,'high');
  assert.match(f.text,/would fail and the signer would be burned/);
});
test('with several pre-auth signers the lightest decides, and a hash signer is not one',()=>{
  const two=(a,b)=>inherit(classic([1,1,1],1,2,2,[{type:'preauth_tx',key:'H1',weight:a},{type:'preauth_tx',key:'H2',weight:b}]),1);
  assert.equal(two(1,3).preauthWeight,1);
  assert.ok(two(1,3).findings.some(f=>f.code==='preauth-too-light'));
  assert.ok(two(2,5).findings.some(f=>f.code==='preauth-weight-ok'));
  const mixed=inherit(classic([1,1,1],1,2,2,[{type:'sha256_hash',key:'X',weight:1},{type:'preauth_tx',key:'H1',weight:2}]),1);
  assert.equal(mixed.preauthWeight,2);
});
test('no template text carries a price, a dollar sign or a certainty claim',()=>{
  assert.doesNotMatch(JSON.stringify(templates()),/\$|USD|EUR|price|worth|insured|certified|guarantee/i);
});
test('only the lightest pre-authorised signer is consumed, and other kinds stay counted',()=>{
  const pre=[{type:'preauth_tx',key:'H1',weight:3},{type:'preauth_tx',key:'H2',weight:2},{type:'sha256_hash',key:'X',weight:1}];
  const r=inherit(classic([1,1,1],1,2,2,pre,3),1);
  assert.equal(r.before.unmodelled.count,3);
  assert.equal(r.after.unmodelled.count,2);
});
test('the trigger account must stay unused, and the time-bound assumption cites the documentation without claiming a test',()=>{
  const t=by('classic-preauth-inheritance');
  assert.ok(t.findings.some(f=>f.code==='trigger-sequence-fixed'&&/any other transaction/.test(f.text)));
  assert.match(t.steps.find(x=>x.id==='trigger').text,/never send any other transaction/);
  assert.match(t.assumptions.find(x=>/lower time bound/.test(x)),/rejected, not applied[\s\S]*No gate in this repository tested that/);
});
