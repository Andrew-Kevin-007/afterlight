import {loadSdk} from './sdk.mjs';
import {createAccountRun} from './account.mjs';
import {xlm} from './exposure.mjs';
import {drawPermissions} from './permissions.mjs';

const el = id => document.getElementById(id);
const explorer = 'https://stellar.expert/explorer/testnet/';
const short = s => s.slice(0,6) + '…' + s.slice(-6);
const go = el('go');
const scenes = {
  pay:['You have the daily key.','It can spend from the account. Try sending 10 XLM to a second test account.','Take 10 XLM'],
  grant:['10 XLM is gone.','There’s 90 XLM left in the instant budget. Can you get around it by giving 1,000 more keys permission to pay?','Create 1,000 keys'],
  spend:['1,000 keys. Still 90 XLM.','This tab signed 1,000 separate permissions. Each key can spend up to 5 XLM. Try the first one on Stellar.','Pay 1 XLM with key 1'],
  queue:['Try taking 300 XLM.','The app key used the same budget. Now use the daily key to request more than the remaining 89 XLM.','Request 300 XLM'],
  recover:['Cut off the old keys.','Your browser creates a recovery proof using the original test secret.','Revoke 1,000 keys'],
  finish:['1,000 keys revoked.','The 300 XLM request is cancelled. Spending is frozen. The delay gives you time to stop an unwanted recovery before the new key can pay.','Activate the new key'],
  retry:['Try the old keys again.','Two payments were prepared before recovery. Submit them now with the old daily key and app key 1,000, which has never spent.','Submit both payments'],
  restore:['Both payments failed.','Check both attempts in the ledger below. Now try the new key on the same account.','Pay 1 XLM with the new key'],
  done:['Same account, back in your hands.','The new key paid from the original address. The 300 XLM request was cancelled. The 11 XLM that left before recovery was never reversed.'],
  cancelled:['Recovery cancelled.','The old daily key works again. Old app keys are revoked and proof recovery is permanently disabled on this test account.'],
};
let action = 'start', session, state, running = false, refreshing = false, refresh;
let guard=false;
const focused={
  start:['Disconnect one app.','Each of three test apps gets a 5 XLM cap. If one signs a single request above that cap, Stellar will block it and revoke just that permission.','Enable for this test account'],
  grant:['Connect three apps.','Each app gets a separate permission. The three apps share your remaining 90 XLM.','Connect three apps'],
  spend:['Make a normal payment.','App 1 has permission to spend up to 5 XLM. Its first payment is within that limit.','Pay 1 XLM with app 1'],
  overCap:['What if app 1 asks for 6?','Its cap is 5 XLM. A signed request above that amount triggers automatic disconnection. Simply using up the remaining budget won’t disconnect it.','Request 6 XLM with app 1'],
  otherApp:['App 1 disconnected.','No money left in that request. Both other apps still work. Try app 2 without a recovery proof or a waiting period.','Pay 1 XLM with app 2'],
  isolated:['App 2 paid normally.','Only app 1 lost access. The account and the other two permissions stayed active. Review the blocked request and the next payment below.'],
};
el('guardMode').onclick=()=>{
  guard=!guard;
  document.querySelector('.path [aria-current]').textContent=guard?'3 apps':'1,000 keys';
  document.title=(guard?'Disconnect one app':'The 1,000-key challenge')+' | Afterlight';
  const [title,prompt,button]=guard?focused.start:initial;
  el('title').textContent=title;
  el('prompt').textContent=prompt;
  go.textContent=button;
  el('guardMode').textContent=guard?'Back to the 1,000-key challenge':'Try automatic disconnect with 3 apps';
  el('facts').lastElementChild.innerHTML=guard?'Automatic disconnect <b>Above 5 XLM per request</b>':'Recovery <b>Same address</b>';
};
const initial=[el('title').textContent,el('prompt').textContent,go.textContent];
const part=new URLSearchParams(location.search).get('jury');
const tour=part==='1'||part==='2';
const steps=part==='1'?['start','pay','grant','spend','overCap','otherApp']:['start','pay','grant','spend','queue','recover','finish','retry','restore'];
function chapter(step){
  if(!tour)return;
  const completed=steps.indexOf(step);
  el('steps').max=steps.length;
  el('steps').value=completed<0?steps.length:completed;
  el('chapter').textContent=part==='1'?'Part 1 of 2 · Isolate one app':'Part 2 of 2 · Recover the account';
}
function compare(before,after){
  if(!tour||!before)return;
  const changes=[];
  if(before.active!==after.active)changes.push('App keys '+before.active.toLocaleString('en-US')+' → '+after.active.toLocaleString('en-US'));
  if(before.epoch!==after.epoch)changes.push('Epoch '+before.epoch+' → '+after.epoch);
  const sent=after.settled-before.settled;
  changes.push(xlm(sent)+' XLM sent');
  if(before.atRisk!==after.atRisk)changes.push('Exposure '+xlm(before.atRisk)+' → '+xlm(after.atRisk)+' XLM');
  el('delta').textContent=changes.join(' · ');
  animate(el('delta'));
}
if(tour){
  if(part==='1')el('guardMode').click();
  el('guardMode').hidden=true;
  el('jury').hidden=false;
  el('restart').href='/protect?jury='+part;
  chapter('start');
}
function showEvidence(){
  el('inspectRun').hidden=false;
  el('nextChapter').href=guard?'/protect?jury=2':'/docs#jury';
  el('nextChapter').textContent=guard?'Part 2 · Recover a fresh account →':'Explore the other outcomes →';
  el('checkResult').textContent='Save your receipt below before leaving this page.';
}
el('checkRun').onclick=async()=>{
  const button=el('checkRun'),result=el('checkResult');
  button.disabled=true;
  result.textContent='Reading transactions and checking their outcomes against Stellar Testnet…';
  try{
    const {verifyAccountReceipt}=await import('./verify-account.mjs');
    const count=await verifyAccountReceipt(session.receipt());
    result.textContent=count+' transactions verified on Stellar. '+(guard?
      'The over-cap request revoked one permission. A different app paid next.':
      'Both old payments failed. The replacement paid from the same address.')+
      ' Local signatures and pre-submission refusals are outside this check.';
    button.textContent='Verify again';
  }catch{
    result.textContent='Verification incomplete. Inspect the ledger links or save the receipt and retry in the console.';
  }finally{button.disabled=false;}
};
const status = text => { el('progress').textContent = text; };
const animate = node => {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    node.animate([{opacity:.2,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:280,easing:'ease-out'});
};
function eventRow(event) {
  const item = document.createElement('li');
  const result = document.createElement(event.hash ? 'a':'span');
  if (event.hash) {
    result.href = explorer + 'tx/' + event.hash;
    result.target = '_blank';
    result.rel = 'noopener noreferrer';
    result.textContent = 'Ledger ' + event.ledger + ' ↗';
  } else result.textContent = event.code || 'Local';
  if (event.result !== 'success') item.dataset.failed = '';
  item.append(event.step,result);
  el('activity').append(item);
  if (event.proofBytes) {
    const details = el('proofData');
    details.textContent = 'The proof was ' + event.proofBytes.toLocaleString('en-US') + ' bytes. ' +
      'Stellar charged the sponsor ' + xlm(BigInt(event.feeStroops)) + ' test XLM. ' +
      (event.writable === 1 ? 'One writable ledger entry covered all 1,000 permissions.' :
        'The transaction declared ' + event.writable + ' writable ledger entries.');
    details.hidden = false;
  }
  animate(item);
}
function draw() {
  drawPermissions(el('branches'),state?.issued ?? 0, Boolean(state?.issued && !state.active),state?.settled>=110000000n,state?.active===2,state?.next==='isolated');
}
new ResizeObserver(draw).observe(el('branches'));
function update(s) {
  const moved = state?.atRisk !== s.atRisk;
  state = s;
  el('facts').hidden = true;
  el('totals').hidden = el('origin').hidden = false;
  el('scope').textContent = 'Can leave through Afterlight';
  el('value').textContent = xlm(s.atRisk);
  el('stamp').textContent = 'Ledger ' + s.ledger;
  el('spent').textContent = xlm(s.settled) + ' XLM';
  el('hold').textContent = xlm(s.waiting) + ' XLM';
  el('ready').textContent = xlm(s.ready) + ' XLM';
  el('epoch').textContent = s.epoch;
  el('grants').textContent = s.active.toLocaleString('en-US') + (s.issued && !s.active ? ' of 1,000' : '');
  for (const [id,kind,key] of [['sender','account',s.owner],['contractId','contract',s.contract]]) {
    el(id).href = explorer + kind + '/' + key;
    el(id).textContent = short(key) + ' ↗';
    el(id).title = key;
  }
  el('info').textContent = 'Amounts are for this contract at the named ledger. App permissions are signed on this device. Only submitted transactions appear below.';
  const queued = s.next === 'recover' && !s.released;
  el('release').hidden = !queued || s.ready === 0n;
  if (queued) {
    el('prompt').textContent = s.ready > 0n ?
      'The 300 XLM payment is ready. Anyone can release it. Recover now to cancel it before it leaves.' :
      'Cancel the waiting 300 XLM payment and revoke every app key. Your browser creates one proof using the original test secret. No password needed.';
    status(s.ready > 0n ? 'Releasing now sends 300 test XLM permanently.' :
      'Release opens in at least ' + (s.releaseAt > s.time ? s.releaseAt - s.time : 0n) + ' seconds at this ledger.');
  }
  if (moved) animate(el('figure'));
  draw();
}
function render(s) {
  action = s.next;
  compare(state,s);
  if(action!=='cancelled')chapter(action);
  if(action==='done'||action==='isolated')showEvidence();
  const [title,prompt,button] = (guard && focused[action]) || scenes[action];
  el('title').textContent = title;
  el('prompt').textContent = prompt;
  if (s.released) {
    const outcomes = {
      recover:'You let the 300 XLM payment through. It’s too late to cancel that transfer. Use your proof now to close the old keys.',
      finish:'One proof closed all 1,000 permissions. The new key has to wait one minute before it can pay.',
      done:'The new key paid from the original address. The 311 XLM sent before recovery stays with the recipient.',
    };
    if (outcomes[action]) el('prompt').textContent = outcomes[action];
  }
  go.hidden = !button;
  go.textContent = button ?? '';
  el('veto').hidden = action !== 'finish';
  el('consequence').hidden = true;
  el('restart').hidden = !!button;
  el('download').hidden = false;
  el('act').textContent = '· ' + short(s.owner);
  status('');
  update(s);
  if(action==='finish'){
    status('Checking when Stellar will allow the new key…');
    session.activationTime((seconds,ledger)=>{
      if(action!=='finish'||running)return;
      go.textContent=seconds?'New key available in '+seconds+'s':'Checking ledger '+ledger+'…';
      status('You can use your stop code until the new key is activated.');
    }).then(()=>{
      if(action!=='finish'||running)return;
      go.disabled=false;
      go.textContent='Activate the new key';
      status('The wait is over. Activate the new key or cancel recovery.');
    }).catch(()=>{
      if(action!=='finish'||running)return;
      go.disabled=false;
      go.textContent='Check activation time';
      status('Stellar time unavailable. Check again before activation.');
    });
  }
  animate(el('title'));
  if (action === 'recover' && !s.released) refresh = setInterval(async()=>{
    if (running || refreshing || document.hidden) return;
    refreshing = true;
    try {
      const current = await session.refresh();
      if (!running && action === 'recover') update(current);
    } catch {
      status('The displayed ledger may be stale. Check your connection.');
    } finally {refreshing=false;}
  },5000);
}
async function advance(step) {
  if (running) return;
  running = true;
  el('guardMode').hidden=true;
  clearInterval(refresh);
  el('release').hidden = true;
  go.disabled = el('veto').disabled = el('cancelProof').disabled = true;
  go.setAttribute('aria-busy','true');
  if(step==='recover'){
    go.textContent='Submitting recovery…';
    el('title').textContent='Revoking access…';
    el('prompt').textContent='Your browser prepares the proof. The old keys still work until Stellar confirms it.';
  }
  el('download').hidden = true;
  status('Checking Stellar Testnet…');
  try {
    while (refreshing) await new Promise(resolve=>setTimeout(resolve,80));
    if (!session) {
      await loadSdk();
      session = createAccountRun({sdk:globalThis.StellarSdk,guard,onProgress:status,onEvent:eventRow,
        onGrants:n=>{
          drawPermissions(el('branches'),n);
          el('grants').textContent=n.toLocaleString('en-US');
        }});
    }
    render(await session.run(step));
  } catch (error) {
    go.hidden = el('veto').hidden = el('consequence').hidden = true;
    el('restart').hidden = false;
    el('download').hidden = !session?.receipt().transactions.length;
    el('progress').setAttribute('role','alert');
    const known = /^(This browser cannot|This device could not|The verified Stellar|Preflight refused|Testnet quoted|The balance changed|The ledger changed|The contract and browser|Submission refused|The retry did not|Transaction failed on ledger)/;
    status(known.test(error.message) ? error.message : 'Could not confirm this step. Check the receipts before starting again. The number reflects the last confirmed ledger.');
  } finally {
    go.removeAttribute('aria-busy');
    go.disabled = action==='finish';
    el('veto').disabled = el('cancelProof').disabled = running = false;
  }
}
el('veto').onclick = () => {
  el('consequence').hidden = false;
  el('consequence').open = true;
  el('cancelProof').focus();
};
el('cancelProof').onclick = () => advance('refuse');
el('release').onclick = () => advance('release');
go.onclick = () => advance(action);
go.disabled = false;
el('download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(session.receipt(),null,2)],{type:'application/json'}));
  a.download = 'afterlight-testnet.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
