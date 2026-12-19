import {milestones} from './timeline.mjs';
import {loadSdk} from './sdk.mjs';
import {drill,corroborate} from './network.mjs';
import {storageKey,empty,evidence,schedule,log,due,load,save,exportLog} from './drills.mjs';
const hosted=document.documentElement.dataset.mode==='static';
const runs=new Map();
let reportUrl,checking=false;
const $ = s=>document.querySelector(s);
const picker = $('#history');
const modal = $('#newDrill');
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
const detail=$('#detail');
$('#closeDetail').onclick=()=>detail.close();
const statusOf=event=>({
  'success':'Confirmed',
  'rejected at submission':'Rejected',
  'refused in simulation':'Simulated',
})[event.result]??'Unconfirmed';

function inspectEvent(event){
  const confirmed=event.result==='success';
  const hash=confirmed?event.hash:event.attemptedHash;
  const hasHash=typeof hash==='string'&&/^[a-f0-9]{64}$/.test(hash);
  const description={
    Confirmed:'Stellar testnet included this transaction in a ledger. Compare its hash with the report.',
    Rejected:'Horizon refused this submission. Its attempted hash identifies the request only. It has no confirmed ledger.',
    Simulated:'The contract refused this call in simulation. It was never submitted to a ledger.',
  };
  $('#detail-title').textContent=event.step;
  $('#detail-summary').textContent=description[statusOf(event)]??'This event has no confirmation.';
  const fields=$('#fields');
  fields.replaceChildren();
  const field=(name,value)=>{
    fields.append(node('dt',name),node('dd',value));
  };
  field('Network','Stellar testnet');
  field('Outcome',statusOf(event));
  if(confirmed)field('Ledger',event.ledger);
  if(event.code!==undefined)field('Result code',String(event.code));
  if(hasHash)field(confirmed?'Transaction hash':'Attempted hash',hash);
  $('#copied').textContent='';
  const copy=$('#copyHash');
  copy.hidden=!hasHash;
  copy.onclick=async()=>{
    if(!hasHash)return;
    try{
      await navigator.clipboard.writeText(hash);
      $('#copied').textContent='Copied';
    }catch{
      $('#copied').textContent='Select and copy the hash above.';
    }
  };
  const open=$('#explorer');
  open.hidden=!(confirmed&&hasHash);
  open.removeAttribute('href');
  if(!open.hidden)open.href=link('tx',hash).href;
  detail.showModal();
}

function events(){
  const body=$('tbody');
  body.replaceChildren();
  const query=$('#search').value.toLowerCase().trim();
  const filter=$('#filter').value;
  const tx=current?.transactions??[];
  const count=tx.filter(t=>t.result==='success').length;
  $('#count').textContent=count+' confirmed · '+tx.length+' events';
  const rows=selected==='live'||current?.status==='running'?[...tx].reverse():tx;
  for(const t of rows){
    if(filter && t.result!==filter)continue;
    if(![t.step,t.hash,t.attemptedHash,t.ledger,t.code,statusOf(t)].join(' ').toLowerCase().includes(query))continue;
    const row=node('tr','');
    const status=statusOf(t);
    const event=node('td','');
    const button=node('button',t.step);
    button.setAttribute('aria-haspopup','dialog');
    button.onclick=()=>inspectEvent(t);
    event.append(button);
    const outcome=node('td','');
    outcome.append(node('span',status,status));
    const receipt=node('td','');
    if(t.result==='success')receipt.append(link('tx',t.hash));
    else if(t.code!==undefined)receipt.append(node('code',String(t.code)));
    row.append(event,outcome,node('td',t.result==='success'?t.ledger:'—'),receipt);
    body.append(row);
  }
  if(filter||query)$('#count').textContent=body.children.length+' of '+tx.length+' events';
  $('#empty').textContent=body.children.length?'':tx.length?'No matching events. Clear the search or change the outcome.':'No events recorded yet.';
}
let timer;
const play=$('#playRun');
function pause(){
  clearInterval(timer);
  timer=undefined;
  play.textContent='Play timeline';
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
document.addEventListener('click',e=>{
  if(timer&&!play.contains(e.target))pause();
},true);
function incident(stages){
  pause();
  $('#playbar').hidden=!stages.length;
  let index=0,started=false;
  play.onclick=()=>{
    if(timer){
      pause();
      play.textContent='Resume';
      return;
    }
    if(!started||index===stages.length-1)choose(0);
    started=true;
    play.textContent='Pause';
    timer=setInterval(()=>{
      choose(index+1);
      if(index===stages.length-1)pause();
    },4600);
  };
  const track=$('#steps');
  track.replaceChildren();
  $('#ledger').replaceChildren();
  $('#storyline').hidden=!stages.length;
  $('#inspectStep').hidden=!stages.length;
  if(!stages.length)return;
  function choose(next){
    index=next;
    const stage=stages[index];
    const status=[
      index<2?'Funded':'Transferred',
      index===0?'Funded':index<3?'Freeze ready':index===3?'Frozen':'Old key refused',
      index===0?'Funded':index===1?'Freeze ready':'Freeze removed',
    ];
    document.querySelectorAll('.phase').forEach((el,i)=>{el.textContent=status[i];});
    for(const [i,btn] of [...track.children].entries()){
      btn.setAttribute('aria-pressed',String(i===index));
      btn.classList.toggle('past',i<index);
    }
    const viewport=$('#storyline');
    const rect=track.children[index].getBoundingClientRect();
    viewport.scrollLeft+=rect.left+rect.width/2-viewport.getBoundingClientRect().left-viewport.clientWidth/2;
    $('#inspectStep').onclick=()=>inspectEvent(stage.event);
    $('#balance').textContent=stage.summary;
    $('#caption').textContent=stage.description;
    const evidence=$('#ledger');
    if(stage.event.result==='success'){
      const receipt=link('tx',stage.event.hash);
      receipt.textContent='Confirmed in ledger '+stage.event.ledger;
      evidence.replaceChildren(receipt);
    }else evidence.textContent='Rejected · '+stage.event.code;
    $('#summary').textContent=stage.title+'. '+stage.summary+'. '+stage.description;
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      for(const el of [$('#balance'),$('#caption'),evidence]){
        el.animate([{opacity:.1,transform:'translateY(5px)'},{opacity:1,transform:'none'}],
          {duration:300,easing:'ease-out'});
      }
    }
  }
  stages.forEach((stage,index)=>{
    const btn=node('button','');
    btn.append(node('span',String(index+1)),node('strong',stage.title));
    btn.onclick=()=>{pause();started=false;choose(index);};
    btn.onkeydown=event=>{
      const delta={ArrowLeft:-1,ArrowRight:1}[event.key];
      if(!delta)return;
      event.preventDefault();
      const target=track.children[index+delta];
      if(target){target.focus();target.click();}
    };
    track.append(btn);
  });
  choose(stages.findIndex(s=>s.title==='Freeze'));
}
function render(r,id) {
  if(!Array.isArray(r?.transactions))throw Error('Missing events');
  const timeline=milestones(r);
  detail.close();
  current=r;
  const browser=r.mode==='browser';
  const live=id==='live'||r.status==='running';
  const finished=timeline.length>0;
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
  $('#verify span').textContent=hosted||browser?'Check receipts':'Verify locally';
  const bar=$('#progress');
  bar.hidden=!live;
  if(browser){bar.max=6;bar.value=rows.length;}else bar.removeAttribute('value');
  $('#export').download='afterlight-'+(r.run??id)+'.json';
  $('#state').textContent=live?'Live testnet drill':!finished?'Interrupted':id==='example'?'Recorded testnet drill':browser?'Browser drill complete':'Native drill complete';
  $('#when').dateTime=r.started??'';
  $('#when').textContent=r.started?new Date(r.started).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'';
  $('#accountTitle').textContent=final?'Final balances':'Test accounts';
  $('.finding').classList.toggle('active',live);
  $('#balance').textContent=final?Number(r.after[1].LFUND).toLocaleString('en-US'):live?rows.length:'—';
  $('#balance').append(node('small',final?' LFUND':live?' events':''));
  $('#caption').textContent=final?'Frozen at the original address. Spending remains locked.':
    live?last?'Latest event · '+last.step:'Requesting test funds from Friendbot…':'Drill stopped early. Check the event log and retry with fresh accounts.';
  $('#summary').textContent=live?'In progress · '+(last?.step??'Starting testnet drill'):id==='example'?'Showing the bundled example':'Local run · '+r.started;
  const accounts=$('#accounts');
  accounts.replaceChildren();
  ['Ordinary','Protected','Attacker first'].forEach((title,i)=>{
    const row=node('div','','amounts account');
    const address=node('div',title);
    const opening=node('span','—');
    const closing=node('span','—');
    if(final){
      const account=link('account',r.after[i].address);
      account.setAttribute('aria-label',title+' account on Stellar Expert');
      address.append(account,node('small','','phase'));
      opening.textContent=Number(r.before[i].LFUND).toLocaleString('en-US');
      closing.textContent=Number(r.after[i].LFUND).toLocaleString('en-US');
      if(Number(r.after[i].LFUND)>0)closing.className='retained';
    }
    row.append(address,opening,closing);
    accounts.append(row);
  });
  incident(timeline);
  const proof=$('#proof');
  proof.replaceChildren(node('h2',finished?'Successor confirmed':'Confirmation pending'));
  if(browser){
    proof.replaceChildren(node('h2','Freeze-only exercise'),node('p','This run used a temporary trigger key. The browser demonstrates review and the freeze. Successor-account recovery and the ML-DSA recovery proof are recorded testnet evidence from the native drill, not performed in the browser. Open the recorded example to inspect them.'));
  } else if(finished) {
    proof.append(node('p','The registry confirmed control of the ML-DSA-65 key enrolled before the incident. The old key cannot spend the protected balance.'),
      node('h3','Evidence of control'),
      node('p',hasProof?'A local verifier checked a proof of seed knowledge. Two keys controlled by one operator signed the verdict. The contract verified both signatures.':'This run stopped after confirming control. It has no proof of seed knowledge or committee receipt.'),
      node('h3','Scope'),
      node('p','The recovery model can assign future authority locally. No spending authority was restored on Stellar: the protected test account stays locked. This record comes from a native testnet run, not from the browser.'),
      node('p','Registry contract'),link('contract',r.contract),node('p','Successor digest'),node('code',r.enrolledControl));
  } else proof.append(node('p','The final proof summary is available only after the drill finishes.'));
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
  $('#start').disabled=busy||!!local.active||checking;
  $('#start span').textContent=busy||local.active?'Drill in progress':'New testnet drill';
  $('#nativeChoice').hidden=!local.runnable;
}
async function show(id){
  const ticket=++revision;
  try{
    const data=runs.get(id)??(id==='live'?local.active:await request(hosted?'/report.json':'/api/report/'+id));
    if(ticket!==revision)return;
    if(selected!==id){$('#filter').value='';$('#search').value='';}
    render(data,id);
    $('#alert').textContent='';
    selected=id;
    choices();
    events();
    loggable();
  }catch{
    $('#alert').textContent='Report unavailable or inconsistent. Check the network and select a valid run.';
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
  if(busy||checking||!modal.open)return;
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
      $('#alert').textContent='Loading the Stellar signing library…';
      await loadSdk();
      $('#alert').textContent='';
      await drill(report=>{
        runs.set(report.run,report);
        show(report.run);
      });
    }
  }catch{
    $('#alert').textContent='Drill interrupted. Review the last event and check testnet availability before retrying.';
  }finally{busy=false;choices();}
};
async function route(){
  const hash=location.hash;
  pause();
  detail.close();
  if(hash!=='#start-drill')modal.close();
  if(hash==='#check')return location.replace('/review#check');
  if(hash==='#start-drill'&&!$('#start').disabled&&!modal.open) modal.showModal();
  if(hash==='#example'||hash==='#rejected'){
    if(busy||checking)return;
    if(selected!=='example')await show('example');
    if(selected!=='example'||location.hash!==hash)return;
    $('[data-panel="events"]').click();
    $('#search').value=$('#filter').value='';
    events();
    if(hash==='#rejected'){
      const attempt=current.transactions.find(t=>t.step==='Old key attempts payment');
      if(attempt)inspectEvent(attempt);
    }
  }
  if(hash==='#proof'){
    $('[data-panel="proof"]').click();
    $('.tabs').scrollIntoView({block:'start'});
  }
}
// Drill schedule and public receipt log, kept in this browser only.
let drills=empty(),clearing=false;
const day=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const storageNote='Storage is unavailable. The schedule lasts until you leave this page.';
function keep(next){
  drills=next;
  let saved=true;
  try{save(drills);}catch{saved=false;}
  showLog();
  if(!saved)$('#logNote').textContent=storageNote;
  return saved;
}
// Only a finished run from this browser or the local runner can be logged.
function loggable(){
  let ok=false;
  if(selected!=='example'&&selected!=='live'&&!drills.entries.some(e=>e.run===current?.run)){
    try{evidence(current);ok=true;}catch{ /* Not a finished testnet drill. */ }
  }
  $('#logRun').hidden=!ok;
}
function showLog(){
  clearing=false;
  $('#clearLog').textContent='Clear log';
  $('#days').value=String(drills.every);
  const {last,next,overdue}=due(drills);
  $('#due').textContent=!last?'No passed drill logged yet. Run one and log it here.':
    (overdue?'Overdue since ':'Next drill due ')+day(next)+'. Last passed drill '+day(last)+'.';
  const list=$('#drillLog');
  list.replaceChildren(...drills.entries.toReversed().map(e=>node('li',day(e.at)+' · '+e.status[0].toUpperCase()+e.status.slice(1)+
    ' · '+e.receipts.length+' confirmed, '+e.refused+' refused')));
  if(!list.children.length)list.append(node('li','No drills logged on this device.'));
  $('#exportLog').disabled=!drills.entries.length;
  loggable();
}
$('#every').onsubmit=e=>{
  e.preventDefault();
  try{if(keep(schedule(drills,$('#days').valueAsNumber)))$('#logNote').textContent='Schedule saved on this device.';}
  catch(error){$('#logNote').textContent=error.message;}
};
$('#logRun').onclick=()=>{
  try{if(keep(log(drills,current)))$('#logNote').textContent='Drill logged. Only its public receipts were saved.';}
  catch(error){$('#logNote').textContent=error.message;}
};
$('#exportLog').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([exportLog(drills)+'\n'],{type:'application/json'}));
  a.download='afterlight-drill-log.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
$('#clearLog').onclick=()=>{
  if(!clearing){
    clearing=true;
    $('#clearLog').textContent='Select again to clear';
    return;
  }
  try{localStorage.removeItem(storageKey);}catch{ /* Nothing stored. */ }
  drills=empty();
  showLog();
  $('#logNote').textContent='Drill log cleared from this device.';
};
function storedLog(){
  try{drills=load();}
  catch(error){
    drills=empty();
    $('#logNote').textContent=error.message.startsWith('The saved')?error.message:storageNote;
  }
  showLog();
}

async function init(){
  storedLog();
  await refresh();
  await show(local.active?'live':local.runs[0]?.id??'example');
  addEventListener('hashchange',route);
  route();
  if(!hosted){
    const poll=async()=>{if(!document.hidden&&!busy)await refresh();setTimeout(poll,3500);};
    setTimeout(poll,3500);
  }
}
init();
