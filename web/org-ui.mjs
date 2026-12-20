// The organisation panel: who holds each signer key, on which device and where.
// Labels are typed by the team and shown only through textContent. Edits are
// emitted as a complete new organisation through on.change() once a row is
// valid; the caller checks it with org.parse() and renders again.
const short=key=>key.slice(0,7)+'…'+key.slice(-6);
const count=(n,noun)=>n+' '+noun+(n===1?'':'s');
const maxPeople=50;
const statuses=[['active','Active'],['leave','On leave'],['departed','Departed']];
const yes=v=>v?'can':'cannot';

function make(tag,text,className,attrs={}){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value);
  return el;
}
function field(tag,value,onchange,options){
  const el=make(tag);
  for(const [id,text] of options??[]){
    const option=make('option',text);
    option.value=id;
    el.append(option);
  }
  el.value=value;
  el.addEventListener('change',()=>onchange(el.value));
  return el;
}
const labelled=(name,control)=>{
  const wrap=make('label',name+' ');
  wrap.append(control);
  return wrap;
};

function scenarioText(s){
  const who=s.kind==='departed'?'the keys of departed people':'keys with no recent attestation';
  return 'If '+who+' ('+s.keys.map(short).join(', ')+') are gone, the remaining team '+yes(s.team.payments)+' pay and '+
    yes(s.team.changes)+' change signers. Those keys alone '+yes(s.alone.payments)+' pay and '+yes(s.alone.changes)+' change signers.';
}

/**
 * @param {HTMLElement} container
 * @param {{org:object, signers:Array<{key:string,weight:number}>, summary:object|null, notice?:string}} view
 *   org is a parsed org.mjs organisation, signers is assess(snapshot).signers, summary is org.summary().
 * @param {{change(org:object):void}} on
 */
export function renderOrg(container,view,on){
  const {org,signers,summary,notice=''}=view;
  const edit=change=>on.change({...org,...change});
  const people=make('div',undefined,'study');
  people.append(make('h4','People'));
  for(const p of org.people){
    const set=patch=>edit({people:org.people.map(q=>q.id===p.id?{...q,...patch}:q)});
    const remove=make('button','Remove','quiet',{type:'button'});
    remove.addEventListener('click',()=>edit({people:org.people.filter(q=>q.id!==p.id),holdings:org.holdings.filter(h=>h.person!==p.id)}));
    const row=make('div',undefined,'tools');
    row.append(labelled('Name',field('input',p.label,label=>set({label}))),labelled('Role',field('input',p.role,role=>set({role}))),
      labelled('Status',field('select',p.status,status=>set({status}),statuses)),remove);
    people.append(row);
  }
  const add=make('button','Add person','secondary',{type:'button'});
  add.disabled=org.people.length>=maxPeople;
  add.addEventListener('click',()=>{
    let n=1;
    while(org.people.some(p=>p.id==='p'+n))n++;
    edit({people:[...org.people,{id:'p'+n,label:'Person '+n,role:'',status:'active'}]});
  });
  people.append(add);

  const keys=make('div',undefined,'study');
  keys.append(make('h4','Signer keys'),make('p','Choose who holds each key, the device it is on and where that device is kept. Add a backup place if a copy exists elsewhere.','small'));
  for(const {key,weight} of signers){
    const held=org.holdings.find(h=>h.key===key);
    const row=make('div',undefined,'tools'),hint=make('span','','small',{role:'status'});
    const controls={
      person:field('select',held?.person??'',()=>save(),[['','Not recorded'],...org.people.map(p=>[p.id,p.label])]),
      device:field('input',held?.device??'',()=>save()),
      location:field('input',held?.location??'',()=>save()),
      backup:field('input',held?.backup??'',()=>save()),
    };
    const names={person:'Person',device:'Device',location:'Place',backup:'Backup place'};
    // A row with some but not all of its required fields is left alone until it is complete.
    function save(){
      const {person,device,location,backup}=Object.fromEntries(Object.entries(controls).map(([k,c])=>[k,c.value.trim()]));
      const others=org.holdings.filter(h=>h.key!==key);
      if(!person&&!device&&!location&&!backup)return edit({holdings:others});
      if(!person||!device||!location){hint.textContent='Choose a person and fill in the device and place.';return;}
      edit({holdings:[...others,{key,person,device,location,...backup?{backup}:{}}]});
    }
    row.append(make('span',short(key)+' · weight '+weight),...Object.entries(controls).map(([name,c])=>labelled(names[name],c)),hint);
    keys.append(row);
  }

  const parts=[make('h3','People and devices'),
    make('p','These are labels you type. They stay on this device, are not checked against anything, and are left out of exports unless you choose to include them.','small'),people,keys];
  if(summary){
    const list=make('ul',undefined,'risks');
    if(summary.unmapped.length)list.append(make('li',count(summary.unmapped.length,'active key')+' with no recorded holder: '+
      summary.unmapped.map(short).join(', ')+'. Each counts as its own failure domain, which can hide shared risk.'));
    if(summary.departedActive.length)list.append(make('li','Held by departed people: '+summary.departedActive.map(short).join(', ')+
      '. Rotate these signers.','warn'));
    for(const s of summary.scenarios)list.append(make('li',scenarioText(s)));
    parts.push(list);
  }
  parts.push(make('p',notice,'small',{role:'status'}));
  container.replaceChildren(...parts);
}
