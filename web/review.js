import {selectWallet,verifyWallet,attestWallet,walletError} from './wallet.mjs';
import {loadSdk} from './sdk.mjs';
import {inspect,review as signerReview} from './network.mjs';
import {assess,compare,publicAddress} from './scenarios.mjs';
import {deviceRisks,customPolicy, sample, windowFor, evaluate} from './policy.mjs';
import {rehearse} from './rehearsal.mjs';
import {decodeChange} from './firewall.mjs';
import {maxFixDevices} from './compiler.mjs';
import {plan as planFix,build,replace,validity} from './remedy.mjs';
import {assurance} from './assurance.mjs';
import {snapshot as settings,parse as parseBaseline,diff as drifted} from './drift.mjs';
import {renderDrift} from './drift-ui.mjs';
import * as attest from './attest.mjs';
import {renderAttest} from './attest-ui.mjs';
import * as orgs from './org.mjs';
import {renderOrg} from './org-ui.mjs';
import * as drillLog from './drills.mjs';
import {build as buildEvidence} from './evidence.mjs';
import {renderEvidence} from './evidence-ui.mjs';
import {mountModels} from './tierc.mjs';
import {mountTierD} from './tierd.mjs';
import {mountGuide} from './guide-path.mjs';

const $=id=>document.getElementById(id);
let guide;
const label=(tag,text,css)=>{
  const el=document.createElement(tag);
  el.textContent=text;
  if(css) el.className=css;
  return el;
};
const short=key=>key.slice(0,7)+'…'+key.slice(-6);
const count=(n,noun)=>n+' '+noun+(n===1?'':'s');
const networkLabels={public:'Public network',test:'Testnet',sample:'Example'};
const activities={low:'Transaction source',payments:'Send payment',changes:'Change signers'};
// v2 holds every setting drift.mjs compares; a v1 baseline is still read until it is replaced.
const draft='afterlight.public-baseline.v2',legacy='afterlight.public-baseline.v1';
let snapshot,entries,states,devices,trial,reading,active=false,nextTest=0;
// True once the visitor groups keys on devices. Until then `devices` is the page's default of one
// device per signer, an assumption that must never earn readiness points.
let devicesEntered=false;
let receipts=[],plan,compareBase,drift,driftLayout;
const personal=location.pathname.replace(/\/$/,'')==='/dashboard';
const own=()=>personal||location.hash==='#check';
const demo=()=>snapshot?.network==='sample';
const displayTime=iso=>new Date(iso).toLocaleString();
const buttonsForScenario=()=>document.querySelectorAll('#signers input,#reset,#try,#test,#weighted,#own,#demo,#lookup button,#lookup input,#lookup select,#locations select,#riskRows button,#jumpTest,#build,#side,#pair,#refresh,#save,#fixes button,#proposal button,#decode,#openAttest,#forgetAttest,#forgetOrg,#buildEvidence,#evidenceAccount');

function selectedBaseline(){
  try{
    const data=localStorage.getItem(draft)??localStorage.getItem(legacy);
    return data?parseBaseline(JSON.parse(data)):null;
  }catch{return null;}
}

function savedControls(){
  let stored=false;
  try{stored=localStorage.getItem(draft)!==null||localStorage.getItem(legacy)!==null;}catch{ /* Storage is optional. */ }
  $('forget').hidden=!stored;
  $('loadSaved').hidden=!selectedBaseline();
}
// The firewall reads devices in the baseline's signer order. Keep the review's
// grouping when every baseline signer is still present; otherwise each key is alone.
function baselineDevices(previous){
  const at=assess(previous).signers.map(s=>entries.findIndex(e=>e.key===s.key));
  if(at.includes(-1))return undefined;
  const ids=new Map();
  return at.map(i=>{
    if(!ids.has(devices[i]))ids.set(devices[i],ids.size);
    return ids.get(devices[i]);
  });
}
// Drift from the saved baseline, or from the previous read in this tab. Only a
// saved baseline feeds the evidence report.
function showChanges(){
  const box=$('difference');
  box.hidden=true;
  box.replaceChildren();
  drift=undefined;
  driftLayout=devices.join();
  if(demo()||!snapshot.holdings)return;
  const saved=selectedBaseline();
  const matching=saved?.network===snapshot.network&&saved.address===snapshot.address;
  if(!matching&&!compareBase)return;
  const previous=matching?saved:compareBase;
  box.hidden=false;
  const panel=document.createElement('div');
  box.append(label('b',(matching?'Saved baseline':'Previous read')+' · '+displayTime(previous.observed)),panel);
  try{
    const before=matching?saved:settings(compareBase);
    const report=drifted(before,settings(snapshot),baselineDevices(before));
    renderDrift(panel,report);
    if(matching)drift=report;
  }catch{panel.textContent='Could not compare this account version with the previous one. Check the network and ledger.';}
}

function clearReview(){
  guide?.stop();
  resetWallet();
  reading?.abort();
  reading=null;
  enableReading();
  $('progress').replaceChildren();
  $('quick').replaceChildren();
  $('side').value='team';
  snapshot=entries=compareBase=plan=undefined;
  states=[];
  devices=[];
  devicesEntered=false;
  $('devices').open=false;
  receipts=[];
  $('address').value='';
  $('message').textContent='';
  $('work').hidden=true;
  $('clear').textContent='Clear review';
  $('intro').hidden=!own();
  for(const id of ['riskRows','locations','deviceNote','deviceSummary','source','timestamp','difference','signers','matrix','reason','headline','proofResult','numbers','low','window',
    'compilerState','tallies','paths','unmodelled','fixes','proposalKeys','decoded','assetRows','accountFacts','risks'])
    $(id).replaceChildren();
  resetCompiler();
  $('envelope').value='';
  $('assurance').hidden=true;
  resetTierB();
}

function load(data,removed=false){
  guide?.stop();
  if(snapshot?.network===data.network&&snapshot.address===data.address&&!demo())
    compareBase=snapshot;
  else compareBase=undefined;
  snapshot=data;
  trial=undefined;
  receipts=[];
  entries=assess(data).signers;
  devices=entries.map((_,i)=>i);
  devicesEntered=false;
  $('devices').open=false;
  $('side').value='team';
  states=entries.map((s,i)=>removed&&i===0?'lost':'available');
  $('work').hidden=false;
  $('clear').textContent='Clear and change account';
  $('intro').hidden=true;
  $('weighted').hidden=!demo();
  $('build').hidden=!demo();
  $('build').textContent=data.custom?'Edit policy':'Build a policy';
  const unequal=demo()&&!data.custom&&entries[0]?.weight===2;
  $('weighted').textContent=unequal||data.custom?'Try equal weights':'Try unequal weights';
  if(unequal)states[0]='exposed';
  $('tour').hidden=!demo()||data.custom||unequal;
  $('save').hidden=$('refresh').hidden=demo();
  $('source').textContent=data.custom?'Custom practice policy':demo()?'Three-key treasury':networkLabels[data.network]+' · '+short(data.address);
  $('timestamp').textContent=demo()?'Example only. No wallet or network request.':
    'Read '+displayTime(data.observed)+' · Account last modified in ledger '+data.ledger;
  if(!demo()&&!proof)$('timestamp').append(' · Public lookup only');
  if(!demo()) $('timestamp').append(label('code',data.address));
  $('instruction').textContent=data.custom?'Your keys are listed by weight. Group them by device to model a shared loss.':demo()?
    unequal?'The finance lead’s key carries twice the weight of either backup. Try losing it instead.':
      'Mark a key as lost or exposed to model a different incident.':
    'Model a lost or exposed key. No account changes are made.';
  resetTierB(data);
  showChanges();
  resetCompiler();
  fillProposal(data);
  $('pasteBox').hidden=demo();
  showAssurance();
  showTierB();
  makeDevices();
  makeKeys();
  calculate();
}

const deviceName=id=>'Device '+String.fromCharCode(65+id);
function keyName(s,index){
  if(snapshot.custom)return 'Key '+(snapshot.keys.findIndex(k=>k.key===s.key)+1);
  if(demo())return ['Finance lead','Operations','Backup device'][index];
  return s.master?'Master key':'Signer '+(index+1);
}

function makeDevices(){
  const list=$('locations');
  list.replaceChildren();
  $('devices').hidden=entries.length<2;
  entries.forEach((s,i)=>{
    const row=label('label',keyName(s,i)+(demo()?'':' · '+short(s.key)));
    const select=document.createElement('select');
    entries.forEach((_,j)=>select.add(new Option(deviceName(j),String(j))));
    select.value=String(devices[i]);
    select.onchange=()=>{
      devices[i]=Number(select.value);
      devicesEntered=true;
      states.fill('available');
      trial=undefined;
      makeKeys();
      calculate();
    };
    row.append(select);
    list.append(row);
  });
}
function setStatus(index,status){
  devices.forEach((id,i)=>{
    if(id!==devices[index])return;
    states[i]=status;
    $('state-'+i+'-'+status).checked=true;
  });
  calculate();
}
function risks(){
  const rows=$('riskRows');
  rows.replaceChildren();
  $('risk').hidden=demo()||!entries.length;
  if($('risk').hidden)return;
  for(const {device,count:n,remaining,stolen} of deviceRisks(snapshot,devices)){
    const row=document.createElement('tr');
    const header=label('th',deviceName(device));
    header.scope='row';
    header.append(label('small',count(n,'key')));
    row.append(header);
    for(const [state,side] of [['lost',remaining],['exposed',stolen]]){
      const cell=document.createElement('td');
      const result=side.pay?(side.change?'Pay and change signers':'Pay only'):
        side.change?'Change signers only':'Neither action';
      const concern=state==='lost'?(!side.pay||!side.change):(side.pay||side.change);
      const button=label('button',result,concern?'attention':'');
      button.setAttribute('aria-label',deviceName(device)+(state==='lost'?' lost. Team can approve ':' stolen. Thief can approve ')+result);
      button.onclick=()=>{
        if(active||reading)return;
        trial=undefined;
        states=devices.map(id=>id===device?state:'available');
        $('side').value=state==='lost'?'team':'exposed';
        makeKeys();
        calculate();
        $('quick').click();
      };
      cell.append(button);
      row.append(cell);
    }
    rows.append(row);
  }
}
$('jumpTest').onclick=()=>{
  $('testPanel').scrollIntoView({block:'center'});
  $('test').focus({preventScroll:true});
};
function makeKeys(){
  risks();
  const list=$('signers');
  list.replaceChildren();
  if(!entries.length)list.append(label('p','No active Ed25519 keys were found.'));
  entries.forEach((s,index)=>{
    const row=document.createElement('fieldset');
    const title=keyName(s,index);
    const legend=label('legend',title);
    legend.append(label('small',deviceName(devices[index])+' · Weight '+s.weight));
    row.append(legend);
    if(!demo())row.append(label('code',s.key));
    const group=label('div','','statuses');
    for(const status of ['available','lost','exposed']){
      const input=document.createElement('input');
      input.type='radio';
      input.name='state'+index;
      input.id='state-'+index+'-'+status;
      input.value=status;
      input.checked=states[index]===status;
      input.onchange=()=>setStatus(index,status);
      const name=label('label',status[0].toUpperCase()+status.slice(1));
      name.htmlFor=input.id;
      group.append(input,name);
    }
    row.append(group);
    const facts=[];
    if(s.alone.payments)facts.push('Can pay alone');
    if(s.alone.changes)facts.push('Can change signers alone');
    if(s.essential.payments)facts.push('Needed for payments');
    if(s.essential.changes)facts.push('Needed for signer changes');
    if(facts.length) row.append(label('small',facts.join(' · '),'facts'));
    list.append(row);
  });
}

function resultCell(action,attack){
  const cell=label('div','',action.canAuthorize?(attack?'danger':'met'):'short');
  cell.setAttribute('role','cell');
  const meter=document.createElement('meter');
  meter.max=action.required;
  meter.value=Math.min(action.required,action.required+action.margin);
  meter.setAttribute('aria-hidden','true');
  const summary=action.canAuthorize?'Meets weight':'Short by '+(-action.margin);
  cell.append(label('strong',summary),label('small',action.canAuthorize?
    count(action.minimum,'key')+' minimum':'Needs '+action.required+' total'),meter);
  return cell;
}

function calculate(){
  plan=evaluate(snapshot,states,trial,devices);
  const {team,exposed}=plan;
  const bounds=windowFor(snapshot,devices);
  const raised=trial!==undefined;
  const hasExposure=states.includes('exposed');
  const locations=new Set(devices).size;
  const shared=locations<entries.length;
  $('deviceIntro').hidden=entries.length<2;
  $('deviceSummary').textContent=count(entries.length,'key')+' on '+count(locations,'device');
  $('deviceNote').textContent=shared?'Keys on one device change status together.':
    'Each key is assumed to be on its own device. What if two share one?';
  $('pair').textContent=shared?'Separate devices':demo()&&!snapshot.custom?'Expose one shared laptop':'Choose shared keys';
  $('cohort').hidden=!hasExposure;
  if(!hasExposure)$('side').value='team';
  let headline,reason;
  if(exposed.changes.canAuthorize){
    headline='Exposed keys meet the signer threshold.';
    reason='Exposed weight is '+exposed.usableWeight+' against a requirement of '+exposed.changes.required+
      '. Whoever holds those keys could change who controls the account.';
  }else if(exposed.payments.canAuthorize){
    headline='Exposed keys meet the payment threshold.';
    reason='Exposed weight is '+exposed.usableWeight+' against a requirement of '+exposed.payments.required+
      '. '+(team.payments.canAuthorize?'The team can also authorize a payment.':'The remaining team falls short by '+(-team.payments.margin)+'.');
  }else if(!team.payments.canAuthorize && !team.changes.canAuthorize){
    headline='Neither action has enough weight.';
    reason='The available keys fall short for payments and signer changes. Check whether another authorized signer exists.';
  }else if(!team.payments.canAuthorize){
    headline='Payments fall short.';
    reason='The remaining keys still meet the signer-change threshold. Review the payment policy with your team.';
  }else if(!team.changes.canAuthorize){
    headline='Enough weight to pay, too little to replace a key.';
    reason='The available weight covers a payment. Replacing a missing signer takes '+team.changes.required+' and the team has '+team.usableWeight+'.';
  }else{
    headline='Both actions have enough weight.';
    reason=team.changes.solo.length?'At least one available key can change signers on its own. Check who holds it.':
      'The available team meets both operation thresholds.'+(hasExposure?' Exposed keys alone meet neither threshold.':'');
  }
  $('quick').textContent=headline+' View weights';
  const panel=$('headline').parentElement;
  const changed=$('headline').textContent&&$('headline').textContent!==headline;
  const resize=changed&&panel.offsetHeight&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  const priorHeight=resize?panel.getBoundingClientRect().height:0;
  $('headline').textContent=headline;
  $('reason').textContent=reason;
  if(changed){
    panel.classList.remove('result-change');
    void panel.offsetWidth;
    panel.classList.add('result-change');
  }
  panel.classList.toggle('both',team.payments.canAuthorize&&team.changes.canAuthorize);
  panel.classList.toggle('at-risk',exposed.payments.canAuthorize||exposed.changes.canAuthorize);
  $('mode').textContent=raised?'Trial thresholds · '+trial+' for both operations':demo()?'Practice thresholds':'Recorded thresholds';
  if(resize){
    // The summary may gain two lines. Move the rows below it continuously.
    panel.getAnimations().find(a=>a.id==='summary-height')?.cancel();
    const nextHeight=panel.getBoundingClientRect().height;
    if(nextHeight!==priorHeight)panel.animate(
      [{height:priorHeight+'px'},{height:nextHeight+'px'}],
      {id:'summary-height',duration:360,easing:'cubic-bezier(.25,.8,.25,1)'});
  }
  const header=label('div','','matrix-row');
  header.setAttribute('role','row');
  for(const name of ['Operation','Team · '+team.usableWeight,'Exposed · '+exposed.usableWeight]){
    const cell=label('span',name);
    cell.setAttribute('role','columnheader');
    header.append(cell);
  }
  $('matrix').replaceChildren(header);
  for(const name of ['payments','changes']){
    const action=team[name];
    const title=label('div',activities[name]);
    title.append(label('small','Required '+action.required));
    title.setAttribute('role','rowheader');
    const row=label('div','','matrix-row');
    row.setAttribute('role','row');
    row.append(title,resultCell(action,false),resultCell(exposed[name],true));
    $('matrix').append(row);
  }
  $('low').textContent='Operation weights only. This account also needs weight '+team.low.required+' as transaction source.'+
    (team.low.canAuthorize?'':' The team falls short as source.')+
    (team.other?' Excluded '+count(team.other,'other active signer')+'. Their authority is outside this model.':'')+
    (team.masterActive?'':' Master key disabled.');
  $('low').classList.toggle('warn',!!team.other||!team.low.canAuthorize);
  const canTry=bounds?.possible;
  $('window').replaceChildren();
  if(bounds){
    const range=bounds.min===bounds.max?String(bounds.min):bounds.min+' to '+bounds.max;
    $('window').append(label('strong',canTry?'Possible weight · '+range:'No single threshold fits'),
      label('p',canTry?
        'One device holds at most '+(bounds.min-1)+' usable weight. Even after the largest loss, a threshold of '+bounds.max+' is reachable.':
        'Blocking the strongest device requires '+bounds.min+'. Losing it leaves a maximum usable threshold of '+bounds.max+'. Review the distribution of signer weights.'));
  }else $('window').textContent='An active Ed25519 signer is needed for this comparison.';
  $('try').hidden=!canTry||(!raised&&snapshot.limits.med_threshold===bounds.min&&snapshot.limits.high_threshold===bounds.min);
  $('try').textContent=raised?'Restore original thresholds':'Try '+bounds?.min+' for both actions';
  $('test').disabled=!!reading||!entries.length||entries.length>8;
  $('jumpTest').hidden=demo()||$('test').disabled;
  $('testLimit').textContent=$('test').disabled&&!reading?'A live test requires 1–8 active Ed25519 keys.':'';
  for(const [i,field] of [...$('signers').querySelectorAll('fieldset')].entries()){
    const facts=field.querySelector('.facts');
    if(facts) facts.hidden=raised;
    field.dataset.state=states[i];
  }
  showReceipts();
  if(devices.join()!==driftLayout)showChanges();
  compileReview();
}

// Every-scenario compiler, pre-signing firewall and fix plan. Verdicts come
// from compile(), fixes() and check() in the worker, or from assess() inside
// remedy.mjs; this page only words them. Fixes treat Available keys as held.
const thresholdNames={low_threshold:'source',med_threshold:'payment',high_threshold:'key-change'};
const verbs={payments:'pay',changes:'change keys'};
const core=s=>({address:s.address,network:s.network,other:s.other,limits:{...s.limits},keys:s.keys.map(k=>({...k}))});
const held=()=>entries.filter((_,i)=>states[i]==='available').map(s=>s.key);
const whole=v=>Number.isInteger(v)&&v>=0&&v<=255;
const waiting=new Map();
let worker,ticket=0,reviewed='',reviewTurn=0,gateTurn=0,fixList=[],chosen,remedyPlan,proposal,building=false,decisions=[];

function ask(type,input){
  if(!worker){
    const started=new Worker(new URL('./compiler-worker.mjs',import.meta.url),{type:'module'});
    started.onmessage=({data})=>{
      const job=waiting.get(data.id);
      if(!job)return;
      waiting.delete(data.id);
      if(data.error)job.reject(Error(data.error));
      else job.resolve(data.result);
    };
    started.onerror=event=>{
      event.preventDefault();
      for(const job of waiting.values())job.reject(Error('The compiler could not start in this browser.'));
      waiting.clear();
      started.terminate();
      if(worker===started)worker=undefined;
    };
    worker=started;
  }
  const id=++ticket;
  return new Promise((resolve,reject)=>{
    waiting.set(id,{resolve,reject});
    worker.postMessage({id,type,input});
  });
}

function resetCompiler(){
  reviewed='';
  reviewTurn++;
  fixList=[];
  resetFix();
}
// The gate and plan depend on the layout and held keys, so they reset with them.
function resetFix(){
  gateTurn++;
  chosen=remedyPlan=undefined;
  $('gate').hidden=true;
  $('remedy').hidden=true;
  for(const id of ['newKeys','planSteps','planNote','previewFields','previewOps','previewAfter','previewNotice','copiedXdr'])$(id).replaceChildren();
  $('preview').hidden=true;
  $('xdr').value='';
  $('sep7').removeAttribute('href');
  mark(-1);
}
const mark=index=>[...$('fixes').children].forEach((item,i)=>i===index?item.setAttribute('aria-current','true'):item.removeAttribute('aria-current'));

function compileReview(){
  const signature=JSON.stringify([snapshot.address,snapshot.network,snapshot.ledger,snapshot.keys,snapshot.limits,snapshot.other,devices,held()]);
  if(signature===reviewed)return;
  reviewed=signature;
  const turn=++reviewTurn;
  resetFix();
  $('compilerState').textContent='Checking every combination…';
  ask('review',{snapshot:core(snapshot),devices:[...devices],held:held()}).then(result=>{
    if(turn===reviewTurn)showCompiled(result);
  },error=>{
    if(turn===reviewTurn)$('compilerState').textContent='Compiler unavailable. '+error.message;
  });
}

const devicesText=set=>set.map(deviceName).join(' + ');
const who=key=>{
  const i=entries.findIndex(s=>s.key===key);
  return i<0?'the new signer':keyName(entries[i],i);
};
const named=key=>entries.some(s=>s.key===key)?who(key):
  chosen?.changes.some(c=>c.key===key&&c.placeholder)?'New signer, supply a key':'New signer '+short(key);
const entriesText=n=>n+(n===1?' entry':' entries');
function changeText(c){
  if(c.type==='threshold')return 'Set the '+thresholdNames[c.field]+' threshold from '+c.from+' to '+c.to+'.';
  if(c.type==='weight')return 'Change the weight of '+who(c.key)+' from '+c.from+' to '+c.to+'.';
  if(c.type==='add')return (c.placeholder?'Add a new signer, supply a key':'Add signer '+short(c.key))+
    '. Weight '+c.weight+', kept on its own device ('+deviceName(c.device)+').';
  return 'Move '+who(c.key)+' to its own device ('+deviceName(c.to)+'). This is a physical step with no transaction.';
}
const resolveText=({kind,action,device})=>kind==='lockout'?
  'Losing '+deviceName(device)+' alone no longer stops the team being able to '+verbs[action]+'.':
  'Stealing '+deviceName(device)+' alone no longer lets an attacker '+verbs[action]+'.';

function showCompiled({report,fixes:found}){
  $('compilerState').textContent='';
  $('impossible').hidden=true;
  $('paths').replaceChildren();
  $('tallies').replaceChildren();
  $('fixes').replaceChildren();
  fixList=found;
  if(report.tooLarge){
    $('compilerState').textContent='More than 12 devices. Group keys that share a device to check every combination.';
    $('unmodelled').textContent='';
    return;
  }
  const tally=(value,text,concern)=>{
    const box=label('div','',concern?'concern':'');
    box.append(label('strong',value),label('span',text));
    return box;
  };
  const attack=action=>{
    const n=report[action].attackers;
    return tally(n===null?'None':String(n),n===null?'No set of stolen devices lets an attacker '+verbs[action]+'.':
      'Fewest stolen devices that let an attacker '+verbs[action]+'.',n===1);
  };
  $('tallies').append(
    tally(report.survives===null?'None':String(report.survives),report.survives===null?
      'An action is out of reach even with every device.':
      'Most devices the team can lose and still pay and change keys.',!report.survives),
    attack('payments'),attack('changes'));
  const block=(title,lines,empty)=>{
    const box=document.createElement('div');
    const list=document.createElement('ul');
    for(const line of lines.length?lines:[empty])list.append(label('li',line));
    box.append(label('h4',title),list);
    return box;
  };
  const sets=action=>{
    const all=report[action].minimalAttacks.map(devicesText);
    return all.length>6?[...all.slice(0,6),'and '+(all.length-6)+' more']:all;
  };
  const single=['payments','changes'].flatMap(action=>[
    ...report[action].singlePoints.lockout.map(d=>'Losing '+deviceName(d)+' alone stops the team being able to '+verbs[action]+'.'),
    ...report[action].singlePoints.attack.map(d=>'Stealing '+deviceName(d)+' alone lets an attacker '+verbs[action]+'.')]);
  $('paths').append(
    block('Smallest stolen sets that can pay',sets('payments'),'No set of stolen devices is enough.'),
    block('Smallest stolen sets that can change keys',sets('changes'),'No set of stolen devices is enough.'),
    block('Single points',single,'No single device can lock the team out or let an attacker in.'));
  if(report.impossible){
    $('impossible').hidden=false;
    $('impossible').textContent='No single threshold blocks every stolen device and still works after any one loss with this layout. Changing thresholds alone cannot fix it.';
  }
  $('unmodelled').textContent=report.unmodelled.note;
  if(!found.length)$('fixes').append(label('li',!single.length?'Nothing to fix: no single device is a point of failure.':
    report.devices.length>maxFixDevices?'Fixes are suggested for up to '+maxFixDevices+' devices. Group keys that share a device.':
    'No safe fix found. The keys marked Available cannot approve one, or every candidate would make something worse.'));
  found.forEach((fix,i)=>{
    const item=document.createElement('li');
    const resolved=document.createElement('ul');
    for(const r of fix.resolves)resolved.append(label('li',resolveText(r)));
    const use=label('button','Use this fix','secondary');
    use.onclick=()=>useFix(i);
    item.append(label('p',fix.changes.map(changeText).join(' ')),resolved,use);
    $('fixes').append(item);
  });
}

function useFix(i){
  if(active||!fixList[i])return;
  resetFix();
  chosen=fixList[i];
  mark(i);
  fillProposal(chosen.snapshot);
  checkProposal(core(chosen.snapshot));
  showPlan();
  $('firewall').scrollIntoView({block:'start'});
}

function fillProposal(next){
  proposal=core(next);
  const placeholders=new Set(chosen?.changes.filter(c=>c.type==='add'&&c.placeholder).map(c=>c.key));
  $('proposalKeys').replaceChildren(...proposal.keys.map(k=>{
    const i=entries.findIndex(s=>s.key===k.key);
    const row=label('label',i>=0?keyName(entries[i],i):placeholders.has(k.key)?'New signer, supply a key':'New signer '+short(k.key));
    const box=document.createElement('input');
    Object.assign(box,{type:'number',min:'0',max:'255',step:'1',required:true,value:String(k.weight)});
    box.dataset.key=k.key;
    row.append(box);
    return row;
  }));
  $('nextLow').value=proposal.limits.low_threshold;
  $('nextPay').value=proposal.limits.med_threshold;
  $('nextChange').value=proposal.limits.high_threshold;
  $('gate').hidden=true;
}
function readProposal(){
  const weights=[...$('proposalKeys').querySelectorAll('input')].map(box=>[box.dataset.key,box.valueAsNumber]);
  const limits={low_threshold:$('nextLow').valueAsNumber,med_threshold:$('nextPay').valueAsNumber,high_threshold:$('nextChange').valueAsNumber};
  if(!weights.every(([,w])=>whole(w))||!Object.values(limits).every(whole))throw Error('Use whole numbers from 0 to 255.');
  return {...proposal,limits,keys:weights.filter(([,w])=>w>0).map(([key,weight])=>({key,type:'ed25519_public_key',weight}))};
}

const verdicts={allow:'Allow · no new weakness found',warn:'Warn · review before signing',block:'Block · do not sign this change'};
async function checkProposal(after){
  const turn=++gateTurn;
  const gate=$('gate');
  gate.hidden=false;
  delete gate.dataset.verdict;
  $('gateVerdict').textContent='Checking the change…';
  $('gateReasons').replaceChildren();
  $('gateDiff').replaceChildren();
  try{
    const before=core(snapshot);
    const diff=compare(before,after);
    const result=await ask('check',{before,after,devices:[...devices],held:held()});
    if(turn!==gateTurn)return;
    decisions=[...decisions,result].slice(-20);
    gate.dataset.verdict=result.verdict;
    $('gateVerdict').textContent=verdicts[result.verdict];
    const reasons=result.reasons.map(r=>r.text);
    for(const {key,device} of result.placed)
      reasons.push((chosen?.changes.some(c=>c.key===key&&c.placeholder)?'The new signer':'New signer '+short(key))+
        ' is assumed to be on its own device, '+deviceName(device)+'.');
    for(const text of reasons.length?reasons:['Every action stays reachable, the keys you hold keep their authority and no new single point appears.'])
      $('gateReasons').append(label('li',text));
    const lines=[
      ...diff.signers.map(({key,before:was,after:now})=>named(key)+': '+
        (was===null?'added at weight '+now:now===null?'removed':'weight '+was+' → '+now)),
      ...diff.thresholds.map(({action,before:was,after:now})=>activities[action]+' threshold '+was+' → '+now),
      ...diff.other.before!==diff.other.after?['Other signers '+diff.other.before+' → '+diff.other.after]:[],
    ];
    for(const text of lines.length?lines:['No change to weights or thresholds.'])$('gateDiff').append(label('li',text));
  }catch(error){
    if(turn!==gateTurn)return;
    gate.dataset.verdict='block';
    $('gateVerdict').textContent='Cannot check this change';
    $('gateReasons').append(label('li',error.message));
  }
}
$('proposal').onsubmit=e=>{
  e.preventDefault();
  if(active||!snapshot)return;
  let after;
  try{after=readProposal();}
  catch(error){
    gateTurn++;
    $('gate').hidden=false;
    $('gate').dataset.verdict='block';
    $('gateVerdict').textContent='Cannot check this change';
    $('gateReasons').replaceChildren(label('li',error.message));
    $('gateDiff').replaceChildren();
    return;
  }
  // A hand-edited change is no longer the chosen fix, so its plan goes away.
  if(chosen&&compare(core(chosen.snapshot),after).changed)resetFix();
  checkProposal(after);
};
$('resetProposal').onclick=()=>{
  if(!snapshot)return;
  resetFix();
  fillProposal(snapshot);
};
$('decode').onclick=async()=>{
  if(active||!snapshot||demo())return;
  const list=$('decoded');
  const target=snapshot;
  list.replaceChildren(label('li','Loading the verified Stellar library…'));
  try{
    await loadSdk();
    const {after,operations,complete}=decodeChange($('envelope').value,core(target),target.network,target.holdings?.special);
    if(target!==snapshot)return;
    list.replaceChildren(...operations.map(({index,type,judged,note})=>
      label('li','Operation '+(index+1)+' · '+type+' · '+(judged?'judged':'not judged')+(note?'. '+note:''))));
    if(!complete)list.append(label('li','A clean result covers only the judged operations.'));
    resetFix();
    fillProposal(after);
    checkProposal(after);
  }catch(error){
    if(target===snapshot)list.replaceChildren(label('li',error.message));
  }
};

function showPlan(){
  $('remedy').hidden=false;
  const missing=chosen.changes.filter(c=>c.type==='add'&&c.placeholder);
  const steps=$('planSteps'),note=$('planNote');
  for(const c of missing){
    const row=label('label','Public key of the new signer on '+deviceName(c.device));
    const box=document.createElement('input');
    Object.assign(box,{maxLength:56,autocomplete:'off',autocapitalize:'off',spellcheck:false,translate:false,placeholder:'G… (56 characters)'});
    box.oninput=()=>{
      box.value=box.value.trim().toUpperCase();
      if(box.value&&!/^G[A-Z2-7]*$/.test(box.value)){
        box.value='';
        note.textContent='Use a public G address only. Never enter a secret or recovery phrase.';
      }
    };
    const use=label('button','Use this key','secondary');
    use.onclick=()=>{
      if(active)return;
      try{
        const index=fixList.indexOf(chosen);
        const next=replace(chosen,c.key,box.value);
        resetFix();
        chosen=fixList[index]=next;
        mark(index);
        fillProposal(next.snapshot);
        checkProposal(core(next.snapshot));
        showPlan();
      }catch(error){note.textContent=error.message;}
    };
    const actions=label('div','','actions');
    actions.append(use);
    row.append(box);
    $('newKeys').append(row,actions);
  }
  if(missing.length){
    steps.replaceChildren(...chosen.changes.map(c=>label('li',changeText(c))));
    note.textContent='Supply the public key for each new signer to see the ordered steps.';
    return;
  }
  try{remedyPlan=planFix(chosen,held());}
  catch(error){note.textContent=error.message;return;}
  steps.replaceChildren(...[...remedyPlan.steps,...remedyPlan.physical].map(s=>label('li',s.text)));
  const physical=!remedyPlan.operations.length;
  note.textContent=demo()?'Practice account: this is the plan only. No transaction is built.':
    physical?'This fix is a physical step only. No transaction is needed.':
    'Signers are added and raised first, then thresholds change, then weights are lowered and signers removed. The keys you hold keep key-change authority after every step.';
  $('buildTx').hidden=demo()||physical;
}

const horizons={public:'https://horizon.stellar.org',test:'https://horizon-testnet.stellar.org'};
// The sequence must be current when the transaction is built, so read it
// again and refuse to build if the signers or thresholds moved since review.
async function liveAccount(address,network){
  const response=await fetch(horizons[network]+'/accounts/'+address,{credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Horizon did not return the account. Try again.');
  const data=await response.json();
  if(data?.account_id!==address||typeof data.sequence!=='string')throw Error('Account response mismatch.');
  return {sequence:data.sequence,snapshot:{...signerReview(data),network}};
}
$('buildTx').onclick=async()=>{
  const target=remedyPlan;
  if(!target||demo()||building||active)return;
  building=true;
  $('buildTx').disabled=true;
  const note=$('planNote');
  try{
    note.textContent='Loading the verified Stellar library…';
    await loadSdk();
    note.textContent='Reading the current sequence from Stellar Horizon…';
    const live=await liveAccount(target.address,target.network);
    if(compare(target.before,live.snapshot).changed)throw Error('The account changed since it was read. Read it again before building.');
    const tx=build(target,{address:target.address,sequence:live.sequence,network:target.network});
    if(target!==remedyPlan)return;
    showPreview(tx);
    note.textContent='Unsigned transaction ready. It expires '+validity/60+' minutes after it was built.';
  }catch(error){
    if(target===remedyPlan)note.textContent=error.message;
  }finally{
    building=false;
    $('buildTx').disabled=false;
  }
};
function showPreview({xdr,uri,preview}){
  const fields=$('previewFields');
  fields.replaceChildren();
  for(const [name,value] of [['Source',preview.source],['Network',networkLabels[preview.network]],['Sequence',preview.sequence],
    ['Fee',preview.fee+' stroops in total'],['Valid until',displayTime(preview.validUntil)]])
    fields.append(label('dt',name),label('dd',value));
  $('previewNotice').textContent=preview.notice;
  $('previewOps').replaceChildren(...[...preview.operations,...preview.physical].map(o=>label('li',o.text)));
  const {limits,signers,report}=preview.after;
  const attackers=n=>n===null?'more devices than exist':count(n,'device');
  $('previewAfter').replaceChildren(
    label('li','Thresholds · source '+limits.low_threshold+', payment '+limits.med_threshold+', signers '+limits.high_threshold),
    ...signers.map(s=>label('li',short(s.key)+' · weight '+s.weight)),
    label('li',report.tooLarge?'Too many devices to check every combination.':
      'The team can lose '+(report.survives===null?'none: an action is out of reach':count(report.survives,'device'))+
      '. An attacker needs '+attackers(report.payments.attackers)+' to pay and '+attackers(report.changes.attackers)+' to change keys.'));
  $('xdr').value=xdr;
  $('sep7').href=uri;
  $('copiedXdr').textContent='';
  $('preview').hidden=false;
}
$('copyXdr').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('xdr').value);
    $('copiedXdr').textContent='Copied';
  }catch{$('copiedXdr').textContent='Select and copy the text above.';}
};

const flagNames={auth_required:'Authorization required',auth_revocable:'Revocable',auth_immutable:'Immutable',auth_clawback_enabled:'Clawback enabled'};
function assetStatus(e){
  if(e.kind==='native')return 'Native asset';
  return [e.authorized?'Authorized':e.maintain?'Limited by issuer':'Frozen by issuer',
    ...e.clawback?['issuer can claw back']:[],...e.sponsor?['reserve paid by '+short(e.sponsor)]:[]].join(' · ');
}
function showAssurance(){
  const box=$('assurance');
  box.hidden=demo()||!snapshot.holdings;
  if(box.hidden)return;
  let view;
  try{view=assurance(snapshot);}
  catch(error){
    $('assetRows').replaceChildren();
    $('accountFacts').replaceChildren();
    $('risks').replaceChildren(label('li',error.message,'warn'));
    return;
  }
  $('assetRows').replaceChildren(...view.exposure.map(e=>{
    const row=document.createElement('tr');
    const asset=label('td',e.units);
    if(e.issuer)asset.append(label('small','Issuer '+short(e.issuer)));
    if(e.pool)asset.append(label('small','Pool '+e.pool.slice(0,10)+'…'));
    const amount=label('td',e.amount);
    if(e.limit)amount.append(label('small','Limit '+e.limit));
    row.append(asset,amount,label('td',assetStatus(e)));
    return row;
  }));
  const facts=$('accountFacts');
  facts.replaceChildren();
  const fact=(name,value)=>facts.append(label('dt',name),typeof value==='string'?label('dd',value):value);
  const flags=Object.keys(flagNames).filter(f=>view.flags[f]).map(f=>flagNames[f]);
  fact('Issuer flags',flags.join(', ')||'None set');
  fact('Sponsorship','Pays reserves for '+entriesText(view.sponsoring)+' · others pay for '+entriesText(view.sponsored));
  const home=label('dd',view.home?view.home.domain:'None');
  if(view.home?.link){
    const a=label('a',view.home.domain,'textlink');
    Object.assign(a,{href:view.home.link,target:'_blank',rel:'noopener noreferrer'});
    home.replaceChildren(a,label('small',' Linked only. Its stellar.toml is not fetched.'));
  }
  fact('Home domain',home);
  fact('Other signers',view.special.map(s=>s.label+' · weight '+s.weight).join(', ')||'None');
  $('risks').replaceChildren(...view.risks.map(r=>label('li',r.text,r.level)));
}

// Tier B: signer attestations, the key-holder map and the evidence report.
// Verdicts come from attest.mjs, org.mjs, readiness.mjs and evidence.mjs; this
// page only stores their state and words their errors. Attestations need the
// Stellar SDK to verify signatures, so it loads only when the visitor asks.
let attestState,attestFor,attestChallenge,attestNotice='',attestRequest,org,orgNotice='',evidenceTurn=0;
const live=()=>!!snapshot&&!demo()&&!!snapshot.holdings;
const models=mountModels($,()=>live()?{snapshot,devices:devicesEntered?[...devices]:undefined}:null);
const planning=mountTierD($,()=>live()?{snapshot,devices:devicesEntered?[...devices]:undefined,org}:null);
const random=n=>crypto.getRandomValues(new Uint8Array(n));
function persist(write){
  try{write(localStorage);return '';}
  catch{return ' Storage is unavailable, so this is kept in this tab only.';}
}
// A new read of the same account keeps the opened attestations and any open
// challenge; everything else describes the previous read and starts again.
const accountId=s=>s.network+':'+s.address;
function resetTierB(next){
  if(!next||!attestState||attestFor!==accountId(next)){
    attestRequest?.abort();
    attestState=attestFor=attestChallenge=attestRequest=undefined;
    attestNotice='';
    $('attestPanel').replaceChildren();
    $('openAttest').hidden=false;
  }
  org=undefined;
  orgNotice='';
  decisions=[];
  evidenceTurn++;
  for(const id of ['orgPanel','evidenceReport','evidenceNote'])$(id).replaceChildren();
  for(const id of ['attest','org','evidence'])$(id).hidden=true;
  models.reset();
  planning.reset();
}
function showTierB(){
  if(!live())return;
  for(const id of ['attest','org','evidence'])$(id).hidden=false;
  let saved=null;
  try{saved=orgs.load(localStorage);}catch(error){orgNotice=error.message;}
  const mine=saved?.account===snapshot.address&&saved.network===snapshot.network;
  if(saved&&!mine)orgNotice='A map saved for another account will be replaced when you edit this one.';
  org=mine?saved:orgs.empty(snapshot.address,snapshot.network);
  if(attestState)showAttest();
  else showOrg();
  models.show();
  planning.show();
}
const freshnessRows=()=>attestState?attest.freshness(attestState,snapshot,Date.now()):undefined;
function attestOn(){
  const record=(c,signature)=>{
    try{
      attestState=attest.accept(attestState,{...c,signature},Date.now(),globalThis.StellarSdk.Keypair);
      attestChallenge=undefined;
      attestNotice='Attestation recorded for '+short(c.signer)+'.'+persist(store=>attest.save(attestState,store));
    }catch(error){attestNotice=error.message;}
  };
  return {
    start(signer){
      if(active)return;
      try{
        const c=attest.challenge(snapshot,signer,snapshot.network,Date.now(),random);
        attestState=attest.begin(attestState,c,Date.now());
        attestChallenge=c;
        attestNotice=persist(store=>attest.save(attestState,store)).trim();
      }catch(error){attestNotice=error.message;}
      showAttest();
    },
    submit(signature){
      if(!attestChallenge)return;
      record(attestChallenge,signature);
      showAttest();
    },
    async wallet(){
      const c=attestChallenge;
      if(!c||attestRequest)return;
      const ctrl=new AbortController();
      attestRequest=ctrl;
      attestNotice='Approve only the Afterlight signer attestation message in Varial (Freighter).';
      showAttest();
      try{
        await selectWallet(c.network,ctrl.signal);
        const signature=await attestWallet(c,ctrl.signal,globalThis.StellarSdk.Keypair);
        if(ctrl===attestRequest&&c===attestChallenge)record(c,signature);
      }catch(error){
        if(ctrl===attestRequest)attestNotice=walletError(error);
      }finally{
        if(ctrl===attestRequest){
          attestRequest=undefined;
          showAttest();
        }
      }
    },
    // Only this account's records leave the device, never other accounts in the store.
    export:()=>JSON.stringify(attest.exportRecords(attestState).filter(r=>r.account===snapshot.address&&r.network===snapshot.network),null,2),
    import(text){
      try{
        const before=attestState.records.length;
        attestState=attest.importRecords(attestState,JSON.parse(text),Date.now(),globalThis.StellarSdk.Keypair,snapshot);
        attestNotice='Imported '+count(attestState.records.length-before,'new attestation')+
          '. Imported dates were chosen by the signer, so they are shown as claimed.'+persist(store=>attest.save(attestState,store));
      }catch(error){attestNotice=error instanceof SyntaxError?'That file is not JSON.':error.message;}
      showAttest();
    },
  };
}
function showAttest(){
  if(!attestState||!live())return;
  renderAttest($('attestPanel'),{rows:freshnessRows(),other:assess(snapshot).other,
    challenge:attestChallenge?{signer:attestChallenge.signer,text:attest.message(attestChallenge)}:null,notice:attestNotice},attestOn());
  showOrg();
}
// Loads and re-verifies the stored attestations. Returns false if the page moved on.
async function loadAttestations(){
  if(attestState)return true;
  const target=snapshot;
  await loadSdk();
  if(target!==snapshot)return false;
  try{attestState=attest.load(globalThis.StellarSdk.Keypair,localStorage);}
  catch(error){
    attestState=attest.empty();
    attestNotice=error.message;
  }
  attestFor=accountId(target);
  return true;
}
$('openAttest').onclick=async()=>{
  if(active||!live())return;
  const button=$('openAttest');
  button.disabled=true;
  $('attestPanel').replaceChildren(label('p','Loading the verified Stellar library…','small'));
  try{
    if(!await loadAttestations())return;
    button.hidden=true;
    showAttest();
  }catch(error){$('attestPanel').replaceChildren(label('p',error.message,'small'));}
  finally{button.disabled=false;}
};
$('forgetAttest').onclick=()=>{
  if(active||!live())return;
  let removed=true;
  try{localStorage.removeItem(attest.storageKey);}catch{removed=false;}
  if(removed){
    attestChallenge=undefined;
    if(attestState)attestState=attest.empty();
  }
  attestNotice=removed?'Saved attestations removed from this browser.':'Could not remove data. Clear site storage in your browser.';
  if(attestState)showAttest();
  else $('attestPanel').replaceChildren(label('p',attestNotice,'small'));
};
$('forgetOrg').onclick=()=>{
  if(active||!live())return;
  try{
    localStorage.removeItem(orgs.storageKey);
    org=orgs.empty(snapshot.address,snapshot.network);
    orgNotice='Key holders removed from this browser.';
  }catch{orgNotice='Could not remove data. Clear site storage in your browser.';}
  showOrg();
};
function orgSummary(){
  try{return orgs.summary(org,snapshot,freshnessRows()??[]);}
  catch(error){
    orgNotice=error.message;
    return null;
  }
}
function showOrg(){
  if(!org||!live())return;
  renderOrg($('orgPanel'),{org,signers:entries,summary:orgSummary(),notice:orgNotice},{change(next){
    if(active)return;
    try{
      org=orgs.parse(next);
      orgNotice=persist(store=>orgs.save(org,store)).trim();
    }catch(error){orgNotice=error.message;}
    showOrg();
  }});
}
$('buildEvidence').onclick=async()=>{
  if(active||!live())return;
  const target=snapshot,turn=++evidenceTurn,note=$('evidenceNote');
  note.textContent='Building the report…';
  try{
    let stored={attest:false,drills:false};
    try{stored={attest:localStorage.getItem(attest.storageKey)!==null,drills:localStorage.getItem(drillLog.storageKey)!==null};}
    catch{ /* Storage is optional; nothing saved means nothing to include. */ }
    if(stored.attest&&!attestState){
      note.textContent='Loading the verified Stellar library to check saved attestations…';
      if(!await loadAttestations())return;
    }
    const attested=freshnessRows();
    const report=await buildEvidence({
      baseline:{...core(target),ledger:target.ledger,observed:target.observed},
      ...(devicesEntered&&{devices:[...devices]}),
      ...(org.holdings.length&&{org:orgs.summary(org,target,attested??[])}),
      fixes:fixList,firewall:decisions,
      ...(stored.drills&&{drills:drillLog.load(localStorage)}),
      ...(attested?.some(f=>f.status!=='missing')&&{attestations:attested}),
      ...(drift&&{drift}),
      options:{account:$('evidenceAccount').checked,names:false},
    });
    if(turn!==evidenceTurn||target!==snapshot)return;
    renderEvidence($('evidenceReport'),report);
    note.textContent='';
    if(attestState)showAttest();
  }catch(error){
    if(turn===evidenceTurn)note.textContent=error.message;
  }
};

function txLink(item,title){
  const a=label('a',title+' · Ledger '+item.ledger,'textlink');
  a.href='https://stellar.expert/explorer/testnet/tx/'+item.hash;
  a.target='_blank';
  a.rel='noopener noreferrer';
  return a;
}
function exportRun(record){
  const json=new Blob([JSON.stringify(record,null,2)+'\n'],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(json);
  a.download='afterlight-rehearsal.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function currentPolicy(){
  return $('side').value==='team'?plan.policy:plan.exposedPolicy;
}
function showReceipts(){
  const box=$('proofResult');
  box.replaceChildren();
  $('progress').textContent='';
  const record=receipts.find(r=>JSON.stringify(r.policy)===JSON.stringify(currentPolicy()));
  if(!record){
    if(receipts.length) box.append(label('p','The earlier run used different numbers. Restore them to see its results.'));
    return;
  }
  const {setup,tests}=record.result;
  box.append(label('b','Both results matched · '+displayTime(record.observed)));
  for(const row of tests){
    const item=label('div','','verdict');
    item.append(label('strong',activities[row.action]),label('span','Predicted '+(row.expected?'approval':'rejection')));
    if(row.authorized) item.append(txLink(row,'Approved'));
    else item.append(label('small','Rejected by Horizon · '+row.code));
    box.append(item);
  }
  if(tests.some(item=>!item.authorized))
    box.append(label('p','A rejection is an observed response. Only confirmed transactions have ledger links.'));
  const detail=document.createElement('details');
  detail.append(label('summary','Disposable account setup'),txLink(setup[0],'Created'),txLink(setup[1],'Configured'));
  const save=label('button','Download testnet results','secondary');
  save.onclick=()=>exportRun(record);
  box.append(detail,save,label('small','Includes numbers, the test account and receipts. Your original address and keys are excluded.'));
}

function lockRun(locked){
  active=locked;
  for(const el of buttonsForScenario())el.disabled=locked;
  $('run').disabled=locked;
  $('work').classList.toggle('pending',locked);
  if(!locked)calculate();
}
$('test').onclick=()=>{
  if(active||reading)return;
  const {weights,available,medium,high}=currentPolicy();
  const availableWeights=available.map(i=>weights[i]);
  $('numbers').textContent=(trial===undefined?'Original':'Trial')+' policy. Weights · '+weights.join(', ')+
    '. '+$('side').selectedOptions[0].textContent+' · '+(availableWeights.join(', ')||'none')+'. Payment threshold '+medium+
    '. Signer-change threshold '+high+'.';
  $('confirm').showModal();
};
$('cancel').onclick=()=>$('confirm').close();
$('run').onclick=async()=>{
  if(!$('confirm').open||active||reading)return;
  $('confirm').close();
  if(Date.now()<nextTest){
    $('progress').textContent='Please wait '+Math.ceil((nextTest-Date.now())/1000)+' seconds before starting another run.';
    return;
  }
  const policy=currentPolicy();
  nextTest=Date.now()+60000;
  lockRun(true);
  let status;
  try{
    $('progress').textContent='Loading the Stellar signing library…';
    await loadSdk();
    const result=await rehearse(policy,stage=>{$('progress').textContent=stage+'…';});
    receipts.unshift({format:'afterlight-rehearsal-v1',network:'testnet',observed:new Date().toISOString(),policy,result});
    status='Testnet run complete.';
  }catch(error){
    status='Inconclusive run. '+error.message;
  }finally{
    lockRun(false);
    $('progress').textContent=status;
  }
};

$('quick').onclick=()=>{
  const panel=document.querySelector('.outcome');
  panel.focus({preventScroll:true});
  panel.scrollIntoView({block:'start'});
};
$('pair').onclick=()=>{
  const shared=new Set(devices).size<entries.length;
  if(!shared&&(!demo()||snapshot.custom)){
    $('devices').open=true;
    $('locations').querySelector('select').focus();
    return;
  }
  devices=entries.map((_,i)=>!shared&&i===1?0:i);
  devicesEntered=true;
  states=entries.map((_,i)=>!shared&&i<2?'exposed':'available');
  trial=undefined;
  makeDevices();
  makeKeys();
  calculate();
};
$('side').onchange=showReceipts;
$('try').onclick=()=>{
  trial=trial===undefined?windowFor(snapshot,devices).min:undefined;
  calculate();
};
$('reset').onclick=()=>{
  states.fill('available');
  trial=undefined;
  makeKeys();
  calculate();
};
$('weighted').onclick=()=>{
  const next=sample();
  if(!snapshot.custom&&entries[0].weight===1) next.keys[0].weight=2;
  load(next,true);
};
$('print').onclick=()=>window.print();

function weightFields(values){
  const list=$('weights');
  list.replaceChildren();
  for(let i=0;i<Number($('keyCount').value);i++){
    const row=label('label','Key '+(i+1));
    const box=document.createElement('input');
    Object.assign(box,{type:'number',required:true,min:'1',max:'255',step:'1',value:values[i]??1});
    row.append(box);
    list.append(row);
  }
}
const weights=()=>[...$('weights').querySelectorAll('input')].map(box=>box.valueAsNumber);
for(let i=1;i<=8;i++)$('keyCount').add(new Option(String(i),String(i)));
$('keyCount').onchange=()=>weightFields(weights());
$('build').onclick=()=>{
  $('keyCount').value=String(entries.length);
  weightFields(snapshot.keys.map(s=>s.weight));
  $('sourceLimit').value=snapshot.limits.low_threshold;
  $('payLimit').value=snapshot.limits.med_threshold;
  $('changeLimit').value=snapshot.limits.high_threshold;
  $('builder').showModal();
};
$('stopBuild').onclick=()=>$('builder').close();
$('policyForm').onsubmit=e=>{
  e.preventDefault();
  if(!demo()||active||!$('builder').open)return;
  const data=customPolicy(weights(),$('sourceLimit').valueAsNumber,$('payLimit').valueAsNumber,$('changeLimit').valueAsNumber);
  $('builder').close();
  load(data);
};

const input=$('address');
const walletDialog=$('walletDialog');
let walletRequest,proof;
// A message proves possession of the address key even if its weight is zero.
// Only describe its authority after a matching account read.
function showWalletProof(data){
  if(!proof)return;
  const badge=$('verified');
  const master=data?.keys.find(s=>s.key===proof.address);
  const status=!data?'Account permissions are unconfirmed.':master?
    'Master key weight '+master.weight+'. Check each operation below.':
    'This account has disabled the master key. It carries no signing weight.';
  badge.hidden=false;
  badge.classList.toggle('inactive',!master);
  badge.textContent='Address key verified at '+displayTime(proof.verifiedAt)+'. '+status;
}
function resetWallet(){
  walletRequest?.abort();
  walletRequest=proof=undefined;
  walletDialog.close();
  $('walletAddress').textContent='';
  $('walletStatus').textContent='';
  $('verifyKey').hidden=true;
  $('verifyKey').onclick=null;
  $('verified').hidden=true;
  $('verified').textContent='';
  $('walletStart').hidden=false;
}
$('abortWallet').onclick=resetWallet;
walletDialog.oncancel=resetWallet;
addEventListener('pagehide',resetWallet);
$('connect').onclick=async()=>{
  if(active||reading||walletRequest||!own())return;
  clearReview();
  const ctrl=new AbortController();
  walletRequest=ctrl;
  const network=$('network').value;
  const fail=error=>{
    if(ctrl!==walletRequest)return;
    resetWallet();
    $('message').textContent=walletError(error);
  };
  $('walletStatus').textContent='Waiting for Varial (Freighter) to share your public address…';
  walletDialog.showModal();
  try{
    const wallet=await selectWallet(network,ctrl.signal);
    if(ctrl!==walletRequest)return;
    $('walletAddress').textContent=wallet.address;
    $('walletStatus').textContent=networkLabels[network]+' · '+location.origin+
      '. Check the address below. A one-time message expires after 90 seconds. After verification, Horizon will receive this address for a public lookup.';
    $('verifyKey').hidden=false;
    $('verifyKey').disabled=false;
    $('verifyKey').onclick=async()=>{
      if(ctrl!==walletRequest||$('verifyKey').disabled)return;
      $('verifyKey').disabled=true;
      $('walletStatus').textContent='Check the origin '+location.origin+' and the '+networkLabels[network]+' address in your wallet.';
      try{
        await loadSdk();
        ctrl.signal.throwIfAborted();
        const result=await verifyWallet(wallet,ctrl.signal,globalThis.StellarSdk.Keypair);
        if(ctrl!==walletRequest)return;
        resetWallet();
        proof=result;
        fill(proof);
        $('walletStart').hidden=true;
        await read();
      }catch(error){fail(error);}
    };
  }catch(error){fail(error);}
};

function badInput(){
  if(snapshot||proof)clearReview();
  input.value='';
  $('message').textContent='Use a public G address only. Never enter a secret or recovery phrase.';
}
input.onpaste=e=>{
  e.preventDefault();
  const address=e.clipboardData?.getData('text/plain').trim().toUpperCase();
  if(!/^G[A-D][A-Z2-7]{54}$/.test(address))return badInput();
  if((snapshot||proof)&&address!==(snapshot??proof).address)clearReview();
  input.value=address;
  $('message').textContent='';
};
input.ondrop=e=>{e.preventDefault();badInput();};
input.onbeforeinput=e=>{
  if(!e.data||!e.inputType.startsWith('insert'))return;
  const next=(input.value.slice(0,input.selectionStart)+e.data+input.value.slice(input.selectionEnd)).toUpperCase();
  if(!/^G([A-D][A-Z2-7]{0,54})?$/.test(next)){e.preventDefault();badInput();}
};
input.oninput=()=>{
  const v=input.value.toUpperCase();
  if(v&&!/^G([A-D][A-Z2-7]{0,54})?$/.test(v))return badInput();
  if((snapshot||proof)&&v!==(snapshot??proof).address)clearReview();
  input.value=v;
  $('message').textContent='';
};
$('network').onchange=()=>{
  const address=input.value;
  clearReview();
  input.value=address;
};
function fill(data){
  $('network').value=data.network;
  input.value=data.address;
}
async function read(){
  if(active||reading||!own())return;
  const address=input.value;
  const network=$('network').value;
  if(proof&&(proof.address!==address||proof.network!==network))resetWallet();
  if(!publicAddress(address)){
    $('message').textContent='Check the 56 characters and checksum of your public G address.';
    input.focus();
    return;
  }
  const ctrl=new AbortController();
  reading=ctrl;
  showWalletProof();
  $('message').textContent='Reading the public account from Stellar Horizon…';
  for(const id of ['connect','read','address','network','loadSaved','refresh','save','test'])$(id).disabled=true;
  try{
    const data=await inspect(address,network,ctrl.signal);
    if(ctrl!==reading)return;
    if(snapshot?.network===network&&snapshot.address===address&&snapshot.ledger>data.ledger){
      $('message').textContent='Horizon returned an older account version. The previous result is still shown.';
      return;
    }
    load(data);
    showWalletProof(data);
    $('message').textContent='';
    $('source').tabIndex=-1;
    $('source').focus({preventScroll:true});
    if($('source').getBoundingClientRect().top>innerHeight/2) $('source').scrollIntoView();
  }catch(error){
    if(ctrl!==reading)return;
    const text=error.status===404?'No account on this network. Check the address and network.':
      error.status===429?'Horizon is busy. Wait before trying again.':
        'Unable to confirm this account with Horizon. Check the network and try again.';
    $('message').textContent=text+(snapshot?' The previous result is still shown.':'');
  }finally{
    if(ctrl===reading){
      reading=null;
      enableReading();
      if(snapshot)calculate();
    }
  }
}
function enableReading(){
  for(const id of ['connect','read','address','network','loadSaved','refresh','save'])$(id).disabled=false;
}
$('lookup').querySelector('form').onsubmit=e=>{e.preventDefault();read();};
$('refresh').onclick=()=>{fill(snapshot);read();};
$('clear').onclick=()=>{clearReview();input.focus();};
$('save').onclick=()=>$('saveDialog').showModal();
$('discard').onclick=()=>$('saveDialog').close();
$('keep').onclick=()=>{
  if(!$('saveDialog').open||demo()||!snapshot)return;
  $('saveDialog').close();
  try{
    localStorage.setItem(draft,JSON.stringify(settings(snapshot)));
    localStorage.removeItem(legacy);
    $('message').textContent='Baseline saved on this device. Refresh after a rotation to compare it.';
    savedControls();
    showChanges();
  }catch{$('message').textContent='Storage is unavailable. You can still print this review.';}
};
$('forget').onclick=()=>{
  try{
    localStorage.removeItem(draft);
    localStorage.removeItem(legacy);
    compareBase=undefined;
    savedControls();
    if(snapshot)showChanges();
    $('message').textContent='Saved baseline removed. Clear review to remove the current screen as well.';
  }catch{$('message').textContent='Could not remove data. Clear site storage in your browser.';}
};
$('loadSaved').onclick=()=>{
  const saved=selectedBaseline();
  if(!saved)return savedControls();
  clearReview();
  fill(saved);
  $('message').textContent='Saved on '+displayTime(saved.observed)+'. Choose Read account to check for changes.';
};
function route(){
  if(!active&&personal&&['#example','#rejected','#start-drill','#proof'].includes(location.hash)){
    location.replace('/drill'+location.hash);
    return;
  }
  if(active){
    history.replaceState(null,'',location.pathname+(demo()?'':'#check'));
    return;
  }
  $('confirm').close();
  $('saveDialog').close();
  $('builder').close();
  clearReview();
  $('demo').setAttribute('aria-pressed',String(!own()));
  $('own').setAttribute('aria-pressed',String(own()));
  $('lookup').hidden=!own();
  document.querySelector('.switcher').hidden=personal;
  if(own())savedControls();
  else{
    load(sample(),true);
    if(/^#practice-[01]{3}$/.test(location.hash)){
      states=[...location.hash.slice(-3)].map(x=>x==='1'?'lost':'available');
      makeKeys();
      calculate();
    }else if(location.hash==='#laptop'){
      devices=[0,0,2];
      states=['lost','lost','available'];
      makeDevices();
      makeKeys();
      calculate();
      $('instruction').textContent='The laptop held the first two keys. Mark one as exposed to see what a thief could approve, or separate the devices to start over.';
    }
  }
}
function selectTab(hash){
  if(active||location.hash===hash)return;
  history.pushState(null,'',location.pathname+hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  if(own())input.focus({preventScroll:true});
}
$('introDemo').onclick=$('demo').onclick=()=>personal?location.assign('/review'):selectTab('');
$('own').onclick=()=>selectTab('#check');
addEventListener('hashchange',route);
addEventListener('storage',e=>{
  if(own()&&[draft,legacy,null].includes(e.key)){
    savedControls();
    if(snapshot)showChanges();
  }
});
guide=mountGuide();
route();
