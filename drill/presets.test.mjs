import {test} from 'node:test';
import assert from 'node:assert/strict';
import {list,get,evaluate,fit,order,check} from '../web/presets.mjs';
import {compile} from '../web/compiler.mjs';
import {customPolicy,windowFor} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {score} from '../web/readiness.mjs';

const ids=['anchor-issuer','grant-program','protocol-treasury','family-office'];
const own=n=>[...Array(n).keys()];
const flags=(o={})=>({auth_required:false,auth_revocable:false,auth_immutable:false,auth_clawback_enabled:false,...o});
// The preset's template as a baseline-shaped account.
const account=(id,change={})=>{
  const {snapshot}=evaluate(id),p=get(id).policy;
  return {...snapshot,keys:snapshot.keys.map(k=>({...k})),limits:{low_threshold:p.low,med_threshold:p.med,high_threshold:p.high},flags:flags(),...change};
};

test('list and get return the four presets as copies',()=>{
  assert.deepEqual(list().map(p=>p.id),ids);
  const p=get('grant-program');p.policy.weights.push(9);p.emphasis.length=0;
  assert.deepEqual(get('grant-program').policy.weights,[1,1,1,1]);
  list()[0].holders.length=0;
  assert.equal(get('anchor-issuer').holders.length,5);
  assert.throws(()=>get('bank'),/Unknown preset/);
  assert.throws(()=>evaluate('bank'));
});
test('the policies match the spec table',()=>{
  const row=id=>{const p=get(id).policy;return [p.weights.join(),p.low,p.med,p.high].join(' ');};
  assert.equal(row('anchor-issuer'),'1,1,1,1,1 2 3 4');
  assert.equal(row('grant-program'),'1,1,1,1 1 2 3');
  assert.equal(row('protocol-treasury'),'1,1,1,1,1 1 3 4');
  assert.equal(row('family-office'),'2,1,1,1 1 3 3');
});
for(const id of ids)test(`${id}: compiles with no single point, by loss and by theft`,()=>{
  const e=evaluate(id);
  for(const r of [e.loss,e.theft]){
    assert.ok(!r.tooLarge);
    for(const a of ['payments','changes']){
      assert.deepEqual(r[a].singlePoints,{lockout:[],attack:[]},a);
      assert.ok(r[a].survives>=1&&r[a].attackers>=2,a);
    }
  }
  const p=get(id);
  assert.equal(p.holders.length,p.policy.weights.length);
  assert.ok(windowFor(e.snapshot,e.domains.loss).possible);
  assert.equal(assess(e.snapshot).signers.length,p.holders.length);
});
test('the family office never puts the account in evidence, the others may',()=>{
  assert.equal(get('family-office').evidence.account,false);
  for(const id of ids.slice(0,3))assert.equal(get(id).evidence.account,true);
});
test('emphasis ids are all readiness-v1 criteria and ordering never changes a point',()=>{
  const s=customPolicy([1,1,1],1,2,3);
  const r=score({baseline:s,devices:[0,1,2],now:Date.UTC(2026,11,21)});
  const known=r.criteria.map(c=>c.id);
  for(const id of ids){
    const {emphasis}=get(id);
    assert.ok(emphasis.length>=1&&emphasis.every(e=>known.includes(e)),id);
    assert.equal(new Set(emphasis).size,emphasis.length);
    const o=order(id,r.criteria);
    assert.deepEqual(o.slice(0,emphasis.length).map(c=>c.id),emphasis);
    assert.deepEqual([...o].sort((a,b)=>a.id<b.id?-1:1),[...r.criteria].sort((a,b)=>a.id<b.id?-1:1));
    assert.equal(o.reduce((n,c)=>n+c.earned,0),r.score);
    assert.deepEqual(o.slice(emphasis.length).map(c=>c.id),known.filter(k=>!emphasis.includes(k)));
  }
});
test('fit on the template itself finds no gap',()=>{
  for(const id of ids){
    const f=fit(id,account(id),own(get(id).holders.length));
    assert.deepEqual(f.filter(x=>x.code.startsWith('gap-')),[],id);
  }
});
test('fit reads gaps as differences between two compile() results',()=>{
  const weak=account('grant-program',{limits:{low_threshold:1,med_threshold:1,high_threshold:2}});
  const f=fit('grant-program',weak,own(4));
  const direct=compile(weak,own(4));
  assert.ok(direct.payments.singlePoints.attack.length);
  assert.ok(f.some(x=>x.code==='gap-single-point'&&x.severity==='high'&&/make payments/.test(x.text)));
  assert.ok(f.some(x=>x.code==='gap-attackers'&&x.severity==='medium'&&/2 stolen devices can change keys; the template needs 3/.test(x.text)));
  assert.equal(f[0].severity,'high');
  const worst=fit('grant-program',account('grant-program',{limits:{low_threshold:1,med_threshold:1,high_threshold:1}}),own(4));
  assert.equal(worst[0].severity,'critical');
});
test('fit reports fewer losses survived, a lockout single point and unreachable actions',()=>{
  const tight=account('protocol-treasury',{limits:{low_threshold:1,med_threshold:5,high_threshold:5}});
  const f=fit('protocol-treasury',tight,own(5));
  assert.ok(f.some(x=>x.code==='gap-survives'&&x.severity==='high'));
  assert.ok(f.some(x=>x.code==='gap-single-point'&&/Losing one device/.test(x.text)));
  const none=account('protocol-treasury',{limits:{low_threshold:1,med_threshold:9,high_threshold:9}});
  assert.ok(fit('protocol-treasury',none,own(5)).some(x=>x.code==='gap-unreachable'));
});
test('fit notes an assumed device map and a shared device, and refuses an invalid account',()=>{
  assert.ok(fit('grant-program',account('grant-program')).some(x=>x.code==='devices-assumed'));
  assert.ok(!fit('grant-program',account('grant-program'),own(4)).some(x=>x.code==='devices-assumed'));
  const shared=fit('grant-program',account('grant-program'),[0,0,1,2]);
  assert.ok(shared.some(x=>x.code==='gap-single-point'));
  const big=customPolicy(Array(8).fill(1),1,2,3);
  assert.throws(()=>fit('grant-program',{...big,limits:{low_threshold:300,med_threshold:1,high_threshold:1}},own(8)));
});
test('vertical checks read baseline fields only',()=>{
  const flagged=id=>fit(id,account(id,{flags:flags({auth_revocable:true})}),own(get(id).holders.length)).map(x=>x.code);
  assert.ok(flagged('anchor-issuer').includes('issuer-flags'));
  assert.ok(!flagged('grant-program').includes('issuer-flags'));
  const clawback=fit('anchor-issuer',account('anchor-issuer',{flags:flags({auth_clawback_enabled:true})}),own(5));
  assert.ok(clawback.some(x=>x.code==='issuer-flags'&&x.severity==='high'));
  assert.ok(!fit('anchor-issuer',account('anchor-issuer'),own(5)).some(x=>x.code==='issuer-flags'));
  assert.ok(!fit('anchor-issuer',account('anchor-issuer',{flags:undefined}),own(5)).some(x=>x.code==='issuer-flags'));
  assert.ok(fit('family-office',account('family-office'),own(4)).some(x=>x.code==='evidence-private'));
});
test('fit counts unmodelled signers from compile()',()=>{
  const f=fit('grant-program',account('grant-program',{other:1}),own(4));
  assert.ok(f.some(x=>x.code==='gap-unmodelled'&&/not modelled/.test(x.text)));
});
test('no preset text carries a price, a dollar sign or a score claim',()=>{
  assert.doesNotMatch(JSON.stringify(list()),/\$|USD|EUR|price|worth|insured|certified/i);
});
test('fit sees a team that survives one fewer loss than the template',()=>{
  const f=fit('grant-program',account('grant-program',{limits:{low_threshold:1,med_threshold:3,high_threshold:3}}),own(4));
  const gap=f.filter(x=>x.code==='gap-survives');
  assert.equal(gap.length,1);
  assert.equal(gap[0].severity,'medium');
  assert.match(gap[0].text,/make payments after losing 1 device; .* survives 2/);
});

// Tier D (D2): evaluate, fit and order also accept a preset object, checked by check().
const fam=()=>get('family-office');
test('a preset object gives the same readings as its Tier C id',()=>{
  for(const id of ids){
    const p=get(id),a=evaluate(id),b=evaluate(p);
    assert.deepEqual(b,a);
    assert.deepEqual(fit(p,account(id,{limits:{low_threshold:1,med_threshold:1,high_threshold:1}}),own(p.holders.length)),
      fit(id,account(id,{limits:{low_threshold:1,med_threshold:1,high_threshold:1}}),own(p.holders.length)));
    const rows=score({baseline:customPolicy([1,1,1],1,2,3),devices:[0,1,2],now:Date.UTC(2026,11,21)}).criteria;
    assert.deepEqual(order(p,rows),order(id,rows));
  }
  assert.notEqual(evaluate(fam()).preset,fam());
});
test('a new preset id is read like any other and carries its own label and evidence rule',()=>{
  const p={...fam(),id:'trust-fund',label:'Trust fund',evidence:{account:true}};
  assert.ok(!fit(p,{...evaluate(p).snapshot,flags:flags()},own(4)).some(x=>x.code==='evidence-private'));
  assert.ok(fit({...p,evidence:{account:false}},{...evaluate(p).snapshot,flags:flags()},own(4)).some(x=>x.code==='evidence-private'));
  assert.equal(evaluate(p).preset.label,'Trust fund');
});
test('check() refuses every malformed preset and a changed Tier C id',()=>{
  const p=()=>({...fam(),id:'new-one'});
  assert.equal(check(p()).id,'new-one');
  const bad=[null,undefined,'x',[],{},{...p(),extra:1},{...p(),id:'Bad Id'},{...p(),id:'x'.repeat(33)},{...p(),id:7},{...p(),label:''},{...p(),label:'a\u0007b'},
    {...p(),policy:{weights:[1],low:1,med:1}},{...p(),policy:{...p().policy,weights:[0,1,1,1]}},{...p(),policy:{...p().policy,high:999}},
    {...p(),policy:{...p().policy,extra:1}},
    {...p(),holders:p().holders.slice(1)},{...p(),holders:p().holders.map((h,i)=>i?h:{...h,role:''})},
    {...p(),holders:p().holders.map((h,i)=>i?h:{...h,extra:1})},{...p(),holders:p().holders.map((h,i)=>i?h:{...h,backup:7})},
    {...p(),emphasis:[]},{...p(),emphasis:['nope']},{...p(),emphasis:['attested','attested']},{...p(),emphasis:'attested'},
    {...p(),risks:[{code:'a',severity:'huge',text:'t'}]},{...p(),risks:[{code:'',severity:'info',text:'t'}]},{...p(),risks:[{code:'a',severity:'info'}]},{...p(),risks:'x'},
    {...p(),evidence:{account:'yes'}},{...p(),evidence:{}},{...p(),evidence:{account:true,extra:1}},
    {...get('grant-program'),policy:{weights:[1,1,1,1],low:1,med:2,high:3,x:0}},
    {...get('grant-program'),label:'Grant programme'},{...get('grant-program'),emphasis:['attested']}];
  for(const x of bad){
    assert.throws(()=>check(x),/Invalid preset/,JSON.stringify(x)?.slice(0,80));
    assert.throws(()=>evaluate(x),Error);
    assert.throws(()=>fit(x,account('grant-program'),own(4)),Error);
    assert.throws(()=>order(x,[]),Error);
  }
  assert.throws(()=>evaluate('bank'),/Unknown preset/);
  for(const id of ids)assert.equal(check(get(id)).id,id);
});

test('check() bounds risks: count, text, control characters and subject',()=>{
  const p=get('family-office'),risk={code:'x',severity:'info',text:'ok'},mk=r=>({...p,id:'custom-1',risks:r});
  assert.doesNotThrow(()=>check(mk([risk])));
  for(const r of [Array(21).fill(risk),[{...risk,text:'a'.repeat(601)}],[{...risk,text:'a\u0000b'}],[{...risk,subject:{}}],[{...risk,code:'c'.repeat(65)}]])
    assert.throws(()=>check(mk(r)),/Invalid preset: risks/);
});
