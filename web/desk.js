import {inspect,drill,corroborate} from './network.mjs';
const hosted=document.documentElement.dataset.mode==='static';
const runs=new Map();
let reportUrl,checking=false;
const $ = s=>document.querySelector(s);
const picker = $('#history');
const modal = $('dialog');
let current, selected='', listing='';
function node(tag,value,cls) {
  const el=document.createElement(tag);
  el.textContent=value;
  if(cls) el.className=cls;
  return el;
}
function link(type,id) {
  if(!/^[a-zA-Z0-9]{32,64}$/.test(id)) return node('span','—');
  const a=node('a',id.slice(0,7)+'…'+id.slice(-5));
  a.href='https://stellar.expert/explorer/testnet/'+type+'/'+id;
  a.target='_blank';
  a.rel='noopener noreferrer';
  a.title=id;
  return a;
}
function events() {
  const body=$('tbody');
  body.replaceChildren();
  const query=$('#search').value.toLowerCase().trim();
  const filter=$('#filter').value;
  const tx=current?.transactions??[];
  const count=tx.filter(t=>t.result==='success').length;
  $('#count').textContent=count+' confirmed / '+tx.length+' events';
  const rows=selected==='live'||current?.status==='running'?[...tx].reverse():tx;
  for(const t of rows) {
    if(filter && t.result!==filter) continue;
    if(![t.step,t.hash,t.ledger,t.code].join(' ').toLowerCase().includes(query)) continue;
    const row=node('tr','');
    const status=t.result==='success'?'Confirmed':t.result==='rejected at submission'?'Rejected':'Simulated';
    const outcome=node('td',status,status);
    if(t.code!==undefined) outcome.title=String(t.code);
    const receipt=node('td','');
    receipt.append(t.result==='success'?link('tx',t.hash):'—');
    row.append(node('td',t.step),outcome,node('td',t.ledger??'—'),receipt);
    body.append(row);
  }
  $('#empty').textContent=body.children.length?'':tx.length?'No matching events.':'No events recorded yet.';
}
function render(r,id) {
  current=r;
  const browser=r.mode==='browser';
  const live=id==='live'||r.status==='running';
  const finished=['complete','enrolled successor confirmed','freeze confirmed'].includes(r.status);
  const final=finished && r.after?.length===3;
  const hasProof=r.status==='complete';
  const rows=r.transactions;
  const last=rows.at(-1);
  $('#export').hidden=live;
  $('#verify').hidden=!finished;
  $('#verdict').textContent='';
  if(reportUrl) URL.revokeObjectURL(reportUrl);
  if(!live){
    reportUrl=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));
    $('#export').href=reportUrl;
  }
  $('#verify').textContent=hosted||browser?'Check receipts':'Verify locally';
  const bar=$('#progress');
  bar.hidden=!live;
  if(browser){bar.max=6;bar.value=rows.length;}else bar.removeAttribute('value');
  $('#export').download='afterlight-'+(r.run??id)+'.json';
  $('#state').textContent=live?'Live testnet drill':!finished?'Interrupted':id==='example'?'Recorded example':browser?'Browser drill complete':'Native drill complete';
  $('.sunbox').classList.toggle('active',live);
  $('#balance').textContent=final?Number(r.after[1].LFUND).toLocaleString('en-US'):live?rows.length:'—';
  $('#balance').append(node('small',final?' LFUND':live?' events':''));
  $('#caption').textContent=final?'Frozen at the original address. Spending remains locked.':
    live?last?'Latest event · '+last.step:'Requesting test funds from Friendbot…':'Drill stopped early. Check the event log and retry with fresh accounts.';
  $('#summary').textContent=live?'In progress · '+(last?.step??'Starting testnet drill'):id==='example'?'Showing the bundled example':'Local run · '+r.started;
  const accounts=$('#accounts');
  accounts.replaceChildren();
  ['Ordinary','Protected','Attacker first'].forEach((title,i)=>{
    const row=node('div','','line account');
    const address=node('div',title);
    const amount=node('div','—');
    if(final) {
      address.append(link('account',r.after[i].address));
      amount.textContent=Number(r.before[i].LFUND).toLocaleString('en-US')+' before · ';
      amount.append(node('strong',Number(r.after[i].LFUND).toLocaleString('en-US')));
    }
    row.append(address,amount);
    accounts.append(row);
  });
  const proof=$('#proof');
  proof.replaceChildren(node('h2',finished?'Successor confirmed':'Confirmation pending'));
  if(browser){
    proof.replaceChildren(node('h2','Freeze-only exercise'),node('p','This run used a temporary trigger key. It did not enroll a successor or run a seed proof. Open the recorded example to inspect those steps.'));
  } else if(finished) {
    proof.append(node('p','The registry confirmed control of the ML-DSA-65 key enrolled before the incident. The old key cannot spend the protected balance.'),
      node('p',hasProof?'[COMMITTEE] A native verifier checked seed knowledge off-chain. Two members controlled by one operator signed the verdict. The contract checked both signatures.':'[LIMITATION] Low memory prevented seed proof verification and the committee receipt.'),
      node('p','[REFERENCE IMPLEMENTATION] Delegation after Ed25519 retirement is a local model. No spending access has been restored.'),
      node('p','Registry '),link('contract',r.contract),node('p','Successor digest'),node('code',r.enrolledControl));
  } else proof.append(node('p','The final proof summary is available only after the drill finishes.'));
  events();
}
async function request(url,options) {
  const response=await fetch(url,options);
  const data=await response.json();
  if(!response.ok) throw Error(data.error);
  return data;
}
let local={runs:[]}, busy=false,revision=0;
function choices(){
  const list=[['example','Recorded example']];
  for(const [id,r] of runs) list.push([id,'Browser · '+r.status+' · '+id.slice(0,6)]);
  if(local.active) list.push(['live','Native drill in progress']);
  for(const r of local.runs) list.push([r.id,'Local · '+r.status+' · '+r.id.slice(0,6)]);
  const signature=JSON.stringify(list);
  if(signature!==listing){
    picker.replaceChildren(...list.map(([id,title])=>new Option(title,id)));
    listing=signature;
  }
  picker.value=selected;
  picker.disabled=busy||checking;
  $('#start').disabled=busy||!!local.active||checking||!globalThis.StellarSdk;
  $('#start').textContent=busy||local.active?'Drill in progress':'New drill';
  $('#nativeChoice').hidden=!local.runnable;
}
async function show(id){
  const ticket=++revision;
  try{
    const data=runs.get(id)??(id==='live'?local.active:await request(hosted?'/report.json':'/api/report/'+id));
    if(ticket!==revision)return;
    if(selected!==id){$('#filter').value='';$('#search').value='';}
    selected=id;
    choices();
    render(data,id);
  }catch{
    $('#alert').textContent='Report unavailable. Check the network and try again.';
    picker.value=selected;
  }
}
async function refresh(){
  if(hosted)return;
  try{
    local=await request('/api/state');
    choices();
    if(selected==='live')await show(local.active?'live':local.last?.id??'example');
  }catch{
    $('#alert').textContent='Local runner unavailable. Start node drill/server.mjs again.';
  }
}
picker.onchange=()=>show(picker.value);
$('#verify').onclick=async()=>{
  const id=selected;
  checking=true;
  choices();
  $('#verify').disabled=true;
  $('#verdict').textContent='Checking evidence…';
  try{
    if(hosted||runs.has(id)){
      const n=await corroborate(current);
      if(id===selected)$('#verdict').textContent=n+' transaction hashes and ledger numbers confirmed by Horizon. This checks inclusion only.';
    }else{
      const result=await request('/api/verify/'+id,{method:'POST',headers:{'X-Afterlight':'drill'}});
      if(id===selected)$('#verdict').textContent=result.archive?'Local checks passed, including archived transaction signatures.':'Local report checks passed. No archived transactions were available.';
    }
  }catch{
    $('#verdict').textContent='Could not verify all evidence. Testnet history can expire. See Support for details.';
  }finally{checking=false;$('#verify').disabled=false;choices();}
};
$('#filter').onchange=events;
$('#search').oninput=events;
for(const btn of document.querySelectorAll('[data-panel]')) {
  btn.onclick=()=>{
    for(const item of document.querySelectorAll('[data-panel]')) {
      item.setAttribute('aria-pressed',String(item===btn));
      $('#'+item.dataset.panel).hidden=item!==btn;
    }
  };
}

let next=0;
$('#start').onclick=()=>modal.showModal();
$('#cancel').onclick=()=>modal.close();
$('#go').onclick=async()=>{
  if(busy||checking)return;
  modal.close();
  if(location.hash==='#check'||location.hash==='#start-drill')location.hash='main';
  if(Date.now()<next){
    $('#alert').textContent='Wait one minute between attempts.';
    return;
  }
  busy=true;
  choices();
  $('#alert').textContent='';
  $('[data-panel="events"]').click();
  try{
    if(!hosted&&local.runnable&&$('#native').checked){
      await request('/api/run',{method:'POST',headers:{'X-Afterlight':'drill'}});
      await refresh();
      await show(local.active?'live':local.last?.id??'example');
    }else{
      next=Date.now()+60000;
      await drill(report=>{
        runs.set(report.run,report);
        show(report.run);
      });
    }
  }catch{
    $('#alert').textContent='Drill interrupted. Review the last event and check testnet availability before retrying.';
  }finally{busy=false;choices();}
};
const check=$('#check');
function route(){
  const hash=location.hash;
  check.hidden=hash!=='#check';
  $('#runs').hidden=!check.hidden;
  if(!check.hidden) $('#address').focus();
  if(hash==='#start-drill'&&!$('#start').disabled&&!modal.open) modal.showModal();
  if(hash==='#example'&&!busy&&!checking)show('example');
}
$('#closeCheck').onclick=()=>{location.hash='main';};
$('#address').oninput=()=>$('#audit').replaceChildren();
$('#network').onchange=()=>$('#audit').replaceChildren();
check.querySelector('form').onsubmit=async e=>{
  e.preventDefault();
  const output=$('#audit');
  const address=$('#address').value.trim();
  const network=$('#network').value;
  const button=e.currentTarget.querySelector('button');
  output.textContent='Loading public signer weights…';
  button.disabled=true;
  try{
    const a=await inspect(address,network);
    if(address!==$('#address').value||network!==$('#network').value)return;
    output.replaceChildren(node('h3','Minimum Ed25519 keys'));
    for(const [title,n] of [['Send a payment',a.payments],['Change signers',a.changes]]){
      output.append(node('p',title+' · '+(n===null?'Ed25519 weight alone is insufficient':n+' key'+(n===1?'':'s'))));
    }
    output.append(node('p','Payment threshold '+a.limits.med_threshold+' · Signer change threshold '+a.limits.high_threshold+' · Other active signer types excluded: '+a.other));
    for(const key of a.keys) output.append(node('code',key.key+' · weight '+key.weight));
    output.append(node('p',a.payments===1?'One listed key has enough weight to authorize a payment. Review which keys your team controls.':'This is a public snapshot. A key count cannot establish independent ownership.'));
    const learn=node('a','How to interpret this result','textlink');
    learn.href='/docs#review';
    output.append(learn);
  }catch{
    if(address===$('#address').value&&network===$('#network').value)
      output.textContent='Unable to read the account. Check the G address, selected network and Horizon availability.';
  }
  finally{button.disabled=false;}
};
async function init(){
  await refresh();
  await show(local.active?'live':local.runs[0]?.id??'example');
  if(!globalThis.StellarSdk) $('#alert').textContent='Stellar SDK unavailable. Install the project dependencies before running a new drill.';
  addEventListener('hashchange',route);
  route();
  if(!hosted){
    const poll=async()=>{if(!document.hidden&&!busy)await refresh();setTimeout(poll,3500);};
    setTimeout(poll,3500);
  }
}
init();
