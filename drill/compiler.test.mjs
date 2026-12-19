import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess} from '../web/scenarios.mjs';
import {customPolicy,evaluate,sample} from '../web/policy.mjs';
import {compile,fixes} from '../web/compiler.mjs';

const names=['payments','changes'];
const bits=(ids,m)=>ids.filter((_,b)=>m>>b&1);

// Brute force over every device subset with evaluate(): no pruning, no shared code with compile().
function reference(snapshot,devices){
  const ids=[...new Set(devices)].sort((a,b)=>a-b), size=1<<ids.length;
  const bad={payments:{lock:[],hit:[]},changes:{lock:[],hit:[]}};
  for(let m=0;m<size;m++){
    const set=bits(ids,m), states=inside=>devices.map(d=>set.includes(d)?inside:'available');
    const lost=evaluate(snapshot,states('lost'),undefined,devices).team;
    const stolen=evaluate(snapshot,states('exposed'),undefined,devices).exposed;
    for(const a of names){
      if(!lost[a].canAuthorize)bad[a].lock.push(m);
      if(stolen[a].canAuthorize)bad[a].hit.push(m);
    }
  }
  const minimal=masks=>masks.filter(m=>!masks.some(o=>o!==m&&(o&m)===o)).map(m=>bits(ids,m))
    .sort((a,b)=>a.length-b.length||a.reduce((d,v,i)=>d||v-b[i],0));
  const out={};
  for(const a of names){
    const lockouts=minimal(bad[a].lock), attacks=minimal(bad[a].hit);
    const single=sets=>sets.filter(s=>s.length===1).map(s=>s[0]);
    out[a]={minimalLockouts:lockouts,minimalAttacks:attacks,
      singlePoints:{lockout:single(lockouts),attack:single(attacks)},
      survives:lockouts[0].length?lockouts[0].length-1:null,attackers:attacks[0]?.length??null};
  }
  return out;
}

function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
function layout(rand,maxKeys,zeros){
  const pick=n=>Math.floor(rand()*n);
  const weights=Array.from({length:1+pick(maxKeys)},()=>[1,1,1,2,2,3,5,127,128,255][pick(10)]);
  const top=Math.min(255,weights.reduce((n,w)=>n+w,0)+2);
  const snapshot=customPolicy(weights,pick(top+1),pick(top+1),pick(top+1));
  if(zeros&&weights.length>1&&rand()<.25)snapshot.keys[pick(weights.length)].weight=0;
  const keys=assess(snapshot).signers.length, groups=1+pick(Math.max(keys,1));
  return {snapshot,devices:Array.from({length:keys},()=>pick(groups))};
}

const b32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function address(i){
  const bytes=[48,...Array(32).fill(i+1)];
  let crc=0;
  for(const b of bytes){
    crc^=b<<8;
    for(let k=0;k<8;k++)crc=((crc<<1)^(crc&0x8000?0x1021:0))&0xffff;
  }
  bytes.push(crc&255,crc>>8);
  let bits=0,buffer=0,out='';
  for(const b of bytes){
    buffer=(buffer<<8)|b;
    bits+=8;
    while(bits>=5){bits-=5;out+=b32[(buffer>>bits)&31];}
    buffer&=(1<<bits)-1;
  }
  return out;
}
function many(count,low,medium,high,weight=1){
  const keys=Array.from({length:count},(_,i)=>({key:address(i),type:'ed25519_public_key',weight}));
  return {address:keys[0].key,network:'sample',other:0,limits:{low_threshold:low,med_threshold:medium,high_threshold:high},keys};
}
const own=n=>Array.from({length:n},(_,i)=>i);
const keysOf=s=>assess(s).signers.map(k=>k.key);

test('2-of-3 with three devices: payments tolerate one loss, changes tolerate none',()=>{
  const r=compile(sample());
  assert.deepEqual(r.devices,[0,1,2]);
  assert.deepEqual(r.payments,{
    minimalLockouts:[[0,1],[0,2],[1,2]],minimalAttacks:[[0,1],[0,2],[1,2]],
    singlePoints:{lockout:[],attack:[]},survives:1,attackers:2});
  assert.deepEqual(r.changes,{
    minimalLockouts:[[0],[1],[2]],minimalAttacks:[[0,1,2]],
    singlePoints:{lockout:[0,1,2],attack:[]},survives:0,attackers:3});
  assert.equal(r.survives,0);
  assert.equal(r.impossible,false);
});
test('two keys on one laptop make the laptop a single point both ways',()=>{
  const r=compile(customPolicy([1,1,1],1,2,2),[0,0,1]);
  for(const a of names){
    assert.deepEqual(r[a].minimalLockouts,[[0]]);
    assert.deepEqual(r[a].minimalAttacks,[[0]]);
    assert.deepEqual(r[a].singlePoints,{lockout:[0],attack:[0]});
    assert.equal(r[a].survives,0);
    assert.equal(r[a].attackers,1);
  }
});
test('unequal weights and impossibility',()=>{
  const snapshot=customPolicy([3,1,1],1,3,4), r=compile(snapshot);
  assert.deepEqual(r.payments.minimalLockouts,[[0]]);
  assert.deepEqual(r.payments.minimalAttacks,[[0]]);
  assert.deepEqual(r.changes.minimalLockouts,[[0],[1,2]]);
  assert.deepEqual(r.changes.minimalAttacks,[[0,1],[0,2]]);
  assert.equal(r.changes.attackers,2);
  assert.equal(r.impossible,true);
  assert.equal(compile(customPolicy([1,1],1,1,1)).impossible,true);
  assert.equal(compile(customPolicy([1,1,1],1,2,2)).impossible,false);
});
test('21 keys on one device are capped at 20 signatures',()=>{
  const all=Array(21).fill(0), usable=many(21,1,20,20);
  const r=compile(usable,all);
  assert.deepEqual(r.devices,[0]);
  for(const a of names){
    assert.deepEqual(r[a].minimalLockouts,[[0]]);
    assert.deepEqual(r[a].minimalAttacks,[[0]]);
    assert.equal(r[a].attackers,1);
  }
  assert.equal(r.impossible,true);
  const unreachable=compile(many(21,1,20,21),all);
  assert.deepEqual(unreachable.changes.minimalLockouts,[[]]);
  assert.equal(unreachable.changes.survives,null);
  assert.equal(unreachable.changes.attackers,null);
  assert.deepEqual(unreachable.changes.minimalAttacks,[]);
  assert.equal(unreachable.survives,null);
  assert.equal(unreachable.payments.attackers,1);
});
test('threshold 0 behaves as 1',()=>{
  const zero=compile(customPolicy([1,1,1],0,0,0)), one=compile(customPolicy([1,1,1],1,1,1));
  assert.deepEqual(zero,one);
  assert.deepEqual(zero.payments.minimalLockouts,[[0,1,2]]);
  assert.equal(zero.payments.attackers,1);
});
test('zero-weight keys are not signers',()=>{
  const snapshot=customPolicy([2,1,1],1,2,3);
  snapshot.keys[1].weight=0;
  assert.deepEqual(compile(snapshot,[0,1]),compile(customPolicy([2,1],1,2,3),[0,1]));
  assert.throws(()=>compile(snapshot,[0,1,2]),/device/);
  const none=customPolicy([1],1,1,1);
  none.keys[0].weight=0;
  const r=compile(none,[]);
  assert.deepEqual(r.payments.minimalLockouts,[[]]);
  assert.equal(r.survives,null);
  assert.equal(r.impossible,true);
});
test('other signer types are counted, never called safe',()=>{
  const snapshot={...sample(),other:2}, r=compile(snapshot);
  assert.equal(r.unmodelled.count,2);
  assert.match(r.unmodelled.note,/2 signers.*not modelled.*never mean the account is safe/);
  assert.equal(compile(sample()).unmodelled.count,0);
  assert.match(compile(sample()).unmodelled.note,/No signers of other kinds/);
});
test('more than 12 devices returns only tooLarge',()=>{
  assert.deepEqual(compile(many(13,1,2,3)),{tooLarge:true});
  const r=compile(many(12,1,11,12));
  assert.equal(r.devices.length,12);
  assert.equal(r.payments.minimalLockouts.length,66);
  assert.equal(r.payments.survives,1);
  assert.equal(r.payments.attackers,11);
  assert.equal(compile(many(21,1,2,3),Array(21).fill(0)).devices.length,1);
});
test('compile matches brute force on 400 random layouts',()=>{
  const rand=rng(20261219);
  for(let i=0;i<400;i++){
    const {snapshot,devices}=layout(rand,8,true), r=compile(snapshot,devices), ref=reference(snapshot,devices);
    for(const a of names)assert.deepEqual(r[a],ref[a],`layout ${i} ${a}: ${JSON.stringify({devices,l:snapshot.limits,w:assess(snapshot).signers.map(s=>s.weight)})}`);
    assert.equal(r.survives,[ref.payments.survives,ref.changes.survives].includes(null)?null:Math.min(ref.payments.survives,ref.changes.survives));
  }
});

test('fixes: moving a key off the shared laptop is the smallest repair',()=>{
  const snapshot=customPolicy([1,1,1],1,2,2), found=fixes(snapshot,[0,0,1],keysOf(snapshot));
  assert.ok(found.length>0);
  const [first]=found;
  assert.equal(first.changes.length,1);
  assert.equal(first.changes[0].type,'move');
  assert.equal(new Set(first.devices).size,3);
  assert.deepEqual(first.resolves.map(r=>`${r.kind}:${r.action}:${r.device}`).sort(),
    ['attack:changes:0','attack:payments:0','lockout:changes:0','lockout:payments:0']);
  const after=compile(first.snapshot,first.devices);
  for(const a of names)assert.deepEqual(after[a].singlePoints,{lockout:[],attack:[]});
  assert.deepEqual(snapshot,customPolicy([1,1,1],1,2,2),'input is not mutated');
});
test('fixes: adding a signer on a new device removes the changes lockout',()=>{
  const snapshot=sample(), [first]=fixes(snapshot,undefined,keysOf(snapshot));
  assert.deepEqual(first.changes.map(c=>c.type),['add']);
  const add=first.changes[0];
  assert.equal(add.placeholder,true);
  assert.ok(!snapshot.keys.some(k=>k.key===add.key));
  assert.equal(first.snapshot.keys.length,4);
  assert.deepEqual(compile(first.snapshot,first.devices).changes.singlePoints.lockout,[]);
});
test('fixes: nothing is offered when the available keys cannot sign, or nothing is weak',()=>{
  const laptop=customPolicy([1,1,1],1,2,2), keys=keysOf(laptop);
  assert.deepEqual(fixes(laptop,[0,0,1],[keys[2]]),[]);
  assert.deepEqual(fixes(laptop,[0,0,1],[]),[]);
  const sound=customPolicy([1,1,1,1],1,2,2);
  assert.deepEqual(compile(sound).payments.singlePoints,{lockout:[],attack:[]});
  assert.deepEqual(fixes(sound,undefined,keysOf(sound)),[]);
  const big=many(9,1,9,9);
  assert.deepEqual(fixes(big,undefined,keysOf(big)),[]);
});
test('fixes never exceed the 20 extra signers',()=>{
  const full=many(21,1,2,2), devices=[...Array(20).fill(0),1];
  const found=fixes(full,devices,keysOf(full));
  assert.ok(found.length>0);
  for(const f of found){
    assert.ok(f.changes.every(c=>c.type!=='add'));
    assert.equal(f.snapshot.keys.length,21);
  }
});
test('fixes reject unknown available keys and bad layouts',()=>{
  const snapshot=sample();
  assert.throws(()=>fixes(snapshot,undefined,[address(30)]),/Unknown available signer/);
  assert.throws(()=>fixes(snapshot,undefined,'x'),/Unknown available signer/);
  assert.throws(()=>fixes(snapshot,[0,1],keysOf(snapshot)),/device/);
});

function legal(s){
  const extra=s.keys.filter(k=>k.key!==s.address).length+s.other;
  return s.keys.every(k=>Number.isInteger(k.weight)&&k.weight>=1&&k.weight<=255)&&
    Object.values(s.limits).every(t=>Number.isInteger(t)&&t>=0&&t<=255)&&extra<=20;
}
test('every returned fix is legal, signable, introduces no new lockout and no weaker attack',()=>{
  const rand=rng(777), seen={fixes:0,layouts:0,pairs:0};
  for(let i=0;i<120;i++){
    const {snapshot,devices}=layout(rand,5,false);
    const keys=keysOf(snapshot), available=rand()<.7?keys:keys.filter(()=>rand()<.7);
    const before=reference(snapshot,devices), found=fixes(snapshot,devices,available);
    if(found.length)seen.layouts++;
    let previous=0;
    for(const f of found){
      seen.fixes++;
      if(f.changes.length>1)seen.pairs++;
      assert.ok(f.changes.length>=previous,'ranked by number of changes');
      previous=f.changes.length;
      assert.ok(legal(f.snapshot),'legal Stellar configuration');
      assert.equal(f.devices.length,assess(f.snapshot).signers.length);
      const lost=keysOf(f.snapshot).filter(k=>!available.includes(k));
      assert.ok(assess(f.snapshot,lost).changes.canAuthorize,'signable by the available keys');
      const after=reference(f.snapshot,f.devices);
      const compiled=compile(f.snapshot,f.devices);
      for(const a of names)assert.deepEqual(compiled[a],after[a]);
      const limits=f.snapshot.limits;
      if(snapshot.limits.med_threshold<=snapshot.limits.high_threshold)
        assert.ok(limits.med_threshold<=limits.high_threshold,'payment threshold stays at or below key changes');
      const lostBefore=keys.filter(k=>!available.includes(k));
      if(assess(snapshot,lostBefore).payments.canAuthorize)
        assert.ok(assess(f.snapshot,lost).payments.canAuthorize,'the available keys can still pay');
      if(assess(snapshot,lostBefore).low.canAuthorize)
        assert.ok(assess(f.snapshot,lost).low.canAuthorize,'the available keys can still send transactions');
      for(const a of names){
        if(before[a].survives!==null)assert.notEqual(after[a].survives,null,`${a} stays reachable`);
        for(const kind of ['lockout','attack'])
          for(const d of after[a].singlePoints[kind])
            assert.ok(before[a].singlePoints[kind].includes(d),`new single ${kind} on ${a}`);
        assert.ok((after[a].attackers??Infinity)>=(before[a].attackers??Infinity),'no weaker attack set');
      }
      assert.ok(f.resolves.length>0);
      for(const r of f.resolves){
        const key=r.kind;
        assert.ok(before[r.action].singlePoints[key].includes(r.device));
        assert.ok(!after[r.action].singlePoints[key].includes(r.device));
      }
      for(const c of f.changes)assert.ok(['threshold','weight','move','add'].includes(c.type));
    }
  }
  assert.ok(seen.fixes>20&&seen.layouts>10&&seen.pairs>0,`property test exercised ${JSON.stringify(seen)}`);
});

test('fixes never make an action unreachable or lift payments above key changes',()=>{
  const pair=customPolicy([1,1],1,2,2);
  for(const f of fixes(pair,undefined,keysOf(pair))){
    assert.notEqual(compile(f.snapshot,f.devices).payments.survives,null);
    assert.ok(f.snapshot.limits.med_threshold<=f.snapshot.limits.high_threshold);
  }
  assert.ok(!fixes(pair,undefined,keysOf(pair)).some(f=>f.changes.some(c=>c.field==='med_threshold'&&c.to===3)));
  const heavy=customPolicy([2,1,1],1,1,2);
  for(const f of fixes(heavy,undefined,keysOf(heavy)))
    assert.ok(f.snapshot.limits.med_threshold<=f.snapshot.limits.high_threshold);
});

test('fixes keep payments within reach of the keys the team holds now',()=>{
  // Found by fuzzing: lowering a weight could leave only lost keys able to pay.
  const s=customPolicy([1,3,3,3],1,3,2), keys=keysOf(s), devices=[0,3,2,1];
  let checked=0;
  for(let m=1;m<16;m++){
    const available=keys.filter((_,i)=>m>>i&1), lost=k=>keys.filter(x=>!available.includes(x));
    if(!assess(s,lost()).payments.canAuthorize)continue;
    for(const f of fixes(s,devices,available)){
      checked++;
      const gone=assess(f.snapshot).signers.map(x=>x.key).filter(k=>!available.includes(k));
      assert.ok(assess(f.snapshot,gone).payments.canAuthorize);
    }
  }
  assert.ok(checked>0);
});
