import {cases,rowsOf,checkLive} from './experiments.mjs';
import {checkArchive} from './archive.mjs';
import {loadSdk} from './sdk.mjs';

const el=id=>document.getElementById(id);
const node=(tag,value)=>{
  const n=document.createElement(tag);
  if(value!==undefined)n.textContent=value;
  return n;
};
const sources='https://github.com/Andrew-Kevin-007/afterlight/blob/main/';
const liveResults=new Map(),stored=new Map(),receipts=new Map();
let current;
function receiptFor(item){
  if(!receipts.has(item.id))receipts.set(item.id,fetch(item.file,{credentials:'omit',redirect:'error'})
    .then(r=>{if(!r.ok)throw Error('Recording unavailable');return r.json();})
    .catch(e=>{receipts.delete(item.id);throw e;}));
  return receipts.get(item.id);
}

function list(item){
  const target=el('txList');
  el('timing').hidden=true;
  target.replaceChildren(node('li','Opening the saved receipt…'));
  receiptFor(item).then(receipt=>{
    if(current!==item)return;
    const rows=rowsOf(item.id,receipt);
    const local=stored.get(item.id);
    const checked=new Map(local?.matched?local.rows.map(r=>[r.hash,r]):[]);
    const matched=liveResults.get(item.id)?.matched;
    if(local?.matched){
      const fees=local.rows.reduce((sum,r)=>sum+BigInt(r.feeStroops),0n);
      const elapsed=(Date.parse(local.rows.at(-1).createdAt)-Date.parse(local.rows[0].createdAt))/1000;
      const duration=local.rows.length===1?'Single transaction':elapsed===0?'Same ledger close':elapsed+' s between first and last close';
      el('timing').textContent='Saved trace · '+duration+' · '+fees.toLocaleString('en-US')+' stroops in fees';
      el('timing').hidden=false;
    }
    target.replaceChildren(...rows.map((r,i)=>{
      const li=node('li');
      const link=node('a','Ledger '+r.ledger.toLocaleString('en-US')+' ↗');
      link.href='https://stellar.expert/explorer/testnet/tx/'+r.hash;
      link.target='_blank';link.rel='noopener';
      const data=checked.get(r.hash);
      const title=node('div');
      title.append(node('span',String(i+1).padStart(2,'0')),node('strong',r.step),link);
      const info=node('details');
      info.append(node('summary',matched?'Stellar matched · details':data?'Saved match · details':'Recorded · details'));
      const facts=[
        ['Transaction',r.hash],
        ['Result',data?data.success?'Included successfully':'Failed on ledger':r.result??'See transaction'],
      ];
      if(data){
        facts.push(['Archived close time',data.createdAt],['Archived fee',data.feeStroops+' stroops']);
      }else if(r.feeStroops!==undefined)facts.push(['Reported fee',r.feeStroops+' stroops']);
      if(r.proofBytes)facts.push(['Proof size',r.proofBytes.toLocaleString('en-US')+' bytes']);
      if(r.instructions)facts.push(['Declared instructions',r.instructions.toLocaleString('en-US')]);
      if(r.paid!==undefined)facts.push(['Transfer',r.paid?'Paid':'Skipped']);
      const dl=node('dl');
      for(const [label,value] of facts)dl.append(node('dt',label),node('dd',value));
      info.append(dl);
      li.append(title,info);
      return li;
    }));
  }).catch(()=>{
    if(current===item)target.replaceChildren(node('li','This receipt could not be opened. The other experiments remain available.'));
  });
}

function status(){
  const live=liveResults.get(current.id);
  const button=el('online');
  button.disabled=Boolean(live?.running);
  button.textContent=live?.running?'Checking Stellar…':'Check '+current.count+' with Stellar';
  el('onlineResult').textContent=live?.message??'';
  el('onlineResult').dataset.matched=String(Boolean(live?.matched));
}
function choose(){
  const id=location.hash.slice(1);
  const item=cases.get(id)??current??cases.get('payroll');
  if(item===current)return;
  current=item;
  for(const key of cases.keys()){
    if(key===item.id)el(key).setAttribute('aria-current','true');
    else el(key).removeAttribute('aria-current');
  }
  el('caseLabel').textContent='Recorded · '+item.label;
  el('caseHeading').textContent=item.question;
  el('stepsView').replaceChildren(...item.sequence.map(([label,metric,note])=>{
    const step=node('div');
    step.append(node('span',label),node('b',metric),node('small',note));
    return step;
  }));
  el('explain').textContent=item.explanation;
  el('requirements').textContent=item.needs;
  el('scope').textContent=item.scope;
  el('listTitle').textContent=item.label+' · '+item.count;
  for(const [id,[text,href]] of [['tryIt',item.primary],['live',item.live]]){
    el(id).textContent=text;
    el(id).href=href;
    if(href.endsWith('.txt'))el(id).download='afterlight-relay.html';
    else el(id).removeAttribute('download');
  }
  el('getReceipt').href=item.file;
  el('sourceCode').href=(item.id==='agent'?sources.replace('/blob/','/tree/'):sources)+item.code;
  list(item);
  status();
}
el('online').onclick=async()=>{
  const item=current;
  if(liveResults.get(item.id)?.running)return;
  liveResults.set(item.id,{running:true,message:'Reading '+item.label+' from Testnet. You can explore other cases while this runs.'});
  status();list(item);
  try{
    const [receipt]=await Promise.all([receiptFor(item),loadSdk()]);
    const {count,summary}=await checkLive(item.id,globalThis.StellarSdk,receipt);
    liveResults.set(item.id,{matched:true,message:'Stellar matched '+count+' of '+item.count+'. '+summary});
  }catch(e){
    const reason=e.reason==='unavailable'?'Stellar did not answer.':e.reason==='missing'?'Stellar no longer has this record.':'The complete live record could not be confirmed.';
    liveResults.set(item.id,{message:reason+' Retry or use the saved checks. No live verdict.'});
  }
  if(current===item){status();list(item);}
};
el('saved').onclick=async()=>{
  const button=el('saved'),panel=el('localResult');
  button.disabled=true;
  panel.textContent='Checking envelopes, results and events locally…';
  try{
    const results=await checkArchive();
    const total=results.reduce((sum,r)=>sum+(r.matched?r.count:0),0);
    const nav=node('div');
    for(const r of results){
      stored.set(r.id,r);
      const link=node('a',r.label+' '+(r.matched?'✓':'· unconfirmed'));
      link.href='#'+r.id;
      link.title=r.summary;
      nav.append(link);
    }
    panel.replaceChildren(node('strong',total+' of 32 saved records matched.'),node('span',' Local consistency only. No fresh Stellar lookup.'),nav);
    panel.dataset.matched=String(total===32);
    list(current);
  }catch{
    panel.textContent='Could not load the local checker. No verdict. Try this experiment’s Stellar check or open its receipt.';
  }finally{button.disabled=false;}
};
el('saved').disabled=false;
addEventListener('hashchange',choose);
choose();
