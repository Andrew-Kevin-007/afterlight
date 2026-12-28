import {continuity,reference} from './continuity.mjs';
import {xlm} from '../web/exposure.mjs';

const relay=continuity(globalThis.StellarSdk);
const el=id=>document.getElementById(id);
const result=el('result'),proof=el('proof'),input=el('link');
function append(parent,tag,text){
  const node=document.createElement(tag);
  node.textContent=text;
  parent.append(node);
  return node;
}
function say(message,failed=false){
  el('status').setAttribute('role',failed?'alert':'status');
  el('status').textContent=message;
}
function lock(busy){
  el('check').disabled=el('file').disabled=input.disabled=busy;
  for(const button of result.querySelectorAll('button'))button.disabled=busy;
}
function showTransfer(payment,receipt){
  proof.replaceChildren();
  proof.hidden=false;
  append(proof,'h2',xlm(payment.amount)+' test XLM transferred');
  append(proof,'p','Row '+(payment.row+1)+' · Ledger '+payment.ledger+' · Fee '+xlm(payment.fee)+' test XLM');
  for(const [name,value] of [['Contract',payment.contract],['Payroll account',payment.owner],['Recipient',payment.to],
    ['Fee account',payment.source],['Transaction',payment.hash]]){
    append(proof,'strong',name);
    append(proof,'code',value);
  }
  const link=append(proof,'a','Inspect on Stellar Expert ↗');
  link.href='https://stellar.expert/explorer/testnet/tx/'+payment.hash;
  link.target='_blank';
  link.rel='noopener noreferrer';
  if(receipt){
    const button=append(append(proof,'p',''),'button','Save transfer receipt');
    button.onclick=()=>{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'}));
      a.download='transfer-'+payment.hash+'.json';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    };
  }
}
function show(view){
  result.replaceChildren();
  result.hidden=false;
  append(result,'h2','Ledger '+view.ledger+' · Epoch '+view.epoch);
  append(result,'p',view.recovery==='Pending'?'Recovery in progress. New spending is frozen.':
    'Discretionary spending available through this contract · '+xlm(view.flexible)+' test XLM');
  append(result,'strong','Payroll account');
  append(result,'code',view.owner);
  append(result,'strong','Contract');
  append(result,'code',view.contract);
  const checks=[['Original signer off and exit confirmed',view.locked],['Funding covers unpaid rows',view.funded],
    ['Storage through expiry',view.stored],['Window through ledger '+view.expires,view.open]];
  append(result,'small','Payroll code matched. '+checks.map(([name,ok])=>name+' '+(ok?'✓':'(unconfirmed)')).join(' · '));
  for(const line of view.rows){
    const article=append(result,'article','');
    append(article,'strong','Payment '+(line.row+1)+' · '+xlm(line.amount)+' test XLM');
    append(article,'code',line.to);
    if(line.paid)append(article,'strong','Paid · no further transfer');
    else if(!view.confirmed)append(article,'strong',view.open?'Unconfirmed · cannot collect':'Payment window closed');
    else{
      const button=append(article,'button','Collect '+xlm(line.amount)+' test XLM');
      button.onclick=()=>collect(line);
      append(article,'small','Posts a public transaction with a disposable Testnet fee account. Check the recipient first.');
    }
  }
}
async function collect(line){
  lock(true);
  say('Rechecking the row, funding a temporary fee account and waiting for Stellar…');
  proof.hidden=true;
  try{
    const response=await relay.collect(line.link,line);
    show(response.view);
    if(response.status==='paid'){
      showTransfer(response.payment,response.receipt);
      say('Paid. The contract event, native transfer and paid row agree.');
    }else say('This row already settled. No new transfer was made by this request.');
  }catch{
    result.hidden=true;
    say('Unconfirmed. A payment may have gone through. Read the same link again to check its status.',true);
  }finally{lock(false);}
}
input.oninput=()=>{
  result.hidden=proof.hidden=true;
  say('Check the link to see its current status.');
};
el('check').onclick=async()=>{
  result.hidden=proof.hidden=true;
  try{reference(globalThis.StellarSdk,input.value);}
  catch{return say('Paste the complete public payday link including the part after #.',true);}
  lock(true);
  say('Checking contract code, signer, storage, allowance and payment status…');
  try{
    show(await relay.read(input.value));
    say('Read directly from Stellar Testnet.');
  }catch{say('Unable to verify this invoice. Check the link, Stellar connection and contract availability.',true);}
  finally{lock(false);}
};
el('file').onchange=async()=>{
  const file=el('file').files[0];
  if(!file)return;
  result.hidden=proof.hidden=true;
  lock(true);
  say('Reading the public transaction from Horizon…');
  try{
    if(file.size>8192)throw Error();
    showTransfer(await relay.verify(JSON.parse(await file.text())));
    say('The ledger confirms this transfer. No payment requested.');
  }catch{say('Transfer unconfirmed. Check the file and Stellar Testnet history.',true);}
  finally{el('file').value='';lock(false);}
};
lock(false);
say('Ready. This file needs an internet connection to Stellar Testnet.');
