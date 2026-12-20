import {assess,publicAddress} from './scenarios.mjs';

// Signer attestation: a signer's SEP-53 signature over one fixed, single-use
// challenge. It proves only that someone holding that key signed it. It never
// changes on-chain authority and never decides a verdict (assess() does). The
// SDK Keypair is injected, as in wallet.mjs. Storage is injected too.
export const storageKey='afterlight.attestations.v1';
export const passphrases=Object.freeze({
  public:'Public Global Stellar Network ; September 2015',
  test:'Test SDF Network ; September 2015',
});
const day=86400000,maxAge=7*day,skew=5*60000,defaultStale=90,maxPending=64,maxRecords=500;
const format='afterlight-attestation';
const header='Afterlight signer attestation v1';
const footer='This message proves control of the signer key only. It cannot authorize a payment or change account settings.';
const prefixes=['Account ','Signer ','Network ','Issued ','Nonce '];
const shape=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join()===keys;
const text=(v,re)=>typeof v==='string'&&re.test(v);
const iso=v=>text(v,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)&&new Date(v).toISOString()===v;
const fieldsOf=r=>({account:r?.account,signer:r?.signer,network:r?.network,issued:r?.issued,nonce:r?.nonce});
const time=now=>{
  if(!Number.isFinite(now)||Math.abs(now)>8.64e15)throw Error('Invalid time.');
  return now;
};

// Every field is checked here, so no value can add a line to the signed text.
const isChallenge=c=>shape(c,'account,issued,network,nonce,signer')&&publicAddress(c.account)&&publicAddress(c.signer)&&
  typeof c.network==='string'&&Object.hasOwn(passphrases,c.network)&&iso(c.issued)&&text(c.nonce,/^[0-9a-f]{64}$/);
const wireOk=r=>shape(r,'account,format,issued,network,nonce,signature,signer,version')&&r.format===format&&r.version===1&&
  isChallenge(fieldsOf(r))&&decode(r.signature)!==null;
// The origin label is not signed, so it must at least agree with the dates: a local record was received
// within the 7-day life of a challenge this device issued, and an import at most 5 minutes before its date.
const datesOk=r=>{
  const gap=Date.parse(r.received)-Date.parse(r.issued);
  return r.origin==='local'?gap>=0&&gap<=maxAge:r.origin==='imported'&&gap>=-skew;
};
const recordOk=r=>shape(r,'account,format,issued,network,nonce,origin,received,signature,signer,version')&&
  wireOk((({received,origin,...wire})=>wire)(r))&&iso(r.received)&&datesOk(r);
// This clock has reached both dates of the record. One from a clock that ran fast, or read by a clock set
// back, never counts and never shadows a later record.
const reached=(r,now)=>Date.parse(r.issued)<=now+skew&&Date.parse(r.received)<=now+skew;
// A 64-byte signature has one canonical base64 spelling; anything else, including non-text, is refused.
function decode(signature){
  try{
    const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
    return bytes.length===64&&btoa(String.fromCharCode(...bytes))===signature?bytes:null;
  }catch{return null;}
}
const live=(c,now)=>{
  const age=now-Date.parse(c.issued);
  return age>=0&&age<=maxAge;
};
const byIssued=(a,b)=>Date.parse(a.issued)-Date.parse(b.issued);
const newer=(a,r)=>!a||byIssued(r,a)>=0?r:a;
// Only the newest record per account, network, signer and origin ever counts, so one is enough. A flood of
// records for one key can then never push another key's out. Beyond 500 slots, imported records go first.
// Records dated after `now` are dropped first, so a fast clock's record cannot outlive a later honest one.
function trim(records,now){
  const newest=new Map();
  for(const r of records.filter(r=>reached(r,now))){
    const slot=[r.account,r.network,r.signer,r.origin].join();
    newest.set(slot,newer(newest.get(slot),r));
  }
  return [...newest.values()].sort((a,b)=>(a.origin==='local')-(b.origin==='local')||byIssued(a,b)).slice(-maxRecords).sort(byIssued);
}

export const empty=()=>({version:1,pending:[],records:[]});

function checked(s){
  if(!shape(s,'pending,records,version')||s.version!==1||!Array.isArray(s.pending)||!Array.isArray(s.records)||
     s.pending.length>maxPending||s.records.length>maxRecords||!s.pending.every(isChallenge)||!s.records.every(recordOk)||
     new Set([...s.pending,...s.records].map(r=>r.nonce)).size!==s.pending.length+s.records.length)
    throw Error('The attestation store is invalid.');
  return structuredClone(s);
}

/** The exact message to sign. LF-joined, ASCII, no trailing newline. */
export function message(c){
  if(!isChallenge(c))throw Error('Invalid attestation challenge.');
  return [header,'Account '+c.account,'Signer '+c.signer,'Network '+passphrases[c.network],'Issued '+c.issued,
    'Nonce '+c.nonce,footer].join('\n');
}

/** Inverse of message(): refuses anything message() would not render. */
export function parse(source){
  const lines=typeof source==='string'?source.split('\n'):[];
  const [account,signer,network,issued,nonce]=prefixes.map((p,i)=>lines[i+1]?.startsWith(p)?lines[i+1].slice(p.length):undefined);
  const c={account,signer,network:Object.keys(passphrases).find(k=>passphrases[k]===network),issued,nonce};
  if(!isChallenge(c)||message(c)!==source)throw Error('Not an Afterlight attestation message.');
  return c;
}

/**
 * @param {import('./scenarios.mjs').Snapshot} snapshot Loaded account, public or test network.
 * @param {string} signer Active Ed25519 signer, the master key included.
 * @param {(n:number)=>Uint8Array} random Returns n random bytes.
 */
export function challenge(snapshot,signer,network,now,random){
  const signers=assess(snapshot).signers;
  if(typeof network!=='string'||!Object.hasOwn(passphrases,network)||snapshot.network!==network)
    throw Error('Attest on the public network or testnet, matching the loaded account.');
  // Hash, pre-authorized and signed-payload signers cannot sign messages.
  if(!signers.some(s=>s.key===signer))throw Error('Only an active Ed25519 signer of this account can attest.');
  const bytes=random(32);
  if(!(bytes instanceof Uint8Array)||bytes.length!==32)throw Error('Invalid randomness.');
  const c={account:snapshot.address,signer,network,issued:new Date(time(now)).toISOString(),
    nonce:Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')};
  message(c); // Refuses a time outside four-digit years.
  return c;
}

/** True when signature (base64) is a valid SEP-53 signature of the challenge by its signer. Never throws. */
export function check(c,signature,Keypair){
  try{
    const bytes=decode(signature);
    return bytes!==null&&Keypair.fromPublicKey(c.signer).verifyMessage(message(c),bytes);
  }catch{return false;}
}

/** The message is rendered again from the record's fields: stored text is never trusted. */
export function verify(record,Keypair){
  return check(fieldsOf(record),record?.signature,Keypair);
}

/** Remembers a challenge made on this device. Expired ones are dropped; the oldest go beyond 64. */
export function begin(state,c,now){
  const s=checked(state);
  time(now);
  if(!isChallenge(c)||!live(c,now))throw Error('Invalid attestation challenge.');
  const pending=[...s.pending.filter(p=>live(p,now)),c].slice(-maxPending);
  return checked({...s,pending});
}

/**
 * Local answer to a pending challenge: {account,signer,network,issued,nonce,signature}.
 * The challenge is consumed on use; it must be at most 7 days old and never future-dated.
 */
export function accept(state,submission,now,Keypair){
  const s=checked(state);
  time(now);
  if(!shape(submission,'account,issued,network,nonce,signature,signer'))throw Error('Invalid attestation.');
  const c=fieldsOf(submission);
  const pending=s.pending.find(p=>p.nonce===c.nonce);
  if(!pending||Object.keys(c).some(k=>pending[k]!==c[k]))throw Error('This signature does not answer a challenge made on this device.');
  if(!live(pending,now))throw Error('This challenge expired or is dated in the future. Start a new one.');
  if(!check(c,submission.signature,Keypair))throw Error('Invalid signature for this challenge.');
  const record={format,version:1,...c,signature:submission.signature,received:new Date(now).toISOString(),origin:'local'};
  const records=trim([...s.records,record],now);
  if(!records.includes(record))throw Error('A newer attestation from this signer is already recorded.');
  return checked({...s,pending:s.pending.filter(p=>p!==pending),records});
}

/** Records to share with teammates: what was signed, without this device's receipt time or origin. */
export function exportRecords(state){
  return checked(state).records.map(({received,origin,...wire})=>wire);
}

/**
 * A teammate's export, for the loaded account. All or nothing for malformed, forged or future-dated records.
 * Records for another account or network, or for a signer that is not active, are ignored. The signer chose
 * `issued`, so it may be at most 5 minutes ahead of this clock and freshness() never counts it as fresh.
 * Known nonces are skipped.
 */
export function importRecords(state,records,now,Keypair,snapshot){
  const s=checked(state);
  time(now);
  const active=new Set(assess(snapshot).signers.map(x=>x.key));
  if(!Array.isArray(records)||records.length>maxRecords)throw Error('Import a list of up to 500 attestations.');
  const known=new Map(s.records.map(r=>[r.nonce,r])),added=[];
  records.forEach((r,i)=>{
    const invalid=()=>Error('Attestation '+(i+1)+' is invalid or dated in the future.');
    if(!wireOk(r)||Date.parse(r.issued)>now+skew)throw invalid();
    if(r.account!==snapshot.address||r.network!==snapshot.network||!active.has(r.signer))return;
    if(!check(fieldsOf(r),r.signature,Keypair))throw invalid();
    // Only the exact answer may consume a pending challenge, so a lookalike cannot cancel it.
    const waiting=s.pending.find(p=>p.nonce===r.nonce);
    if(waiting&&Object.keys(waiting).some(k=>waiting[k]!==r[k]))
      throw Error('Attestation '+(i+1)+' reuses the nonce of a pending challenge with different content.');
    const prior=known.get(r.nonce);
    if(prior){
      if(['account','signer','network','issued','signature'].some(k=>prior[k]!==r[k]))
        throw Error('Attestation '+(i+1)+' reuses a nonce with different content.');
      return;
    }
    const record={...r,received:new Date(now).toISOString(),origin:'imported'};
    known.set(r.nonce,record);
    added.push(record);
  });
  return checked({...s,pending:s.pending.filter(p=>!added.some(r=>r.nonce===p.nonce)),
    records:trim([...s.records,...added],now)});
}

/**
 * Per active signer, the newest record made on this device is fresh or stale. Only its date is trusted:
 * this device chose `issued` before the signer saw the challenge. Without one, the newest imported
 * record is only `claimed`, because its signer chose the date and could have pre-signed it.
 * Age comes from `issued`, never from receipt, so replaying an old signature cannot make it fresh.
 * Exactly staleDays old counts as stale.
 * A record dated after `now` (beyond the 5 minute skew) is ignored: the clock that made it, or this one, is wrong.
 * @returns {Array<{signer:string,weight:number,status:'fresh'|'stale'|'claimed'|'missing',issued:string|null,ageDays:number|null,origin:'local'|'imported'|null}>}
 */
export function freshness(state,snapshot,now,staleDays=defaultStale){
  const s=checked(state);
  time(now);
  if(!Number.isInteger(staleDays)||staleDays<1)throw Error('Invalid staleness limit.');
  return assess(snapshot).signers.map(({key,weight})=>{
    const mine=s.records.filter(r=>r.signer===key&&r.account===snapshot.address&&r.network===snapshot.network&&reached(r,now));
    const newest=origin=>mine.filter(r=>r.origin===origin).reduce(newer,null);
    const latest=newest('local')??newest('imported');
    if(!latest)return {signer:key,weight,status:'missing',issued:null,ageDays:null,origin:null};
    const age=now-Date.parse(latest.issued);
    return {signer:key,weight,status:latest.origin==='imported'?'claimed':age<staleDays*day?'fresh':'stale',issued:latest.issued,
      ageDays:Math.max(0,Math.floor(age/day)),origin:latest.origin};
  });
}

/**
 * Re-verifies every stored signature, so a hand-edited store cannot claim freshness. A record received after
 * `now` means the clock was set back since, so the store is refused rather than read at the wrong time.
 */
export function load(Keypair,storage=globalThis.localStorage,now=Date.now()){
  time(now);
  const saved=storage.getItem(storageKey);
  if(saved===null)return empty();
  let s=null;
  try{s=checked(JSON.parse(saved));}catch{/* refused below */}
  if(!s||!s.records.every(r=>verify(r,Keypair)))throw Error('The saved attestations are invalid. Clear them to start again.');
  if(s.records.some(r=>Date.parse(r.received)>now+skew)){
    throw Error('The saved attestations were received after this device\'s current time. Check the clock, or clear them to start again.');
  }
  return s;
}

export function save(state,storage=globalThis.localStorage){
  storage.setItem(storageKey,JSON.stringify(checked(state)));
}
