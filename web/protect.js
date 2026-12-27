import {loadSdk} from './sdk.mjs';
import {createAccountRun} from './account.mjs';
import {xlm} from './exposure.mjs';
import {drawPermissions} from './permissions.mjs';

const el = id => document.getElementById(id);
const explorer = 'https://stellar.expert/explorer/testnet/';
const short = s => s.slice(0,6) + '…' + s.slice(-6);
const go = el('go');
const scenes = {
  pay:['You stole the daily key.','It can spend from the account. Try sending 10 XLM to a second test account.','Take 10 XLM'],
  grant:['10 XLM is gone.','There’s 90 XLM left in the instant budget. Can you get around it by giving 1,000 more keys permission to pay?','Create 1,000 keys'],
  spend:['1,000 keys. Still 90 XLM.','This tab signed 1,000 separate permissions. Each key can spend up to 5 XLM. Try the first one on Stellar.','Pay 1 XLM with key 1'],
  queue:['Try taking 300 XLM.','The app key used the same budget. Now use the daily key to request more than the remaining 89 XLM.','Request 300 XLM'],
  recover:['Now you’re the owner.','A thief has your daily key. Your browser creates a recovery proof using the original test secret.','Revoke 1,000 keys'],
  finish:['1,000 keys revoked.','The 300 XLM request is cancelled. Spending is frozen. The delay gives you time to stop an unwanted recovery before the new key can pay.','Activate the new key'],
  retry:['Try the stolen keys again.','Two payments were prepared before recovery. Submit them now with the old daily key and app key 1,000, which has never spent.','Submit both payments'],
  restore:['Stellar refused both old keys.','','Pay 1 XLM with the new key'],
  done:['Same account, back in your hands.','The new key paid from the original address. The 300 XLM request was cancelled. The 11 XLM that left before recovery was never reversed.'],
  cancelled:['Recovery cancelled.','The old daily key works again. Old app keys are revoked and proof recovery is permanently disabled on this test account.'],
};
let action = 'start', session, state, running = false, refreshing = false, refresh;
let guard=false;
const focused={
  pay:['Make a first payment.','You’re the owner. Send 10 XLM to a second test account with your daily key.','Pay 10 XLM'],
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
const payroll=part==='payroll';
const tour=payroll||part==='1'||part==='2';
if(payroll){
  el('payrollSetup').hidden=el('sampleLink').hidden=false;
  el('pairGuide').hidden=false;
  document.title='Keep payday running | Afterlight';
  document.querySelector('.path').hidden=true;
  el('title').textContent='Can payroll survive a stolen key?';
  el('prompt').textContent='Approve two payments, then cut off a copied key. Open the second invoice in another browser and collect while the new key is still waiting.';
  go.textContent='Create a test payroll';
  el('scope').textContent='Flexible spending limit';
  el('facts').innerHTML='<div>Invoice A <b>150 XLM</b></div><div>Invoice B <b>150 XLM</b></div><div>Approved payroll <b>300 XLM</b></div>';
  el('consent').textContent='Public Stellar Testnet transactions. No deposit. Allow a few minutes in a browser with ML-DSA-65 support. Keep this tab open to retain temporary keys.';
  el('hold').parentElement.firstChild.data='Invoice A / 150 XLM ';
  el('ready').parentElement.firstChild.data='Invoice B / 150 XLM ';
  document.querySelector('.verification details').hidden=true;
  Object.assign(scenes,{
    spend:['One budget for every app.','1,000 permissions share the remaining 90 XLM. This budget cannot refill with time. Payroll is separate.','Pay 1 XLM with app 1'],
    firstInvoice:['Start payroll.','The payment worker can submit an invoice number. Only the account owner chose its destination and amount at setup.','Pay invoice A'],
    recover:['Now you’re the owner.','Prove you hold the original secret. The contract will stop the daily key and all its app permissions. Approved invoices survive.','Recover the account'],
    resumeBatch:['Spending frozen. Payroll ready.','Collect B independently below, then retry both rows here. You can also retry now to deliver any unpaid invoice yourself.','Retry both invoices'],
    finish:['Both rows are paid.','Your new key has to wait. Check the ledger evidence below or test a changed proof against the live verifier.','Activate replacement'],
    done:['Payday complete.','Both recipients received exactly 150 test XLM. Stellar refused the old keys, and the replacement key paid from the original account.']
  });
}
const steps=payroll?['start','pay','grant','spend','firstInvoice','recover','resumeBatch','finish','retry','restore']:part==='1'?['start','pay','grant','spend','overCap','otherApp']:['start','pay','grant','spend','queue','recover','finish','retry','restore'];
function chapter(step){
  if(!tour)return;
  const completed=steps.indexOf(step);
  el('steps').max=steps.length;
  el('steps').value=completed<0?steps.length:completed;
  el('chapter').textContent=payroll?'Payroll continuity':part==='1'?'Part 1 of 2 · Isolate one app':'Part 2 of 2 · Recover the account';
}
// Fixed invoices sit outside the flexible budget and stay payable through a recovery.
const invoicesDue=s=>payroll?s.reserved:0n;
function compare(before,after){
  if(!tour||!before)return;
  const changes=[];
  if(before.active!==after.active)changes.push('App keys '+before.active.toLocaleString('en-US')+' → '+after.active.toLocaleString('en-US'));
  if(before.epoch!==after.epoch)changes.push('Epoch '+before.epoch+' → '+after.epoch);
  const sent=after.settled-before.settled;
  changes.push(xlm(sent)+' XLM sent');
  if(before.atRisk!==after.atRisk)changes.push((payroll?'Flexible spending ':'Can leave now ')+xlm(before.atRisk)+' → '+xlm(after.atRisk)+' XLM');
  if(invoicesDue(after))changes.push(xlm(invoicesDue(after))+' XLM of approved payroll can still go out');
  el('delta').textContent=changes.join(' · ');
  animate(el('delta'));
}
if(tour){
  if(part==='1')el('guardMode').click();
  el('guardMode').hidden=true;
  el('jury').hidden=false;
  el('restart').href='/protect?jury='+part;
  chapter('start');
  // Link each run to its own instructions.
  el('juryGuide').href=payroll?'/docs#payroll':'/docs#part-'+part;
  if(payroll)el('juryGuide').textContent='Payroll guide ↗';
}
function showEvidence(){
  el('inspectRun').hidden=false;
  el('nextChapter').href=guard?'/protect?jury=2':payroll?'/payday':'/protect?jury=payroll';
  el('nextChapter').textContent=guard?'Part 2 · Recover a fresh account →':!payroll?'Try interrupted payroll':'Now pay your own people →';
  el('checkResult').textContent='Save your receipt below before leaving this page.';
}
el('checkRun').onclick=async()=>{
  const button=el('checkRun'),result=el('checkResult');
  button.disabled=true;
  result.textContent='Reading transactions and checking their outcomes against Stellar Testnet…';
  try{
    const {verifyAccountReceipt}=await import('./verify-account.mjs');
    const {count,payroll:report}=await verifyAccountReceipt(session.receipt());
    if(payroll){
      if(!report?.complete){
        result.textContent='The attempts matched, but the original transfer for '+(report?.missing??[]).map(i=>'invoice '+(i?'B':'A')).join(' and ')+' could not be verified. Check the recipient’s transfer record.';
        return;
      }
      result.textContent=count+' transactions verified on Stellar. Both fixed rows paid once. '+
        (report.duringRecovery.includes(1)?'B settled during recovery. ':'')+
        (report.external.length?'A separate relay delivered a payment. ':'')+
        'Two old requests failed. Local grant counts and pre-submission refusals are outside this check.';
      return;
    }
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
    result.textContent = (event.result === 'success' ? '' : 'Refused · ') + 'Ledger ' + event.ledger + ' ↗';
  } else result.textContent = event.code === 'tx_bad_auth' ? 'Refused by Stellar' : event.code || 'Local';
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
  drawPermissions(el('branches'),state?.issued ?? 0, Boolean(state?.issued && !state.active),payroll?state?.left<=890000000n:state?.settled>=110000000n,state?.active===2,state?.next==='isolated');
}
new ResizeObserver(draw).observe(el('branches'));
function update(s) {
  const moved = state?.atRisk !== s.atRisk;
  state = s;
  el('facts').hidden = true;
  el('totals').hidden = el('origin').hidden = false;
  el('scope').textContent = payroll?'Flexible spending available':'Can leave through Afterlight';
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
  if(payroll){
    const rowStatus=bit=>s.externalPaid&bit?'Paid independently':s.paid&bit?'Paid':'Approved';
    el('hold').textContent=rowStatus(1);
    el('ready').textContent=rowStatus(2);
    el('batchLinks').hidden=false;
    const link='/payday#'+s.contract+'.'+s.exit;
    el('rowA').href=link+'.1';
    el('collectB').href=el('rowB').href=link+'.2';
    el('batch').href=link;
    el('fixedPayee').textContent=short(s.staff[1]);
    el('collectPanel').hidden=action!=='resumeBatch';
    if(action==='firstInvoice'&&(s.paid&1)){
      el('prompt').textContent='Another relay already paid invoice A. Retry that row to confirm it skips.';
      go.textContent='Retry invoice A';
    }
    if(action==='resumeBatch'){
      el('relayState').textContent=s.paid&2?'B has already been paid. Retrying this row will skip it.':'B is unpaid at ledger '+s.ledger+'.';
    }
    el('due').hidden=!invoicesDue(s);
    el('due').textContent='Plus '+xlm(invoicesDue(s))+' XLM of approved payroll that can still go out';
    el('info').textContent='Only the fixed invoices can settle during recovery. The original account is '+s.owner+'.';
  }
  const queued = !payroll && s.next === 'recover' && !s.released;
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
// Re-read the contract after a recipient returns. Never infer payment from opening a link.
async function checkRecipient(){
  if(!payroll||action!=='resumeBatch'||running||refreshing)return;
  refreshing=el('refreshBatch').disabled=true;
  el('relayState').textContent='Checking both invoices on Stellar…';
  try{
    const fresh=await session.refresh();
    if(action==='resumeBatch')update(fresh);
  }catch{
    el('relayState').textContent='Could not confirm the current state. Check the ledger links before continuing.';
  }finally{refreshing=el('refreshBatch').disabled=false;}
}
el('refreshBatch').onclick=checkRecipient;
window.addEventListener('focus',checkRecipient);
el('copyB').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(el('collectB').href);
    el('copyB').textContent='Link copied';
  }catch{
    el('relayState').textContent='Open invoice B and copy the address from the new tab.';
  }
};
// Say who the visitor is at each step. With three apps, every step belongs to the owner.
const thief=['pay','grant','spend','queue','retry'];
function showRole(){
  const role=el('role');
  role.hidden=action==='cancelled'||action==='done'||action==='isolated';
  role.dataset.role=!guard&&thief.includes(action)?'thief':'owner';
  role.textContent=action==='firstInvoice'?'You are the payroll worker':
    role.dataset.role==='thief'?'You are the thief':'You are the owner';
}
// A refusal is the result the visitor came for. Give the reason and both ledger entries.
function showRefusals(s){
  const list=el('refusals');
  list.hidden=action!=='restore';
  if(list.hidden)return;
  el('prompt').textContent='Recovery moved this account from permission epoch '+(s.epoch-1)+' to '+s.epoch+
    '. Both payments were signed for epoch '+(s.epoch-1)+', so the contract refused them. That was the goal. Now pay with the new key.';
  const links=session.receipt().transactions.filter(t=>t.result==='failed on ledger').map(t=>{
    const link=document.createElement('a');
    link.href=explorer+'tx/'+t.hash;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.textContent=t.step+' ↗';
    return link;
  });
  list.replaceChildren('See each refusal on Stellar: ',...links);
}
async function showProof(){
  el('proofFacts').hidden=false;
  const {bytes,ms,instructions,limit}=await session.proofFacts();
  const million=n=>Math.round(n/1e6).toLocaleString('en-US');
  el('proofSize').textContent=bytes.toLocaleString('en-US')+' bytes';
  el('proofTime').textContent=(ms/1000).toFixed(1)+' seconds';
  el('proofShare').textContent=limit?Math.round(instructions/limit*100)+'% of Stellar’s limit ('+million(instructions)+' of '+million(limit)+' million instructions)':
    million(instructions)+' million instructions';
}
el('forge').onclick=async()=>{
  const button=el('forge'),row=(text,accepted)=>{
    const item=document.createElement('li');
    item.append(text);
    if(accepted!==undefined)item.dataset.accepted=accepted;
    el('verdicts').append(item);
  };
  button.disabled=true;
  button.textContent='Asking the verifier…';
  try{
    const {original,altered,at,from,to}=await session.tamper();
    const byte=n=>n.toString(16).padStart(2,'0');
    el('verdicts').replaceChildren();
    row('Your proof: '+(original?'accepted':'not accepted'),original);
    row('Byte '+at.toLocaleString('en-US')+' changed from '+byte(from)+' to '+byte(to)+': '+(altered?'accepted':'refused'),altered);
    button.textContent='Change a different byte';
  }catch{
    el('verdicts').replaceChildren();
    row('Could not reach the verifier, so this says nothing about the proof.');
    button.textContent='Try again';
  }finally{button.disabled=false;}
};
function render(s) {
  action = s.next;
  showRole();
  if(payroll){
    el('transfer').hidden=action!=='recover';
    if(action==='recover'){
      el('pairExplain').textContent='Optional second device. Open the preparation link there, then choose its request file here. Only pair a device you control.';
    }
  }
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
  showRefusals(s);
  el('cheat').hidden = action !== 'finish';
  go.hidden = !button;
  go.textContent = button ?? '';
  el('veto').hidden = payroll || action !== 'finish';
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
      status(payroll?'Payroll settled. Inspect invoice A and its skipped retry in the ledger below.':'You can use your stop code until the new key is activated.');
    }).then(()=>{
      if(action!=='finish'||running)return;
      go.disabled=false;
      go.textContent='Activate the new key';
      status(payroll?'The wait is over. Activate the replacement.':'The wait is over. Activate the new key or cancel recovery.');
    }).catch(()=>{
      if(action!=='finish'||running)return;
      go.disabled=false;
      go.textContent='Check activation time';
      status('Stellar time unavailable. Check again before activation.');
    });
  }
  animate(el('title'));
  if (!payroll && action === 'recover' && !s.released) refresh = setInterval(async()=>{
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
  el('transfer').hidden=true;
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
      let staff;
      if(payroll){
        const addresses=['staffA','staffB'].map(id=>el(id).value.trim());
        if(addresses.some(Boolean)){
          if(!addresses.every(a=>globalThis.StellarSdk.StrKey.isValidEd25519PublicKey(a))||addresses[0]===addresses[1]){
            el('staffMessage').textContent='Enter two different public Stellar addresses or clear both fields.';
            status('');
            return;
          }
          staff=addresses;
        }
        el('payrollSetup').hidden=el('sampleLink').hidden=true;
      }
      session = createAccountRun({sdk:globalThis.StellarSdk,guard,payroll,staff,onProgress:status,onEvent:eventRow,
        onGrants:n=>{
          drawPermissions(el('branches'),n);
          el('grants').textContent=n.toLocaleString('en-US');
        }});
    }
    render(await session.run(step));
    if (step === 'recover') showProof().catch(()=>{el('proofFacts').hidden=true;});
  } catch (error) {
    if(payroll)el('sampleLink').hidden=false;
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

function downloadPair(data,name){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  link.download='afterlight-'+name+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
const receiving=part==='receiver';
if(receiving||payroll){
  let device,file;
  const input=el('pairFile'),submit=el('pairAction'),code=el('pairFingerprint');
  if(receiving){
    document.querySelector('.verification details').hidden=true;
    document.querySelector('.protection').classList.add('receiving');
    el('guardMode').hidden=true;
    document.title='Recovery device | Afterlight';
    el('title').textContent='Prepare your second device.';
    el('prompt').textContent='Create a public request here. On the original device, run payroll through invoice A and load this request. Check both codes before accepting.';
    el('info').textContent='Only public Testnet transactions from this device appear here.';
    el('consent').textContent='Testnet only. Keep this tab open unless you save the key. Prepare the proof before closing the original tab.';
    go.textContent='Create pairing request';
    const remember=el('rememberKey'),forget=el('forgetKey');
    let savedId;
    function showSaved(id){
      savedId=id;
      el('retention').hidden=false;
      el('saveLabel').hidden=!!id;
      forget.hidden=el('savedNote').hidden=!id;
      if(id)go.textContent='Resume saved request';
    }
    go.disabled=true;
    import('./continuity.mjs').then(m=>m.savedRequest()).then(showSaved)
      .catch(()=>status('Storage unavailable. Keep this tab open for a temporary request.'))
      .finally(()=>{go.disabled=false;});
    forget.onclick=async()=>{
      if(running||!confirm('Remove this replacement key and reload? You will lose access unless another tab still has the key.'))return;
      forget.disabled=go.disabled=true;
      try{
        const {forgetRequest}=await import('./continuity.mjs');
        await forgetRequest(savedId);
        location.reload();
      }catch{status('Could not remove this key. Reload and check the saved request.');forget.disabled=go.disabled=false;}
    };
    go.onclick=async()=>{
      go.disabled=remember.disabled=forget.disabled=true;
      try{
        await loadSdk();
        const {receiver,fingerprint}=await import('./continuity.mjs');
        device??=await receiver(globalThis.StellarSdk,savedId?'resume':remember.checked?'save':'temporary');
        if(savedId&&device.request.key!==savedId)throw Error();
        if(remember.checked||savedId)showSaved(device.request.key);
        else el('retention').hidden=true;
        status('');
        code.textContent='Compare · '+fingerprint(globalThis.StellarSdk,device.request);
        downloadPair(device.request,'request');
        go.textContent='Download request again';
        el('transfer').hidden=false;
        el('pairExplain').textContent='Bring back the proof file made on the first device. Recovery will submit the proof, retry both invoices, activate this key and send 1 test XLM to the temporary fee account.';
      }catch{status('Could not open the request. Reload and check browser storage and ML-DSA-65 support.');}
      finally{go.disabled=forget.disabled=false;remember.disabled=!!device;}
    };
  }
  input.onchange=async()=>{
    submit.hidden=el('confirmLabel').hidden=true;
    el('confirmPair').checked=false;
    file=null;
    input.disabled=true;
    try{
      const f=input.files[0];
      if(!f||f.size>270000)throw Error();
      const data=JSON.parse(await f.text());
      const {fingerprint}=await import('./continuity.mjs');
      const mark=fingerprint(globalThis.StellarSdk,data);
      if(receiving){
        if(!/^[a-f0-9]{1000,260000}$/.test(data.proof)||data.key!==device.request.key||!globalThis.StellarSdk.StrKey.isValidEd25519PublicKey(data.owner))throw Error();
        code.textContent='Recover '+data.owner;
        submit.textContent='Recover on Stellar Testnet';
      }else{
        code.textContent='Compare · '+mark;
        el('confirmLabel').hidden=false;
        submit.textContent='Prepare bound proof';
      }
      file=data;
      submit.hidden=false;
      status('');
    }catch{status('Select the matching Afterlight file. Never use a wallet backup.');}
    finally{input.disabled=false;}
  };
  submit.onclick=async()=>{
    if(!file||running)return;
    if(!receiving&&!el('confirmPair').checked){status('Compare both codes before continuing.');return;}
    running=true;
    submit.disabled=go.disabled=input.disabled=true;
    try{
      if(receiving){
        status('Checking the account and submitting the proof…');
        const owner=await device.resume(file,eventRow,status);
        el('title').textContent='Control restored.';
        el('prompt').textContent='Both invoices settled and the replacement paid 1 test XLM from '+short(owner)+'.';
        go.hidden=el('transfer').hidden=true;
        status('Inspect the transaction links below.');
      }else{
        status('Generating the proof for this device…');
        const packet=await session.pair(file);
        downloadPair(packet,'proof');
        status('Transfer the proof file to your second device. Close this tab only after that device recognizes the file.');
        go.hidden=true;
      }
    }catch(error){status(error.message==='Check replacement history'?'The payment counter changed. No new payment was sent. Check the account history.':'Could not confirm completion. Check the file and ledger evidence before retrying.');}
    finally{running=submit.disabled=go.disabled=input.disabled=false;}
  };
}

if(part==='standby'||part==='exit'||part==='relay'){
  document.querySelectorAll('.verification details').forEach(item=>item.hidden=true);
  const relay=part==='relay';
  const standby=part==='standby',input=el('exitInput'),address=el('backupAddress'),erase=el('eraseExit');
  document.querySelector('.protection').classList.add('receiving');
  el('guardMode').hidden=true;
  el('exitPanel').hidden=false;
  document.title=el('title').textContent=standby?'Prepare a standby device.':'Lose the first device.';
  el('prompt').textContent=standby?
    'Save a separate key in this browser. Give its public address to the first device. Bring back its exit code to regain access after the allowance expires.':
    'Open the standby page on another device. Paste its public address here to create a disposable account with a 30-ledger allowance. Keep the exit code on the standby device before closing this tab.';
  el('pairGuide').hidden=standby;
  el('pairGuide').href='/protect?jury=standby';
  el('pairGuide').textContent='Open the standby page';
  el('consent').textContent=standby?
    'Testnet only. Anyone with this browser profile can use this key. Clearing site data can erase it. Activation sends 2 test XLM to a fresh disposable account.':
    'Testnet only. This disables the original signer on a newly funded account. Check the entire standby address first.';
  el('info').textContent='Public Testnet transactions from this device.';
  el('exitLabel').textContent=standby?'Exit code from the first device':'Standby public address (G...)';
  input.disabled=standby;
  go.textContent=standby?'Create or open standby key':'Set up test account';
  if(relay){
    el('relayLabel').hidden=false;
    el('pairGuide').hidden=true;
    document.title=el('title').textContent='Activate a backup from any browser.';
    el('prompt').textContent='Use the public address and exit code saved at setup. Stellar will accept only the signer chosen before the device was lost.';
    el('exitLabel').textContent='Exit code';
    go.textContent='Activate Testnet backup';
    el('consent').textContent='This submits a public signer change after expiry. No payment is sent. You can then send the balance to the backup wallet if you hold its key.';
  }
  const choose=el('chooseStandby');
  if(!standby&&!relay){
    choose.hidden=el('standbyHelp').hidden=false;
    choose.onclick=async()=>{
      if(running)return;
      running=go.disabled=choose.disabled=input.disabled=true;
      status('Select a dedicated Testnet account and sign the wallet check.');
      let bridge;
      try{
        bridge=await import('./wallet.mjs');
        const signal=AbortSignal.timeout(110000);
        const wallet=await bridge.selectWallet('test',signal);
        await loadSdk();
        await bridge.verifyWallet(wallet,signal,globalThis.StellarSdk.Keypair);
        input.value=wallet.address;
        input.readOnly=true;
        choose.textContent='Choose another Testnet wallet';
        status('Wallet verified. Confirm you can restore it independently before setting up this test account.');
      }catch(error){
        input.value='';
        input.readOnly=false;
        status(bridge?bridge.walletError(error):'Could not load the wallet check. Paste the address or use the standby page.');
      }finally{running=go.disabled=choose.disabled=input.disabled=false;}
    };
  }
  let key,recovered;
  const linked=/^#(G[A-Z2-7]{55})\.(G[A-Z2-7]{55}\.\d{1,10}\.\d{1,19})$/.exec(location.hash);
  if(relay&&linked)[,el('relayAddress').value,input.value]=linked;
  if(relay)addEventListener('hashchange',()=>{if(!running)location.reload();});
  // Offer the balance only to the wallet the ledger now accepts.
  async function offerReturn(sdk,prepareReturn){
    go.textContent='Check what is left';
    const {amount}=await prepareReturn(sdk,recovered.id,recovered.code);
    recovered.offered=true;
    go.hidden=!amount;
    if(!amount)return status('Nothing is left to send. The rest is the minimum Stellar keeps in every account.');
    go.textContent='Send '+xlm(amount)+' test XLM to my wallet';
    el('consent').textContent='Your wallet will ask you to sign one Testnet payment to '+recovered.id+'. It works only with the Varial (Freighter) wallet that holds this backup key.';
    status('No payment has been sent yet.');
  }
  async function sendBack(sdk,{prepareReturn,sendReturn}){
    const {signReturn}=await import('./wallet-return.mjs');
    const {amount,tx}=await prepareReturn(sdk,recovered.id,recovered.code);
    status('Approve the connection if asked. Then check the amount in your wallet and sign.');
    const signed=await signReturn(tx,recovered.id,AbortSignal.timeout(170000),sdk);
    status('Sending to Stellar...');
    const ledger=await sendReturn(sdk,signed,eventRow);
    go.hidden=true;
    el('title').textContent='Your test XLM is back.';
    el('prompt').textContent=xlm(amount)+' XLM went from '+short(recovered.owner)+' to your wallet at ledger '+ledger+'.';
    el('consent').textContent='';
    status('Inspect the confirmed payment below.');
  }
  erase.onclick=async()=>{
    if(running||!confirm('Remove this standby key? Any account depending on it may become inaccessible.'))return;
    try{
      const {removeStandby}=await import('./continuity.mjs');
      await removeStandby(key.id);
      location.reload();
    }catch{status('Could not remove the saved key. Reload and check.');}
  };
  go.onclick=async()=>{
    if(running)return;
    running=go.disabled=input.disabled=erase.disabled=choose.disabled=true;
    status('Checking Testnet setup...');
    try{
      await loadSdk();
      const sdk=globalThis.StellarSdk;
      const recovery=await import('./continuity.mjs');
      const {standbyKey,prepareExit,finishExit,activateExit}=recovery;
      if(recovered?.offered)await sendBack(sdk,recovery);
      else if(recovered)await offerReturn(sdk,recovery.prepareReturn);
      else if(relay){
        const field=el('relayAddress');
        const id=field.value.trim();
        if(!sdk.StrKey.isValidEd25519PublicKey(id))return status('Check the public standby address.');
        field.disabled=true;
        try{
          const code=input.value.trim();
          const {owner,ledger}=await activateExit(sdk,id,code,eventRow,status);
          recovered={id,code,owner};
          el('title').textContent='Backup active.';
          el('prompt').textContent='Stellar confirmed the backup signer on '+short(owner)+' at ledger '+ledger+'.';
          await offerReturn(sdk,recovery.prepareReturn);
        }finally{field.disabled=!!recovered;}
      }else if(!standby){
        if(!sdk.StrKey.isValidEd25519PublicKey(input.value.trim()))return status('Enter the public address from the standby page.');
        address.textContent=await prepareExit(sdk,input.value.trim(),eventRow);
        go.hidden=true;
        status('Copy the exit code above to the standby device. You can now close this tab.');
      }else if(!key){
        key=await standbyKey(sdk);
        address.textContent=key.id;
        erase.hidden=false;
        go.textContent='Activate and send 2 test XLM';
        status('The standby address is ready. Keep this browser profile.');
      }else{
        const owner=await finishExit(sdk,key,input.value.trim(),eventRow,status);
        go.hidden=true;
        el('title').textContent='Standby signer active.';
        el('prompt').textContent='The original address '+short(owner)+' sent 2 test XLM after expiry.';
        status('Inspect the confirmed transactions below.');
      }
    }catch(error){
      status(error.name==='WalletError'?error.message:
        error.used?'This account has already sent a payment since the backup took over. Check its history before trying again.':
        error.early?'Too early. This code opens in about '+(error.early<1440?Math.ceil(error.early/12)+' minutes.':Math.ceil(error.early/720)+' hours.'):
        'Could not confirm this step. Check the device, code and ledger history before retrying.');
    }
    finally{
      running=go.disabled=erase.disabled=false;
      choose.disabled=go.hidden;
      input.disabled=go.hidden||!!recovered||(standby&&!key);
    }
  };
}
