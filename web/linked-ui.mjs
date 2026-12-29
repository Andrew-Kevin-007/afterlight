import {loadSdk} from './sdk.mjs';
import {linkedRun,inspectLinked,reference,reconcileLinked} from './linked.mjs';
import {registryTerms} from './verify-commitments.mjs';
import {check} from './account-keys.mjs';

export function mount(){
  const el=id=>document.getElementById('linked'+id);
  const status=text=>el('Status').textContent=text;
  const events=[],observations=[];
  let reconciliation;
  let run,ref,phase='new',busy=false;
  function save(){
    if(!ref)return;
    const a=el('Download');
    if(a.href)URL.revokeObjectURL(a.href);
    a.href=URL.createObjectURL(new Blob([JSON.stringify({...ref,events:events.slice(-40),observations:observations.slice(-20),reconciliation},null,2)],{type:'application/json'}));
  }
  function record(step,{hash,ledger,feeStroops,result,outcome}){
    const li=document.createElement('li');
    events.push({step,hash,ledger,feeStroops,result,outcome});
    li.append(step+' · ');
    if(ledger){
      const a=document.createElement('a');
      a.href='https://stellar.expert/explorer/testnet/tx/'+hash;
      a.target='_blank';a.rel='noopener';a.textContent='Ledger '+ledger+' ↗';
      li.append(a,' · '+feeStroops+' stroops');
    }else li.append('Refused before inclusion');
    el('Log').prepend(li);
    save();
    status(step+' · checking the next state…');
  }
  async function perform(message,job){
    if(busy)return;
    busy=true;
    status(message);
    el('Terms').disabled=true;
    el('Status').removeAttribute('title');
    el('Transfers').replaceChildren();
    reconciliation=undefined;
    el('Reconcile').disabled=true;
    el('State').textContent='Awaiting a new ledger read…';
    el('Rows').replaceChildren();
    el('Recovery').disabled=el('Refresh').disabled=true;
    try{
      await loadSdk();
      const sdk=globalThis.StellarSdk;
      run??=linkedRun(sdk,{progress:status,record});
      const verdict=await job(sdk);
      el('Terms').hidden=true;
      el('Actions').hidden=false;
      save();
      const s=verdict.snapshot??await inspectLinked(sdk,ref);
      observations.push(s);
      if(verdict.transfers){
        reconciliation={ledger:s.ledger,transfers:verdict.transfers};
        for(const t of verdict.transfers){
          const a=document.createElement('a');
          a.href='https://stellar.expert/explorer/testnet/tx/'+t.hash;
          a.target='_blank';a.rel='noopener';
          a.textContent=t.id+' · '+t.method+' · ledger '+t.ledger+' · '+t.feeStroops+' stroops fee ↗';
          el('Transfers').append(a,document.createElement('br'));
        }
      }
      save();
      el('State').textContent='Ledger '+s.ledger+' · epoch '+s.epoch+' · recovery '+s.recovery+
        '\nFlexible spending '+Number(s.flexibleStroops)/1e7+' test XLM · '+ref.terms.amount+' per invoice'+
        '\nTreasury '+ref.owner+'\nRegistry '+ref.registry+'\nRecipient '+ref.recipient+'\nExpires at ledger '+(ref.opens+5000);
      for(const {id,status:state} of s.rows){
        const b=document.createElement('button');
        b.type='button';
        b.textContent=id+' · '+state+' · '+(state==='Paid'?'Retry':'Pay');
        b.disabled=s.ledger>=ref.opens+5000||state==='Refunded';
        b.onclick=()=>perform('Checking '+id+' and submitting settlement…',async()=>
          await run.settle(ref,id)?id+' paid. One transfer.':id+' skipped. Zero transfers.');
        el('Rows').append(b);
      }
      el('Recovery').hidden=phase!=='owned'&&phase!=='pending';
      el('Recovery').textContent=phase==='pending'?'Wait and activate replacement':'Start proof recovery';
      el('Recovery').disabled=false;
      status(verdict.message??verdict);
    }catch(error){
      const where=error.stack?.match(/(?:account-transport|account-fees|linked|linked-ui|lifeboat-transport)[.]mjs:[0-9]+/g);
      const code=error.message?.match(/Error[(]\w+, [#\w]+[)]|tx[A-Z][a-zA-Z]+/)?.[0];
      el('Status').title=[error.name,code,...(where??[])].filter(Boolean).join(' ');
      el('State').textContent='Current state unconfirmed.';
      status(phase==='new'&&!events.length?'No verdict. Check the public terms, Testnet availability and browser support.':
        'No verdict. An attempted transaction may have landed. Inspect the log and refresh before retrying.');
    }finally{
      el('Reconcile').disabled=el('Refresh').disabled=false;
      el('Terms').disabled=Boolean(ref)||events.length>0;
      busy=false;
    }
  }
  const quote=()=>{
    try{
      const terms=registryTerms({ids:el('Ids').value.split(',').map(s=>s.trim()),amount:el('Amount').value});
      el('Start').textContent='Fund '+(3*Number(terms.amount))+' test XLM and lock treasury';
      el('Start').disabled=false;
      status('');
      return terms;
    }catch(e){
      el('Start').disabled=true;
      el('Start').textContent='Check invoice terms';
      status(e.message);
    }
  };
  el('Ids').oninput=el('Amount').oninput=quote;
  quote();
  el('Start').onclick=()=>{
    const terms=quote();
    if(!terms)return;
    perform('Preparing a disposable treasury…',async()=>{
      ref=await run.open(terms);
      phase='owned';
      return 'Treasury locked. The repeated import added zero principal. Choose an invoice or start recovery.';
    });
  };
  el('File').onchange=()=>{
    const file=el('File').files[0];
    if(!file)return;
    el('File').value='';
    perform('Comparing invoice terms with Stellar…',async sdk=>{
      check(file.size<=131072);
      const candidate=reference(sdk,JSON.parse(await file.text()));
      const snapshot=await inspectLinked(sdk,candidate);
      ref=candidate;
      phase='relay';
      return {snapshot,message:'Public terms matched. This tab can relay payments only.'};
    });
  };
  el('Recovery').onclick=()=>perform('Checking recovery state…',async()=>{
    if(phase==='owned'){
      await run.recover();
      phase='pending';
      return 'New spending frozen. Approved IDs can still settle.';
    }
    check(phase==='pending');
    await run.finish();
    phase='active';
    return 'Replacement active on the same account.';
  });
  el('Reconcile').onclick=()=>perform('Matching IDs, close events and transfers on Stellar…',async sdk=>{
    const result=await reconcileLinked(sdk,ref);
    return {...result,message:result.transfers.length+' closed invoices matched their original transfers. Save the file for details.'};
  });
  el('Refresh').onclick=()=>perform('Reading Stellar…',async()=>'Current state checked.');
  el('').hidden=false;
  if(location.hash==='#linked')el('').scrollIntoView();
}
