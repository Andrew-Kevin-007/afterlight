import {phases,recording,incidentState,report} from './incident.mjs';
import './trials.mjs';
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
  const details=id==='reimport'?target.querySelector('details'):target;
  if(!details||details.hidden)return;
  details.open=true;
  requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));
}
addEventListener('hashchange',reveal);
el('jump').replaceChildren(...phases.map(([title],i)=>new Option((i+1)+' · '+title,i)));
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
    li.append(note);
    return li;
  }));
}
function display(){
  if(!session)state=frames[index];
  el('jump').selectedIndex=index;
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
  el('back').disabled=index===0;
  el('choice').hidden=!session||index!==1;
  if(session){
    const receipt=session.receipt();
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
  model();
}

function lock(locked){
  busy=locked;
  el('jump').disabled=locked||Boolean(session);
  for(const id of ['advance','verify','begin','checkB'])el(id).disabled=locked||ended;
  el('back').disabled=locked||index===0;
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
      status('The session stopped. Check Testnet availability and ML-DSA-65 support. Reload to return to the recording.');
    }else{
      status(write?'Could not prepare the live run. Check browser support.':'Could not confirm all records. No live verdict. ');
      if(!write&&!session){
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
  el('jump').hidden=el('jumpLabel').hidden=el('consent').hidden=el('review').hidden=true;
  put('origin','Live · preparing treasury');
  put('chapter','Live setup');
  put('stage','Creating a fresh payroll');
  put('detail','The last replay is hidden until a fresh balance is confirmed.');
  for(const selector of ['.vault','.lab','#evidence'])document.querySelector(selector).hidden=true;
  for(const action of ['start','pay','grant','spend','firstInvoice'])await step(action);
  for(const selector of ['.vault','.lab','#evidence'])document.querySelector(selector).hidden=false;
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
try{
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
