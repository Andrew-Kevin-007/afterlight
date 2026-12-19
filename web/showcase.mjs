import {assess} from './scenarios.mjs';
import {customPolicy} from './policy.mjs';
import {compile,fixes,maxDevices} from './compiler.mjs';
import {check} from './firewall.mjs';
import {plan} from './remedy.mjs';

// Landing-page examples. Every verdict, number and reason below comes from
// compile(), fixes(), check() or plan() at run time; this file only words them.
const $=id=>document.getElementById(id);
function el(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  return node;
}
const fmt=n=>n.toLocaleString('en-US');
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const both=list=>list.length>1?list.slice(0,-1).join(', ')+' and '+list.at(-1):list[0];
const actions=['payments','changes'];
const verbs={payments:'pay',changes:'change keys'};
const places=['laptop','phone','hardware key'];
const place=d=>places[d]??'new device';
const title=s=>s[0].toUpperCase()+s.slice(1);
const thresholds={low_threshold:'source',med_threshold:'payment',high_threshold:'key-change'};
const roles=['Finance','Operations','Backup'];

// The same 2-of-3 treasury drives sections 1 and 3; section 2 lowers its
// payment threshold to show a fix. All three use the same fictional keys.
const treasury=customPolicy([1,1,1],1,2,2);
const keys=assess(treasury).signers.map(s=>s.key);
const role=key=>roles[keys.indexOf(key)]??'a new signer';
const own=[0,1,2];

for(const node of document.querySelectorAll('[data-engine="limit"]'))node.textContent=fmt(2**maxDevices);

// 1. Interactive layout: move each key between three devices.
const devices=[0,0,1];
const form=$('layout');
roles.forEach((name,i)=>{
  const set=el('fieldset','key');
  set.append(el('legend','',name));
  const options=el('div','segmented');
  places.forEach((device,d)=>{
    const option=el('label');
    const input=el('input');
    Object.assign(input,{type:'radio',name:'key'+i,value:String(d),checked:devices[i]===d});
    option.append(input,el('span','',title(device)));
    options.append(option);
  });
  set.append(options);
  $('map').before(set);
});
form.addEventListener('change',({target})=>{
  devices[Number(target.name.slice(3))]=Number(target.value);
  simulate();
});

function figure(value,label,good){
  const box=el('div');
  box.dataset.tone=good?'good':'bad';
  box.append(el('dt','',label),el('dd','',value===null?'None':String(value)));
  return box;
}
function list(heading,items,empty){
  const box=el('div');
  const ul=el('ul');
  for(const item of items.length?items:[empty])ul.append(typeof item==='string'?el('li','',item):item);
  box.append(el('h3','',heading),ul);
  return box;
}

function simulate(){
  const r=compile(treasury,devices);
  // device -> kind -> actions, from both actions' single points.
  const points=new Map();
  for(const action of actions)for(const kind of ['lockout','attack'])for(const d of r[action].singlePoints[kind]){
    if(!points.has(d))points.set(d,{lockout:[],attack:[]});
    points.get(d)[kind].push(action);
  }
  const counts=actions.map(a=>r[a].attackers).filter(n=>n!==null);
  const attackers=counts.length?Math.min(...counts):null;
  const broken=r.survives===null||points.size>0;
  $('bench').dataset.verdict=broken?'broken':'holds';
  const weak=[...points.keys()].map(d=>'the '+place(d));
  $('verdict').textContent=r.survives===null?'An action is out of reach even with every device.':
    broken?title(both(weak))+(weak.length>1?' are single points':' is a single point')+' of failure.':
    'Any '+(r.survives===1?'one':r.survives)+' device can go missing. No single point of failure.';

  $('figures').replaceChildren(
    figure(r.survives,'Devices the team can lose',r.survives>0),
    figure(attackers,'Stolen devices an attacker needs',attackers===null||attackers>1),
    figure(points.size,'Single points of failure',!points.size));

  const paths=new Map();
  for(const action of actions)for(const set of r[action].minimalAttacks){
    const id=set.join();
    if(!paths.has(id))paths.set(id,{set,actions:[]});
    paths.get(id).actions.push(verbs[action]);
  }
  const pathItems=[...paths.values()].map(({set,actions:can})=>{
    const li=el('li','path');
    const chips=el('span','chips');
    set.forEach((d,i)=>chips.append(...(i?[el('em','','+')]:[]),el('b','',title(place(d)))));
    li.append(chips,el('span','','can '+both(can)));
    return li;
  });
  const pointItems=[...points].flatMap(([d,{lockout,attack}])=>[
    ...lockout.length?['Losing the '+place(d)+' alone stops the team being able to '+both(lockout.map(a=>verbs[a]))+'.']:[],
    ...attack.length?['Stealing the '+place(d)+' alone lets an attacker '+both(attack.map(a=>verbs[a]))+'.']:[]]);
  $('rail').replaceChildren(
    list('Minimal attack paths',pathItems,'No set of stolen devices is enough.'),
    list('Single points',pointItems,'No single device can lock the team out or let an attacker in.'),
    ...r.impossible?[el('p','impossible','No single threshold blocks every stolen device and still works after any one loss with this layout. Changing thresholds alone cannot fix it.')]:[]);

  // Which keys sit on each device, and whether that device alone breaks the treasury.
  const rows=places.map((device,d)=>{
    const held=roles.filter((_,i)=>devices[i]===d);
    const row=el('li');
    if(held.length)row.dataset.tone=points.has(d)?'bad':'good';
    row.append(el('b','',title(device)),el('span','',held.join(' · ')||'No keys'),
      el('small','',held.length?points.has(d)?'Single point':'Not a single point':''));
    return row;
  });
  const map=el('ul');
  map.append(...rows);
  $('map').replaceChildren(el('h3','','On each device'),map);

  const {payments,changes}=assess(treasury);
  $('checked').textContent=payments.required+' of '+keys.length+' to pay · '+changes.required+' of '+keys.length+
    ' to change keys · '+fmt(2**r.devices.length)+' combinations checked';
}
simulate();

// 2. Fixes for a treasury where any one key can pay.
function changeText(c){
  if(c.type==='threshold')return 'Set the '+thresholds[c.field]+' threshold from '+c.from+' to '+c.to+'.';
  if(c.type==='weight')return 'Change the weight of '+role(c.key)+' from '+c.from+' to '+c.to+'.';
  if(c.type==='add')return 'Add a new signer with weight '+c.weight+' on its own device.';
  return 'Move '+role(c.key)+' to its own device. A physical step, no transaction.';
}
const camel=field=>field.replace(/_(\w)/g,(_,c)=>c.toUpperCase());
const short=key=>key.slice(0,4)+'…'+key.slice(-4);
function operationLines(p){
  return p.operations.flatMap(op=>op.limits
    ?Object.entries(op.limits).map(([field,to])=>['setOptions',camel(field),p.before.limits[field]+' → '+to])
    :[['setOptions',op.key===p.address?'masterWeight':'signer '+short(op.key),'weight '+op.to]]);
}
{
  const exposed={...treasury,limits:{...treasury.limits,med_threshold:1}};
  const before=compile(exposed,own);
  const found=fixes(exposed,own,keys).slice(0,3);
  const card=$('fix');
  const {payments,changes}=assess(exposed);
  const head=el('div','example');
  head.append(el('span','tag','Example'),el('p','','Any '+payments.required+' of '+keys.length+' keys can pay; '+
    changes.required+' of '+keys.length+' change keys. Each key on its own device.'));
  card.append(head);
  const featured=found.map(fix=>{try{return {fix,plan:plan(fix,keys)};}catch{return null;}}).find(Boolean);
  if(!featured){
    card.append(el('p','empty','No safe fix found for this layout.'));
  }else{
    const after=featured.plan.outcome.payments.attackers;
    const delta=el('div','delta');
    const from=el('b','bad',String(before.payments.attackers??'None'));
    const to=el('b','good',after===null?'None':String(after));
    const numbers=el('p','numbers');
    const arrow=el('span','arrow','→');
    arrow.setAttribute('aria-hidden','true');
    numbers.append(from,arrow,el('span','sr-only',' to '),to);
    delta.append(numbers,el('p','','Stolen devices an attacker needs to pay'));
    card.append(delta);
  }
  const ranked=el('ol','ranked');
  found.forEach((fix,i)=>{
    const li=el('li');
    if(fix===featured?.fix)li.dataset.featured='';
    li.append(el('span','rank',String(i+1)),el('p','',fix.changes.map(changeText).join(' ')),
      el('small','','Clears '+plural(fix.resolves.length,'single point')));
    ranked.append(li);
  });
  if(found.length)card.append(ranked);
  if(featured){
    const tx=el('div','tx');
    const rows=el('dl');
    for(const [op,field,value] of operationLines(featured.plan)){
      const row=el('div');
      row.append(el('dt','',op+' · '+field),el('dd','',value));
      rows.append(row);
    }
    tx.append(el('p','tx-head','Unsigned transaction · never submitted'),rows,
      el('p','tx-foot','You sign it in your own wallet.'));
    card.append(tx);
  }
}

// 3. Proposed changes to the 2-of-3 treasury, judged by the firewall.
{
  const words={block:'Blocked',warn:'Warning',allow:'Allowed'};
  const rank=['unreachable','authority','attackers','order','unmodelled','single-point','too-large'];
  const limit=(field,to)=>({text:title(thresholds[field])+' threshold '+treasury.limits[field]+' → '+to,
    after:{...treasury,limits:{...treasury.limits,[field]:to}}});
  const added=customPolicy([1,1,1,1],1,2,2);
  const proposals=[limit('high_threshold',4),limit('med_threshold',1),limit('med_threshold',3),
    {text:'Add a fourth signer with weight 1',after:added}];
  const judged=proposals.map(({text,after})=>{
    const {verdict,reasons}=check(treasury,after,own,keys);
    const lead=reasons.toSorted((a,b)=>rank.indexOf(a.code)-rank.indexOf(b.code))[0];
    const li=el('li');
    li.dataset.verdict=verdict;
    const body=el('div');
    body.append(el('strong','',text),el('p','',lead?.text??'No new risk found.'));
    if(reasons.length>1)body.append(el('small','','and '+plural(reasons.length-1,'more finding')));
    li.append(el('span','badge',words[verdict]),body);
    $('gate').append(li);
    return {text,verdict,lead};
  });
  // The situation card shows the first change the firewall blocks.
  const blocked=judged.find(j=>j.verdict==='block');
  if(blocked){
    $('caseGate').append(el('p','mini-head','Signer firewall'),el('code','',blocked.text),el('strong','',words.block),el('p','',blocked.lead.text));
  }
}
