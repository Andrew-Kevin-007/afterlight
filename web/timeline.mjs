import {publicAddress} from './scenarios.mjs';

const network='Test SDF Network ; September 2015';
const hash=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const validStep=t=>t?.result==='success'&&hash(t.hash)&&Number.isInteger(t.ledger)&&t.ledger>0&&t.ledger<=0xffffffff;

// A timeline is a reading aid for a completed report. It never invents
// intermediate balances or upgrades an unconfirmed event to a ledger receipt.
export function milestones(report){
  if(!['complete','enrolled successor confirmed','freeze confirmed'].includes(report?.status))return [];
  const {before,after,transactions:events}=report;
  const browser=report.mode==='browser';
  if(report.network!==network||browser!==(report.status==='freeze confirmed')||
     !Array.isArray(before)||!Array.isArray(after)||!Array.isArray(events)||
     before.length!==3||after.length!==3||new Set(before.map(a=>a?.address)).size!==3||
     !before.every((a,i)=>publicAddress(a.address)&&a.address===after[i]?.address&&
       a.LFUND==='1000.0000000'&&a.authorized===true&&after[i].authorized===true&&
       after[i].LFUND===(i===1?'1000.0000000':'0.0000000'))||after[1].active!==0)
    throw Error('The final account snapshots are inconsistent.');
  const confirmed=events.filter(t=>t.result==='success');
  if(confirmed.some((t,i)=>!validStep(t)||(i>0&&confirmed[i-1].ledger>t.ledger))||
      new Set(confirmed.map(t=>t.hash)).size!==confirmed.length)
    throw Error('Unexpected receipt order, format or duplicate.');
  const result=[];
  let previous=-1;
  function add(step,title,summary,description,denied=false){
    const idx=events.findIndex(event=>event.step===step);
    const event=events[idx];
    if(idx<=previous||events.filter(t=>t.step===step).length!==1||
       (denied?event.result!=='rejected at submission'||event.code!=='tx_bad_auth'||
         !hash(event.attemptedHash)||event.ledger!==undefined||event.hash!==undefined:!validStep(event)))
      throw Error('Missing or inconsistent incident event.');
    result.push({title,summary,description,event});
    previous=idx;
  }
  add('Authorize trustlines and issue LFUND','Funding','3,000 LFUND issued',
    'The issuer authorized three accounts and sent 1,000 test tokens to each.');
  add(browser?'Install gated freezes':'Install both gated freezes','Preparation','Two freezes ready',
    'Two accounts added a one-use authorization. A separate key can trigger a transaction that turns off the original signer.');
  add(browser?'Simulated compromise and signer removal':'Ordinary loss and early removal of second freeze',
    'Transfers','Two balances emptied',
    'The ordinary account paid the issuer. On another account, the compromised signer removed its freeze authorization before sending the balance.');
  add('Freeze protected account','Freeze','1,000 LFUND held',
    'The trigger disabled the protected account’s master key. The tokens and the issuer’s approval stayed at the original address.');
  add('Old key attempts payment','Payment attempt','Old key refused',
    'The old signer tried to pay the issuer. Horizon refused authorization before submission, so this attempt has no confirmation ledger.',true);
  if(!browser){
    add('Prove successor key control','Successor','Successor key confirmed',
      'The registry checked control of the enrolled ML-DSA-65 key. The protected balance remained locked.');
    if(report.status==='complete')add('Record ML-DSA quorum receipt','Attestation','Two attestations recorded',
      'Two committee keys, held by one operator, endorsed the off-chain seed proof result. Restoring spending remains a local model.');
  }
  return result;
}
