import {assess,publicAddress} from './scenarios.mjs';
// Public queries and disposable drills deliberately have separate entry points.
// No signing function takes an account, destination, network or key from the UI.
const test='https://horizon-testnet.stellar.org';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function json(url,options={}){
  const r=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    cache:'no-store',signal:AbortSignal.timeout(55000),...options});
  if(r.status===400 && options.method==='POST' && url===test+'/transactions'){
    const rejected=await r.json();
    if(rejected?.status===400 && rejected.extras?.result_codes?.transaction==='tx_bad_auth')
      return rejected;
  }
  if(!r.ok){
    const message=r.status===404?'Account or receipt unavailable on this network.':
      r.status===429?'Network request limit reached. Wait before retrying.':'Stellar request failed.';
    throw Object.assign(Error(message),{status:r.status});
  }
  const body=await r.json();
  if(!body || body.status===400) throw Error('Unexpected response from Stellar.');
  return body;
}

const ordinary='ed25519_public_key';
// StrKey version bytes (SEP-23) and the signed-payload layout: key, length, padded payload.
const special={preauth_tx:[/^T[A-Z2-7]{55}$/,152],sha256_hash:[/^X[A-Z2-7]{55}$/,184],
  ed25519_signed_payload:[/^P[A-Z2-7]{60,170}$/,120]};
function strkey(value,version){
  const bytes=[];
  let bits=0,buffer=0,crc=0;
  for(const c of value){
    buffer=buffer<<5|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    bits+=5;
    if(bits>=8){bits-=8;bytes.push(buffer>>>bits&255);}
  }
  for(const b of bytes.slice(0,-2)){
    crc^=b<<8;
    for(let i=0;i<8;i++)crc=(crc<<1^(crc&0x8000?0x1021:0))&0xffff;
  }
  return bits<5&&!(buffer&(1<<bits)-1)&&bytes[0]===version&&crc===(bytes.at(-2)|bytes.at(-1)<<8)?bytes:null;
}
function specialKey(type,key){
  const [pattern,version]=special[type];
  const bytes=pattern.test(key)&&strkey(key,version);
  if(!bytes)return false;
  if(version!==120)return bytes.length===35;
  const size=(bytes[33]<<24|bytes[34]<<16|bytes[35]<<8|bytes[36])>>>0;
  return size<=64&&bytes.length===39+Math.ceil(size/4)*4;
}
function signers(a){
  const seen=new Set(),keys=[],other=[];
  if(!Array.isArray(a?.signers)||a.signers.length>21) throw Error('Invalid signer list.');
  for(const s of a.signers){
    if(!Number.isInteger(s?.weight)||s.weight<0||s.weight>255||typeof s.key!=='string'||seen.has(s.key))
      throw Error('Invalid or duplicate signer.');
    seen.add(s.key);
    if(s.type===ordinary) keys.push({key:s.key,type:s.type,weight:s.weight});
    else {
      if(!Object.hasOwn(special,s.type)||!s.weight||!specialKey(s.type,s.key))
        throw Error('Unrecognized signer.');
      other.push({type:s.type,key:s.key,weight:s.weight});
    }
  }
  if(!keys.some(k=>k.key===a.account_id)) throw Error('Missing master signer.');
  return {keys,other};
}
export function review(a){
  const {keys,other}=signers(a);
  const {low_threshold,med_threshold,high_threshold}=a.thresholds??{};
  const snapshot={address:a.account_id,keys,other:other.length,limits:{low_threshold,med_threshold,high_threshold}};
  const initial=assess(snapshot);
  return {...snapshot,keys:keys.filter(s=>s.weight>0),payments:initial.payments.minimum,changes:initial.changes.minimum};
}

// Amounts stay exact Horizon strings: canonical 7-decimal int64 stroops.
const amount=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,11})\.\d{7}$/.test(v)&&
  BigInt(v.replace('.',''))<=0x7fffffffffffffffn;
const stroops=v=>BigInt(v.replace('.',''));
const uint32=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
const codes={credit_alphanum4:/^[A-Za-z0-9]{1,4}$/,credit_alphanum12:/^[A-Za-z0-9]{5,12}$/};
const issuerFlags=['auth_required','auth_revocable','auth_immutable','auth_clawback_enabled'];
function balance(b){
  if(!amount(b?.balance)) throw Error('Invalid balance.');
  if(b.asset_type==='native')
    return {kind:'native',code:'XLM',issuer:null,pool:null,balance:b.balance,limit:null,
      authorized:true,maintain:true,clawback:false,sponsor:null};
  const credit=Object.hasOwn(codes,b.asset_type),pool=b.asset_type==='liquidity_pool_shares';
  if(!(credit?codes[b.asset_type].test(b.asset_code)&&publicAddress(b.asset_issuer):
    pool&&typeof b.liquidity_pool_id==='string'&&/^[0-9a-f]{64}$/.test(b.liquidity_pool_id))||
     !amount(b.limit)||stroops(b.balance)>stroops(b.limit)||
     ['is_authorized','is_authorized_to_maintain_liabilities','is_clawback_enabled'].some(f=>typeof b[f]!=='boolean')||
     (b.sponsor!==undefined&&!publicAddress(b.sponsor)))
    throw Error('Invalid trustline.');
  return {kind:credit?'credit':'pool',code:credit?b.asset_code:null,issuer:credit?b.asset_issuer:null,
    pool:pool?b.liquidity_pool_id:null,balance:b.balance,limit:b.limit,authorized:b.is_authorized,
    maintain:b.is_authorized_to_maintain_liabilities,clawback:b.is_clawback_enabled,sponsor:b.sponsor??null};
}
/** Asset, issuer-flag, sponsorship and special-signer detail from the same account record. */
export function holdings(a){
  if(!Array.isArray(a?.balances)||!a.balances.length||a.balances.length>1001) throw Error('Invalid balance list.');
  const balances=a.balances.map(balance);
  const ids=new Set(balances.map(b=>b.pool??b.code+':'+b.issuer));
  if(ids.size!==balances.length||balances.filter(b=>b.kind==='native').length!==1)
    throw Error('Duplicate or missing balance.');
  if(!issuerFlags.every(f=>typeof a.flags?.[f]==='boolean')||!uint32(a.num_sponsoring)||!uint32(a.num_sponsored))
    throw Error('Invalid account flags.');
  const domain=a.home_domain??'';
  // Core rejects control characters in the 32-byte home domain.
  if(typeof domain!=='string'||new TextEncoder().encode(domain).length>32||/[\x00-\x1f\x7f]/.test(domain))
    throw Error('Invalid home domain.');
  return {balances,flags:Object.fromEntries(issuerFlags.map(f=>[f,a.flags[f]])),
    sponsoring:a.num_sponsoring,sponsored:a.num_sponsored,homeDomain:domain||null,special:signers(a).other};
}
export async function inspect(address,network,signal){
  if(network!=='public'&&network!=='test') throw Error('Choose a Stellar network.');
  if(!publicAddress(address)) throw Error('Enter a valid public G address.');
  const base=network==='public'?'https://horizon.stellar.org':test;
  const data=await json(base+'/accounts/'+address,signal?{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])}:{});
  if(data.account_id!==address||!Number.isSafeInteger(data.last_modified_ledger)||data.last_modified_ledger<=0)
    throw Error('Account response mismatch.');
  return {...review(data),holdings:holdings(data),network,ledger:data.last_modified_ledger,observed:new Date().toISOString()};
}
export async function corroborate(report){
  if(report?.network!==testnetPassphrase||!Array.isArray(report.transactions))
    throw Error('Expected a Stellar testnet report.');
  const confirmed=report.transactions.filter(t=>t?.result==='success');
  if(!confirmed.length) throw Error('No confirmed transactions to check.');
  // Validate the entire batch before contacting Horizon.
  const seen=new Set();
  for(const t of confirmed){
    if(!validHash(t.hash)||seen.has(t.hash)||!validLedger(t.ledger)) throw Error('Invalid receipt.');
    seen.add(t.hash);
  }
  for(const t of confirmed){
    const data=await json(test+'/transactions/'+t.hash);
    if(data.hash!==t.hash||data.ledger!==t.ledger||data.successful!==true) throw Error('Receipt mismatch.');
  }
  return confirmed.length;
}
const testnetPassphrase='Test SDF Network ; September 2015';
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validLedger=value=>Number.isInteger(value)&&value>0&&value<=0xffffffff;

// A completed submission can be visible before its account changes are indexed.
// Retry reads only on an indexing delay. Never repeat a funding request or POST.
async function indexedAccount(address,minLedger){
  for(let attempt=0;attempt<8;attempt++){
    if(attempt) await wait(1200);
    let a;
    try{a=await json(test+'/accounts/'+address,{cache:'no-store'});}
    catch(error){if(error.status===404) continue; throw error;}
    if(a?.account_id!==address||!validLedger(a.last_modified_ledger)||
       typeof a.sequence!=='string'||!/^\d{1,19}$/.test(a.sequence))
      throw Error('Unexpected account response.');
    if(a.last_modified_ledger>=minLedger) return a;
  }
  throw Error('Testnet account changes not indexed. Try a fresh drill later.');
}

function validateOwner(a,issuer,preAuth,frozen){
  if(!Array.isArray(a.balances)||!Array.isArray(a.signers))throw Error('Incomplete account state.');
  const lines=a.balances.filter(b=>b.asset_code==='LFUND'&&b.asset_issuer===issuer);
  const line=lines[0];
  if(lines.length!==1||line.is_authorized!==true||!['1000.0000000','0.0000000'].includes(line.balance))
    throw Error('Unexpected trustline or balance.');
  // All signers are known in this disposable exercise, including the master
  // entry that Horizon keeps with weight zero after the freeze.
  const master=a.signers.find(s=>s.key===a.account_id);
  if(a.signers.length!==(preAuth?2:1)||
     master?.type!=='ed25519_public_key'||master.weight!==(frozen?0:1)||
     (preAuth&&!a.signers.some(s=>s.type==='preauth_tx'&&s.key===preAuth&&s.weight===1)))
    throw Error('Unexpected account signing authority.');
  return {address:a.account_id,LFUND:line.balance,authorized:true,active:a.signers.filter(s=>s.weight>0).length};
}

export async function drill(update){
  const {Keypair,Networks,TransactionBuilder,Operation:op,Account,Asset,StrKey}=globalThis.StellarSdk;
  if(Networks.TESTNET!==testnetPassphrase)throw Error('Testnet unavailable.');
  const [payer,issuer,ordinary,protectedKey,early,trigger,backup,gate]=Array.from({length:8},()=>Keypair.random());
  const id=k=>k.publicKey();
  const owners=[ordinary,protectedKey,early];
  if(new Set([payer,issuer,...owners,trigger,backup,gate].map(id)).size!==8)
    throw Error('Expected fresh disposable accounts.');
  const asset=new Asset('LFUND',id(issuer));
  const report={run:crypto.randomUUID(),started:new Date().toISOString(),network:Networks.TESTNET,
    issuer:id(issuer),status:'running',transactions:[],mode:'browser'};
  function record(step,outcome){
    report.transactions.push({step,...outcome});
    update(report);
  }
  let lastLedger=0;
  async function build(k,ops,minLedger,extra=false){
    const a=await indexedAccount(id(k),minLedger);
    const tx=new TransactionBuilder(new Account(id(k),a.sequence),{networkPassphrase:Networks.TESTNET,fee:'1000'});
    for(const operation of ops) tx.addOperation(operation);
    if(extra) tx.setExtraSigners([id(gate)]);
    return tx.setTimeout(180).build();
  }
  function oldSignerRefused(result,envelope){
    const details=result.extras;
    if(result.status!==400||'ledger' in result||'successful' in result||'hash' in result||
       details?.result_codes?.transaction!=='tx_bad_auth'||details.result_codes.operations||
       details.envelope_xdr!==envelope||typeof details.result_xdr!=='string'||details.result_xdr.length>256)return false;
    try{
      const body=globalThis.StellarSdk.xdr.TransactionResult.fromXDR(details.result_xdr,'base64');
      return body.result.type==='txBadAuth';
    }catch{return false;}
  }
  async function submit(step,tx,reject=false){
    const hash=hex(tx.hash());
    if(!validHash(hash)||report.transactions.some(t=>t.hash===hash))throw Error('Invalid transaction hash.');
    const envelope=tx.toXDR();
    const result=await json(test+'/transactions',{method:'POST',body:new URLSearchParams({tx:envelope})});
    if(reject&&oldSignerRefused(result,envelope)){
      record(step,{result:'rejected at submission',attemptedHash:hash,code:'tx_bad_auth'});
      return;
    }
    if(reject||result.successful!==true||hash!==result.hash||!validLedger(result.ledger)||result.ledger<lastLedger)
      throw Error(step+' did not produce the expected ledger result.');
    lastLedger=result.ledger;
    record(step,{result:'success',hash,ledger:result.ledger});
    return result.ledger;
  }
  async function pay(step,operations,signers=[]){
    const tx=await build(payer,operations,lastLedger);
    tx.sign(payer,...signers);
    return submit(step,tx);
  }
  const transfer=k=>op.payment({source:id(k),asset,destination:id(issuer),amount:'1000'});
  const snapshots=(ledgers,preAuth=[])=>Promise.all(owners.map(async (k,i)=>{
    const a=await indexedAccount(id(k),ledgers[i]);
    return validateOwner(a,id(issuer),preAuth[i],k===protectedKey&&!preAuth[i]);
  }));
  try{
    update(report);
    const funding=await json('https://friendbot.stellar.org/?addr='+id(payer),{cache:'no-store'});
    if(!validHash(funding?.hash)||('successful' in funding&&funding.successful!==true)||funding.status===400)
      throw Error('Friendbot did not confirm test funding.');
    const created=await pay('Create disposable accounts',[issuer,...owners,trigger,backup].map(k=>
      op.createAccount({destination:id(k),startingBalance:'20'})));
    const ops=[op.setOptions({source:id(issuer),setFlags:3})];
    for(const k of owners)ops.push(op.changeTrust({source:id(k),asset}),
      op.setTrustLineFlags({source:id(issuer),trustor:id(k),asset,flags:{authorized:true}}),
      op.payment({source:id(issuer),destination:id(k),asset,amount:'1000'}));
    await pay('Authorize trustlines and issue LFUND',ops,[issuer,...owners]);
    async function arm(k,t){
      const tx=await build(t,[op.setOptions({source:id(k),masterWeight:0})],created,true);
      const signer={preAuthTx:tx.hash(),weight:1};
      return {tx,ops:[op.setOptions({source:id(t),signer,masterWeight:0,lowThreshold:1,medThreshold:1,highThreshold:1}),
        op.setOptions({source:id(k),signer})]};
    }
    const first=await arm(protectedKey,trigger),second=await arm(early,backup);
    const armed=await pay('Install gated freezes',[...first.ops,...second.ops],[protectedKey,trigger,early,backup]);
    // Credit payments can update a trustline without touching the ordinary account entry.
    report.before=await snapshots([created,armed,armed],
      [null,StrKey.encodePreAuthTx(first.tx.hash()),StrKey.encodePreAuthTx(second.tx.hash())]);
    if(!report.before.every(a=>a.LFUND==='1000.0000000'))throw Error('Opening balances differ.');
    const compromised=await pay('Simulated compromise and signer removal',[transfer(ordinary),
      op.setOptions({source:id(early),signer:{preAuthTx:second.tx.hash(),weight:0}}),transfer(early)],[ordinary,early]);
    first.tx.sign(gate);
    const frozen=await submit('Freeze protected account',first.tx);
    const old=await build(protectedKey,[transfer(protectedKey)],frozen);
    old.sign(protectedKey);
    await submit('Old key attempts payment',old,true);
    report.after=await snapshots([created,frozen,compromised]);
    if(report.after.some((a,i)=>a.LFUND!==(i===1?'1000.0000000':'0.0000000')))
      throw Error('Final state did not match the drill.');
    report.status='freeze confirmed';
    return report;
  }catch(error){
    report.status='interrupted';
    throw error;
  }finally{update(report);}
}
