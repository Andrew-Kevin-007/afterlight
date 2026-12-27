import {loadSdk} from './sdk.mjs';
import {xlm} from './exposure.mjs';
import {formatLink,openPayday,parseLink,parsePeople,readPayday,racePayday,relay,statusReport,timeLeft} from './payday.mjs';

const el=id=>document.getElementById(id);
const short=s=>s.slice(0,6)+'…'+s.slice(-6);
const known=/^(This browser cannot|This link does not|This contract holds|Stellar could not|Preflight refused|Testnet quoted|Submission refused|Transaction failed on ledger|The ledger changed|The Testnet contracts|The allowance or storage)/;
let sdk,ref,names=[],pay,busy=false,shown=0,lastLedger=0;
// Nothing from the Stellar library runs until the visitor edits the form or opens a payday link.
const library=async()=>{await loadSdk();sdk=globalThis.StellarSdk;};

function status(text,failed=false){
  el('manualLink').hidden=true;
  el('progress').textContent=text;
  el('progress').toggleAttribute('data-failed',failed);
}
const explain=(error,fallback)=>status(known.test(error?.message)?error.message:fallback,true);
function add(list,text){
  const item=document.createElement('li');
  item.append(text);
  el(list).append(item);
  return item;
}
function logged(step,event){
  const item=add('activity',step),result=document.createElement(event.hash?'a':'span');
  if(event.hash){
    lastLedger=Math.max(lastLedger,event.ledger);
    result.href='https://stellar.expert/explorer/testnet/tx/'+event.hash;
    result.target='_blank';
    result.rel='noopener noreferrer';
    result.textContent='Ledger '+event.ledger+' ↗';
  }else result.textContent=event.code==='tx_bad_auth'?'Refused by Stellar':event.code??'';
  item.append(result);
}
async function copy(button,fragment){
  const label=button.textContent;
  const link=location.origin+'/payday'+fragment;
  try{await navigator.clipboard.writeText(link);button.textContent='Copied';el('manualLink').hidden=true;}
  catch{
    status('Automatic copying is unavailable. Select and copy this link.',true);
    el('manualLink').textContent=link;
    el('manualLink').hidden=false;
    el('manualLink').scrollIntoView({block:'nearest'});
  }
  setTimeout(()=>{button.textContent=label;},1600);
}

function download(view){
  const report=statusReport(ref,view);
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));
  link.download='payday-'+ref.contract.slice(0,8)+'-'+view.ledger+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

function draw(view){
  const mine=ref.row===undefined?null:view.rows[ref.row];
  const paid=view.rows.filter(r=>r.paid).length,left=view.rows.length-paid;
  if(ref.row!==undefined&&!mine)throw Error('This link does not match a payment.');
  el('create').hidden=el('preview').hidden=true;
  el('sheet').hidden=el('again').hidden=false;
  el('checks').replaceChildren();
  el('rows').replaceChildren();
  const done=mine?mine.paid:!left;
  const waiting=mine?xlm(mine.amount)+' XLM':xlm(view.owed)+' XLM';
  document.title=(mine?'Payment '+(ref.row+1):'Payday')+' | Afterlight';
  el('stamp').textContent='Ledger '+view.ledger;
  el('title').textContent=done?(mine?waiting+' paid.':'Everyone is paid.'):
    !view.open?'Payday closed.':view.confirmed?waiting+' funded.':'Funding unconfirmed.';
  el('lead').textContent=done?(mine?'Stellar recorded this payment. A retry of this row transfers nothing.':
    paid+' payments completed. Retrying these same rows transfers nothing.'):
    !view.open?'This payment window ended before '+(mine?'this row was paid.':'all rows were paid.'):
    !view.confirmed?'Check the details before you rely on this payment. A new batch could pay the same rows again.':
    mine?'Check the destination below. Anyone can request this transfer. Only the approved address receives it.':
    paid+' of '+view.rows.length+' payments completed. Send the links or pay the remaining rows here.';
  el('destination').hidden=!mine;
  el('recipient').textContent=mine?.to??'';
  const frozen=view.recovery==='Pending';
  el('authority').textContent=frozen?'Recovery in progress':view.recovery==='Off'?'Proof recovery off':'No recovery pending';
  el('epoch').textContent='Epoch '+view.epoch;
  el('flexible').textContent=xlm(view.flexible)+' XLM';
  el('fixed').textContent=xlm(view.owed)+' XLM';
  el('rights').textContent=(frozen?'The contract blocks new spending choices. ':'')+
    (!view.owed?'Every approved row has settled.':!view.open?'Unpaid rows have expired.':
      'Anyone can submit an approved row. The contract fixes the amount and destination.');
  el('rowTitle').textContent=mine?'Payment '+(ref.row+1)+' of '+view.rows.length:paid+' of '+view.rows.length+' paid';
  el('window').textContent=timeLeft(view);
  const note=(ok,yes,no)=>{add('checks',ok?yes:no).toggleAttribute('data-failed',!ok);};
  add('checks','The contract code matches the Afterlight payroll build and uses test XLM.');
  if(!done&&view.open){
    note(view.locked,'The original key is off. The only signer matches the exit after ledger '+view.expires+'.',
      'Could not confirm the original key is off with the expected exit.');
    note(view.funded,'The allowance and balance cover every unpaid row.','Could not confirm funding for every unpaid row.');
    note(view.stored,'Instance and code stay available through ledger '+view.expires+'.',
      'Stellar may archive the contract or its code before ledger '+view.expires+'.');
  }
  add('checks','Storage lasts through ledger '+view.until[0]+' for the instance and '+view.until[1]+' for its code.');
  el('contract').href='https://stellar.expert/explorer/testnet/contract/'+ref.contract;
  el('source').href='https://stellar.expert/explorer/testnet/account/'+view.owner;
  el('summary').textContent=done?'Status comes from the contract’s paid rows.':!view.open?'Expired rows cannot settle.':
    view.confirmed?'Funding checked at ledger '+view.ledger+'. Prior approvals to other contracts may exist.':
    'The ledger checks are incomplete. Inspect the evidence below.';
  el('evidence').open=!done&&view.open&&!view.confirmed;
  const button=el('collect');
  button.hidden=done||!view.confirmed;
  button.textContent=mine?'Collect my pay':left===1?'Pay the last person':'Pay everyone';
  button.onclick=()=>settle(mine?[ref.row]:view.rows.flatMap((r,i)=>r.paid?[]:[i]));
  el('sharing').hidden=!!mine;
  el('share').onclick=()=>copy(el('share'),formatLink(ref));
  el('export').onclick=()=>download(view);
  if(!mine)for(const [i,row] of view.rows.entries()){
    const item=document.createElement('li'),who=document.createElement('div'),address=document.createElement('small');
    const amount=document.createElement('strong'),state=document.createElement('span');
    address.textContent=short(row.to);
    address.title=row.to;
    who.append(names[i]||'Payment '+(i+1),address);
    amount.textContent=xlm(row.amount)+' XLM';
    if(row.paid)state.textContent='Paid';
    else if(!view.open)state.textContent='Expired';
    else if(!view.confirmed)state.textContent='Unconfirmed';
    else{
      const link=document.createElement('button');
      link.className='link';
      link.textContent='Copy pay link';
      link.setAttribute('aria-label','Copy the pay link for '+(names[i]||'payment '+(i+1)));
      link.onclick=()=>copy(link,formatLink({...ref,row:i}));
      state.append(link);
    }
    item.append(who,amount,state);
    el('rows').append(item);
  }
  el('after').hidden=!!mine||!view.locked||history.state?.discarded===ref.contract;
  el('closer').textContent=short(ref.exit);
  el('closeCode').textContent=view.closeCode;
  el('closeLink').href='/protect?jury=relay#'+ref.exit+'.'+view.closeCode;
  el('note').textContent='Test XLM only. Anyone can read every row. Collection uses a disposable Testnet fee account. No independent audit.';
}

// Ignore a slow answer if the visitor has moved to another link.
async function show(){
  const turn=++shown;
  el('again').disabled=el('collect').disabled=true;
  status('Reading Stellar…');
  try{
    const view=await readPayday(sdk,ref,lastLedger);
    if(turn!==shown)return;
    draw(view);
    status('');
    return true;
  }catch(error){
    if(turn!==shown)return;
    el('sheet').hidden=el('collect').hidden=el('destination').hidden=true;
    el('stamp').textContent='Unconfirmed';
    el('title').textContent='Could not refresh payday.';
    el('lead').textContent='Keep this link. Check the same batch before you try again. Creating another batch can pay the same people twice.';
    el('again').hidden=false;
    explain(error,'Could not read this payday. Check your connection and the link.');
  }finally{
    if(turn===shown)el('again').disabled=el('collect').disabled=false;
  }
}

async function settle(rows){
  if(busy)return;
  busy=el('collect').disabled=el('again').disabled=true;
  let failure;
  try{
    pay??=relay(sdk);
    for(const [n,row] of rows.entries()){
      status(rows.length===1?'Asking Stellar to make the payment…':'Paying person '+(n+1)+' of '+rows.length+'…');
      const result=await pay(ref.contract,row);
      logged(result.paid?'Paid '+(names[row]||'payment '+(row+1)):'Payment '+(row+1)+' was already made',result);
    }
  }catch(error){failure=error;}
  const refreshed=await show();
  if(failure&&refreshed)explain(failure,'A request did not finish. Check the updated row status. Retrying the same row cannot transfer twice.');
  busy=el('collect').disabled=el('again').disabled=false;
}

async function review(){
  if(!sdk){
    try{await library();}
    catch{return status('Could not load the Stellar library. Check your connection and reload.',true);}
  }
  const {lines,errors,total}=parsePeople(el('people').value,sdk);
  const list=el('problems');
  list.replaceChildren();
  list.classList.toggle('ok',!errors.length);
  el('peopleCount').textContent=errors.length?'—':lines.length;
  el('planned').textContent=errors.length?'—':xlm(total)+' XLM';
  for(const {line,reason} of errors)add('problems',(line?'Line '+line+'. ':'')+reason);
  if(!errors.length&&lines.length)add('problems',lines.length+(lines.length===1?' person':' people')+', '+xlm(total)+' XLM in total.');
  el('lock').disabled=!!ref||busy||!!errors.length||!lines.length;
  return lines;
}

async function create(event){
  event.preventDefault();
  const lines=await review();
  if(busy||!lines||el('lock').disabled)return;
  const typed=el('exit').value.trim();
  if(typed&&!sdk.StrKey.isValidEd25519PublicKey(typed))return status('Check your wallet address. It starts with G.',true);
  const controls=[...el('create').elements];
  busy=true;
  for(const c of controls)c.disabled=true;
  status('Preparing Testnet payroll…');
  el('progress').scrollIntoView({block:'nearest'});
  try{
    await openPayday(sdk,{lines,exit:typed||sdk.Keypair.random().publicKey(),record:logged,progress:status,
      onReference:publicRef=>{
        ref=publicRef;
        names=lines.map(l=>l.name);
        history.replaceState(typed?null:{discarded:ref.contract},'',formatLink(ref));
        el('create').hidden=el('preview').hidden=true;
        el('stamp').textContent='Checking setup';
        el('title').textContent='Setting up payday…';
        el('lead').textContent='Keep this tab open. The address bar now holds the public link to check this batch if the connection drops.';
      },
    });
    await show();
  }catch(error){
    if(ref){
      if(await show())status('Setup was interrupted. Review the ledger checks before taking any further action.',true);
    }else explain(error,'Setup stopped before submitting the payroll contract. Check the connection and try again.');
  }finally{
    for(const c of controls)c.disabled=false;
    busy=false;
    review();
  }
}

// Naming a wallet is optional, so say what happens without one before the account is locked.
const leftover=()=>{el('leftover').hidden=!!el('exit').value.trim();};
el('exit').oninput=leftover;
el('people').oninput=review;
el('create').onsubmit=create;
el('again').onclick=show;
el('sample').onclick=async()=>{
  if(!sdk&&!await review())return;
  el('people').value=[['Asha','150'],['Ben','90.5'],['Chen','210']]
    .map(([name,amount])=>[name,sdk.Keypair.random().publicKey(),amount].join(', ')).join('\n');
  review();
};
el('wallet').onclick=async()=>{
  const button=el('wallet');
  if(!sdk&&!await review())return;
  button.disabled=true;
  status('Choose a Testnet account in your wallet and sign the check.');
  let wallet;
  try{
    wallet=await import('./wallet.mjs');
    const signal=AbortSignal.timeout(110000);
    const account=await wallet.selectWallet('test',signal);
    await wallet.verifyWallet(account,signal,sdk.Keypair);
    el('exit').value=account.address;
    leftover();
    status('Wallet checked.');
  }catch(error){status(wallet?wallet.walletError(error):'Could not load the wallet check. Paste the address instead.',true);}
  finally{button.disabled=false;}
};
addEventListener('hashchange',()=>location.reload());

function prepareRace(){
  document.title='Two relays, one invoice | Afterlight';
  el('raceIntro').hidden=el('raceBoard').hidden=false;
  el('stamp').textContent='Live experiment';
  el('title').textContent='Can you pay it twice?';
  el('lead').textContent='Send the same invoice from two accounts at once. Watch which one pays and check the recipient’s actual balance.';
  const lanes=[...document.querySelectorAll('.raceLane')];
  const start=el('raceStart');
  const read=el('raceRead');
  const onAttempt=(i,hash,ledger)=>{
    lanes[i].querySelector('strong').textContent='Included';
    const link=lanes[i].querySelector('a');
    link.href='https://stellar.expert/explorer/testnet/tx/'+hash;
    link.textContent='Ledger '+ledger+' ↗';
    link.hidden=false;
  };
  async function recordedRace(){
    const {verifyRecordedRace}=await import('./verify-account.mjs');
    const receipt=await (await fetch('/race.receipt.json')).json();
    const results=await verifyRecordedRace(sdk,receipt);
    results.forEach(({hash,ledger},i)=>onAttempt(i,hash,ledger));
    return {results,receiver:receipt.identity.staff[0]};
  }
  start.onclick=()=>run(false);
  read.onclick=()=>run(true);
  async function run(recorded){
    start.disabled=read.disabled=true;
    el('stamp').textContent=recorded?'Checking recorded race':'Preparing live race';
    const progress=message=>{el('raceResult').textContent=message;};
    progress(recorded?'Matching both transaction records with Stellar…':'Preparing payroll…');
    lanes.forEach(l=>l.querySelector('strong').textContent=recorded?'Checking':'Preparing');
    try{
      await library();
      const result=recorded?await recordedRace():await racePayday(sdk,{record:logged,progress,onReference:ref=>{
        const link=el('raceBatch');
        link.href='/payday'+formatLink(ref);
        link.target='_blank';
        link.rel='noopener';
        link.hidden=false;
        history.replaceState({discarded:ref.contract},'',link.href);
      },onAttempt});
      for(const [i,attempt] of result.results.entries()){
        lanes[i].dataset.paid=String(attempt.paid);
        lanes[i].querySelector('strong').textContent=attempt.paid?'Paid 150 XLM':'Skipped · 0 XLM';
      }
      const [a,b]=result.results;
      el('title').textContent='Two requests. One payment.';
      el('lead').textContent='Stellar confirmed both calls. Only one transferred money. The contract recorded the payment and moved the funds together.';
      el('raceBalance').textContent=recorded?'The two recorded calls include one native transfer of 150 test XLM.':'Recipient balance '+xlm(result.start)+' → '+xlm(result.end)+' test XLM. The opening balance was funded separately.';
      el('raceReceiver').href='https://stellar.expert/explorer/testnet/account/'+result.receiver;
      el('raceReceiver').hidden=false;
      progress((a.ledger===b.ledger?'Both landed in the same ledger. ':'The requests landed in different ledgers. ')+
        'The two relays paid '+xlm(BigInt(a.fee)+BigInt(b.fee))+' test XLM in fees.');
      el('stamp').textContent=recorded?'Verified recording':'Verified on Testnet';
    }catch(error){
      el('stamp').textContent='Unconfirmed';
      el('title').textContent='The result is incomplete.';
      el('lead').textContent=recorded?'No payment was requested. The recording could not be checked.':'A payment may have gone through. Check the original batch if available before starting another test.';
      progress(known.test(error.message)?error.message:'Could not match both calls and the balance. No verdict is available.');
    }finally{
      start.hidden=read.hidden=true;
      const again=document.createElement('a');
      again.href='/payday?race=1';
      again.textContent='Return to race setup';
      el('raceIntro').append(again);
    }
  }
}

if(location.hash.length<2&&new URLSearchParams(location.search).get('race')==='1')prepareRace();
else if(location.hash.length<2)el('create').hidden=el('preview').hidden=false;
else try{
  await library();
  ref=parseLink(location.hash,sdk);
  if(ref){
    el('title').textContent='Checking this payday…';
    el('stamp').textContent='Loading';
    el('lead').textContent='Reading fixed recipients, payment status and account permissions from Stellar.';
    await show();
  }else{
    el('create').hidden=el('preview').hidden=false;
    status('That link is incomplete. Ask for it again, or start a new payday.',true);
  }
}catch{status('Could not load the page. Reload to try again.',true);}
