import {selectWallet,signLogin,walletError} from './wallet.mjs';
import {assess,compare} from './scenarios.mjs';
const el=id=>document.getElementById(id);
const start=el('connect'),end=el('signout'),status=el('authStatus'),opt=el('consentCount');
let timer;
async function post(action,data={}){
  const response=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Object.assign(Error(),{status:response.status,action});
  return response.json();
}
async function totals(){
  try{
    const {wallets,reviews}=await (await fetch('/api/usage')).json();
    el('usage').textContent=wallets+' distinct wallets · '+reviews+' completed reviews · opt-in totals';
  }catch{el('usage').textContent='Usage totals unavailable.';}
}
export function rotation({address,keys,limits,other,ledger}){
  const current={format:'afterlight-settings-v1',network:'public',address,keys,limits,other,ledger,observed:new Date().toISOString()};
  const lost=new Set();
  function explain(){
    const a=assess(current,[...lost]);
    const result=(action,label)=>label+' '+(action.canAuthorize?'possible':'blocked')+' (weight '+a.usableWeight+', requires '+action.required+')';
    el('remaining').textContent=result(a.payments,'Payments')+'. '+result(a.changes,'Signer changes')+'.';
  }
  el('devices').replaceChildren(...keys.map(({key,weight})=>{
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';
    box.onchange=()=>{if(box.checked)lost.add(key);else lost.delete(key);explain();};
    label.append(box,' '+key+' (weight '+weight+')');
    return label;
  }));
  explain();
  el('downloadReview').onclick=()=>{
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(current)],{type:'application/json'}));
    link.download='afterlight-settings-'+ledger+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),2000);
  };
  const input=el('previousReview'),output=el('difference');
  input.value=output.textContent='';
  input.onchange=async function read(){
    const f=input.files[0];
    const active=()=>input.onchange===read&&input.files[0]===f;
    output.textContent='';
    try{
      if(!f||f.size>16384)throw Error();
      const old=JSON.parse(await f.text());
      if(!active())return;
      if(old.format!==current.format||!Number.isSafeInteger(old.ledger)||old.ledger<1||old.ledger>ledger)throw Error();
      const diff=compare(old,current);
      const change=(name,d)=>name+' from '+(d.before??'absent')+' to '+(d.after??'removed');
      const lines=diff.signers.map(d=>change(d.key,d)).concat(diff.thresholds.map(d=>change(d.action+' threshold',d)));
      if(diff.other.before!==other)lines.push(change('Other signer count',diff.other));
      output.textContent=lines.join('\n')||'No changes in active key weights, thresholds or other signer count.';
    }catch{if(active())output.textContent='Choose an earlier settings file from this Mainnet account.';}
  };
  el('rotation').hidden=false;
}
function show(data){
  rotation(data);
  el('identity').textContent=data.address+' · Last changed at ledger '+data.ledger;
  const minimum=n=>n===null?'No sufficient key set':n+' key'+(n===1?'':'s');
  const lines=[['Payments',minimum(data.payments)],['Change signers',minimum(data.changes)],
    ['Additional signer types',data.other],...data.keys.map(k=>[k.key.slice(0,6)+'…'+k.key.slice(-6),'Weight '+k.weight])];
  el('rules').replaceChildren(...lines.map(([label,value])=>{
    const p=document.createElement('p'),b=document.createElement('b');
    b.textContent=value;p.append(label,b);return p;
  }));
  el('reviewTitle').textContent=data.payments===1?'One key can pay.':'Your signer rules.';
  el('reviewIntro').textContent=data.changes===1?'A single key can change your signer list. Check which devices hold those keys before granting access.':'Review your signer weights and make sure you can still meet the threshold if a device is lost.';
  status.textContent=data.active?'Reviewed on Stellar Mainnet.':'This address key has zero signer weight. You can inspect public settings. This review does not count toward usage.';
  totals();
}
start.onclick=async()=>{
  start.disabled=end.disabled=opt.disabled=true;
  let wallet=false;
  try{
    if(end.hidden){
      status.textContent='Choose your mainnet account in the wallet.';
      const signal=AbortSignal.timeout(110000);
      wallet=true;
      const {address}=await selectWallet('public',signal);
      wallet=false;
      const consent=opt.checked,challenge=await post('challenge',{address,consent});
      status.textContent='Check the site and address, then sign the login message.';
      wallet=true;
      const signature=await signLogin(address,challenge,consent,signal);
      wallet=false;
      const session=await post('login',{signature});
      if(session.address!==address)throw Error();
      timer=setTimeout(()=>location.reload(),900000);
      el('getWallet').hidden=true;
      end.hidden=false;el('opt').hidden=true;start.textContent='Refresh review';
    }
    status.textContent='Reading signer weights from Stellar…';
    show(await post('review'));
  }catch(error){
    if(error.status===401&&!wallet){
      clearTimeout(timer);
      end.hidden=el('rotation').hidden=true;
      el('getWallet').hidden=el('opt').hidden=false;
      el('rules').replaceChildren();
      el('identity').textContent='Sign in again to review your account.';
      el('reviewTitle').textContent='Could one key spend your funds?';
      el('reviewIntro').textContent='Connect your wallet to refresh your read-only signer review.';
      start.textContent='Connect wallet';
    }
    status.textContent=wallet?walletError(error):error.status===401?'Session expired or signature declined. Sign out or reconnect.':
      error.status===404&&error.action==='review'?'No active Stellar account found for that address.':
      error.status===429?'Too many requests. Wait a minute.':'Could not complete a new review. Check your connection and retry.';
  }finally{start.disabled=end.disabled=opt.disabled=false;}
};
end.onclick=async()=>{
  start.disabled=end.disabled=true;
  try{await post('logout');clearTimeout(timer);location.reload();}
  catch{status.textContent='Sign out failed. Retry or clear this site’s cookies.';start.disabled=end.disabled=false;}
};
if(location.protocol==='https:')totals();
else status.textContent='Server sign-in requires the public HTTPS site. This preview is static.';
