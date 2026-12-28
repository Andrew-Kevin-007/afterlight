import {phases,recording,incidentState,report} from './incident.mjs';
import {liveOnly} from './trials.mjs';
import {loadSdk} from './sdk.mjs';
import {check} from './account-keys.mjs';
const el=id=>document.getElementById(id);
const put=(id,value)=>el(id).textContent=value;
const status=message=>put('status',message);
const explorer='https://stellar.expert/explorer/testnet/';
let sample,frames,session,index=0,state,verified,busy=true,ended=false;
function reveal(){
  const id=location.hash.slice(1);
  if(!['consent','registryRun','agentRun','reimport','evidence'].includes(id))return;
  const target=el(id);
  if(!target)return;
  const details=id==='reimport'?target.querySelector('details'):target;
  if(!details||details.hidden)return;
  details.open=true;
  requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));
}
addEventListener('hashchange',reveal);
if(!liveOnly)el('jump').replaceChildren(...phases.map(([title],i)=>new Option((i+1)+' · '+title,i)));
el('jump').onchange=()=>{
  if(busy||session)return;
  index=el('jump').selectedIndex;
  status('');
  display();
};

function download(data){
  return URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
}
function prediction(){
  return report(state,el('failure').value,session?'live snapshot':'recorded snapshot');
}
function model(){
  el('matrix').replaceChildren(...prediction().predictions.map(([label,value,explanation])=>{
    const box=document.createElement('div'),b=document.createElement('b');
    b.textContent=value;
    box.append(label,b,explanation);
    return box;
  }));
}
el('failure').onchange=model;
el('exportReport').onclick=()=>{
  const link=document.createElement('a');
  link.href=download(prediction());
  link.download='continuity-model.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};

function log(rows){
  const included=rows.filter(r=>r.ledger);
  put('count','· '+included.length+' included so far');
  el('log').replaceChildren(...rows.slice().reverse().map(row=>{
    const li=document.createElement('li');
    li.append(row.step??row.label??'Ben collected through a separate relay');
    if(!row.ledger){li.append(' · refused before inclusion');return li;}
    const a=document.createElement('a');
    a.href=explorer+'tx/'+row.hash;
    a.textContent='Ledger '+row.ledger.toLocaleString('en-US')+' ↗';
    a.target='_blank';a.rel='noopener';
    const note=document.createElement('small');
    note.append(a);
    if(row.feeStroops!=null)note.append(' · '+(Number(row.feeStroops)/1e7).toFixed(7)+' XLM fee');
    if(row.proofBytes||row.proof?.bytes)note.append(' · '+(row.proofBytes??row.proof.bytes)+' proof bytes');
    if(row.proof?.instructions)note.append(' · '+row.proof.instructions.toLocaleString('en-US')+' declared instructions');
    if(liveOnly){
      const details=document.createElement('details'),title=document.createElement('summary');
      title.textContent='Transaction hash';
      details.append(title,row.hash);
      note.append(details);
    }
    li.append(note);
    return li;
  }));
}
function display(){
  if(!session)state=frames[index];
  if(!liveOnly)el('jump').selectedIndex=index;
  const {owner,ledger,balance,reserve,flex,paid,epoch,recovery}=state;
  put('owner',owner.slice(0,6)+'…'+owner.slice(-6)+' ↗');
  el('owner').href=explorer+'account/'+owner;
  put('height','Ledger '+ledger.toLocaleString('en-US'));
  put('balance',balance);
  put('flex',flex+' XLM');
  el('budget').value=flex;
  put('reserve',reserve+' XLM');
  el('owed').value=reserve;
  put('controller',(recovery==='Pending'?'Frozen':epoch?'New key':'Daily key')+' · Epoch '+epoch);
  put('obligations',reserve?'1 invoice open':'Both delivered');
  for(const [i,id] of ['alice','ben'].entries()){
    const done=Boolean(paid&(1<<i));
    put(id,done?'Paid':'Waiting');
    el(id).dataset.paid=String(done);
  }
  put('chapter','0'+(index+1)+' / 07   ·   '+(session?'Live Testnet':'Replay'));
  const [title,action,description]=phases[index];
  put('stage',title);
  put('detail',description);
  put('advance',action);
  if(!liveOnly)el('back').disabled=index===0;
  el('choice').hidden=!session||index!==1;
  if(session){
    const receipt=session.receipt();
    if(liveOnly)journal(receipt);
    log([...receipt.transactions,...(receipt.independentSettlements??[])].sort((a,b)=>(a.ledger??0)-(b.ledger??0)));
    if(index===1){
      const url=new URL('/payday',location.origin);
      url.hash=[receipt.contract,receipt.exit,2].join('.');
      el('collectB').href=url.href;
      el('reference').value=url.href;
      put('advance','Let the operator retry both');
    }
    if(index===3){
      put('stage','Both invoices paid');
      put('detail','Stellar marks both rows paid. Verify the final receipt to confirm the source and timing of the original payments.');
    }
    if(index===6){
      put('advance','Check my receipt with Stellar');
      el('save').hidden=false;
      el('save').href=download(receipt);
    }
  }else log(verified?.timeline.slice(0,state.rows.length)??state.rows);
  if(!liveOnly)model();
}

function lock(locked){
  busy=locked;
  for(const id of ['advance','begin','checkB'])el(id).disabled=locked||ended;
  if(!liveOnly){
    el('jump').disabled=locked||Boolean(session);
    el('verify').disabled=locked||ended;
    el('back').disabled=locked||index===0;
  }
}
async function verify(receipt){
  const {verifyAccountReceipt}=await import('./verify-account.mjs');
  await loadSdk();
  const {payroll}=await verifyAccountReceipt(receipt,globalThis.StellarSdk,(n,total)=>status('Checked '+n+' of '+total+' calls…'));
  check(payroll.complete&&payroll.duringRecovery.includes(1));
  if(!session){
    check(payroll.timeline.length===14&&payroll.timeline.every((t,i)=>t.hash===frames.at(-1).rows[i].hash&&t.replay));
    // Preserve the independently decoded proof measurements in the checked timeline.
    payroll.timeline[6].proof=payroll.proof;
    verified=payroll;
    put('origin','Recorded · 14 transactions checked');
    display();
  }
  status(payroll.timeline.length+' records matched. '+(payroll.secondsBeforeActivation?'Ben was paid '+payroll.secondsBeforeActivation+' seconds before activation.':'Ben was paid during recovery.'));
}
async function perform(job,write=false){
  if(busy||ended)return;
  lock(true);
  status('');
  try{await job();}
  catch(error){
    if(write&&session){
      ended=true;
      document.querySelector('#evidence').hidden=false;
      el('choice').hidden=true;
      put('advance','Run stopped');
      const receipt=session.receipt();
      log(receipt.transactions);
      el('save').href=download(receipt);el('save').hidden=false;
      put('stage','No verdict available');
      put('detail','A call could have succeeded. Inspect the public records before starting another run.');
      status('The session stopped. Check Testnet availability and ML-DSA-65 support. Reload to start again.');
    }else{
      status(write?'Could not prepare the live run. Check browser support.':'Could not confirm all records. No live verdict. ');
      if(!liveOnly&&!write&&!session){
        const a=document.createElement('a');
        a.href='/testnet#payroll';a.textContent='Check saved payroll records';
        el('status').append(a);
      }
    }
  }finally{lock(false);}
}
async function step(action){
  const snapshot=await session.run(action);
  if(!['start','pay','grant','spend'].includes(action))state=incidentState(snapshot);
  return snapshot;
}
el('begin').onclick=()=>perform(async()=>{
  status('Preparing disposable keys…');
  await loadSdk();
  const {createAccountRun}=await import('./account.mjs');
  session=createAccountRun({sdk:globalThis.StellarSdk,payroll:true,onProgress:status});
  el('consent').hidden=true;
  if(!liveOnly)el('jump').hidden=el('jumpLabel').hidden=el('review').hidden=true;
  if(liveOnly)document.querySelector('.shortcuts a').href='#exercise';
  put('origin','Live · preparing treasury');
  put('chapter','Live setup');
  put('stage','Creating a fresh payroll');
  put('detail','Waiting for a confirmed balance and the first invoice payment.');
  for(const panel of document.querySelectorAll('.incident .vault,.incident .lab,#evidence'))panel.hidden=true;
  for(const action of ['start','pay','grant','spend','firstInvoice'])await step(action);
  for(const panel of document.querySelectorAll('.incident .vault,.incident .lab,#evidence,#advance'))panel.hidden=false;
  put('origin','Live · disposable treasury');
  index=0;
  display();
  status('Alice received 150 test XLM.');
},true);
el('reference').onclick=e=>e.currentTarget.select();
el('checkB').onclick=()=>perform(async()=>{
  const current=incidentState(await session.refresh());
  if(current.paid===3){state=current;index=2;display();status('The contract marks both rows paid.');}
  else status('Ben’s invoice is still open. Wait for the other relay or use the operator.');
});
el('advance').onclick=()=>perform(async()=>{
  if(!session&&liveOnly)return;
  if(!session)index=(index+1)%phases.length;
  else{
    if(index===6)return verify(session.receipt());
    const action=['recover','resumeBatch','resumeBatch','finish','retry','restore'][index];
    status('Waiting for Stellar…');
    await step(action);
    index=action==='recover'&&state.paid===3?2:action==='resumeBatch'?3:index+1;
    status('');
  }
  display();
},Boolean(session)&&index!==6);
el('back').onclick=()=>{if(!busy&&index>0&&!session){index--;display();}};
el('verify').onclick=()=>perform(()=>verify(sample));
const root=document.querySelector('.incident');
if(liveOnly){
  root.classList.add('live');
  mountAudit();
  for(const node of root.querySelectorAll('#model,#reimport,.check,#review,#jump,#jumpLabel,#proofs>.kicker+a,.next'))node.remove();
  root.querySelector('.vault').hidden=el('advance').hidden=el('evidence').hidden=true;
  root.querySelector('h1').textContent='Run on Stellar Testnet';
  root.querySelector('.brief p').textContent='Each run creates disposable accounts and publishes transactions. Keep this tab open. No balances or results appear until Stellar responds.';
  put('origin','Fresh transactions only');
  put('stage','Freeze a payroll key');
  put('detail','Pay Alice first. Then start recovery and choose who delivers Ben’s invoice. You can inspect each included transaction and download the receipt.');
  const nav=root.querySelector('.shortcuts');
  nav.replaceChildren();
  for(const [id,label] of [['consent','Live payroll'],['audit','Inspect a payroll'],['registryRun','Run imports'],['agentRun','Run two agents'],['standalone','Standalone relay']]){
    const link=document.createElement('a');
    link.href='#'+id;
    link.textContent=label+' ↓';
    nav.append(link);
  }
  root.querySelector('#standalone p').textContent='Save the relay and Ben’s public invoice link before closing the operator tab. Open the file in another browser to settle the invoice directly through Stellar.';
  root.querySelector('#registry .scope').textContent='The registry is a separate escrow contract. Reuse the same IDs and registry for deduplication. The payroll account above uses row numbers.';
  el('consent').open=true;
  el('evidence').open=true;
  el('exercise').after(el('evidence'));
  lock(false);
}
root.hidden=false;
if(liveOnly){reveal();if(location.hash==='#audit')el('audit').scrollIntoView();}
else try{
  sample=await (await fetch('/independent.receipt.json')).json();
  frames=recording(sample);
  const step=Number(new URLSearchParams(location.search).get('step'));
  if(Number.isInteger(step)&&step>=1&&step<=frames.length)index=step-1;
  display();
  lock(false);
  reveal();
}catch{
  put('stage','Recording unavailable');
  reveal();
  status('Reload the page to try again.');
}

function line(parent,text){
  const p=document.createElement('p');
  p.textContent=text;
  parent.append(p);
}
function journal({snapshots,contract,exit}){
  const input=el('payrollLink');
  if(!input.value&&!input.disabled)input.value=location.origin+'/payday#'+contract+'.'+exit;
  const changes=document.createElement('details');
  const title=document.createElement('summary');
  title.textContent='Compare observed payroll states · '+snapshots.length+' readings';
  changes.append(title);
  line(changes,'Amounts in test XLM. Each reading follows one operator step, which can include multiple calls. Signing grants happens locally.');
  const keys=['balance','reserved','atRisk','epoch','paid','recovery'];
  const labels=['balance','unpaid','flexible','epoch','paid mask','recovery'];
  for(const [i,s] of snapshots.entries()){
    const before=snapshots[i-1];
    const diff=[];
    keys.forEach((key,j)=>{
      const show=row=>j<3?String(BigInt(row[key])/10000000n):String(row[key]);
      if(!before||before[key]!==s[key])diff.push(labels[j]+' '+(before?show(before)+' → ':'')+show(s));
    });
    line(changes,s.action+' · ledger '+s.ledger+' · '+(diff.join(', ')||'No change in tracked values'));
  }
  el('journal').replaceChildren(changes);
}
function mountAudit(){
  el('audit').hidden=false;
  const input=el('payrollLink'),button=el('readPayroll'),panel=el('conditions'),file=el('auditFile');
  function clear(){
    if(file.href)URL.revokeObjectURL(file.href);
    file.removeAttribute('href');
    file.hidden=true;
    panel.replaceChildren();
    put('auditStatus','');
  }
  input.oninput=clear;
  button.onclick=async()=>{
    clear();
    button.disabled=input.disabled=true;
    put('auditStatus','Reading the contract, storage and signing rules…');
    try{
      const text=input.value.trim();
      const hash=text.startsWith('#')?text:new URL(text).hash;
      if(!/^#C[A-Z2-7]{55}\.G[A-Z2-7]{55}(?:\.[0-9]{1,2})?$/.test(hash))throw Error();
      const [{parseLink,readPayday}]=await Promise.all([import('./payday.mjs'),loadSdk()]);
      const sdk=globalThis.StellarSdk,ref=parseLink(hash,sdk);
      check(ref);
      const s=await readPayday(sdk,ref);
      check(ref.row===undefined||ref.row<s.rows.length);
      const checks=[
        ['Only the expected exit signer controls the account',s.locked],
        ['Allowance and available funding cover unpaid rows',s.funded],
        ['Settlement window open through ledger '+s.expires,s.open],
        ['Instance and code storage cover the window',s.stored],
      ];
      const limits='Point-in-time RPC read. Refresh after each action. Storage lifetimes are read separately. Future funding, fee access, recovery secrets and recipient availability are unverified.';
      const output={format:'afterlight-payroll-check-v1',network:'Stellar Testnet',contract:ref.contract,exit:ref.exit,
        owner:s.owner,ledger:s.ledger,epoch:s.epoch,recovery:s.recovery,expires:s.expires,storageUntil:s.until,
        flexibleStroops:String(s.flexible),unpaidStroops:String(s.owed),checks,limits,
        rows:s.rows.map(({to,paid,amount},i)=>({invoice:i+1,to,paid,stroops:String(amount)}))};
      file.href=download(output);
      file.hidden=false;
      put('auditStatus','Ledger '+s.ledger+' · '+checks.filter(([,ok])=>ok).length+' of 4 conditions met');
      line(panel,'Treasury '+s.owner);
      line(panel,'Recovery '+s.recovery+' · epoch '+s.epoch+' · flexible '+s.flexible+' stroops · unpaid '+s.owed+' stroops');
      for(const [label,ok] of checks)line(panel,(ok?'Pass':'Unconfirmed')+' · '+label);
      for(const r of output.rows)line(panel,'Invoice '+r.invoice+' · '+(r.paid?'Paid':'Unpaid')+' · '+r.stroops+' stroops · '+r.to);
      line(panel,limits);
    }catch{
      clear();
      put('auditStatus','No verdict. Check the public payday link, Testnet availability and contract storage.');
    }finally{button.disabled=input.disabled=false;}
  };
}
