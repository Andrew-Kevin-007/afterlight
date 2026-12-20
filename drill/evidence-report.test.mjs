import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {customPolicy} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {compile,fixes} from '../web/compiler.mjs';
import {due as dueAt,empty} from '../web/drills.mjs';
import {score} from '../web/readiness.mjs';
import {badge,build,canonical,hash,indexEntry,verifyReport} from '../web/evidence.mjs';
import {renderEvidence} from '../web/evidence-ui.mjs';

// Fixtures follow the typedefs in docs/superpowers/specs/2026-12-20-tier-b.md; no Tier B module is imported.
const NOW=Date.parse('2026-12-20T09:30:00.000Z');
const snap=(weights,low=1,med=2,high=2,extra={})=>
  ({...customPolicy(weights,low,med,high),network:'test',ledger:100,observed:'2026-12-19T00:00:00.000Z',...extra});
const keysOf=s=>assess(s).signers.map(k=>k.key);
const fresh=(s,status='fresh')=>assess(s).signers.map(k=>({signer:k.key,weight:k.weight,status,
  issued:status==='missing'?null:'2026-12-01T00:00:00.000Z',ageDays:status==='missing'?null:19,origin:status==='missing'?null:'local'}));
const drills=()=>({...empty(),entries:[{run:'00000000-0000-4000-8000-000000000001',at:'2026-12-10T00:00:00.000Z',
  status:'complete',refused:1,receipts:[{hash:'ab'.repeat(32),ledger:5},{hash:'cd'.repeat(32),ledger:9}]}]});
const drift=(s,severity='medium',text='Home domain changed.')=>({format:'afterlight-drift',version:1,address:s.address,network:s.network,
  baseline:{ledger:90,observed:'2026-12-01T00:00:00.000Z',version:2},current:{ledger:100,observed:'2026-12-19T00:00:00.000Z'},
  severity,alerts:severity?[{code:'home-domain',severity,text,subject:'x'}]:[]});
const summary=s=>({loss:keysOf(s).map((_,i)=>i),theft:keysOf(s).map((_,i)=>i),unmapped:[],departedActive:[],
  scenarios:[{id:'departed-1',kind:'departed',keys:[keysOf(s)[0]],team:{low:true,payments:true,changes:false},alone:{payments:false,changes:false}}]});
const decision={verdict:'warn',reasons:[{level:'warn',code:'single-point',text:'Losing Device A alone would stop the team being able to make payments.'}],placed:[]};
const full=(s=snap([1,1,1]),extra={})=>({baseline:s,devices:[0,1,2],org:summary(s),drills:drills(),attestations:fresh(s),
  drift:drift(s),firewall:[decision],fixes:[],now:NOW,...extra});
const keysDeep=(v,out=[])=>{
  if(v&&typeof v==='object')for(const[k,x]of Object.entries(v)){out.push(k);keysDeep(x,out);}
  return out;
};
const address=/G[A-D][A-Z2-7]{54}/;

function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
// Every leaf path, so a test can change each in turn.
function leaves(v,path=[],out=[]){
  if(v&&typeof v==='object')Object.entries(v).forEach(([k,x])=>leaves(x,[...path,k],out));
  else out.push(path);
  return out;
}
const at=(v,path)=>path.reduce((o,k)=>o[k],v);
const reversed=v=>Array.isArray(v)?v.map(reversed):v&&typeof v==='object'
  ?Object.fromEntries(Object.entries(v).reverse().map(([k,x])=>[k,reversed(x)])):v;

test('build returns a hashed report that restates the readiness score and keeps the labels',async()=>{
  const input=full(), report=await build(input);
  assert.deepEqual(Object.keys(report).sort(),['account','disclaimer','format','generated','hash','labels','ledger','network','readiness','sections','version']);
  assert.equal(report.format,'afterlight-evidence');
  assert.equal(report.generated,'2026-12-20T09:30:00.000Z');
  assert.equal(report.network,'test');
  assert.equal(report.ledger,null,'without the account opt-in no ledger number can point at the account');
  assert.equal((await build({...input,options:{account:true}})).ledger,100);
  assert.deepEqual(report.readiness,score(input));
  assert.match(report.disclaimer,/Not an audit, certification, insurance assessment or financial advice\.$/);
  assert.match(report.hash,/^[0-9a-f]{64}$/);
  assert.ok(await verifyReport(report));
  assert.equal(report.hash,(await build(full())).hash,'the same input gives the same hash');
  assert.ok(report.labels.some(l=>l.startsWith('[SIMULATED CAPABILITY] Organisation map')));
  assert.ok(report.labels.some(l=>l.startsWith('[DRILL KEY]')));
  assert.deepEqual(report.sections.drills.entries[0].receipts.map(r=>r.ledger),[5,9]);
  assert.equal(report.sections.drills.overdue,false);
});

test('a report without optional input says so rather than inventing it',async()=>{
  const report=await build({baseline:snap([1,1,1]),now:NOW});
  for(const k of ['fixes','firewall','drills','attestations','drift','org'])assert.equal(report.sections[k],null,k);
  assert.deepEqual(report.sections.structure,{basis:'not provided',loss:null,theft:null});
  assert.equal(report.labels.length,2);
  assert.match(report.labels[0],/^No device map or organisation map was provided/);
  assert.match(report.labels[1],/ledger numbers are left out/);
  assert.doesNotMatch(report.labels[0],/SIMULATED/);
  assert.equal(report.readiness.score,10);
  const mapped=await build({baseline:snap([1,1,1]),devices:[0,1,2],now:NOW});
  assert.equal(mapped.sections.structure.basis,'review device map');
  assert.match(mapped.labels[0],/^\[SIMULATED CAPABILITY\] Device map/);
  assert.equal(mapped.readiness.score,50);
});

test('the report holds no balance, amount or price and no full address unless asked',async()=>{
  const s=snap([1,1,1]);
  const input=full(s,{drift:drift(s,'high',`The signer ${keysOf(s)[1]} was added.`),
    firewall:[{...decision,reasons:[{level:'block',code:'x',text:`Keys ${keysOf(s)[2]} held`}]}]});
  assert.match(JSON.stringify(input),new RegExp(keysOf(s)[1]),'the input does carry the address');
  const report=await build(input);
  assert.equal(keysDeep(report).filter(k=>/balance|amount|price|usd|fiat|dollar|xlm/i.test(k)).length,0);
  assert.equal(report.account,null);
  assert.doesNotMatch(JSON.stringify(report),address);
  const named=await build({...input,options:{account:true}});
  assert.equal(named.account,s.address);
  assert.notEqual(named.hash,report.hash);
  assert.equal(JSON.stringify(named).match(new RegExp(address,'g')).length,1);
});

test('free text from other modules never reaches the report, only codes, levels and checked facts',async()=>{
  const s=snap([1,1,1]), leak='Home domain changed from acme.com to evil.example; signer GABC…WXYZ; USDC:GBBD…47LA';
  const input=full(s,{drift:drift(s,'high',leak),firewall:[{...decision,reasons:[{level:'warn',code:'single-point',text:leak}]}]});
  const report=await build(input), json=JSON.stringify(report);
  for(const secret of ['acme.com','evil.example','GABC','WXYZ','USDC','47LA'])assert.ok(!json.includes(secret),secret);
  assert.deepEqual(report.sections.drift.alerts,[{code:'home-domain',severity:'high'}]);
  assert.deepEqual(report.sections.firewall[0].reasons,[{level:'warn',code:'single-point'}]);
  const alert=extra=>({...drift(s),alerts:[{code:'home-domain',severity:'medium',...extra}]});
  const namespaced=await build({baseline:s,drift:alert({code:'structure:single-point'}),now:NOW});
  assert.deepEqual(namespaced.sections.drift.alerts,[{code:'structure:single-point',severity:'medium'}]);
  for(const code of ['Home domain acme.com','',`signer-${'x'.repeat(40)}`,'A-b',7,undefined,'structure:',':x','a:b:c','structure::x','structure:A']){
    await assert.rejects(build({baseline:s,drift:alert({code}),now:NOW}),/Invalid drift report/,String(code));
    await assert.rejects(build({baseline:s,firewall:[{verdict:'warn',reasons:[{level:'warn',code}]}],now:NOW}),/Invalid firewall record/,String(code));
  }
  const view=extra=>({...drift(s),baseline:{ledger:90,observed:'2026-12-18T00:00:00.000Z',version:2},...extra});
  for(const bad of [{baseline:{ledger:90,observed:'acme.com',version:2}},{baseline:{ledger:90,observed:'2026-12-18T00:00:00.000Z',version:'2'}},
    {baseline:{ledger:1.5,observed:'2026-12-18T00:00:00.000Z',version:2}},{baseline:{ledger:0,observed:'2026-12-18T00:00:00.000Z',version:2}},
    {current:{ledger:'100',observed:'2026-12-19T00:00:00.000Z'}},{current:{ledger:100,observed:{text:'x'}}}]){
    await assert.rejects(build({baseline:s,drift:view(bad),now:NOW}),/Invalid drift report/,JSON.stringify(bad));
  }
  for(const issued of ['acme.com',7,{},'2026-12-01'])await assert.rejects(
    build({baseline:s,attestations:fresh(s).map(f=>({...f,issued})),now:NOW}),/Invalid attestation record/,String(issued));
});

test('fixes are listed in plain words, at most three',async()=>{
  const s=snap([1,1,1]), devices=[0,0,1];
  const found=fixes(s,devices,keysOf(s));
  assert.ok(found.length>0);
  const report=await build({baseline:s,devices,fixes:[...found,...found,...found,...found],now:NOW});
  assert.equal(report.sections.fixes.length,Math.min(3,found.length*4));
  for(const f of report.sections.fixes){
    assert.ok(f.changes.length>0&&f.resolves.length>0);
    for(const text of [...f.changes,...f.resolves])assert.match(text,/^[A-Z][^]*\.$/);
    assert.doesNotMatch(JSON.stringify(f),address);
  }
  assert.match(JSON.stringify(report.sections.fixes),/Change the (payment|key-change) threshold|Change the weight of signer|Move signer|Add a signer/);
  assert.ok(report.labels.some(l=>/Fix plans are proposals/.test(l)));
  await assert.rejects(build({baseline:s,fixes:[{changes:[{type:'drain'}],resolves:[]}],now:NOW}),/Invalid fix/);
  await assert.rejects(build({baseline:s,fixes:{}}),/Invalid fix/);
});

test('structure sections come from compile() on the report\'s own partitions',async()=>{
  const s=snap([1,1,1]);
  const report=await build({baseline:s,devices:[0,0,1],now:NOW});
  const direct=compile(s,[0,0,1]);
  assert.equal(report.sections.structure.theft.payments.attackers,direct.payments.attackers);
  assert.equal(report.sections.structure.theft.payments.singleTheftPoints,1);
  assert.equal(report.sections.structure.loss.changes.singleLossPoints,direct.changes.singlePoints.lockout.length);
  const stale=await build({baseline:s,devices:[0,1,2],now:NOW,structure:{theft:{}},compiled:direct});
  assert.equal(stale.sections.structure.theft.payments.singleTheftPoints,0,'caller-supplied verdicts are ignored');
  const byOrg=await build({baseline:s,org:summary(s),now:NOW});
  assert.equal(byOrg.sections.structure.basis,'organisation map');
});

test('input boundaries are explicit',async()=>{
  const s=snap([1,1,1]);
  await assert.rejects(build(),/baseline is required/);
  await assert.rejects(build({baseline:{...s,network:'sample'}}),/public network or testnet/);
  await assert.rejects(build({baseline:{...s,ledger:0}}),/public network or testnet/);
  await assert.rejects(build({baseline:{...s,ledger:1.5}}),/public network or testnet/);
  await assert.rejects(build({baseline:s,now:NaN}),/Invalid time/);
  await assert.rejects(build({baseline:s,options:{names:true}}),/person labels are not exported/);
  await assert.rejects(build({baseline:s,options:{account:'yes'}}),/true or false/);
  await assert.rejects(build({baseline:s,firewall:[{verdict:'maybe',reasons:[]}],now:NOW}),/Invalid firewall record/);
  await assert.rejects(build({baseline:s,drift:{...drift(s),alerts:[{code:'x',severity:'loud',text:'x'}]},now:NOW}),/Invalid drift report|severity does not match/);
  await assert.rejects(build({baseline:s,org:{...summary(s),scenarios:[{kind:'other',keys:[]}]},now:NOW}),/Invalid organisation summary/);
  await assert.rejects(build({baseline:s,attestations:fresh(s).map(f=>({...f,origin:'web'})),now:NOW}),/Invalid attestation record/);
  await assert.rejects(build({baseline:s,drills:{version:1},now:NOW}),/drill log/);
});

test('the report keeps at most 20 firewall decisions, newest last, and 50 drift alerts, worst first',async()=>{
  const s=snap([1,1,1]);
  const firewall=Array.from({length:25},(_,i)=>({verdict:'warn',reasons:[{level:'warn',code:'n'+i,text:'x'}]}));
  const alerts=Array.from({length:60},(_,i)=>({code:'a'+i,severity:'info',text:'x'}));
  const report=await build({baseline:s,firewall,drift:{...drift(s,'info'),alerts},now:NOW});
  assert.equal(report.sections.firewall.length,20);
  assert.equal(report.sections.firewall[19].reasons[0].code,'n24');
  assert.equal(report.sections.drift.alerts.length,50);
  assert.equal(report.sections.drift.alertCount,60);
  assert.equal(report.sections.drift.alerts[0].code,'a0');
});

test('canonical JSON sorts keys at every depth and refuses what JSON cannot say exactly',()=>{
  assert.equal(canonical({b:[{y:1,x:2}],a:null,c:'é"'}),'{"a":null,"b":[{"x":2,"y":1}],"c":"é\\""}');
  assert.equal(canonical({b:1,a:2}),canonical({a:2,b:1}));
  for(const bad of [NaN,Infinity,-Infinity,undefined,()=>1,10n,Symbol('x'),new Date(),new Map(),{a:undefined},[undefined],{a:[NaN]}]){
    assert.throws(()=>canonical(bad),/hashed/,String(typeof bad));
  }
  assert.equal(canonical(Object.create(null)),'{}');
});

test('the hash ignores key order and its own field, and any other change breaks it',async()=>{
  const report=await build(full());
  assert.ok(await verifyReport(reversed(report)));
  assert.ok(await verifyReport(JSON.parse(JSON.stringify(report))));
  assert.equal(await hash(report),report.hash);
  assert.equal(await hash({...report,hash:'x'}),report.hash);
  for(const path of leaves(report)){
    const copy=structuredClone(report), parent=at(copy,path.slice(0,-1)), last=path.at(-1), old=parent[last];
    parent[last]=typeof old==='string'?old+'x':typeof old==='number'?old+1:typeof old==='boolean'?!old:'changed';
    assert.equal(await verifyReport(copy),false,'changing '+path.join('.')+' must fail');
  }
  const extra=structuredClone(report);
  extra.sections.extra=1;
  assert.equal(await verifyReport(extra),false);
  const fewer=structuredClone(report);
  delete fewer.sections.org;
  assert.equal(await verifyReport(fewer),false);
});

test('verifyReport refuses anything that is not a well-formed report',async()=>{
  const report=await build(full());
  for(const bad of [undefined,null,'text',[],{},{...report,hash:undefined},{...report,hash:'A'.repeat(64)},{...report,hash:'0'.repeat(63)},
    {...report,format:'other'},{...report,version:2},{...report,readiness:{...report.readiness,score:NaN}}]){
    assert.equal(await verifyReport(bad),false);
  }
});

test('the badge is a fixed template with only checked facts',async()=>{
  const report=await build(full());
  const svg=badge(report);
  assert.match(svg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
  assert.ok(svg.includes('Self-assessed'));
  assert.ok(svg.includes(`>${report.readiness.score}<tspan`));
  assert.ok(svg.includes(`readiness-v1 · 2026-12-20 · ${report.hash.slice(0,8)}`));
  assert.doesNotMatch(svg,address);
  assert.doesNotMatch(svg,/G[A-D][A-Z2-7]{3}…/);
  assert.doesNotMatch(svg,/<script|<foreignObject|href=|on\w+=|<image|style=/i);
  wellFormed(svg);
  const named=badge(await build(full(snap([1,1,1]),{options:{account:true}})),{account:true});
  assert.match(named,/G[A-D][A-Z2-7]{2}…[A-Z2-7]{4}</);
  assert.doesNotMatch(named,address);
  wellFormed(named);
  assert.throws(()=>badge(report,{account:true}),/does not include an account/);
  assert.throws(()=>badge(report,{account:1}),/true or false/);
});

// A tiny XML check: tags nest, attributes are quoted, text holds no stray angle brackets or ampersands.
function wellFormed(xml){
  const stack=[];
  for(const [,close,name,attrs,self] of xml.matchAll(/<(\/?)([a-zA-Z][\w:]*)((?:\s+[\w:-]+="[^"<&]*")*)\s*(\/?)>/g)){
    if(close){assert.equal(stack.pop(),name);}
    else if(!self)stack.push(name);
    assert.ok(attrs!==undefined);
  }
  assert.deepEqual(stack,[]);
  assert.equal(xml.replace(/<[^>]*>/g,'').match(/[<>&]/g),null);
}

test('the badge refuses reports whose facts do not match strict patterns',async()=>{
  const report=await build(full());
  const hostile=['<script>alert(1)</script>','"/><script>','&amp;',' ','',null,undefined,{},[]];
  for(const value of hostile){
    for(const change of [r=>({...r,generated:value}),r=>({...r,hash:value}),r=>({...r,network:value}),
      r=>({...r,readiness:{...r.readiness,score:value}}),r=>({...r,readiness:{...r.readiness,rubric:value}})]){
      assert.throws(()=>badge(change(report)),/Invalid evidence report/);
      assert.throws(()=>indexEntry(change(report)),/Invalid evidence report/);
    }
  }
  for(const score of [-1,101,50.5,NaN,'50']){
    assert.throws(()=>badge({...report,readiness:{...report.readiness,score}}),/Invalid evidence report/);
  }
  assert.throws(()=>badge({...report,account:'<b>'},{account:true}),/does not include an account/);
  assert.throws(()=>badge(null),/Invalid evidence report/);
});

test('the index entry carries the score and report hash only, for export',async()=>{
  const report=await build(full(snap([1,1,1]),{options:{account:true}}));
  assert.deepEqual(indexEntry(report),{format:'afterlight-index-entry',version:1,rubric:'readiness-v1',score:report.readiness.score,
    network:'test',date:'2026-12-20',reportHash:report.hash});
  assert.deepEqual(indexEntry(report,{account:true}),{...indexEntry(report),account:report.account});
  const plain=await build(full());
  assert.throws(()=>indexEntry(plain,{account:true}),/does not include an account/);
});

class Fake{
  constructor(tag,doc){Object.assign(this,{tag,ownerDocument:doc,children:[],dataset:{},className:'',own:''});}
  set textContent(v){this.own=String(v);this.children=[];}
  get textContent(){return this.own+this.children.map(c=>c.textContent).join('');}
  set innerHTML(v){throw Error('innerHTML is not allowed: '+v);}
  append(...n){this.children.push(...n);}
  prepend(...n){this.children.unshift(...n);}
  replaceChildren(...n){this.children=n;this.own='';}
  click(){this.onclick?.();}
}
const walk=(n,out=[])=>{out.push(n);n.children.forEach(c=>walk(c,out));return out;};
function page(){
  const doc={clicked:[],printed:0,createElement(tag){const n=new Fake(tag,doc);if(tag==='a')n.click=()=>doc.clicked.push(n);return n;},
    defaultView:{print(){doc.printed++;}}};
  return {doc,container:new Fake('div',doc)};
}
const settle=()=>new Promise(r=>setTimeout(r,60));

test('the evidence view shows the score, every criterion with its reason, labels and a hash check',async()=>{
  const {container}=page(), report=await build(full());
  renderEvidence(container,report);
  const nodes=walk(container), text=container.textContent;
  assert.ok(text.includes(`${report.readiness.score} / 100`));
  assert.ok(text.includes(report.disclaimer));
  assert.ok(text.includes(`SHA-256 ${report.hash}`));
  const rows=nodes.filter(n=>n.className==='evidence-criterion');
  assert.equal(rows.length,9);
  rows.forEach((row,i)=>{
    const c=report.readiness.criteria[i];
    assert.equal(row.dataset.status,c.status);
    assert.ok(row.textContent.includes(c.label)&&row.textContent.includes(c.why)&&row.textContent.includes(`${c.earned} / ${c.weight}`));
  });
  for(const label of report.labels)assert.ok(text.includes(label));
  assert.ok(nodes.some(n=>n.tag==='details'&&n.textContent.includes('"structure"')));
  await settle();
  assert.ok(text.includes('Checking')&&container.textContent.includes('The hash matches this content.'));
  const changed=page();
  renderEvidence(changed.container,{...report,ledger:report.ledger+1});
  await settle();
  assert.ok(changed.container.textContent.includes('The hash does not match this content'));
  assert.ok(walk(changed.container).filter(n=>/badge|index/.test(n.textContent)&&n.tag==='button').every(b=>b.disabled),
    'a changed report cannot be turned into a badge or index entry');
});

test('one clock serves the whole report when the caller gives none',async()=>{
  // The drill falls due between two reads of the clock; both halves must agree.
  const s=snap([1,1,1]), real=Date.now, due=Date.parse(dueAt(drills(),NOW).next);
  let tick=due-1;
  Date.now=()=>tick++;
  let report;
  try{report=await build({baseline:s,drills:drills()});}finally{Date.now=real;}
  const drill=report.readiness.criteria.find(c=>c.id==='drill-current');
  assert.equal(report.sections.drills.overdue,false);
  assert.equal(drill.status,'met');
});

test('the evidence downloads write only the report, the badge and the index entry',async()=>{
  const {doc,container}=page(), report=await build(full());
  renderEvidence(container,report);
  const buttons=walk(container).filter(n=>n.tag==='button'), box=walk(container).find(n=>n.type==='checkbox');
  assert.deepEqual(buttons.map(b=>b.textContent),['Download report (JSON)','Download badge (SVG)','Download index entry','Print']);
  assert.equal(box.disabled,true,'no account in the report, so no option to add one');
  assert.deepEqual(buttons.map(b=>!!b.disabled),[false,true,true,false],'badge and index entry wait for the hash check');
  await settle();
  assert.deepEqual(buttons.map(b=>!!b.disabled),[false,false,false,false]);
  const blobs=[], real=URL.createObjectURL;
  URL.createObjectURL=b=>{blobs.push(b);return 'blob:test';};
  try{for(const b of buttons.slice(0,3))b.click();}finally{URL.createObjectURL=real;}
  assert.deepEqual(doc.clicked.map(a=>a.download),['afterlight-evidence.json','afterlight-readiness.svg','afterlight-index-entry.json']);
  assert.deepEqual(JSON.parse(await blobs[0].text()),report);
  assert.equal(await blobs[1].text(),badge(report));
  assert.deepEqual(JSON.parse(await blobs[2].text()),indexEntry(report));
  buttons[3].click();
  assert.equal(doc.printed,1);
  const named=page(), withAccount=await build(full(snap([1,1,1]),{options:{account:true}}));
  renderEvidence(named.container,withAccount);
  await settle();
  const check=walk(named.container).find(n=>n.type==='checkbox');
  assert.equal(check.disabled,false);
  check.checked=true;
  URL.createObjectURL=b=>{blobs.push(b);return 'blob:test';};
  try{walk(named.container).filter(n=>n.tag==='button')[1].click();}finally{URL.createObjectURL=real;}
  assert.match(await blobs.at(-1).text(),/…/);
  assert.throws(()=>renderEvidence(container,{format:'other'}),/Not an evidence report/);
});

test('the evidence view builds nodes by text only',()=>{
  assert.doesNotMatch(readFileSync(new URL('../web/evidence-ui.mjs',import.meta.url),'utf8'),/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
});

test('property: random accounts build reports that verify, survive JSON and hide addresses',async()=>{
  const rand=rng(1220), pick=n=>Math.floor(rand()*n);
  for(let i=0;i<60;i++){
    const weights=Array.from({length:1+pick(6)},()=>[1,1,2,3,5][pick(5)]);
    const top=weights.reduce((n,w)=>n+w,0)+1;
    const s=snap(weights,pick(top),1+pick(top),1+pick(top));
    const n=keysOf(s).length, devices=Array.from({length:n},()=>pick(n));
    const report=await build({baseline:s,devices,attestations:fresh(s).map(f=>({...f,status:['fresh','stale','missing'][pick(3)]})),
      drift:drift(s,[null,'info','medium','high','critical'][pick(5)],`Key ${keysOf(s)[pick(n)]} moved.`),now:NOW+pick(1e9)});
    assert.ok(await verifyReport(report));
    assert.ok(await verifyReport(JSON.parse(JSON.stringify(report))));
    assert.doesNotMatch(JSON.stringify(report),address);
    assert.equal(report.readiness.score,report.readiness.criteria.reduce((a,c)=>a+c.earned,0));
    wellFormed(badge(report));
  }
});

test('verifyReport checks the format and version even when the hash was recomputed',async()=>{
  const report=await build(full());
  for(const change of [{format:'afterlight-other'},{version:2}]){
    const forged={...report,...change};
    forged.hash=await hash(forged);
    assert.equal(await verifyReport(forged),false);
  }
});

test('without the account opt-in the report carries no ledger number that could find the account (B-6)',async()=>{
  const s=snap([1,1,1]), report=await build(full(s));
  assert.equal(report.ledger,null);
  assert.deepEqual([report.sections.drift.baseline.ledger,report.sections.drift.current.ledger],[null,null]);
  assert.deepEqual(report.sections.drift.baseline.observed,'2026-12-01T00:00:00.000Z');
  assert.ok(await verifyReport(report));
  assert.match(badge(report),/Self-assessed/);
  const named=await build(full(s,{options:{account:true}}));
  assert.deepEqual([named.ledger,named.sections.drift.baseline.ledger,named.sections.drift.current.ledger],[100,90,100]);
  assert.ok(report.labels.some(l=>/structural settings .*can still identify/i.test(l)));
});

test('the badge names the network from a fixed set (B-5)',async()=>{
  const testnet=badge(await build(full())), pub=badge(await build(full(snap([1,1,1],1,2,2,{network:'public'}))));
  assert.match(testnet,/aria-label="[^"]*testnet[^"]*"/i);
  assert.match(testnet,/>Testnet</);
  assert.match(pub,/>Public network</);
  assert.match(pub,/aria-label="[^"]*public network[^"]*"/i);
  wellFormed(testnet);
  wellFormed(pub);
});
