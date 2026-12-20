import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {windowFor} from '../web/policy.mjs';
import {compile} from '../web/compiler.mjs';
import {domains,empty,load,parse,save,storageKey,summary} from '../web/org.mjs';

const keys=Array.from({length:22},(_,i)=>Keypair.fromRawEd25519Seed(Buffer.alloc(32,i+1)).publicKey());
const snap=(weights=[2,2,1,1,1],limits=[1,3,4],network='test')=>({address:keys[0],network,other:0,
  limits:{low_threshold:limits[0],med_threshold:limits[1],high_threshold:limits[2]},
  keys:weights.map((weight,i)=>({key:keys[i],type:'ed25519_public_key',weight}))});
const person=(id,status='active',label='Person '+id,role='Role')=>({id,label,role,status});
const hold=(i,personId,device,location,backup)=>({key:keys[i],person:personId,device,location,...backup===undefined?{}:{backup}});
const org=(people,holdings,network='test')=>({...empty(keys[0],network),people,holdings});
const storage=()=>({data:new Map(),getItem(k){return this.data.get(k)??null;},setItem(k,v){this.data.set(k,v);}});
const classes=a=>a.map(x=>a.map(y=>x===y));
function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}

test('an organisation is accepted only in its exact shape',()=>{
  const good=org([person('a'),person('b','departed','Bo','')],[hold(0,'a','Laptop','Home'),hold(1,'b','Phone','Office','Bank vault')]);
  assert.deepEqual(parse(good),good);
  assert.notEqual(parse(good),good);
  assert.deepEqual(parse(empty(keys[0],'public')),empty(keys[0],'public'));
  const label=n=>'x'.repeat(n);
  // Each case changes people alone, so no other rule can reject it.
  const P=people=>({...good,people,holdings:[]});
  const bad=[
    ['extra top key',{...good,extra:1}],['format',{...good,format:'x'}],['version',{...good,version:2}],
    ['account',{...good,account:'GAAA'}],['network',{...good,network:'sample'}],['people not list',P({})],
    ['person extra key',P([{...good.people[0],email:'a@b'}])],['person id',P([person('a b')])],
    ['person id long',P([person(label(33))])],['person status',P([person('a','gone')])],
    ['duplicate person',P([person('a'),person('a')])],['empty label',P([person('a','active','')])],
    ['blank label',P([person('a','active','   ')])],['long label',P([person('a','active',label(65))])],
    ['long role',P([person('a','active','A',label(65))])],
    ['control char',P([person('a','active','A\nB')])],['tab',P([person('a','active','A\tB')])],
    ['bidi override',P([person('a','active','A\u202eB')])],['line separator',P([person('a','active','A\u2028B')])],
    ['zero width',P([person('a','active','A\u200bB')])],
    ['too many people',P(Array.from({length:51},(_,i)=>person('p'+i)))],
    ['unresolved person',{...good,holdings:[hold(0,'zzz','L','H')]}],['holding key',{...good,holdings:[{...hold(0,'a','L','H'),key:'GAAA'}]}],
    ['holding extra',{...good,holdings:[{...hold(0,'a','L','H'),owner:'x'}]}],['no device',{...good,holdings:[{key:keys[0],person:'a',location:'H'}]}],
    ['empty device',{...good,holdings:[hold(0,'a','','H')]}],['bad backup',{...good,holdings:[hold(0,'a','L','H','')]}],
    ['undefined backup',{...good,holdings:[{...hold(0,'a','L','H'),backup:undefined}]}],
    ['duplicate key',{...good,holdings:[hold(0,'a','L','H'),hold(0,'b','M','I')]}],
    ['too many holdings',{...good,holdings:Array.from({length:22},(_,i)=>hold(i,'a','L'+i,'H'+i))}],
    ['null',null],['array',[]],['text','x'],
  ];
  for(const [why,value] of bad)assert.throws(()=>parse(value),/organisation details are invalid/,why);
  assert.equal(parse(org([person('a','active',label(64),label(64))],[])).people[0].label.length,64);
  assert.equal(parse(org([person('a','active','日本語 ✓')],[])).people[0].label,'日本語 ✓');
});

// Equal weights are ordered by address, so describe results by key index, not position.
const order=net=>assess(net).signers.map(x=>keys.indexOf(x.key));
const groups=(net,d)=>{
  const by=new Map();
  order(net).forEach((k,p)=>by.set(d[p],[...by.get(d[p])??[],k]));
  return [...by.values()].map(g=>g.sort((x,y)=>x-y)).sort((x,y)=>x[0]-y[0]);
};
const ix=list=>list.map(k=>keys.indexOf(k)).sort((x,y)=>x-y);

test('keys sharing a person, device or place fail together; stolen backups also link keys',()=>{
  const net=snap();
  const people=[person('a'),person('b'),person('c'),person('d')];
  const split=(holdings)=>{
    const {loss,theft}=domains(org(people,holdings),net);
    return {loss:groups(net,loss),theft:groups(net,theft)};
  };
  const alone=[[0],[1],[2],[3],[4]];
  // Nothing recorded: every key stands alone.
  assert.deepEqual(split([]),{loss:alone,theft:alone});
  // Same person.
  assert.deepEqual(split([hold(0,'a','D0','L0'),hold(1,'a','D1','L1')]).loss,[[0,1],[2],[3],[4]]);
  // Same device or place; names match without regard to case or spacing.
  assert.deepEqual(split([hold(0,'a','Laptop','L0'),hold(2,'b','  laptop ','L2')]).loss,[[0,2],[1],[3],[4]]);
  assert.deepEqual(split([hold(1,'a','D1','Home  office'),hold(3,'b','D3','HOME OFFICE')]).loss,[[0],[1,3],[2],[4]]);
  // Compatibility forms of the same text are one name.
  assert.deepEqual(split([hold(0,'a','Laptop','L0'),hold(1,'b','\uff2c\uff41\uff50\uff54\uff4f\uff50','L1')]).loss,[[0,1],[2],[3],[4]]);
  // A device name and a place name do not meet.
  assert.deepEqual(split([hold(0,'a','Home','L0'),hold(1,'b','D1','home')]).loss,alone);
  // Links chain: 0-1 by person, 1-2 by device, 2-3 by place.
  assert.deepEqual(split([hold(0,'a','D0','L0'),hold(1,'a','D1','L1'),hold(2,'b','D1','L2'),hold(3,'c','D3','L2')]).loss,[[0,1,2,3],[4]]);
  // A backup place links keys for theft only.
  const backup=split([hold(0,'a','D0','Home','Vault'),hold(1,'b','D1','Vault')]);
  assert.deepEqual(backup.loss,alone);
  assert.deepEqual(backup.theft,[[0,1],[2],[3],[4]]);
  const both=split([hold(0,'a','D0','Home','Vault'),hold(1,'b','D1','Office','vault')]);
  assert.deepEqual(both.loss,alone);
  assert.deepEqual(both.theft,[[0,1],[2],[3],[4]]);
  // Domains are numbered by first appearance in assess() order.
  const {loss}=domains(org(people,[hold(4,'a','D','L'),hold(0,'b','D','M')]),net);
  assert.equal(loss[0],0);
  loss.forEach((d,i)=>assert.ok(d<=Math.max(-1,...loss.slice(0,i))+1));
});

test('domains refuse another account or network and ignore holdings of keys that left',()=>{
  const net=snap(),o=org([person('a')],[hold(0,'a','D','L'),hold(7,'a','D2','L2')]);
  assert.throws(()=>domains(o,{...net,network:'public'}),/different account or network/);
  assert.throws(()=>domains(o,{...net,address:keys[1]}),/different account or network/);
  assert.throws(()=>domains(o,{...net,network:'sample'}),/different account or network/);
  assert.throws(()=>domains({...o,extra:1},net),/invalid/);
  assert.equal(new Set(domains(o,net).loss).size,5);
  assert.equal(new Set(domains(o,snap([2,2,1,1,1,0])).loss).size,5);
});

// An independent reference: pairwise relation, then transitive closure.
function reference(net,o,backups){
  const active=assess(net).signers.map(s=>s.key),h=new Map(o.holdings.map(x=>[x.key,x]));
  const norm=v=>v.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  const places=x=>[norm(x.location),...backups&&'backup' in x?[norm(x.backup)]:[]];
  const n=active.length,rel=active.map(()=>Array(n).fill(false));
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const a=h.get(active[i]),b=h.get(active[j]);
    rel[i][j]=i===j||Boolean(a&&b&&(a.person===b.person||norm(a.device)===norm(b.device)||places(a).some(p=>places(b).includes(p))));
  }
  for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)rel[i][j]||=rel[i][k]&&rel[k][j];
  return rel;
}

test('domains equal an independent closure, nest as theft over loss, and satisfy the compiler (seeded property)',()=>{
  const rand=rng(5),pick=n=>Math.floor(rand()*n);
  const names=['Home','Office','Bank','Phone','laptop','LAPTOP ','Safe','Cloud'];
  for(let round=0;round<250;round++){
    const count=1+pick(8),weights=Array.from({length:count},()=>1+pick(4));
    const total=weights.reduce((a,b)=>a+b,0);
    const net=snap(weights,[1,1+pick(total),1+pick(total)]);
    const people=Array.from({length:1+pick(4)},(_,i)=>person('p'+i));
    const holdings=net.keys.flatMap((k,i)=>rand()<.8?[{...hold(i,'p'+pick(people.length),names[pick(8)],names[pick(8)]),
      ...rand()<.5?{backup:names[pick(8)]}:{}}]:[]);
    const o=org(people,holdings);
    const {loss,theft}=domains(o,net);
    assert.deepEqual(classes(loss),reference(net,o,false),'loss');
    assert.deepEqual(classes(theft),reference(net,o,true),'theft');
    const n=loss.length;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(loss[i]===loss[j])assert.equal(theft[i],theft[j]);
    for(const d of [loss,theft]){
      assert.ok(d.every(x=>Number.isInteger(x)&&x>=0&&x<n));
      assert.deepEqual([...new Set(d)],[...new Set(d)].sort((a,b)=>a-b),'numbered by first appearance');
      assert.doesNotThrow(()=>windowFor(net,d));
    }
    const lossReport=compile(net,loss),theftReport=compile(net,theft);
    if(!lossReport.tooLarge)assert.equal(lossReport.devices.length,new Set(loss).size);
    if(!theftReport.tooLarge)assert.equal(theftReport.devices.length,new Set(theft).size);
  }
});

test('a shared backup place turns two safe-looking devices into one attack target',()=>{
  // Two keys held in one vault copy: the attack minimum falls from two devices to one.
  const net=snap([1,1,1],[1,2,3]);
  const o=org([person('a'),person('b'),person('c')],[hold(0,'a','D0','Home','Vault'),hold(1,'b','D1','Office','Vault'),hold(2,'c','D2','Cabin')]);
  const {loss,theft}=domains(o,net);
  const lost=compile(net,loss).payments,stolen=compile(net,theft).payments;
  assert.deepEqual(lost.singlePoints,{lockout:[],attack:[]});
  assert.equal(lost.attackers,2);
  assert.equal(stolen.attackers,1);
  assert.equal(stolen.singlePoints.attack.length,1);
});

test('departed and stale scenarios read assess() for the team without them and for them alone',()=>{
  const net=snap();
  const o=org([person('a'),person('b','departed'),person('c','leave'),person('d','departed')],
    [hold(0,'a','D0','L0'),hold(1,'b','D1','L1'),hold(2,'c','D2','L2'),hold(3,'d','D3','L3')]);
  const fresh=[{signer:keys[0],status:'fresh'},{signer:keys[2],status:'stale'},{signer:keys[3],status:'missing'},{signer:keys[4],status:'stale'}];
  const s=summary(o,net,fresh);
  assert.deepEqual(ix(s.unmapped),[4]);
  assert.deepEqual(ix(s.departedActive),[1,3]);
  assert.deepEqual(s.scenarios.map(x=>[x.id,x.kind,ix(x.keys)]),[['departed','departed',[1,3]],['stale','stale',[2,4]]]);
  const all=assess(net).signers.map(x=>x.key);
  for(const sc of s.scenarios){
    const team=assess(net,sc.keys),alone=assess(net,all.filter(k=>!sc.keys.includes(k)));
    assert.deepEqual(sc.team,{low:team.low.canAuthorize,payments:team.payments.canAuthorize,changes:team.changes.canAuthorize});
    assert.deepEqual(sc.alone,{payments:alone.payments.canAuthorize,changes:alone.changes.canAuthorize});
  }
  // Departed keys b (2) and d (1): the rest hold 2+1+1 = 4, enough for payments (3) and changes (4); the pair alone holds 3.
  assert.deepEqual(s.scenarios[0].team,{low:true,payments:true,changes:true});
  assert.deepEqual(s.scenarios[0].alone,{payments:true,changes:false});
  // Stale keys c (1) and e (1): the rest hold 2+2+1 = 5.
  assert.deepEqual(s.scenarios[1].team,{low:true,payments:true,changes:true});
  assert.deepEqual(s.scenarios[1].alone,{payments:false,changes:false});
  assert.deepEqual({loss:s.loss,theft:s.theft},domains(o,net));
});

test('no scenarios appear without departed people or stale keys, and a missing key is not stale',()=>{
  const net=snap(),o=org([person('a'),person('c','leave')],[hold(0,'a','D','L'),hold(1,'c','D2','L2')]);
  assert.deepEqual(summary(o,net).scenarios,[]);
  assert.deepEqual(summary(o,net,[{signer:keys[0],status:'fresh'},{signer:keys[1],status:'missing'}]).scenarios,[]);
  const all=summary(org([person('x','departed')],assess(net).signers.map((s,i)=>hold(keys.indexOf(s.key),'x','D'+i,'L'+i))),net);
  assert.deepEqual(all.scenarios[0].team,{low:false,payments:false,changes:false});
  assert.deepEqual(all.scenarios[0].alone,{payments:true,changes:true});
  assert.deepEqual(all.unmapped,[]);
  // A departed person's key that is no longer active is ignored.
  const gone=org([person('x','departed')],[hold(9,'x','D','L')]);
  assert.deepEqual(summary(gone,net).departedActive,[]);
});

test('summary refuses freshness that does not belong to the account',()=>{
  const net=snap(),o=org([person('a')],[]);
  for(const bad of [[{signer:keys[9],status:'stale'}],[{signer:keys[0],status:'old'}],[null],{},'x',[{status:'stale'}]])
    assert.throws(()=>summary(o,net,bad),/Freshness does not match/);
  assert.throws(()=>summary({...o,people:[person('a'),person('a')]},net),/invalid/);
});

test('scenarios equal direct assess() calls on random layouts (seeded property)',()=>{
  const rand=rng(21),pick=n=>Math.floor(rand()*n);
  for(let round=0;round<150;round++){
    const count=2+pick(7),weights=Array.from({length:count},()=>1+pick(5));
    const total=weights.reduce((a,b)=>a+b,0);
    const net=snap(weights,[1,1+pick(total),1+pick(total)]);
    const people=Array.from({length:3},(_,i)=>person('p'+i,['active','departed','leave'][pick(3)]));
    const o=org(people,net.keys.flatMap((k,i)=>rand()<.7?[hold(i,'p'+pick(3),'D'+pick(4),'L'+pick(4))]:[]));
    const fresh=net.keys.flatMap(k=>rand()<.6?[{signer:k.key,status:['fresh','stale','missing'][pick(3)]}]:[]);
    const s=summary(o,net,fresh);
    const all=assess(net).signers.map(x=>x.key);
    const departed=new Set(o.holdings.filter(h=>o.people.find(p=>p.id===h.person).status==='departed').map(h=>h.key));
    assert.deepEqual(s.departedActive,all.filter(k=>departed.has(k)));
    const stale=new Set(fresh.filter(f=>f.status==='stale').map(f=>f.signer));
    for(const [kind,set] of [['departed',departed],['stale',stale]]){
      const gone=all.filter(k=>set.has(k)),found=s.scenarios.find(x=>x.kind===kind);
      if(!gone.length){assert.equal(found,undefined);continue;}
      assert.deepEqual(found.keys,gone);
      const team=assess(net,gone),alone=assess(net,all.filter(k=>!set.has(k)));
      assert.equal(found.team.payments,team.payments.canAuthorize);
      assert.equal(found.team.changes,team.changes.canAuthorize);
      assert.equal(found.alone.payments,alone.payments.canAuthorize);
      assert.equal(found.alone.changes,alone.changes.canAuthorize);
    }
  }
});

test('saved organisation details are validated on both sides',()=>{
  const store=storage(),o=org([person('a')],[hold(0,'a','D','L','B')]);
  assert.equal(load(store),null);
  save(o,store);
  assert.deepEqual(load(store),o);
  assert.throws(()=>save({...o,extra:1},store),/invalid/);
  for(const raw of ['nope',JSON.stringify({...o,people:[person('a'),person('a')]}),JSON.stringify({...o,account:keys[1].slice(0,-1)+'A'})]){
    store.setItem(storageKey,raw);
    assert.throws(()=>load(store),/saved organisation details are invalid/);
  }
});

// A just-enough DOM: no markup parsing, so anything that is not text or a property cannot appear.
class El{
  constructor(tag){Object.assign(this,{tag,children:[],attrs:{},handlers:{},className:'',own:'',value:'',disabled:false});}
  set textContent(v){this.children=[];this.own=String(v);}
  get textContent(){return this.own+this.children.map(c=>c.textContent).join('');}
  append(...nodes){for(const n of nodes)this.children.push(typeof n==='string'?Object.assign(new El('#text'),{own:n}):n);}
  replaceChildren(...nodes){this.children=[];this.own='';this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(t,f){(this.handlers[t]??=[]).push(f);}
  fire(t){for(const f of this.handlers[t]??[])f();}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
}
const find=(root,tag,text)=>root.all().filter(e=>e.tag===tag&&(text===undefined||e.textContent===text));
// The control inside the <label> whose text starts with `name`, in the nth matching label.
const control=(root,name,n=0)=>root.all().filter(e=>e.tag==='label'&&e.own.startsWith(name+' '))[n].children[0];
async function render(view,on){
  const {renderOrg}=await import('../web/org-ui.mjs');
  const had=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:{createElement:t=>new El(t)}});
  try{const box=new El('div');renderOrg(box,view,on);return box;}
  finally{if(had)Object.defineProperty(globalThis,'document',had);else delete globalThis.document;}
}

test('the organisation panel shows hostile labels as plain text and lists the risks it knows',async()=>{
  const net=snap(),hostile='<img src=x onerror=alert(1)>';
  const o=org([person('a','active',hostile,'<b>CTO</b>'),person('b','departed','Bo')],
    [hold(0,'a',hostile,'<script>x</script>'),hold(1,'b','Phone','Office')]);
  const summ=summary(o,net,[{signer:keys[2],status:'stale'}]);
  const box=await render({org:o,signers:assess(net).signers,summary:summ},{change(){}});
  assert.equal(find(box,'img').length+find(box,'script').length+find(box,'b').length,0);
  assert.ok(find(box,'option').some(e=>e.textContent===hostile));
  assert.ok(box.all().some(e=>e.tag==='input'&&e.value===hostile));
  const text=box.textContent;
  assert.match(text,/3 active keys? with no recorded holder|2 active keys with no recorded holder/);
  assert.match(text,/Held by departed people: /);
  assert.match(text,/If the keys of departed people .* are gone, the remaining team can pay and can change signers/);
  assert.match(text,/If keys with no recent attestation .* are gone/);
  assert.equal(find(box,'li').filter(e=>e.className==='warn').length,1);
  const bare=await render({org:o,signers:assess(net).signers,summary:null,notice:'saved'},{change(){}});
  assert.equal(find(bare,'ul').length,0);
  const calm=await render({org:org([person('a')],[hold(0,'a','D','L')]),signers:assess(net).signers,
    summary:summary(org([person('a')],assess(net).signers.map((s,i)=>hold(keys.indexOf(s.key),'a','D'+i,'L'+i))),net)},{change(){}});
  assert.doesNotMatch(calm.textContent,/Held by departed|no recorded holder|If /);
  assert.match(bare.textContent,/saved/);
});

test('each valid edit emits a complete new organisation and incomplete rows emit nothing',async()=>{
  const net=snap(),signers=assess(net).signers,sent=[];
  const o=org([person('a'),person('b')],[hold(1,'a','Laptop','Home')]);
  const box=await render({org:o,signers,summary:null},{change:next=>sent.push(next)});
  // People.
  const name=control(box,'Name');
  name.value='Renamed';name.fire('change');
  assert.equal(sent.at(-1).people[0].label,'Renamed');
  assert.equal(sent.at(-1).people[1].label,'Person b');
  control(box,'Status',1).value='departed';control(box,'Status',1).fire('change');
  assert.equal(sent.at(-1).people[1].status,'departed');
  control(box,'Role').value='Lead';control(box,'Role').fire('change');
  assert.equal(sent.at(-1).people[0].role,'Lead');
  assert.deepEqual(parse(sent.at(-1)).people.map(p=>p.id),['a','b']);
  // Removing a person removes the keys they held.
  find(box,'button','Remove')[0].fire('click');
  assert.deepEqual(sent.at(-1).people.map(p=>p.id),['b']);
  assert.deepEqual(sent.at(-1).holdings,[]);
  // Adding picks the first free id.
  find(box,'button','Add person')[0].fire('click');
  assert.deepEqual(sent.at(-1).people.map(p=>p.id),['a','b','p1']);
  const withP1=org([person('p1'),person('p3')],[]);
  const again=await render({org:withP1,signers,summary:null},{change:next=>sent.push(next)});
  find(again,'button','Add person')[0].fire('click');
  assert.deepEqual(sent.at(-1).people.map(p=>p.id),['p1','p3','p2']);
  const full=org(Array.from({length:50},(_,i)=>person('q'+i)),[]);
  assert.equal(find(await render({org:full,signers,summary:null},{change(){}}),'button','Add person')[0].disabled,true);
  // Holdings: the first row of the layout is the first signer in assess() order.
  const before=sent.length,row=signers.findIndex(s=>s.key===keys[2]);
  const person_=control(box,'Person',row),device=control(box,'Device',row),place=control(box,'Place',row),backup=control(box,'Backup place',row);
  person_.value='b';person_.fire('change');
  assert.equal(sent.length,before,'a person alone is not a holding');
  assert.match(box.textContent,/Choose a person and fill in the device and place/);
  device.value=' Phone ';device.fire('change');
  assert.equal(sent.length,before);
  place.value='Cabin';place.fire('change');
  assert.deepEqual(sent.at(-1).holdings.find(h=>h.key===keys[2]),{key:keys[2],person:'b',device:'Phone',location:'Cabin'});
  assert.equal(sent.at(-1).holdings.find(h=>h.key===keys[1]).device,'Laptop');
  backup.value='Bank';backup.fire('change');
  assert.equal(sent.at(-1).holdings.find(h=>h.key===keys[2]).backup,'Bank');
  assert.doesNotThrow(()=>parse(sent.at(-1)));
  // Clearing a mapped row removes its holding.
  const held=signers.findIndex(s=>s.key===keys[1]);
  for(const [name,value] of [['Person',''],['Device',''],['Place',''],['Backup place','']]){
    const c=control(box,name,held);c.value=value;c.fire('change');
  }
  assert.equal(sent.at(-1).holdings.some(h=>h.key===keys[1]),false);
});
