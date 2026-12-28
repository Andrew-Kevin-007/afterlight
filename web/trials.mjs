import {loadSdk} from './sdk.mjs';
import {check,unit} from './account-keys.mjs';

import {mountReimport} from './reimport.mjs';
mountReimport(document.getElementById('reimport'));

const tests={
  standalone:async(sdk,receipt)=>{
    const {verifyTransfer}=await import('./standalone.mjs');
    const t=await verifyTransfer(sdk,receipt);
    check(t.row===1&&t.amount===150n*unit);
    return ['Confirmed one native transfer to the second recipient.',[[t,'Invoice B · 150 XLM']]];
  },
  registry:async(sdk,receipt)=>{
    const {verifyCommitments}=await import('./verify-commitments.mjs');
    const {results,totalXlm}=await verifyCommitments(sdk,receipt);
    return [totalXlm+' XLM delivered. Reimporting all three IDs funded nothing extra.',
      [[receipt.transactions[0],'Registry deployed'],...results.map(t=>[t,t.step+' · '+t.xlm+' XLM · '+t.writes+' writable entries'])]];
  },
  agent:async(sdk,receipt)=>{
    const {verifyService}=await import('./verify-service.mjs');
    const r=await verifyService(sdk,receipt);
    return [r.count+' calls matched. Two different fee accounts paid before and during recovery.',
      [[r.first,'First report paid'],[r.recovery,'Recovery started'],[r.second,'Second report paid'],[r.activation,'Replacement active']]];
  },
};

function render(output,[verdict,rows]){
  output.textContent=verdict;
  for(const [t,label] of rows){
    const a=document.createElement('a');
    a.href='https://stellar.expert/explorer/testnet/tx/'+t.hash;
    a.target='_blank';a.rel='noopener';
    a.textContent=label+' · '+t.ledger+' ↗';
    output.append(a);
  }
  output.dataset.matched='true';
}
for(const [id,test] of Object.entries(tests)){
  const box=document.querySelector('#'+id+' .check');
  const output=document.createElement('output');
  box.append(output);
  const button=box.querySelector('button');
  button.onclick=async()=>{
    button.disabled=true;
    output.dataset.matched='false';
    output.textContent='Checking the public transaction records…';
    try{
      const [,receipt]=await Promise.all([loadSdk(),fetch(box.querySelector('a').href).then(r=>r.json())]);
      render(output,await test(globalThis.StellarSdk,receipt));
    }catch{output.textContent='Could not verify all records. The recording remains unconfirmed. Check Testnet history and try again.';}
    finally{button.disabled=false;}
  };
}

const start=document.getElementById('newRegistry');
start.onclick=async()=>{
  start.disabled=true;
  const output=document.createElement('output');
  start.after(output);
  const progress=message=>output.textContent=message;
  progress('Preparing a new Testnet registry…');
  try{
    await loadSdk();
    const {runRegistry}=await import('./registry-run.mjs');
    const sdk=globalThis.StellarSdk;
    const receipt=await runRegistry(sdk,progress);
    render(output,await tests.registry(sdk,receipt));
    const file=document.createElement('a');
    file.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));
    file.download='commitments.receipt.json';
    file.textContent='Download this run ↓';
    output.append(file);
  }catch{progress('Could not confirm this run. Some Testnet transactions may have settled. Reloading creates a separate registry.');}
};

const agent=document.getElementById('newAgent');
agent.onclick=async()=>{
  agent.disabled=true;
  const output=document.getElementById('agentStatus');
  const log=document.getElementById('agentLog');
  const progress=message=>output.textContent=message;
  function append(item){
    const li=document.createElement('li');
    li.append(item);
    log.append(li);
  }
  function onEvent({step,hash,ledger}){
    if(!ledger)return append(step+' · no ledger entry');
    const a=document.createElement('a');
    a.textContent=step+' · '+ledger+' ↗';
    a.href='https://stellar.expert/explorer/testnet/tx/'+hash;
    a.target='_blank';a.rel='noopener';
    append(a);
  }
  function onReport(r){
    append('Report '+(r.terms.row+1)+' received · flexible spending '+Number(r.flexibleStroops)/1e7+' test XLM');
  }
  progress('Loading the Stellar SDK…');
  try{
    await loadSdk();
    const {runAgent}=await import('./agent-live.mjs');
    const {receipt,verified}=await runAgent(globalThis.StellarSdk,{progress,onEvent,onReport});
    progress(verified.count+' Stellar records matched. Both reports delivered.');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(receipt)],{type:'application/json'}));
    a.download='afterlight-agent.receipt.json';
    a.textContent='Download this run ↓';
    output.append(document.createElement('br'),a);
    output.dataset.matched='true';
  }catch{
    progress('Run unconfirmed. Check any transactions below. For a fresh run, use a browser with ML-DSA-65 and Testnet access. You can still inspect the saved run.');
  }
};
