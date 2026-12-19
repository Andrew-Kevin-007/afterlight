import {assess} from './scenarios.mjs';
// Reads an inspected account beside the signer verdicts. Amounts stay in each
// asset's own units: no price feed, no totals, no claim that an account is safe.
// Every threshold judgement comes from assess(); this module only words it.
const labels={sha256_hash:'hash',preauth_tx:'pre-authorized transaction',ed25519_signed_payload:'signed payload'};
const reach={sha256_hash:'anyone who learns the hash preimage signs with',
  preauth_tx:'one specific transaction can run without any key at',
  ed25519_signed_payload:'a signature over its set payload counts as'};
const rank={native:0,credit:1,pool:2};
const hostname=/^(?=.{4,32}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
const plural=(n,word)=>n+' '+word+(n===1?'y':'ies');
const by=(a,b)=>rank[a.kind]-rank[b.kind]||(a.units<b.units?-1:a.units>b.units?1:0)||
  ((a.issuer??a.pool)<(b.issuer??b.pool)?-1:1);

export function assurance(info){
  const verdict=assess(info),h=info.holdings;
  if(!Array.isArray(h?.balances)||!Array.isArray(h.special)||h.special.length!==info.other||
     !h.special.every(s=>Object.hasOwn(labels,s?.type)))
    throw Error('Account details do not match the signer review.');
  const exposure=h.balances.map(({kind,code,issuer,pool,balance,limit,authorized,maintain,clawback,sponsor})=>({
    units:kind==='pool'?'pool shares':code,kind,issuer,pool,amount:balance,limit,
    held:balance!=='0.0000000',authorized,maintain,clawback,sponsor})).sort(by);
  const risks=[];
  const add=(id,level,text)=>risks.push({id,level,text});
  for(const type of Object.keys(labels)){
    const weights=h.special.filter(s=>s.type===type).map(s=>s.weight);
    if(weights.length)add('special:'+type,'warn',weights.length+' '+labels[type]+' signer'+(weights.length>1?'s':'')+
      ' (weight '+weights.join(', ')+'): '+reach[type]+' that weight. Not modelled, so attack and lockout results leave '+
      (weights.length>1?'them':'it')+' out.');
  }
  for(const e of exposure.filter(e=>e.kind!=='native')){
    const id=e.pool??e.units+':'+e.issuer,name=e.kind==='pool'?'These pool shares':e.units;
    if(!e.authorized)add((e.maintain?'limited:':'frozen:')+id,'warn',e.maintain?
      'The issuer limits '+name+': existing offers stay, new payments are refused.':
      'The issuer has frozen '+name+': this balance cannot move.');
    if(e.clawback)add('clawback:'+id,'warn','The issuer can claw back '+name+' from this account.');
  }
  const f=h.flags;
  if(f.auth_revocable)add('issuer-revocable','warn',
    'This account can freeze holders of the assets it issues. Whoever controls its keys holds that power.');
  if(f.auth_clawback_enabled)add('issuer-clawback','warn',
    'New trustlines to this account\'s assets allow clawback. Whoever controls its keys can take back holders\' balances.');
  if(exposure.some(e=>e.kind==='credit'))add('held-issuers','note',
    'Each issuer\'s own flags decide whether it can freeze or claw back what this account holds. Those issuer accounts are not read.');
  if(f.auth_required)add('issuer-required','note','Holders need this account\'s approval before they can hold its assets.');
  if(f.auth_immutable)add('issuer-immutable','note','Issuer flags are locked and can never change.');
  if(h.sponsored)add('sponsored','note','Another account pays the reserve for '+plural(h.sponsored,'entr')+
    ' here. If it revokes, this account must cover those reserves itself.');
  if(h.sponsoring)add('sponsoring','note','This account pays the reserve for '+plural(h.sponsoring,'entr')+
    ' on other accounts. That XLM stays locked until those sponsorships end.');
  const master=verdict.signers.find(s=>s.master);
  if(!master)add('master-disabled','note','The master key is disabled (weight 0) and cannot sign.');
  else if(master.alone.changes)add('master-alone','warn','The master key alone can replace every signer.');
  else if(master.alone.payments)add('master-pays','warn','The master key alone can make payments.');
  else add('master-limited','note','The master key needs other signers for payments and key changes.');
  risks.sort((a,b)=>(a.level==='note')-(b.level==='note'));
  const domain=h.homeDomain;
  return {address:info.address,network:info.network,ledger:info.ledger,exposure,
    special:h.special.map(s=>({...s,label:labels[s.type]})),flags:{...f},sponsoring:h.sponsoring,sponsored:h.sponsored,
    // SEP-1 is linked, never fetched: no third-party request from the page.
    home:domain?{domain,link:hostname.test(domain)?'https://'+domain+'/.well-known/stellar.toml':null}:null,risks};
}
