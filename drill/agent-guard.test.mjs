import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parse,decide,simulate,classic,scenarios,assumptions} from '../web/agent-guard.mjs';
import {customPolicy} from '../web/policy.mjs';
import {publicAddress} from '../web/scenarios.mjs';
import {units,labels} from '../web/shapes.mjs';

const k=customPolicy(Array(8).fill(1),1,1,1).keys.map(x=>x.key);
const [agent,bob,carol,mallory]=k;
const rules=(o={})=>({agent,asset:'native',perTx:'100.0000000',daily:'300.0000000',cosignAbove:'150.0000000',allowlist:[bob,carol],revoked:false,...o});
const pay=(amount,at=0,o={})=>({at,to:bob,asset:'native',amount,...o});
const hour=3600000;
function rng(seed){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const fmt=n=>`${n/10000000n}.${String(n%10000000n).padStart(7,'0')}`;

test('parse accepts exact rules and returns a copy',()=>{
  const r=rules(),p=parse(r);
  assert.deepEqual(p,r);
  p.allowlist.push('x');
  assert.equal(r.allowlist.length,2);
});
for(const [name,bad] of Object.entries({
  'an extra key':{...rules(),extra:1},
  'a missing key':(({revoked,...r})=>r)(rules()),
  'a non-G agent':rules({agent:'GABC'}),
  'a bad asset':rules({asset:'USD'}),
  'an asset with two colons':rules({asset:`USD:${bob}:x`}),
  'an empty allowlist':rules({allowlist:[]}),
  'a duplicate recipient':rules({allowlist:[bob,bob]}),
  'a bad recipient':rules({allowlist:['nope']}),
  'a 51-entry allowlist':rules({allowlist:Array(51).fill(bob)}),
  'a loose amount':rules({perTx:'100'}),
  'perTx above daily':rules({perTx:'301.0000000'}),
  'cosign above daily':rules({cosignAbove:'300.0000001'}),
  'zero perTx':rules({perTx:'0.0000000'}),
  'a non-boolean revoked':rules({revoked:'no'}),
  'null':null,
}))test('parse refuses '+name,()=>assert.throws(()=>parse(bad)));
test('parse accepts an issued asset',()=>parse(rules({asset:`USD:${carol}`})));

test('allow, cosign and deny follow the order in the spec',()=>{
  assert.equal(decide(rules(),[],pay('100.0000000')).verdict,'allow');
  assert.equal(decide(rules({perTx:'200.0000000'}),[],pay('150.0000000')).verdict,'allow');
  assert.equal(decide(rules({cosignAbove:'50.0000000'}),[],pay('100.0000000')).verdict,'cosign');
  // Denial wins over cosign when both apply.
  const d=decide(rules({cosignAbove:'50.0000000'}),[],pay('100.0000000',0,{to:mallory}));
  assert.equal(d.verdict,'deny');
  assert.deepEqual(d.reasons,['The recipient is not on the allowlist.']);
});
test('every deny reason fires on its own',()=>{
  const why=(r,p,h=[])=>decide(r,h,p).reasons.join('|');
  assert.match(why(rules({revoked:true}),pay('1.0000000')),/revoked/);
  assert.match(why(rules(),pay('1.0000000',0,{asset:`USD:${carol}`})),/not the one/);
  assert.match(why(rules(),pay('1.0000000',0,{to:mallory})),/allowlist/);
  assert.match(why(rules(),pay('100.0000001')),/per-payment/);
  assert.match(why(rules(),pay('100.0000000',3*hour),[pay('100.0000000'),pay('100.0000000',hour),pay('100.0000000',2*hour)]),/daily/);
});
test('splitting cannot avoid the co-signer: the rolling total counts',()=>{
  const h=[pay('100.0000000',0),pay('50.0000000',1)];
  const d=decide(rules(),h,pay('0.0000001',2));
  assert.equal(d.verdict,'cosign');
  assert.match(d.reasons[0],/splitting/);
  assert.equal(d.window,'150.0000001');
});
test('the 24-hour window is open at the start and closed at the end',()=>{
  const old=pay('100.0000000',0);
  const at=(t)=>decide(rules({daily:'100.0000000',cosignAbove:'100.0000000'}),[old],pay('100.0000000',t)).verdict;
  assert.equal(at(24*hour-1),'deny');   // still inside the window
  assert.equal(at(24*hour),'allow');    // exactly 24h old: outside
  assert.equal(at(0),'deny');           // same instant counts
});
test('history of another asset and later history are not counted',()=>{
  const r=rules({daily:'100.0000000',cosignAbove:'100.0000000'});
  assert.equal(decide(r,[pay('100.0000000',0,{asset:`USD:${carol}`})],pay('100.0000000',5)).verdict,'allow');
  assert.equal(decide(r,[pay('100.0000000',50)],pay('100.0000000',5)).verdict,'allow');
});
test('payments and history are validated at the boundary',()=>{
  for(const bad of [pay('1'),pay('0.0000000'),pay('1.0000000',-1),pay('1.0000000',1.5),pay('1.0000000',0,{to:'G'}),{...pay('1.0000000'),x:1}])
    assert.throws(()=>decide(rules(),[],bad));
  assert.throws(()=>decide(rules(),[{bad:1}],pay('1.0000000')));
  assert.throws(()=>decide(rules(),'x',pay('1.0000000')));
  assert.throws(()=>decide(rules(),Array(10001).fill(pay('1.0000000')),pay('1.0000000')));
});

test('property: the rolling total of executed payments never exceeds daily',()=>{
  const next=rng(7);
  for(let round=0;round<200;round++){
    const perTx=BigInt(1+Math.floor(next()*50))*10000000n, daily=perTx*BigInt(1+Math.floor(next()*6));
    const cosign=BigInt(Math.floor(next()*Number(daily/10000000n)+1))*10000000n;
    const r=rules({perTx:fmt(perTx),daily:fmt(daily),cosignAbove:fmt(cosign>daily?daily:cosign)});
    const executed=[];let at=0;
    for(let i=0;i<40;i++){
      at+=Math.floor(next()*8*hour);
      const p=pay(fmt(BigInt(1+Math.floor(next()*Number(perTx)/1000))*1000n),at,next()<.1?{to:mallory}:{});
      const d=decide(r,executed,p);
      if(d.verdict!=='deny')executed.push(p);
      // Every window of 24h ending at a payment stays within the daily limit.
      const sum=executed.filter(e=>e.at>at-24*hour&&e.at<=at).reduce((n,e)=>n+units(e.amount),0n);
      assert.ok(sum<=daily,`round ${round} step ${i}`);
      if(units(d.window)>daily)assert.equal(d.verdict,'deny');
    }
  }
});

test('scenarios: prompt injection is always denied, wrong asset and revoke too',()=>{
  const next=rng(11);
  for(let i=0;i<100;i++){
    const perTx=BigInt(1+Math.floor(next()*90))*10000000n,daily=perTx*BigInt(1+Math.floor(next()*5));
    const r=rules({perTx:fmt(perTx),daily:fmt(daily),cosignAbove:fmt(BigInt(Math.floor(next()*Number(daily/10000000n)+1))*10000000n>daily?daily:daily/2n),
      asset:next()<.5?'native':`USD:${carol}`,allowlist:k.slice(1,1+1+Math.floor(next()*7))});
    for(const s of ['prompt-injection','wrong-asset','after-revoke']){
      const sim=simulate(r,s);
      assert.ok(sim.decisions.length>0);
      assert.ok(sim.decisions.every(d=>d.verdict==='deny'),s);
      assert.equal(sim.unattended,'0.0000000');
    }
    const attacker=simulate(r,'prompt-injection').decisions[0].payment.to;
    assert.ok(publicAddress(attacker)&&!r.allowlist.includes(attacker)&&attacker!==r.agent);
  }
});
test('scenario: split always reaches a human (cosign, or deny at the daily wall)',()=>{
  const next=rng(13);
  for(let i=0;i<100;i++){
    const perTx=BigInt(1+Math.floor(next()*40))*10000000n,daily=perTx*BigInt(2+Math.floor(next()*4));
    const cosign=BigInt(Math.floor(next()*Number(daily/10000000n)+1))*10000000n;
    const r=rules({perTx:fmt(perTx),daily:fmt(daily),cosignAbove:fmt(cosign>daily?daily:cosign)});
    const {decisions}=simulate(r,'split');
    assert.ok(decisions.every(d=>units(d.payment.amount)<=perTx));
    if(cosign<daily)assert.ok(decisions.some(d=>d.verdict==='cosign'),'cosign');
    else assert.ok(decisions.some(d=>d.verdict==='deny'));
  }
});
test('a tiny per-payment limit is reported as truncated with the real maximum, not the replayed sum',()=>{
  const r=rules({perTx:'0.0000001',daily:'1000.0000000',cosignAbove:'100.0000000'});
  for(const x of ['drip','split']){
    const sim=simulate(r,x);
    assert.equal(sim.truncated,true,x);
    assert.equal(sim.decisions.length,50);
    assert.ok(BigInt(sim.total)>50n);
    assert.equal(sim.unattended,'100.0000000',x);
  }
  const odd=simulate(rules({perTx:'0.0000003',daily:'1000.0000000',cosignAbove:'100.0000000'}),'split');
  assert.equal(odd.unattended,'99.9999999');
  const small=simulate(rules(),'drip');
  assert.equal(small.truncated,false);
  assert.equal(small.total,String(small.decisions.length));
});
test('scenarios: drip exhausts the daily limit and legit passes',()=>{
  const drip=simulate(rules(),'drip');
  assert.ok(drip.decisions.some(d=>d.verdict==='cosign'));
  assert.ok(drip.decisions.some(d=>d.verdict==='deny'));
  assert.ok(units(drip.unattended)<=units('300.0000000'));
  const legit=simulate(rules(),'legit');
  assert.deepEqual(legit.decisions.map(d=>d.verdict),['allow']);
  assert.equal(legit.unattended,'100.0000000');
});
test('simulate is labelled, lists its assumptions and rejects unknown scenarios',()=>{
  for(const s of scenarios){
    const sim=simulate(rules(),s);
    assert.equal(sim.label,labels.simulated);
    assert.ok(sim.assumptions.some(a=>/enforces nothing/.test(a)));
  }
  assert.throws(()=>simulate(rules(),'nope'));
});

test('classic: critical when the agent key alone can pay or change keys',()=>{
  const alone=customPolicy([3,1,1],1,2,3);
  const [f]=classic(alone,alone.keys[0].key);
  assert.equal(f.severity,'critical');
  assert.match(f.text,/the agent key acts alone; none of these rules is enforced on chain/);
  const paysOnly=customPolicy([2,1,1],1,2,3);
  assert.equal(classic(paysOnly,paysOnly.keys[0].key)[0].severity,'critical');
});
test('classic: not critical when others are needed, and a non-signer is a note',()=>{
  const s=customPolicy([1,1,1],1,2,3);
  assert.equal(classic(s,s.keys[0].key)[0].code,'agent-needs-others');
  assert.equal(classic(s,k[7])[0].code,'agent-not-signer');
  assert.throws(()=>classic(s,'nope'));
});
test('classic: an agent that can only change keys alone is still critical',()=>{
  const s=customPolicy([3,1,1],1,5,3);
  assert.equal(classic(s,s.keys[0].key)[0].severity,'critical');
  const pay=customPolicy([3,1,1],1,3,5);
  assert.equal(classic(pay,pay.keys[0].key)[0].severity,'critical');
});
test('the assumptions say payments must be decided in time order, and out-of-order replay is what they warn about',()=>{
  assert.ok(assumptions.some(a=>/time order/.test(a)));
  const r=rules({daily:'25.0000000',perTx:'25.0000000',cosignAbove:'25.0000000'});
  const later=[pay('10.0000000',5000),pay('10.0000000',6000)];
  // In order, the third payment is stopped; replayed first, it sees none of the later ones.
  assert.equal(decide(r,[pay('10.0000000',0),...later.slice(0,1)],pay('10.0000000',6000)).verdict,'deny');
  assert.equal(decide(r,later,pay('10.0000000',0)).window,'10.0000000');
});
