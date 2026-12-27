import {inspect} from './network.mjs';
import {publicAddress} from './scenarios.mjs';
import {runs} from './runs.mjs';
import {accountRun} from './account-run.mjs';

const form = document.querySelector('#lookup');
const input = document.querySelector('#address');
const result = document.querySelector('#answer');
let pending;

function line(tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  result.append(el);
}

input.addEventListener('input', () => {
  pending?.abort();
  result.replaceChildren();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  pending?.abort();
  const address = input.value.trim();
  if (!publicAddress(address)) {
    input.value = '';
    result.textContent = 'Enter a valid public Stellar address starting with G. Nothing was sent.';
    return;
  }
  pending = new AbortController();
  const {signal} = pending;
  result.textContent = 'Reading signer weights from Stellar Testnet…';
  try {
    const {keys, limits, ledger, other} = await inspect(address, 'test', signal);
    if (signal.aborted) return;
    const weight = Math.max(1, limits.med_threshold);
    result.replaceChildren();
    line('strong', 'Payments need a total weight of ' + weight + '.');
    for (const signer of keys) {
      const name = signer.key === address ? 'Original' : 'Additional';
      line('p', name + ' key ' + signer.key.slice(0, 6) + '…' + signer.key.slice(-5) +
        ' · weight ' + signer.weight + (signer.weight >= weight ? ' · meets it alone' : ' · falls short alone'));
    }
    if (!keys.some(key => key.key === address)) line('p', 'The original key has no weight.');
    if (other) line('p', other + ' special signer(s) excluded from this key check.');
    line('small', 'Account last changed at ledger ' + ledger + '. This checks signing weight only. Account total unknown. Earlier app approvals may still allow spending.');
  } catch {
    if (!signal.aborted) result.textContent = 'Could not read this account. Check the Testnet address and try again.';
  }
});


const byId = id => document.getElementById(id);
const tabs = ['switchLog','rescueLog','accountLog'].map(byId);
const logs = [...runs,accountRun.transactions.map(t=>[t.step,t.ledger,t.hash,t.result])];
const verify = byId('recheck');
let current;
function view(i) {
  current = i;
  document.querySelector('.flow')?.classList.toggle('recovery', i === 1);
  tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(i === index)));
  byId('match').textContent = '';
  byId('ledgerRows').replaceChildren(...logs[i].map(([action,ledger,hash,result]) => {
    const row = document.createElement('tr');
    row.insertCell().textContent = action;
    const state = document.createElement('span');
    const success = ledger && result !== 'failed on ledger';
    state.className = success ? 'confirmed' : 'refused';
    state.textContent = success ? 'Confirmed' : 'Refused';
    row.insertCell().append(state);
    const cell = row.insertCell();
    if (ledger) {
      const link = document.createElement('a');
      link.href = 'https://stellar.expert/explorer/testnet/tx/' + hash;
      link.textContent = ledger + ' \u2197';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      cell.append(link);
    } else cell.textContent = 'tx_bad_auth';
    return row;
  }));
  const proof = accountRun.transactions.find(t=>t.proofBytes);
  byId('note').textContent = i===2 ?
    '1,000 permissions signed locally. A ' + proof.proofBytes.toLocaleString('en-US') +
    '-byte proof revoked them with one writable ledger entry. Both old requests failed on the ledger. The original key was refused before inclusion.' :
    'Stellar rejected the original key before inclusion. That attempt has no ledger entry.';
}
tabs.forEach((tab,i) => tab.onclick = () => view(i));
view(2);
verify.onclick = async () => {
  const index = current;
  verify.disabled = true;
  byId('match').textContent = 'Reading Horizon...';
  try {
    if (index===2) {
      byId('match').textContent='Checking the contract calls and ledger events…';
      const {loadSdk}=await import('./sdk.mjs');
      const {verifyAccountReceipt}=await import('./verify-account.mjs');
      await loadSdk();
      const {count,stopped}=await verifyAccountReceipt(accountRun);
      if(index===current)byId('match').textContent=count+' transactions match. Both old requests failed after recovery replaced their permissions.'+
        (stopped?' Recovery came before the waiting 300 XLM could leave.':'');
      return;
    }
    const {corroborate} = await import('./network.mjs');
    const transactions = runs[index].filter(row => row[1]).map(([,ledger,hash]) => ({ledger,hash,result:'success'}));
    const count = await corroborate({network:'Test SDF Network ; September 2015',transactions});
    if (index === current) byId('match').textContent = count + ' included hashes and ledgers matched.';
  } catch {
    if (index === current) byId('match').textContent = 'Could not confirm every record. Testnet history can expire.';
  } finally { verify.disabled = false; }
};

const invoice = index => index===0?'A':'B';
const number = value => value.toLocaleString('en-US');
const clock = seconds => seconds ? new Date(seconds*1000).toISOString().slice(11,19)+' UTC' : '';

// Only ledger-backed outcomes and metering reach the verdict. The recording,
// step captions, browser snapshots and the claimed grant count are out of scope.
function renderPayroll(output,{count,payroll},report){
  const {proof,complete,missing,duringRecovery,secondsBeforeActivation,timeline,external}=payroll;
  const panel=document.createElement('div');
  panel.className='payrollFacts';
  function add(parent,tag,value){
    const node=document.createElement(tag);
    node.textContent=value;
    parent.append(node);
    return node;
  }
  add(panel,'strong',complete?count+' transactions match Stellar.':'Partial evidence · '+count+' transactions matched.');
  if(!complete){
    add(panel,'p','The contract skipped an already paid row. The original transfer record is missing for invoice '+missing.map(invoice).join(' and ')+'.');
  }else{
    const finding=secondsBeforeActivation?
      'B was paid '+number(secondsBeforeActivation)+' seconds before the new key activated.':
      duringRecovery.includes(1)?'B was paid while the account was recovering.':'Both approved payments cleared.';
    add(panel,'h3',finding);
    add(panel,'p','Each recipient received 150 test XLM. Retrying A transferred zero. The replacement key later paid 1 test XLM from the same account.');
  }
  if(external.length)add(panel,'p','A separate transaction source delivered invoice '+external.map(invoice).join(' and ')+'. A public address cannot identify the person or device.');
  if(complete&&timeline.every(row=>row.replay)){
    const player=add(panel,'section','');
    player.className='ledgerReplay';
    player.setAttribute('aria-label','Verified transaction replay');
    const heading=add(player,'div','');
    const position=add(heading,'span','');
    const explorer=add(heading,'a','');
    explorer.target='_blank';
    explorer.rel='noopener noreferrer';
    const current=add(player,'strong','');
    current.setAttribute('aria-live','polite');
    const bar=add(player,'div','');
    const previous=add(bar,'button','←');
    const slider=add(bar,'input','');
    const next=add(bar,'button','→');
    slider.type='range';
    slider.min=0;
    slider.max=timeline.length-1;
    slider.setAttribute('aria-label','Verified transaction');
    for(const [button,label] of [[previous,'Previous transaction'],[next,'Next transaction']]){
      button.type='button';
      button.setAttribute('aria-label',label);
    }
    const readings=add(player,'dl','');
    const values=['Flexible spending','Invoice A','Invoice B','Payroll delivered'].map(label=>{
      const group=add(readings,'div','');
      add(group,'dt',label);
      return add(group,'dd','');
    });
    function seek(index){
      slider.value=index;
      const {ledger,hash,label,replay}=timeline[index];
      position.textContent='Replay · '+(index+1)+' / '+timeline.length;
      explorer.href='https://stellar.expert/explorer/testnet/tx/'+hash;
      explorer.textContent='Ledger '+number(ledger)+' ↗';
      current.textContent=label;
      slider.setAttribute('aria-valuetext',label+', ledger '+ledger);
      previous.disabled=index===0;
      next.disabled=index===timeline.length-1;
      const fields=[replay.authority,...replay.invoices,replay.delivered+' XLM'];
      values.forEach((value,i)=>value.textContent=fields[i]);
    }
    slider.oninput=()=>seek(slider.valueAsNumber);
    previous.onclick=()=>seek(slider.valueAsNumber-1);
    next.onclick=()=>seek(slider.valueAsNumber+1);
    seek(timeline.findIndex(row=>row.replay.invoices[1]==='Paid'));
    add(player,'small','Step through the checked calls. The amounts cover these two invoices only.');
  }
  const facts=add(panel,'dl','');
  const metric=(title,value)=>{
    const group=add(facts,'div','');
    add(group,'dt',title);
    add(group,'dd',value);
  };
  metric('Recovery proof',number(proof.bytes)+' bytes');
  metric('Instructions declared',number(proof.instructions));
  metric('Writable entries',number(proof.writable));
  metric('Fees across these records',(Number(payroll.fees)/1e7).toFixed(7)+' test XLM');
  const details=add(panel,'details','');
  add(details,'summary','Inspect '+count+' ledger records');
  const list=add(details,'ol','');
  for(const {hash,ledger,createdAt,label} of timeline){
    const row=add(list,'li','');
    add(row,'span',label);
    add(row,'small',clock(createdAt));
    const link=add(row,'a',number(ledger)+' ↗');
    link.setAttribute('aria-label',label+' · Stellar Testnet ledger '+ledger);
    link.href='https://stellar.expert/explorer/testnet/tx/'+hash;
    link.target='_blank';
    link.rel='noopener noreferrer';
  }
  add(details,'small','Payment account');
  add(details,'code',report.owner);
  add(details,'small','Payroll contract');
  add(details,'code',report.contract);
  add(panel,'small','Two requests naming the previous permission epoch failed. '+
    (payroll.diagnostics?'Stellar RPC returned the revoked-permission error. ':'Horizon retains the failed calls without their exact contract error. ')+
    'The check covers these transactions. Local grants and refusals before inclusion cannot be verified here.');
  output.replaceChildren(panel);
}

function ledgerFailure(error){
  if(error.reason==='unavailable')return ['Could not reach Stellar.','This says nothing about your receipt. Check your connection and try again.'];
  if(error.reason==='missing')return ['Stellar has no matching record.',error.message+' The receipt may have been changed, or Testnet may have been reset since the run.'];
  return ['This receipt does not match Stellar.',(error.row?'Transaction '+error.row+' in the file differs from the ledger.':'Its details differ from the ledger.')+
    ' The file was probably changed or damaged after the run.'];
}

async function checkAccount(report,output){
  const {verifyAccountReceipt}=await import('./verify-account.mjs');
  return verifyAccountReceipt(report,globalThis.StellarSdk,(done,total)=>{
    output.textContent='Read '+done+' of '+total+' transactions. Checking transfers and permissions…';
  });
}

const sample = byId('checkSample');
if(sample){
  const output=byId('sampleResult');
  const relay=byId('checkRelay');
  async function verifySample(independent=false){
    if(sample.disabled)return;
    sample.disabled=relay.disabled=true;
    const selected=independent?relay:sample;
    for(const button of [sample,relay])button.setAttribute('aria-pressed',String(button===selected));
    selected.setAttribute('aria-busy','true');
    output.textContent='Loading the public payroll receipt…';
    let loaded=false;
    try{
      const {loadSdk}=await import('./sdk.mjs');
      const [response]=await Promise.all([fetch(independent?'/independent.receipt.json':'/payroll.receipt.json',{credentials:'omit'}),loadSdk()]);
      if(!response.ok)throw Error();
      const report=await response.json();
      loaded=true;
      output.textContent='Reading transaction records from Stellar Testnet…';
      const result=await checkAccount(report,output);
      if(!result.payroll||independent!==result.payroll.external.includes(1))throw Error();
      renderPayroll(output,result,report);
    }catch(error){
      output.textContent=loaded?ledgerFailure(error).join(' '):'Could not load the receipt or checker. No verdict is available. Please retry.';
    }finally{
      sample.disabled=relay.disabled=false;
      selected.removeAttribute('aria-busy');
    }
  }
  sample.onclick=()=>verifySample();
  relay.onclick=()=>verifySample(true);
  const openSample=()=>{if(location.hash==='#payroll-proof')verifySample();else if(location.hash==='#independent-proof')verifySample(true);};
  addEventListener('hashchange',openSample);
  openSample();
}

const receiptForm = byId('receiptForm');
if (receiptForm) {
  const picker = byId('receiptFile');
  const submit = receiptForm.querySelector('button');
  const output = byId('receiptResult');
  picker.onchange = () => output.replaceChildren();
  receiptForm.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const [file] = picker.files;
    submit.disabled = picker.disabled = true;
    let report, stage = 'file';
    try {
      if (!file || file.size > 32768) throw Error();
      const input=JSON.parse(await file.text());
      stage = 'load';
      const {verifyHandover, validateHandover} = await import('./verify-handover.mjs');
      if(input.format==='afterlight-account-v1'){
        const {validateAccountReceipt}=await import('./verify-account.mjs');
        stage = 'file';
        report=validateAccountReceipt(input);
        stage = 'load';
        output.textContent='Checking the account, payments and recovery proof transaction…';
        const {loadSdk}=await import('./sdk.mjs');
        await loadSdk();
        stage = 'ledger';
        const result=await checkAccount(report,output);
        if(result.payroll)return renderPayroll(output,result,report);
        const {count,stopped}=result;
        output.textContent=count===7?'7 transactions match. The over-cap request moved nothing and ended that app’s permission. A different app then paid from the same address.':
          count+' transactions match. Two requests for the replaced permissions failed on the ledger, then the same account paid. '+
          (count===12?'The waiting 300 XLM left before the recovery.':stopped?'Recovery came before the waiting 300 XLM could leave.':'The waiting 300 XLM could have left before the recovery. This receipt would not show it.')+
          ' The ledger cannot confirm who signed the refused requests, the number of local grants or the refusal at submission.';
        return;
      }
      stage = 'file';
      report = validateHandover(input);
      stage = 'load';
      output.textContent = 'Checking the signatures and payment records…';
      const {loadSdk} = await import('./sdk.mjs');
      await loadSdk();
      stage = 'ledger';
      await verifyHandover(report);
      const summary = document.createElement('strong');
      summary.textContent = 'Both ' + report.amount + ' XLM payments match.';
      const address = document.createElement('code');
      address.textContent = report.account;
      output.replaceChildren(summary, address,
        'Same sender and recipient. The signatures and approved key change match Stellar. The refused attempt has no ledger entry and cannot be verified independently.');
    } catch (error) {
      const verdict = document.createElement('strong');
      let detail;
      if (stage === 'file') {
        verdict.textContent = 'This is not a complete Afterlight receipt.';
        detail = 'The file is unfinished, was changed or is over 32 KB. No hashes were sent.';
      } else if (stage === 'load') {
        verdict.textContent = 'The checker did not load.';
        detail = 'This says nothing about your receipt. Check your connection and try again.';
      } else {
        [verdict.textContent,detail]=ledgerFailure(error);
      }
      output.replaceChildren(verdict, ' ' + detail);
    } finally {
      submit.disabled = picker.disabled = false;
    }
  };
}
