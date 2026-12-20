import {test} from 'node:test';
import assert from 'node:assert/strict';
import {preset,entries,drill,privacy} from '../web/family-office.mjs';
import {list,evaluate,fit,check,template} from '../web/presets.mjs';
import * as org from '../web/org.mjs';
import * as firewall from '../web/firewall.mjs';
import {compile} from '../web/compiler.mjs';
import {customPolicy,windowFor} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {labels} from '../web/shapes.mjs';

function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
const own=n=>[...Array(n).keys()];

test('the preset is the spec table and the Tier C family office is unchanged',()=>{
  assert.equal(preset.id,'family-office-succession');
  assert.deepEqual(preset.policy,{weights:[2,1,1,1,1,1],low:1,med:3,high:4});
  assert.equal(preset.holders.map(h=>h.role).join(),'Principal,Spouse or partner,Trusted advisor,Family lawyer,Successor,Family trustee');
  assert.equal(preset.evidence.account,false);
  assert.equal(check(preset),preset);
  assert.deepEqual(list().map(p=>p.id),['anchor-issuer','grant-program','protocol-treasury','family-office']);
  assert.deepEqual(list().find(p=>p.id==='family-office').policy.weights,[2,1,1,1]);
  assert.deepEqual(entries,[{id:preset.id,label:preset.label,kind:'vertical'}]);
});
test('it compiles with no single point, by loss and by theft',()=>{
  const e=evaluate(preset);
  for(const r of [e.loss,e.theft])for(const a of ['payments','changes']){
    assert.deepEqual(r[a].singlePoints,{lockout:[],attack:[]},a);
    assert.ok(r[a].survives>=1&&r[a].attackers>=2,a);
  }
  assert.ok(windowFor(e.snapshot,e.domains.loss).possible);
  assert.equal(e.snapshot.network,'test');
});
test('fit on its own template finds no gap and keeps the evidence note',()=>{
  const {snapshot}=evaluate(preset),f=fit(preset,{...snapshot,flags:{}},own(6));
  assert.deepEqual(f.filter(x=>x.code.startsWith('gap-')),[]);
  assert.ok(f.some(x=>x.code==='evidence-private'));
});
test('the template drill: each verdict is a direct firewall.check() or org.summary()',()=>{
  const d=drill(),{snapshot,org:o}=template(preset);
  assert.equal(d.format,'afterlight-succession');
  assert.equal(d.label,labels.simulated);
  assert.deepEqual(d.steps.map(s=>s.id),['departed','raise-successor','remove-principal','verify','record']);
  assert.deepEqual(d.steps.map(s=>s.phase),['assess','succession','succession','verify','record']);
  const principal=snapshot.keys[0].key,successor=snapshot.keys[4].key,held=snapshot.keys.map(k=>k.key).filter(k=>k!==principal);
  const dev=org.domains(o,snapshot).theft;
  const raised={...snapshot,keys:snapshot.keys.map(k=>k.key===successor?{...k,weight:2}:k)};
  const removed={...raised,keys:raised.keys.filter(k=>k.key!==principal)};
  assert.equal(d.steps[1].verdict,firewall.check(snapshot,raised,dev,held).verdict);
  assert.equal(d.steps[2].verdict,firewall.check(raised,removed,dev,held).verdict);
  const dep=org.summary({...o,people:o.people.map(p=>p.id==='p0'?{...p,status:'departed'}:p)},snapshot).scenarios[0];
  assert.equal(dep.kind,'departed');
  assert.match(d.steps[0].text,dep.team.payments&&dep.team.changes?/can make payments and can change keys/:/cannot/);
  assert.equal(d.steps[0].verdict,'allow');
  assert.equal(d.steps[1].verdict,'warn');
  assert.match(d.steps[1].text,/down from 3/);
  assert.equal(d.steps[2].verdict,'allow');
  assert.equal(d.steps[3].verdict,'allow','the default handover ends with no single point');
  assert.match(d.steps[3].text,/payments have 0 attack and 0 lockout single points and key changes have 0 attack and 0 lockout single points/);
  assert.equal(d.steps[4].verdict,undefined);
  assert.equal(d.privacy,privacy);
  assert.match(d.privacy,/without the account address/);
  assert.ok(d.assumptions.length>=4);
  assert.deepEqual(d.findings.map(f=>f.subject),['raise-successor']);
  assert.doesNotMatch(JSON.stringify(d),/\$|USD|EUR|price|worth|insured|certified/i);
});
test('the drill is a copy: it never edits the input',()=>{
  const input={...template(preset),principal:'p0',successor:'p4'},before=structuredClone(input);
  drill(input);
  assert.deepEqual(input,before);
});
test('the drill refuses what it cannot judge',()=>{
  const base=()=>({...template(preset),principal:'p0',successor:'p4'});
  assert.doesNotThrow(()=>drill(base()));
  assert.throws(()=>drill({...base(),successor:'p0'}),/different people/);
  assert.throws(()=>drill({...base(),successor:'zz'}),/Unknown person/);
  assert.throws(()=>drill({...base(),principal:undefined}),/Unknown person/);
  const two=base();two.org.holdings[1].person='p0';
  assert.throws(()=>drill(two),/exactly one active key/);
  const none=base();none.org.holdings=none.org.holdings.filter(h=>h.person!=='p4');
  assert.throws(()=>drill(none),/exactly one active key/);
  assert.throws(()=>drill({...base(),org:{}}),/organisation details are invalid/);
  assert.throws(()=>drill({...base(),availableKeys:['GNOPE']}),/Unknown available signer/);
  assert.throws(()=>drill({...base(),devices:[0,1]}),Error);
  assert.throws(()=>drill({...base(),org:{...base().org,network:'public'}}),/different account or network/);
});
test('on 150 random organisations every verdict equals a direct firewall.check() or org.summary()',()=>{
  const rand=rng(20261223),seen=new Set();
  for(let i=0;i<150;i++){
    const n=3+Math.floor(rand()*3),w=Array.from({length:n},()=>1+Math.floor(rand()*3)),sum=w.reduce((a,b)=>a+b);
    const high=1+Math.floor(rand()*sum),med=1+Math.floor(rand()*high),low=1+Math.floor(rand()*med);
    const snapshot={...customPolicy(w,low,med,high),network:'test'};
    const people=Array.from({length:n},(_,k)=>({id:'p'+k,label:'Person '+k,role:'',status:'active'}));
    const o={format:'afterlight-org',version:1,account:snapshot.address,network:'test',people,
      holdings:snapshot.keys.map((k,j)=>({key:k.key,person:'p'+j,device:rand()<.3?'Shared laptop':'Device '+j,location:rand()<.3?'Shared office':'Place '+j}))};
    const pi=Math.floor(rand()*n),si=(pi+1+Math.floor(rand()*(n-1)))%n;
    const dev=org.domains(o,snapshot).theft,principal=snapshot.keys[pi].key,successor=snapshot.keys[si].key;
    const held=rand()<.5?snapshot.keys.map(k=>k.key).filter(k=>k!==principal):snapshot.keys.map(k=>k.key);
    const d=drill({snapshot,org:o,principal:'p'+pi,successor:'p'+si,availableKeys:held});
    const raised={...snapshot,keys:snapshot.keys.map(k=>k.key===successor?{...k,weight:Math.max(k.weight,snapshot.keys[pi].weight)}:k)};
    const removed={...raised,keys:raised.keys.filter(k=>k.key!==principal)};
    assert.equal(d.steps[1].verdict,firewall.check(snapshot,raised,dev,held).verdict,`#${i}`);
    assert.equal(d.steps[2].verdict,firewall.check(raised,removed,dev,held).verdict,`#${i}`);
    const s=org.summary({...o,people:people.map(p=>p.id==='p'+pi?{...p,status:'departed'}:p)},snapshot).scenarios.find(x=>x.kind==='departed');
    const lost=!s.team.payments||!s.team.changes;
    assert.equal(d.steps[0].verdict,!s.team.payments&&!s.team.changes?'block':lost||s.alone.payments||s.alone.changes?'warn':'allow',`#${i}`);
    const byKey=new Map(assess(snapshot).signers.map((s,j)=>[s.key,dev[j]])),rest=assess(removed).signers.map(s=>byKey.get(s.key)),used=[...new Set(rest)],end=compile(removed,rest.map(x=>used.indexOf(x)));
    const attack=!end.tooLarge&&['payments','changes'].some(a=>end[a].singlePoints.attack.length);
    const weak=end.tooLarge||['payments','changes'].some(a=>end[a].singlePoints.lockout.length);
    assert.equal(d.steps[3].verdict,attack?'block':weak?'warn':'allow',`#${i}`);
    assert.equal(assess(removed).signers.length,n-1);
    d.steps.forEach((s,k)=>seen.add(`${k}:${s.verdict}`));
  }
  for(const k of [0,1,2,3])assert.ok([...seen].filter(x=>x.startsWith(k+':')).length>=2,`step ${k} saw one verdict only: ${[...seen]}`);
});
test('the verify step maps devices by key: a successor who shares a location with another holder blocks the handover',()=>{
  const {snapshot,org:o}=template(preset),at=o.holdings.find(h=>h.person==='p1').location;
  const shared={...o,holdings:o.holdings.map(h=>h.person==='p4'?{...h,location:at}:h)};
  const d=drill({snapshot,org:shared,principal:'p0',successor:'p4'});
  assert.equal(d.steps[3].verdict,'block');
  assert.match(d.steps[3].text,/payments have 1 attack and 0 lockout single points/);
});

test('drill() refuses a device list of the wrong length and a holder whose key is not active',()=>{
  const input={...template(preset),principal:'p0',successor:'p4'};
  assert.throws(()=>drill({...input,devices:[0,1,2,3,4,5,6]}),/one device number for each active key/);
  assert.throws(()=>drill({...input,devices:[0,1]}),/one device number for each active key/);
  const zero={...input,snapshot:{...input.snapshot,keys:input.snapshot.keys.map((k,i)=>i===4?{...k,weight:0}:k)}};
  assert.throws(()=>drill(zero),/exactly one active key/);
});
test('a successor who already weighs as much as the principal needs no weight change',()=>{
  const {snapshot,org:o}=template(preset),input={snapshot,org:o,principal:'p1',successor:'p0'};
  const d=drill(input);
  assert.match(d.steps[1].text,/already 2, at or above .*'s 1, so no weight change is needed/);
  assert.doesNotMatch(d.steps[1].text,/Raise/);
  assert.equal(d.steps[1].verdict,'allow');
  assert.equal(d.steps[1].source,'org');
  assert.match(drill({snapshot,org:o,principal:'p1',successor:'p2'}).steps[1].text,/already 1, at or above .*'s 1, so no weight change/);
  assert.equal(drill({snapshot,org:o,principal:'p0',successor:'p4'}).steps[1].source,'firewall');
});
