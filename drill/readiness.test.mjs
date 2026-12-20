import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {customPolicy} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {empty} from '../web/drills.mjs';
import {compiled,disclaimer,rubric,score} from '../web/readiness.mjs';

const NOW=Date.parse('2026-12-20T00:00:00.000Z');
const day=86400000;
const snap=(weights,low=1,med=2,high=2,extra={})=>
  ({...customPolicy(weights,low,med,high),network:'test',ledger:100,observed:'2026-12-19T00:00:00.000Z',...extra});
const healthy=()=>snap([1,1,1]);
const weak=()=>snap([2,1]);
const keysOf=s=>assess(s).signers.map(k=>k.key);
const byId=r=>Object.fromEntries(r.criteria.map(c=>[c.id,c]));
const fresh=(s,status='fresh')=>assess(s).signers.map(k=>({signer:k.key,weight:k.weight,status,
  issued:status==='missing'?null:'2026-12-01T00:00:00.000Z',ageDays:status==='missing'?null:19,origin:status==='missing'?null:'local'}));
const run=(at,status='complete',n=0)=>({run:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,at,status,refused:0,
  receipts:[{hash:'ab'.repeat(32),ledger:5+n}]});
const drills=(...entries)=>({...empty(),entries});
const drift=(s,severity=null,extra={})=>({format:'afterlight-drift',version:1,address:s.address,network:s.network,
  baseline:{ledger:90,observed:'2026-12-01T00:00:00.000Z',version:2},current:{ledger:100,observed:'2026-12-19T00:00:00.000Z'},
  severity,alerts:severity?[{code:'x',severity,text:'x'}]:[],...extra});
const org=(s,extra={})=>({loss:keysOf(s).map((_,i)=>i),theft:keysOf(s).map((_,i)=>i),unmapped:[],departedActive:[],scenarios:[],...extra});
const deepFreeze=v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.freeze(v);Object.values(v).forEach(deepFreeze);}return v;};

function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}

test('the rubric has nine criteria worth exactly 100 and a fixed disclaimer',()=>{
  const r=score({baseline:healthy(),now:NOW});
  assert.equal(r.rubric,'readiness-v1');
  assert.equal(rubric,'readiness-v1');
  assert.equal(r.max,100);
  assert.deepEqual(r.criteria.map(c=>c.id),['no-single-theft','survives-one-loss','master-limited','all-modelled',
    'drill-current','attested','org-mapped','no-departed','drift-clear']);
  assert.equal(r.criteria.reduce((n,c)=>n+c.weight,0),100);
  assert.match(disclaimer,/^Self-assessed rubric\. Not an audit, certification, insurance assessment or financial advice\.$/);
  assert.equal(r.disclaimer,disclaimer);
  for(const c of r.criteria){
    assert.ok(c.label&&c.why&&['chain','compiler','drill-log','attestation','self-reported'].includes(c.source),c.id);
  }
});

test('missing input is not provided and earns nothing',()=>{
  const r=score({baseline:healthy(),now:NOW}), c=byId(r);
  for(const id of ['no-single-theft','survives-one-loss','drill-current','attested','org-mapped','no-departed','drift-clear']){
    assert.equal(c[id].status,'not-provided',id);
    assert.equal(c[id].earned,0,id);
  }
  assert.match(c['no-single-theft'].why,/No device map or organisation map/);
  assert.equal(r.score,10,'only the master and modelled-signer criteria read the chain alone');
});

test('without a device map or organisation map no device layout is assumed',()=>{
  const s=healthy();
  assert.deepEqual(compiled({baseline:s}),{source:'none'});
  assert.deepEqual(compiled({baseline:s,devices:null}),{source:'none'});
  const onOneLaptop=byId(score({baseline:s,devices:[0,0,0],now:NOW}));
  assert.equal(onOneLaptop['no-single-theft'].status,'missing');
  assert.equal(byId(score({baseline:s,now:NOW}))['no-single-theft'].earned,0);
});

test('a complete healthy account scores 100',()=>{
  const s=healthy();
  const r=score({baseline:s,org:org(s),drills:drills(run('2026-12-10T00:00:00.000Z')),attestations:fresh(s),drift:drift(s),now:NOW});
  assert.equal(r.score,100);
  assert.ok(r.criteria.every(c=>c.status==='met'&&c.earned===c.weight));
});

test('single stolen or lost devices fail the structure criteria, with their reasons',()=>{
  const c=byId(score({baseline:weak(),devices:[0,1],now:NOW}));
  assert.equal(c['no-single-theft'].status,'missing');
  assert.equal(c['survives-one-loss'].status,'missing');
  assert.match(c['no-single-theft'].why,/payments/);
  assert.equal(c['master-limited'].status,'missing');
});

test('an action no key set can reach earns no structure credit',()=>{
  const s=snap([1,1],1,5,5), c=byId(score({baseline:s,devices:[0,1],now:NOW}));
  for(const id of ['no-single-theft','survives-one-loss']){
    assert.equal(c[id].status,'missing',id);
    assert.match(c[id].why,/cannot be authorized/,id);
  }
});

test('structure uses the organisation partitions when given, and says which source it used',()=>{
  const s=healthy();
  const own=byId(score({baseline:s,devices:[0,1,2],now:NOW}));
  assert.equal(own['no-single-theft'].status,'met');
  assert.match(own['no-single-theft'].why,/device map from this review/);
  const theft=byId(score({baseline:s,org:org(s,{theft:[0,0,1]}),now:NOW}));
  assert.equal(theft['no-single-theft'].status,'missing');
  assert.equal(theft['survives-one-loss'].status,'met');
  assert.match(theft['no-single-theft'].why,/organisation map/);
  const loss=byId(score({baseline:s,org:org(s,{loss:[0,0,1]}),now:NOW}));
  assert.equal(loss['survives-one-loss'].status,'missing');
  assert.equal(loss['no-single-theft'].status,'met');
  assert.equal(byId(score({baseline:s,devices:[0,0,1],now:NOW}))['no-single-theft'].status,'missing');
});

test('more than twelve devices is not provided, never assumed fine',()=>{
  const keys=Array.from({length:13},(_,i)=>({key:StrKey.encodeEd25519PublicKey(Buffer.alloc(32,i+1)),type:'ed25519_public_key',weight:1}));
  const s={address:keys[0].key,network:'test',ledger:1,observed:'2026-12-19T00:00:00.000Z',other:0,
    limits:{low_threshold:1,med_threshold:7,high_threshold:7},keys};
  const c=byId(score({baseline:s,devices:keys.map((_,i)=>i),now:NOW}));
  assert.equal(c['no-single-theft'].status,'not-provided');
  assert.equal(c['survives-one-loss'].status,'not-provided');
  assert.equal(c['no-single-theft'].earned,0);
});

test('master and unmodelled signers',()=>{
  assert.equal(byId(score({baseline:healthy(),now:NOW}))['master-limited'].status,'met');
  const disabled=healthy();
  disabled.keys[0].weight=0;
  assert.equal(byId(score({baseline:disabled,now:NOW}))['master-limited'].status,'met');
  assert.equal(byId(score({baseline:snap([1,1,1],1,2,2,{other:1}),now:NOW}))['all-modelled'].status,'missing');
  assert.equal(byId(score({baseline:healthy(),now:NOW}))['all-modelled'].earned,5);
});

test('the drill log earns full, partial or no credit, and a due date counts as overdue',()=>{
  const s=healthy(), pass=run('2026-12-10T00:00:00.000Z');
  const at=extra=>byId(score({baseline:s,drills:extra,now:NOW}))['drill-current'];
  assert.deepEqual([at(drills(pass)).status,at(drills(pass)).earned],['met',15]);
  const old=run('2026-10-01T00:00:00.000Z');
  assert.deepEqual([at(drills(old)).status,at(drills(old)).earned],['partial',5]);
  assert.deepEqual([at(drills()).status,at(drills()).earned],['missing',0]);
  const interrupted=run('2026-12-19T00:00:00.000Z','interrupted',1);
  assert.equal(at(drills(interrupted)).status,'missing');
  const next=Date.parse(pass.at)+30*day;
  assert.equal(byId(score({baseline:s,drills:drills(pass),now:next-1}))['drill-current'].status,'met');
  assert.equal(byId(score({baseline:s,drills:drills(pass),now:next}))['drill-current'].status,'partial');
  assert.throws(()=>score({baseline:s,drills:{version:1},now:NOW}),/drill log/);
});

test('attestation credit is proportional to fresh signing weight',()=>{
  const s=snap([2,1,1],1,3,3), list=fresh(s), at=a=>byId(score({baseline:s,attestations:a,now:NOW})).attested;
  assert.deepEqual([at(list).status,at(list).earned],['met',15]);
  const half=list.map((f,i)=>i===0?f:{...f,status:'stale'});
  assert.deepEqual([at(half).status,at(half).earned],['partial',8]);
  const quarter=list.map((f,i)=>i===1?f:{...f,status:i===2?'missing':'stale'});
  assert.deepEqual([at(quarter).status,at(quarter).earned],['partial',4]);
  assert.deepEqual([at(fresh(s,'missing')).status,at(fresh(s,'missing')).earned],['missing',0]);
  assert.equal(at(list.slice(0,1)).earned,8);
  assert.throws(()=>at([{...list[0],signer:StrKey.encodeEd25519PublicKey(Buffer.alloc(32,99))}]),/does not match/);
  assert.throws(()=>at([list[0],list[0]]),/does not match/);
  assert.throws(()=>at([{...list[0],weight:9}]),/does not match/);
  assert.throws(()=>at([{...list[0],status:'valid'}]),/does not match/);
});

test('organisation criteria need organisation data',()=>{
  const s=healthy(), keys=keysOf(s);
  const c=o=>byId(score({baseline:s,org:o,now:NOW}));
  assert.equal(c(org(s))['org-mapped'].status,'met');
  assert.equal(c(org(s))['no-departed'].status,'met');
  assert.equal(c(org(s,{unmapped:[keys[1]]}))['org-mapped'].status,'missing');
  assert.equal(c(org(s,{departedActive:[keys[2]]}))['no-departed'].status,'missing');
  assert.equal(c(org(s,{departedActive:[keys[2]]}))['org-mapped'].status,'met');
  assert.throws(()=>c(org(s,{unmapped:'x'})),/organisation/i);
  assert.throws(()=>c(org(s,{loss:[0]})),/device/i);
});

test('drift credit follows the worst alert and refuses another account',()=>{
  const s=healthy(), at=sev=>byId(score({baseline:s,drift:drift(s,sev),now:NOW}))['drift-clear'];
  assert.deepEqual([at(null).status,at(null).earned],['met',10]);
  assert.deepEqual([at('info').status,at('info').earned],['met',10]);
  assert.deepEqual([at('medium').status,at('medium').earned],['partial',5]);
  assert.deepEqual([at('high').status,at('high').earned],['missing',0]);
  assert.deepEqual([at('critical').status,at('critical').earned],['missing',0]);
  assert.equal(byId(score({baseline:s,drift:null,now:NOW}))['drift-clear'].status,'not-provided');
  assert.throws(()=>at('urgent'),/drift/i);
  const other=customPolicy([1,1,1],1,2,2);
  assert.throws(()=>score({baseline:s,drift:drift({...other,address:keysOf(s)[1],network:'test'}),now:NOW}),/drift/i);
  assert.throws(()=>score({baseline:s,drift:drift({...s,network:'public'}),now:NOW}),/drift/i);
});

test('boundary errors are explicit',()=>{
  assert.throws(()=>score(),/baseline/i);
  assert.throws(()=>score({baseline:{...healthy(),address:'nope'},now:NOW}),/Invalid account snapshot/);
  assert.throws(()=>score({baseline:healthy(),now:NaN}),/time/i);
  assert.throws(()=>score({baseline:healthy(),devices:[0,1],now:NOW}),/device/i);
});

test('scoring never mutates its input',()=>{
  const s=healthy();
  const input=deepFreeze({baseline:s,org:org(s),drills:drills(run('2026-12-10T00:00:00.000Z')),attestations:fresh(s),drift:drift(s),now:NOW});
  assert.equal(score(input).score,100);
});

test('compiled reuses compile() for the chosen partition',()=>{
  const s=healthy(), found=compiled({baseline:s,org:org(s,{theft:[0,0,1]})});
  assert.equal(found.source,'organisation');
  assert.deepEqual(found.theft.payments.singlePoints.attack,[0]);
  assert.deepEqual(found.loss.payments.singlePoints.lockout,[]);
  assert.equal(compiled({baseline:s,devices:[0,1,2]}).source,'review');
});

test('property: the score is the sum of what each criterion earned, bounded, and never lowered by more evidence',()=>{
  const rand=rng(20261220), pick=n=>Math.floor(rand()*n);
  for(let i=0;i<150;i++){
    const weights=Array.from({length:1+pick(6)},()=>[1,1,2,3,5][pick(5)]);
    const top=weights.reduce((n,w)=>n+w,0)+1;
    const s=snap(weights,pick(top),1+pick(top),1+pick(top));
    const n=keysOf(s).length, devices=Array.from({length:n},()=>pick(n));
    const list=fresh(s).map(f=>({...f,status:['fresh','stale','missing'][pick(3)]}));
    const base={baseline:s,devices,attestations:list,now:NOW};
    const r=score(base);
    assert.equal(r.score,r.criteria.reduce((a,c)=>a+c.earned,0));
    assert.ok(Number.isInteger(r.score)&&r.score>=0&&r.score<=100);
    for(const c of r.criteria){
      assert.ok(Number.isInteger(c.earned)&&c.earned>=0&&c.earned<=c.weight,c.id);
      assert.equal(c.earned===c.weight,c.status==='met',c.id+' status/earned agree');
      if(c.status==='not-provided'||c.status==='missing')assert.equal(c.earned,0,c.id);
    }
    const freshened=score({...base,attestations:list.map((f,j)=>j===pick(n)?{...f,status:'fresh'}:f)});
    assert.ok(freshened.score>=r.score,'a fresh attestation never lowers the score');
    const old=run('2026-09-01T00:00:00.000Z'), passed=run('2026-12-18T00:00:00.000Z','complete',2);
    const before=score({...base,drills:drills(old)}), after=score({...base,drills:drills(old,passed)});
    assert.ok(after.score>=before.score,'a passed drill never lowers the score');
    assert.ok(before.score>=r.score,'a drill log never lowers the score');
  }
});

test('an account where only one action is reachable earns no structure credit',()=>{
  const s=snap([1,1,1],1,2,5), c=byId(score({baseline:s,devices:[0,1,2],now:NOW}));
  assert.equal(assess(s).payments.canAuthorize,true);
  assert.equal(assess(s).changes.canAuthorize,false);
  for(const id of ['no-single-theft','survives-one-loss'])assert.equal(c[id].status,'missing',id);
});

test('an imported claim earns nothing and a lapsed signer always costs a point',()=>{
  const s=snap([1,1,1]), at=a=>byId(score({baseline:s,attestations:a,now:NOW})).attested;
  const claimed=fresh(s).map((f,i)=>i===0?{...f,status:'claimed',origin:'imported'}:f);
  assert.deepEqual([at(claimed).status,at(claimed).earned],['partial',10]);
  // 99 of 100 weight fresh rounds to 15; the stale signer still holds back the last point.
  const big=snap([60,39,1],1,50,50), lapsed=fresh(big).map(f=>f.weight===1?{...f,status:'stale'}:f);
  const row=byId(score({baseline:big,attestations:lapsed,now:NOW})).attested;
  assert.deepEqual([row.status,row.earned],['partial',14]);
});

test('a drift report whose severity disagrees with its alerts is refused',()=>{
  const s=healthy(), at=report=>score({baseline:s,drift:report,now:NOW});
  assert.throws(()=>at(drift(s,'info',{alerts:[{code:'x',severity:'critical',text:'x'}]})),/severity does not match/);
  assert.throws(()=>at(drift(s,null,{alerts:[{code:'x',severity:'info',text:'x'}]})),/severity does not match/);
  assert.throws(()=>at(drift(s,'high',{alerts:[]})),/severity does not match/);
  assert.throws(()=>at(drift(s,'high',{alerts:[{code:'x',severity:'high'},{code:'y',severity:'loud'}]})),/severity does not match/);
  assert.throws(()=>at(drift(s,'high',{alerts:undefined})),/does not match this account/);
  assert.equal(byId(at(drift(s,'high',{alerts:[{code:'x',severity:'info'},{code:'y',severity:'high'}]})))['drift-clear'].status,'missing');
});

test('attestation points round to the nearest whole point',()=>{
  const s=snap([1,1,1,1,1,1,1],1,4,4), list=fresh(s).map((f,i)=>i===0?f:{...f,status:'stale'});
  assert.equal(byId(score({baseline:s,attestations:list,now:NOW})).attested.earned,2);
  const most=fresh(s).map((f,i)=>i===0?{...f,status:'stale'}:f);
  assert.equal(byId(score({baseline:s,attestations:most,now:NOW})).attested.earned,13);
});

test('a master key that can only pay still counts as limited',()=>{
  const s=snap([2,1,1],1,2,3);
  assert.equal(assess(s).signers.find(k=>k.master).alone.payments,true);
  assert.equal(byId(score({baseline:s,now:NOW}))['master-limited'].status,'met');
});

test('an organisation map that leaves signer keys unmapped never replaces the device map (B-3)',()=>{
  const s=healthy(), keys=keysOf(s), partial=org(s,{unmapped:[keys[1],keys[2]]});
  // The review map puts every key on one device; one mapped holder must not make that look safe.
  const c=byId(score({baseline:s,devices:[0,0,0],org:partial,now:NOW}));
  assert.deepEqual([c['no-single-theft'].status,c['no-single-theft'].earned],['missing',0]);
  assert.match(c['no-single-theft'].why,/device map from this review/);
  assert.equal(c['survives-one-loss'].earned,0);
  assert.equal(compiled({baseline:s,devices:[0,0,0],org:partial}).source,'review');
  assert.equal(compiled({baseline:s,org:partial}).source,'none');
  assert.equal(byId(score({baseline:s,org:partial,now:NOW}))['no-single-theft'].status,'not-provided');
  // No credit for nobody having left while keys have no recorded holder; a known departure still counts against.
  assert.deepEqual([c['no-departed'].status,c['no-departed'].earned],['not-provided',0]);
  assert.equal(byId(score({baseline:s,org:org(s,{unmapped:[keys[1]],departedActive:[keys[2]]}),now:NOW}))['no-departed'].status,'missing');
  assert.equal(compiled({baseline:s,devices:[0,0,0],org:org(s)}).source,'organisation');
});

test('the drill criterion is labelled a testnet rehearsal and earns at most 5 for a public-network account (B-4)',()=>{
  const pass=drills(run('2026-12-10T00:00:00.000Z')), old=drills(run('2026-10-01T00:00:00.000Z'));
  const at=(baseline,log)=>byId(score({baseline,drills:log,now:NOW}))['drill-current'];
  const test1=at(healthy(),pass);
  assert.deepEqual([test1.status,test1.earned],['met',15]);
  assert.match(test1.label,/testnet/i);
  assert.match(test1.why,/testnet rehearsal with disposable keys/);
  const pub=snap([1,1,1],1,2,2,{network:'public'});
  const current=at(pub,pass);
  assert.deepEqual([current.status,current.earned],['partial',5]);
  assert.match(current.why,/not a recovery of this account/);
  assert.deepEqual([at(pub,old).status,at(pub,old).earned],['missing',0]);
  assert.match(at(healthy(),old).why,/testnet rehearsal/);
});

test('drift credit needs a full baseline at least seven days old, and says how old (B-8)',()=>{
  const s=healthy();
  const at=(observed,version=2,severity=null)=>byId(score({baseline:s,now:NOW,
    drift:drift(s,severity,{baseline:{ledger:90,observed,version}})}))['drift-clear'];
  const old=at('2026-12-01T00:00:00.000Z');
  assert.deepEqual([old.status,old.earned],['met',10]);
  assert.match(old.why,/19 days/);
  const fresh1=at('2026-12-19T23:00:00.000Z');
  assert.deepEqual([fresh1.status,fresh1.earned],['partial',5]);
  assert.match(fresh1.why,/too recent/);
  assert.equal(at(new Date(NOW-7*day).toISOString()).status,'met');
  assert.equal(at(new Date(NOW-7*day+1).toISOString()).status,'partial');
  const v1=at('2026-12-01T00:00:00.000Z',1);
  assert.deepEqual([v1.status,v1.earned],['partial',5]);
  assert.match(v1.why,/assets, flags and special signers were not compared/);
  assert.equal(at('2026-12-19T23:00:00.000Z',2,'medium').earned,5);
  assert.equal(at('2026-12-01T00:00:00.000Z',1,'high').earned,0);
  assert.throws(()=>at('yesterday'),/drift/i);
  assert.throws(()=>at('2026-12-01T00:00:00.000Z',3),/drift/i);
});
