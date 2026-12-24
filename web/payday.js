import {loadSdk} from './sdk.mjs';
import {xlm} from './exposure.mjs';
import {formatLink,openPayday,parseLink,parsePeople,readPayday,relay} from './payday.mjs';

const el=id=>document.getElementById(id);
const short=s=>s.slice(0,6)+'…'+s.slice(-6);
const known=/^(This browser cannot|This link does not|This contract holds|Stellar could not|Preflight refused|Testnet quoted|Submission refused|Transaction failed on ledger|The ledger changed|The Testnet contracts|The allowance or storage)/;
let sdk,ref,names=[],pay,busy=false,shown=0,unclaimed=false;
// Nothing from the Stellar library runs until the visitor edits the form or opens a payday link.
const library=async()=>{await loadSdk();sdk=globalThis.StellarSdk;};

function status(text,failed=false){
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
    result.href='https://stellar.expert/explorer/testnet/tx/'+event.hash;
    result.target='_blank';
    result.rel='noopener noreferrer';
    result.textContent='Ledger '+event.ledger+' ↗';
  }else result.textContent=event.code==='tx_bad_auth'?'Refused by Stellar':event.code??'';
  item.append(result);
}
async function copy(button,fragment){
  const label=button.textContent;
  try{await navigator.clipboard.writeText(location.origin+'/payday'+fragment);button.textContent='Copied';}
  catch{status('Copying is blocked in this browser. Open the link and copy it from the address bar.',true);}
  setTimeout(()=>{button.textContent=label;},1600);
}

function draw(view){
  const mine=ref.row===undefined?null:view.rows[ref.row];
  const paid=view.rows.filter(r=>r.paid).length,left=view.rows.length-paid;
  if(ref.row!==undefined&&!mine)throw Error('This link does not match a payment.');
  el('create').hidden=true;
  el('sheet').hidden=el('again').hidden=false;
  el('checks').replaceChildren();
  el('rows').replaceChildren();
  const done=mine?mine.paid:!left;
  const waiting=mine?xlm(mine.amount)+' XLM':xlm(view.owed)+' XLM';
  document.title=(mine?'Your pay':'Payday')+' | Afterlight';
  el('title').textContent=done?(mine?'You were paid '+waiting+'.':'Everyone is paid.'):
    !view.open?'This payday has closed.':view.guaranteed?waiting+(mine?' is locked in for you.':' is locked in.'):
      'Not confirmed. Ask before you rely on it.';
  el('lead').textContent=done?(mine?'Stellar sent it to '+mine.to+'.':paid+' payments made. None can be repeated.'):
    mine?'Check that this is your address: '+mine.to+'. You can collect now, without the company.':
      paid+' of '+view.rows.length+' people paid. Send each person their link, or pay everyone now.';
  if(!done){
    const note=(ok,yes,no)=>{add('checks',ok?yes:no).toggleAttribute('data-failed',!ok);};
    add('checks',mine?'Your address and amount are fixed on Stellar.':'Every address and amount is fixed on Stellar.');
    note(view.locked,'The company’s own key is switched off until payday closes.','The company’s key may still be able to move this money.');
    note(view.funded,'The money for every unpaid person is there.','The money for every unpaid person is not secured.');
    if(!view.stored)note(false,'','Stellar may archive this payday before it closes.');
    const hours=Math.max(1,Math.round((view.expires-view.ledger)*5/3600));
    note(view.open,'Open for about '+(hours<48?hours+(hours===1?' more hour.':' more hours.'):Math.round(hours/24)+' more days.'),'Closed at ledger '+view.expires+'.');
  }
  if(!done&&view.guaranteed)add('checks','Stellar does not list permissions the company gave to other contracts before setup. If you do not trust the company, collect now.').dataset.caution='';
  const button=el('collect');
  button.hidden=done||!view.open;
  button.textContent=mine?'Collect my pay':left===1?'Pay the last person':'Pay everyone';
  button.onclick=()=>settle(mine?[ref.row]:view.rows.flatMap((r,i)=>r.paid?[]:[i]));
  el('share').hidden=!!mine;
  el('share').onclick=()=>copy(el('share'),formatLink(ref));
  if(!mine)for(const [i,row] of view.rows.entries()){
    const item=document.createElement('li'),who=document.createElement('div'),address=document.createElement('small');
    const amount=document.createElement('strong'),state=document.createElement('span');
    address.textContent=short(row.to);
    address.title=row.to;
    who.append(names[i]||'Payment '+(i+1),address);
    amount.textContent=xlm(row.amount)+' XLM';
    if(row.paid)state.textContent='Paid';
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
  el('after').hidden=!!mine||!view.locked||unclaimed;
  el('closer').textContent=short(ref.exit);
  el('closeCode').textContent=view.closeCode;
  el('closeLink').href='/protect?jury=relay#'+ref.exit+'.'+view.closeCode;
  el('note').textContent='Read from Stellar Testnet at ledger '+view.ledger+'. Test XLM only. No independent audit.';
}

// Ignore a slow answer if the visitor has moved to another link.
async function show(){
  const turn=++shown;
  status('Reading Stellar…');
  try{
    const view=await readPayday(sdk,ref);
    if(turn!==shown)return;
    draw(view);
    status('');
  }catch(error){
    if(turn!==shown)return;
    el('again').hidden=false;
    explain(error,'Could not read this payday. Check your connection and the link.');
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
  await show();
  if(failure)explain(failure,'Could not confirm that payment. The page shows what Stellar has recorded. Trying again cannot pay anyone twice.');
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
  for(const {line,reason} of errors)add('problems',(line?'Line '+line+'. ':'')+reason);
  if(!errors.length&&lines.length)add('problems',lines.length+(lines.length===1?' person':' people')+', '+xlm(total)+' XLM in total.');
  el('lock').disabled=busy||!!errors.length||!lines.length;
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
  try{
    const created=await openPayday(sdk,{lines,exit:typed||sdk.Keypair.random().publicKey(),record:logged,progress:status});
    names=lines.map(l=>l.name);
    ref=created;
    unclaimed=!typed;
    history.replaceState(null,'',formatLink(ref));
    await show();
  }catch(error){
    explain(error,'Could not finish setup, so nobody has been promised anything. Start again to use a fresh account.');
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

if(location.hash.length<2)el('create').hidden=false;
else try{
  await library();
  ref=parseLink(location.hash,sdk);
  if(ref){
    el('title').textContent='Checking this payday…';
    el('lead').textContent='The answer comes from Stellar, not from the company.';
    await show();
  }else{
    el('create').hidden=false;
    status('That link is incomplete. Ask for it again, or start a new payday.',true);
  }
}catch{status('Could not load the page. Reload to try again.',true);}
