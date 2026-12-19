// Recurring drill schedule and evidence log kept on this device. Only public
// testnet receipts are stored: no keys, seeds, addresses, balances or snapshots.
// Recorded native recovery stays the recovery evidence; this log shows rehearsal.
export const storageKey='afterlight.drill-log.v1';
const testnet='Test SDF Network ; September 2015';
const day=86400000,defaultEvery=30,maxEvery=365,maxEntries=100,maxSteps=64;
const passed=new Set(['freeze confirmed','enrolled successor confirmed','complete']);
const finished=new Set([...passed,'interrupted']);
const refusals=new Set(['rejected at submission','refused in simulation']);
const time=v=>typeof v==='string'&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString()===v;
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const ledger=v=>Number.isInteger(v)&&v>0&&v<=0xffffffff;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
// Exact key sets: anything not named here, such as a seed, is refused.
const shape=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join()===keys;
const receipts=list=>Array.isArray(list)&&list.length<=maxSteps&&new Set(list.map(r=>r?.hash)).size===list.length&&
  list.every((r,i)=>shape(r,'hash,ledger')&&hash(r.hash)&&ledger(r.ledger)&&(!i||list[i-1].ledger<=r.ledger));
const valid=e=>shape(e,'at,receipts,refused,run,status')&&uuid(e.run)&&time(e.at)&&finished.has(e.status)&&
  Number.isInteger(e.refused)&&e.refused>=0&&e.refused<=maxSteps&&receipts(e.receipts)&&
  (e.receipts.length>0||!passed.has(e.status));

function checked(s){
  if(!shape(s,'entries,every,version')||s.version!==1||!Number.isInteger(s.every)||s.every<1||s.every>maxEvery||
     !Array.isArray(s.entries)||s.entries.length>maxEntries||!s.entries.every(valid)||
     s.entries.some((e,i)=>i&&Date.parse(s.entries[i-1].at)>Date.parse(e.at))||
     new Set(s.entries.map(e=>e.run)).size!==s.entries.length)
    throw Error('The drill log is invalid.');
  return structuredClone(s);
}

export const empty=()=>({version:1,every:defaultEvery,entries:[]});

/** Public receipts from a finished testnet drill report. */
export function evidence(report){
  const steps=report?.transactions;
  if(report?.network!==testnet||!Array.isArray(steps)||steps.length>maxSteps||
     !steps.every(t=>t?.result==='success'||refusals.has(t?.result)))
    throw Error('Expected a finished Stellar testnet drill.');
  const entry={run:report.run,at:report.started,status:report.status,
    receipts:steps.filter(t=>t.result==='success').map(({hash,ledger})=>({hash,ledger})),
    refused:steps.filter(t=>t.result!=='success').length};
  if(!valid(entry))throw Error('The drill report is incomplete or inconsistent.');
  return entry;
}

export function schedule(state,every){
  if(!Number.isInteger(every)||every<1||every>maxEvery)throw Error('Choose a drill interval from 1 to 365 days.');
  return checked({...checked(state),every});
}

/** Adds a drill, keeping the newest entries in time order. */
export function log(state,report){
  const s=checked(state),entry=evidence(report);
  if(s.entries.some(e=>e.run===entry.run))throw Error('This drill is already logged.');
  const entries=[...s.entries,entry].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)).slice(-maxEntries);
  return checked({...s,entries});
}

/** Interrupted drills are logged but never postpone the next one. */
export function due(state,now=Date.now()){
  const s=checked(state),last=s.entries.findLast(e=>passed.has(e.status))?.at??null;
  if(!Number.isFinite(now))throw Error('Invalid time.');
  if(!last)return {last:null,next:null,overdue:true};
  const next=Date.parse(last)+s.every*day;
  return {last,next:new Date(next).toISOString(),overdue:now>=next};
}

export function load(storage=globalThis.localStorage){
  const text=storage.getItem(storageKey);
  if(text===null)return empty();
  try{return checked(JSON.parse(text));}
  catch{throw Error('The saved drill log is invalid. Clear it to start a new log.');}
}

export function save(state,storage=globalThis.localStorage){
  storage.setItem(storageKey,JSON.stringify(checked(state)));
}

export function exportLog(state,now=Date.now()){
  const s=checked(state);
  return JSON.stringify({format:'afterlight-drill-log',version:1,network:testnet,exported:new Date(now).toISOString(),
    every:s.every,...due(s,now),entries:s.entries},null,2);
}
