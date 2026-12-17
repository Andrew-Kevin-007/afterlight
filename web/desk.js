const $ = s=>document.querySelector(s);
const picker = $('#history');
const modal = $('dialog');
let current, selected='', listing='', starting=false, connected=false;
function node(tag,value,cls) {
  const el=document.createElement(tag);
  el.textContent=value;
  if(cls) el.className=cls;
  return el;
}
function link(type,id) {
  if(!/^[a-zA-Z0-9]{32,64}$/.test(id)) return node('span','—');
  const a=node('a',id.slice(0,7)+'…'+id.slice(-5)+' ↗');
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
  const rows=selected==='live'?[...tx].reverse():tx;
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
  const live=id==='live';
  const finished=['complete','enrolled successor confirmed'].includes(r.status);
  const final=finished && r.after?.length===3;
  const hasProof=r.status==='complete';
  const rows=r.transactions;
  const last=rows.at(-1);
  $('#export').hidden=live;
  $('#verify').hidden=!finished;
  $('#verdict').textContent='';
  $('#export').href='/api/report/'+id;
  $('#export').download='afterlight-'+(r.run??id)+'.json';
  $('#state').textContent=live?'Live testnet drill':!finished?'Interrupted':id==='example'?'Recorded example':'Completed drill';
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
      amount.textContent=Number(r.before[i].LFUND).toLocaleString('en-US')+' → ';
      amount.append(node('strong',Number(r.after[i].LFUND).toLocaleString('en-US')));
    }
    row.append(address,amount);
    accounts.append(row);
  });
  const proof=$('#proof');
  proof.replaceChildren(node('h2',finished?'Successor confirmed':'Confirmation pending'));
  if(finished) {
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
async function refresh(wanted) {
  const data=await request('/api/state');
  const list=[['example','Recorded example']];
  if(data.active) list.unshift(['live','Live · In progress']);
  for(const r of data.runs) {
    const date=new Date(r.started).toLocaleString(undefined,{dateStyle:'short',timeStyle:'short'});
    const status=r.status==='enrolled successor confirmed'?'key only':r.status;
    list.push([r.id,r.id.slice(0,6)+' · '+status+' · '+date]);
  }
  const signature=JSON.stringify(list);
  if(signature!==listing) {
    picker.replaceChildren(...list.map(([id,title])=>new Option(title,id)));
    listing=signature;
  }
  const first=data.active?'live':data.runs[0]?.id??'example';
  const id=wanted??(selected==='live'&&!data.active?data.last?.id: selected||first);
  const choice=list.some(([key])=>key===id)?id:first;
  if(choice!==selected||choice==='live'||!connected) {
    const report=choice==='live'?data.active:await request('/api/report/'+choice);
    if(choice!==selected) {
      $('#filter').value='';
      $('#search').value='';
    }
    selected=choice;
    picker.value=choice;
    render(report,choice);
  }
  connected=true;
  if(!data.runnable || data.last?.failed || $('#alert').dataset.transient!=='true')
    $('#alert').textContent=!data.runnable?'Setup needed for new drills. Build the release CLI and install the drill dependencies as described in the README.':
    data.last?.failed?'The last drill stopped early. Check local setup and testnet connectivity before retrying.':'';
  $('#start').disabled=!data.runnable||!!data.active||starting;
}
let queue=Promise.resolve();
function sync(id) {
  queue=queue.then(()=>refresh(id)).catch(()=>{
    connected=false;
    $('#alert').textContent='Local runner unavailable. Restart node drill/server.mjs or check the selected report.';
    $('#start').disabled=true;
  });
  return queue;
}
picker.onchange=()=>sync(picker.value);
$('#verify').onclick=async()=>{
  const id=selected;
  $('#verify').disabled=true;
  $('#verdict').textContent='Checking local evidence…';
  try {
    const result=await request('/api/verify/'+id,{method:'POST',headers:{'X-Afterlight':'drill'}});
    if(id===selected) $('#verdict').textContent=result.archive?
      'Local checks passed, including archived transaction signatures. No network lookup.':
      'Report checks passed. No transaction archive was available. Ledger inclusion was not checked.';
  } catch(e) {
    if(id===selected) $('#verdict').textContent=e.message;
  } finally { $('#verify').disabled=false; }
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
$('#start').onclick=()=>modal.showModal();
$('#cancel').onclick=()=>modal.close();
$('#go').onclick=async()=>{
  if(starting) return;
  starting=true;
  $('#alert').dataset.transient='false';
  modal.close();
  $('#start').disabled=true;
  try {
    await request('/api/run',{method:'POST',headers:{'X-Afterlight':'drill'}});
    $('[data-panel="events"]').click();
    await sync('live');
  } catch(e) {
    $('#alert').dataset.transient='true';
    $('#alert').textContent=e.message;
    $('#start').disabled=false;
  } finally { starting=false; }
};
async function poll() {
  if(!document.hidden && !starting) await sync();
  setTimeout(poll,2500);
}
poll();
