import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {holdings,inspect,review} from '../web/network.mjs';
import {assurance} from '../web/assurance.mjs';
import {assess} from '../web/scenarios.mjs';

const key=n=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,n));
const issuer=key(9),sponsor=key(8),pool='ab'.repeat(32);
const payload=(n,size=4)=>{
  const length=Buffer.alloc(4);
  length.writeUInt32BE(size);
  return StrKey.encodeSignedPayload(Buffer.concat([Buffer.alloc(32,n),length,Buffer.alloc(Math.ceil(size/4)*4,n)]));
};
const line=(code,extra={})=>({asset_type:code.length>4?'credit_alphanum12':'credit_alphanum4',asset_code:code,
  asset_issuer:issuer,balance:'25.5000000',limit:'922337203685.4775807',buying_liabilities:'0.0000000',
  selling_liabilities:'0.0000000',last_modified_ledger:90,is_authorized:true,
  is_authorized_to_maintain_liabilities:true,is_clawback_enabled:false,...extra});
const horizon=()=>({
  account_id:key(0),last_modified_ledger:8192,
  thresholds:{low_threshold:1,med_threshold:2,high_threshold:3},
  flags:{auth_required:false,auth_revocable:false,auth_immutable:false,auth_clawback_enabled:false},
  num_sponsoring:0,num_sponsored:0,home_domain:'example.com',
  signers:[{key:key(1),weight:1,type:'ed25519_public_key'},
    {key:StrKey.encodeSha256Hash(Buffer.alloc(32,2)),weight:2,type:'sha256_hash'},
    {key:StrKey.encodePreAuthTx(Buffer.alloc(32,3)),weight:5,type:'preauth_tx'},
    {key:payload(4),weight:1,type:'ed25519_signed_payload'},
    {key:key(0),weight:3,type:'ed25519_public_key'}],
  balances:[line('USDC',{is_clawback_enabled:true,sponsor}),
    {asset_type:'liquidity_pool_shares',liquidity_pool_id:pool,balance:'1.0000000',limit:'10.0000000',
      last_modified_ledger:91,is_authorized:true,is_authorized_to_maintain_liabilities:true,is_clawback_enabled:false},
    line('LONGASSET',{balance:'0.0000000',is_authorized:false}),
    {asset_type:'native',balance:'100.0000000',buying_liabilities:'0.0000000',selling_liabilities:'0.0000000'}],
});
const info=(a=horizon())=>({...review(a),holdings:holdings(a),network:'public',ledger:8192,observed:'2026-12-19T00:00:00.000Z'});
const ids=result=>result.risks.map(r=>r.id);

test('one account read yields validated balances, issuer flags, sponsorship, home domain and special signers',()=>{
  const h=holdings(horizon());
  assert.deepEqual(h.balances.map(b=>[b.kind,b.code,b.issuer,b.pool,b.balance,b.limit]),[
    ['credit','USDC',issuer,null,'25.5000000','922337203685.4775807'],
    ['pool',null,null,pool,'1.0000000','10.0000000'],
    ['credit','LONGASSET',issuer,null,'0.0000000','922337203685.4775807'],
    ['native','XLM',null,null,'100.0000000',null]]);
  assert.deepEqual(h.balances[0],{kind:'credit',code:'USDC',issuer,pool:null,balance:'25.5000000',
    limit:'922337203685.4775807',authorized:true,maintain:true,clawback:true,sponsor});
  assert.deepEqual(h.flags,horizon().flags);
  assert.equal(h.sponsoring,0);
  assert.equal(h.homeDomain,'example.com');
  assert.deepEqual(h.special.map(s=>[s.type,s.weight]),[['sha256_hash',2],['preauth_tx',5],['ed25519_signed_payload',1]]);
  assert.ok(!('buying_liabilities' in h.balances[0])&&!('last_modified_ledger' in h.balances[1]));
  const bare=horizon();
  delete bare.home_domain;
  assert.equal(holdings(bare).homeDomain,null);
});

test('inspect returns holdings from the same single request',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'https://horizon-testnet.stellar.org/accounts/'+key(0));
    return Response.json(horizon());
  });
  const data=await inspect(key(0),'test');
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(data.other,3);
  assert.equal(data.holdings.balances.length,4);
  assert.deepEqual(assurance(data).exposure.map(e=>e.units),['XLM','LONGASSET','USDC','pool shares']);
});

const broken={
  'fractional stroop':a=>{a.balances[3].balance='1.00000001';},
  'missing decimals':a=>{a.balances[3].balance='100';},
  'leading zero':a=>{a.balances[3].balance='0100.0000000';},
  'int64 overflow':a=>{a.balances[0].limit='922337203685.4775808';},
  'negative balance':a=>{a.balances[3].balance='-1.0000000';},
  'numeric balance':a=>{a.balances[3].balance=100;},
  'balance above limit':a=>{a.balances[1].balance='11.0000000';},
  'bad issuer checksum':a=>{a.balances[0].asset_issuer=issuer.slice(0,-1)+(issuer.at(-1)==='A'?'B':'A');},
  'code too long for type':a=>{a.balances[0].asset_code='USDCX';},
  'code with symbol':a=>{a.balances[0].asset_code='US$';},
  'unknown asset type':a=>{a.balances[0].asset_type='credit_alphanum16';},
  'duplicate trustline':a=>{a.balances.push(line('USDC'));},
  'duplicate pool':a=>{a.balances.push({...a.balances[1]});},
  'second native':a=>{a.balances.push({asset_type:'native',balance:'1.0000000'});},
  'no native':a=>{a.balances.pop();},
  'no balances':a=>{a.balances=[];},
  'balances not a list':a=>{a.balances={};},
  'missing authorization flag':a=>{delete a.balances[0].is_authorized;},
  'missing clawback flag':a=>{delete a.balances[0].is_clawback_enabled;},
  'string flag':a=>{a.balances[1].is_authorized_to_maintain_liabilities='true';},
  'bad pool id':a=>{a.balances[1].liquidity_pool_id='AB'.repeat(32);},
  'bad sponsor':a=>{a.balances[0].sponsor='G'+'A'.repeat(55);},
  'missing issuer flag':a=>{delete a.flags.auth_immutable;},
  'numeric issuer flag':a=>{a.flags.auth_revocable=1;},
  'missing flags':a=>{delete a.flags;},
  'negative sponsoring':a=>{a.num_sponsoring=-1;},
  'fractional sponsored':a=>{a.num_sponsored=1.5;},
  'missing sponsored':a=>{delete a.num_sponsored;},
  'long home domain':a=>{a.home_domain='a'.repeat(30)+'.com';},
  'control character in domain':a=>{a.home_domain='exa\nmple.com';},
  'numeric domain':a=>{a.home_domain=7;},
  'hash signer checksum':a=>{const k=a.signers[1].key;a.signers[1].key=k.slice(0,20)+(k[20]==='A'?'B':'A')+k.slice(21);},
  'signer type and prefix disagree':a=>{a.signers[2].type='sha256_hash';},
  'signed payload too long':a=>{a.signers[3].key=payload(4,68);},
  'signed payload length mismatch':a=>{
    const raw=Buffer.from(StrKey.decodeSignedPayload(payload(4,8)));
    raw.writeUInt32BE(4,32);
    a.signers[3].key=StrKey.encodeSignedPayload(raw);
  },
  'zero-weight special signer':a=>{a.signers[1].weight=0;},
};
for(const [name,breakIt] of Object.entries(broken))test('holdings refuse '+name,()=>{
  const a=horizon();
  breakIt(a);
  assert.throws(()=>{review(a);holdings(a);});
});

test('every SDK-encoded special signer passes and any single changed character fails',()=>{
  let seed=7;
  const random=()=>Buffer.from(Array.from({length:32},()=>(seed=(seed*1103515245+12345)%2147483648)&255));
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  for(let i=0;i<40;i++){
    const keys=[['sha256_hash',StrKey.encodeSha256Hash(random())],['preauth_tx',StrKey.encodePreAuthTx(random())],
      ['ed25519_signed_payload',payload(i%250,1+i%64)]];
    for(const [type,k] of keys){
      const a=horizon();
      a.signers[1]={key:k,weight:2,type};
      assert.equal(holdings(a).special[0].key,k);
      const at=1+i%(k.length-4),swap=alphabet[(alphabet.indexOf(k[at])+1+i%31)%32];
      a.signers[1].key=k.slice(0,at)+swap+k.slice(at+1);
      assert.throws(()=>holdings(a),k);
    }
  }
});

test('a valid checksum cannot hide a wrong version byte or non-canonical padding',()=>{
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const encode=bytes=>{
    let crc=0;
    for(const b of bytes){crc^=b<<8;for(let i=0;i<8;i++)crc=(crc<<1^(crc&0x8000?0x1021:0))&0xffff;}
    let bits=0,buffer=0,text='';
    for(const b of [...bytes,crc&255,crc>>8]){
      buffer=buffer<<8|b;bits+=8;
      while(bits>=5){bits-=5;text+=alphabet[buffer>>>bits&31];}
    }
    return bits?text+alphabet[buffer<<5-bits&31]:text;
  };
  const hashKey=StrKey.encodeSha256Hash(Buffer.alloc(32,6));
  assert.equal(encode([184,...Buffer.alloc(32,6)]),hashKey);
  const p=payload(5),a=horizon();
  for(const [type,k] of [['sha256_hash',encode([185,...Buffer.alloc(32,6)])],
    ['ed25519_signed_payload',p+'A'],['ed25519_signed_payload',p.slice(0,-1)+alphabet[alphabet.indexOf(p.at(-1))|1]]]){
    assert.match(k,type==='sha256_hash'?/^X/:/^P/);
    a.signers[1]={key:k,weight:2,type};
    assert.throws(()=>holdings(a),k);
  }
});

test('exposure stays per asset in its own units with exact amounts and no prices',()=>{
  const result=assurance(info());
  assert.deepEqual(result.exposure,[
    {units:'XLM',kind:'native',issuer:null,pool:null,amount:'100.0000000',limit:null,held:true,authorized:true,maintain:true,clawback:false,sponsor:null},
    {units:'LONGASSET',kind:'credit',issuer,pool:null,amount:'0.0000000',limit:'922337203685.4775807',held:false,authorized:false,maintain:true,clawback:false,sponsor:null},
    {units:'USDC',kind:'credit',issuer,pool:null,amount:'25.5000000',limit:'922337203685.4775807',held:true,authorized:true,maintain:true,clawback:true,sponsor},
    {units:'pool shares',kind:'pool',issuer:null,pool,amount:'1.0000000',limit:'10.0000000',held:true,authorized:true,maintain:true,clawback:false,sponsor:null}]);
  assert.doesNotMatch(JSON.stringify(result),/price|usd\b|\$|value/i);
});

test('risks name unmodelled signers, issuer authority, sponsorship and master key status',()=>{
  const a=horizon();
  Object.assign(a.flags,{auth_required:true,auth_revocable:true,auth_immutable:true,auth_clawback_enabled:true});
  Object.assign(a,{num_sponsoring:2,num_sponsored:1});
  const result=assurance(info(a));
  assert.deepEqual(ids(result),['special:sha256_hash','special:preauth_tx','special:ed25519_signed_payload',
    'limited:LONGASSET:'+issuer,'clawback:USDC:'+issuer,'issuer-revocable','issuer-clawback','master-alone',
    'held-issuers','issuer-required','issuer-immutable','sponsored','sponsoring']);
  assert.ok(result.risks.every((r,i,all)=>['warn','note'].includes(r.level)&&(i===0||all[i-1].level==='warn'||r.level==='note')));
  assert.match(result.risks[1].text,/weight 5/);
  assert.match(result.risks.find(r=>r.id==='sponsored').text,/1 entry/);
  assert.match(result.risks.find(r=>r.id==='sponsoring').text,/2 entries/);
  for(const r of result.risks)assert.doesNotMatch(r.text,/\bsafe\b|secure/i);
  assert.deepEqual(result.special.map(s=>s.label),['hash','pre-authorized transaction','signed payload']);
  assert.deepEqual(result.home,{domain:'example.com',link:'https://example.com/.well-known/stellar.toml'});
});

test('frozen lines, disabled masters and plain accounts read correctly',()=>{
  const a=horizon();
  a.balances[2].is_authorized_to_maintain_liabilities=false;
  a.signers=[{key:key(1),weight:3,type:'ed25519_public_key'},{key:key(0),weight:0,type:'ed25519_public_key'}];
  a.balances=a.balances.slice(2);
  a.home_domain='not a host';
  const result=assurance(info(a));
  assert.deepEqual(ids(result),['frozen:LONGASSET:'+issuer,'held-issuers','master-disabled']);
  assert.deepEqual(result.home,{domain:'not a host',link:null});
  const plain=horizon();
  plain.signers=[{key:key(0),weight:1,type:'ed25519_public_key'}];
  plain.balances=[plain.balances[3]];
  plain.thresholds={low_threshold:0,med_threshold:2,high_threshold:2};
  delete plain.home_domain;
  const quiet=assurance(info(plain));
  assert.deepEqual(ids(quiet),['master-limited']);
  assert.equal(quiet.home,null);
});

test('master key risk always restates the engine result',()=>{
  let seed=11;
  const next=n=>(seed=(seed*48271)%2147483647)%n;
  for(let i=0;i<300;i++){
    const a=horizon();
    a.signers=[0,1,2].slice(0,1+next(3)).map(n=>({key:key(n),weight:next(4),type:'ed25519_public_key'}));
    a.thresholds={low_threshold:next(4),med_threshold:next(6),high_threshold:next(8)};
    const data=info(a),master=assess(data).signers.find(s=>s.master);
    const id=ids(assurance(data)).find(r=>r.startsWith('master'));
    assert.equal(id,!master?'master-disabled':master.alone.changes?'master-alone':master.alone.payments?'master-pays':'master-limited');
  }
});

test('assurance refuses details that do not match the signer review',()=>{
  const data=info();
  assert.throws(()=>assurance({...data,holdings:{...data.holdings,special:data.holdings.special.slice(1)}}),/match/);
  assert.throws(()=>assurance({...data,holdings:undefined}),/match/);
  assert.throws(()=>assurance({...data,holdings:{...data.holdings,special:[{...data.holdings.special[0],type:'other'}]}}),/match/);
  assert.throws(()=>assurance({...data,limits:{}}));
});
