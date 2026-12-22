import {selectWallet,signLogin,walletError} from './wallet.mjs';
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
function show(data){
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
  status.textContent='Reviewed on Stellar Mainnet.';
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
