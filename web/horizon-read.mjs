import {assess,publicAddress} from './scenarios.mjs';
// Pure reads of a Horizon account record: no fetch, no signing. web/network.mjs re-exports review and holdings;
// the SDK imports this module only, so its "never fetches, never signs" claim holds for every file it loads.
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
