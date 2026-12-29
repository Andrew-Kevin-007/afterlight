import {check,network} from './account-keys.mjs';
import {payrollHash,verifier,verifierHash,proofDependencies} from './account-deployment.mjs';
import {contractFootprint,inspectStorage} from './account-transport.mjs';
import {parseLink,readPayday} from './payday.mjs';

const format='afterlight-payroll-check-v2';
const dependencies=[[verifier,verifierHash],...proofDependencies];
const ledger=n=>Number.isSafeInteger(n)&&n>0;

// Only pinned contracts are inspected. A report cannot select a host or submit a call.
async function proofStorage(sdk,address){
  if(address!==verifier)return {status:'unrecognized verifier'};
  try{
    const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000});
    check((await server.getNetwork()).passphrase===network);
    const {ledger,until,archived}=await inspectStorage(sdk,server,contractFootprint(sdk,dependencies));
    return {status:archived.length?'archived':'observed',ledger,until};
  }catch{
    // Failure of the proof service must never turn into a verdict about invoice settlement.
    return {status:'unconfirmed'};
  }
}

export function auditSnapshot({contract,exit},s,proof){
  check(ledger(s.ledger)&&ledger(s.storageLedger)&&ledger(s.expires)&&s.until.length===2&&s.until.every(ledger));
  check(['Pending','Off','On'].includes(s.recovery)&&typeof s.verifier==='string');
  const checks=[
    ['Only the expected exit signer controls the account',s.locked],
    ['Allowance and available funding cover unpaid rows',s.funded],
    ['Settlement window open through ledger '+s.expires,s.open],
    ['Instance and code storage cover the window',s.stored],
  ];
  const controls=[];
  const add=(subject,result,evidence)=>controls.push({subject,result,evidence});
  add('Daily controller',s.recovery==='Pending'?'Frozen':s.flexible===0n?'Zero exposure':'Key access unknown',
    'Contract exposure is '+s.flexible+' stroops at epoch '+s.epoch+'. This excludes unrelated signing paths and allowances.');
  const due=s.rows.filter(r=>!r.paid).length;
  const relay=!due?'All paid':!s.open?'Window closed':!s.confirmed?'Conditions incomplete':'Conditional';
  add('Collection without operator or website',relay,due?
    due+' unpaid. A public reference, independent client, reachable Stellar endpoint, eligible recipients and a fee payer are still required.':
    'All paid bits are set. This snapshot does not establish the transfer history.');
  add('Allowance and funding',s.funded?'Covered at read':'Coverage unconfirmed',
    'Balance '+s.balance+', allowance '+s.allowance+', unpaid '+s.owed+' stroops. Coverage also checks account structure and reserve.');
  add('Loss of device or recovery secret',s.recovery==='Off'?'Proof recovery disabled':
    s.recovery==='Pending'?'Activation pending':'Possession unknown',
    s.recovery==='Pending'?'Activation requires both time and ledger gates. Using the replacement still needs its private key.':
    'A ledger read cannot demonstrate access to the original recovery material, stop code or a backup.');
  add('Account storage',s.stored?'Covers window':'Renewal needed',
    'Instance through ledger '+s.until[0]+', executable through '+s.until[1]+'. An archived entry needs restoration. Storage renewal cannot extend payment terms.');
  const observed=proof.status==='observed';
  add('Proof verifier storage',observed?(Math.min(...proof.until)>=s.expires?'Covers window':'Renewal needed'):proof.status,
    observed?'Pinned verifier and dependency entries checked. Earliest lifetime ends at '+Math.min(...proof.until)+'. Proof execution and resource headroom were not tested.':
      'No coverage verdict for new proofs. Invoice settlement does not call the proof verifier.');
  add('Stellar access','Required','RPC answered the payroll read. No offline payment or ongoing uptime is established.');
  return {format,network,contract,exit,owner:s.owner,ledger:s.ledger,storageLedger:s.storageLedger,accountHash:payrollHash,
    epoch:s.epoch,recovery:s.recovery,expires:s.expires,storageUntil:s.until,verifier:s.verifier,proof,
    balanceStroops:String(s.balance),allowanceStroops:String(s.allowance),flexibleStroops:String(s.flexible),
    unpaidStroops:String(s.owed),checks,controls,
    rows:s.rows.map(({to,paid,amount},i)=>({invoice:i+1,to,paid,stroops:String(amount)})),
    limits:'Point-in-time Testnet RPC observations. Storage lifetimes were read separately. Refresh after each action. This unsigned export cannot prove historical state, custody or future availability.'};
}

export function referenceFromReport(sdk,report){
  check(report?.format===format&&report.network===network&&ledger(report.ledger)&&ledger(report.storageLedger));
  check(typeof report.contract==='string'&&typeof report.exit==='string'&&report.contract.length===56&&report.exit.length===56);
  const ref=parseLink('#'+report.contract+'.'+report.exit,sdk);
  check(ref);
  return ref;
}

export async function readAudit(sdk,ref){
  const state=await readPayday(sdk,ref);
  check(ref.row===undefined||ref.row<state.rows.length);
  return auditSnapshot(ref,state,await proofStorage(sdk,state.verifier));
}

// Walk only the trusted, shallow shape of the current result. JSON key order
// has no meaning, but array order identifies invoices and storage entries.
function same(value,expected){
  if(value===expected)return true;
  if(!value||!expected||typeof value!=='object'||typeof expected!=='object'||
    Array.isArray(value)!==Array.isArray(expected))return false;
  const keys=Object.keys(expected);
  return Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)&&same(value[k],expected[k]));
}
// Compare the entire export except for observation heights. Do not trust an old
// ledger label as proof of inclusion. Pay attention to new TTLs and row changes.
export function compareAudit(previous,current){
  check(previous.format===format&&previous.network===network&&ledger(previous.ledger)&&ledger(previous.storageLedger));
  check(current.contract===previous.contract&&current.exit===previous.exit);
  check(previous.ledger<=current.ledger&&previous.storageLedger<=current.storageLedger);
  const before={...previous,ledger:current.ledger,storageLedger:current.storageLedger};
  if(current.proof.ledger&&previous.proof?.ledger){
    check(ledger(previous.proof.ledger)&&previous.proof.ledger<=current.proof.ledger);
    before.proof={...previous.proof,ledger:current.proof.ledger};
  }
  return [...new Set([...Object.keys(current),...Object.keys(before)])].filter(k=>
    !Object.hasOwn(current,k)||!Object.hasOwn(before,k)||!same(before[k],current[k]));
}
