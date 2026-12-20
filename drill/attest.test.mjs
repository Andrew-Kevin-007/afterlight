import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {accept,begin,challenge,check,empty,exportRecords,freshness,importRecords,load,message,parse,passphrases,save,storageKey,verify}
  from '../web/attest.mjs';
import {attestWallet,passphrases as walletPassphrases,walletError} from '../web/wallet.mjs';

const day=86400000,minute=60000,T=Date.UTC(2026,11,20,12);
const pairs=Array.from({length:6},(_,i)=>Keypair.fromRawEd25519Seed(Buffer.alloc(32,i+1)));
const keys=pairs.map(p=>p.publicKey());
const snap=(weights=[2,1,1],network='test')=>({address:keys[0],network,other:0,limits:{low_threshold:1,med_threshold:2,high_threshold:3},
  keys:weights.map((weight,i)=>({key:keys[i],type:'ed25519_public_key',weight}))});
let counter=0;
const random=()=>{counter+=1;return n=>Uint8Array.from({length:n},(_,i)=>(counter*31+i*37+11)&255);};
const fresh=(s,i,now=T)=>challenge(s,keys[i],s.network,now,random());
const sign=(c,i=keys.indexOf(c.signer))=>Buffer.from(pairs[i].signMessage(message(c))).toString('base64');
const answer=(c,i)=>({...c,signature:sign(c,i)});
const wire=(c,i,kp)=>({format:'afterlight-attestation',version:1,...c,signature:Buffer.from((kp??pairs[i]).signMessage(message(c))).toString('base64')});
const storage=()=>({data:new Map(),getItem(k){return this.data.get(k)??null;},setItem(k,v){this.data.set(k,v);}});
function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
// A state holding one local attestation per listed signer, each issued at `at` and received at `now`.
function attested(indices,at=T,now=at,net=snap()){
  let s=empty();
  for(const i of indices){
    const c=fresh(net,i,at);
    s=accept(begin(s,c,at),answer(c,i),now,Keypair);
  }
  return s;
}
// Keyed by signer index: freshness() orders equal weights by address.
const status=(s,now,net=snap())=>Object.fromEntries(freshness(s,net,now).map(f=>[keys.indexOf(f.signer),f.status]));

test('the signed message is exact: seven ASCII lines joined by LF',()=>{
  const c={account:keys[0],signer:keys[1],network:'test',issued:'2026-12-20T12:00:00.000Z',nonce:'ab'.repeat(32)};
  assert.equal(message(c),[
    'Afterlight signer attestation v1','Account '+keys[0],'Signer '+keys[1],'Network Test SDF Network ; September 2015',
    'Issued 2026-12-20T12:00:00.000Z','Nonce '+'ab'.repeat(32),
    'This message proves control of the signer key only. It cannot authorize a payment or change account settings.',
  ].join('\n'));
  assert.match(message(c),/^[\x20-\x7e\n]+$/);
  assert.equal(message({...c,network:'public'}).split('\n')[3],'Network Public Global Stellar Network ; September 2015');
  assert.equal(walletPassphrases,passphrases);
});

test('message refuses any field that could add a line or change the shape',()=>{
  const c=fresh(snap(),0);
  for(const bad of [
    {nonce:c.nonce.toUpperCase()},{nonce:c.nonce+'\n'},{nonce:c.nonce.slice(1)},{issued:'2026-12-20T12:00:00Z'},
    {issued:'2026-12-20T12:00:00.000Z\nSigner '+keys[2]},{account:keys[0]+'\n'},{signer:'G'+keys[1].slice(1,-1)+'A'},
    {network:'sample'},{network:['public']},{network:'toString'},{account:undefined},{extra:1},{nonce:[c.nonce]},
  ])assert.throws(()=>message({...c,...bad}),/Invalid attestation challenge/);
  assert.throws(()=>message(null),/Invalid/);
  assert.throws(()=>message('text'),/Invalid/);
});

test('rendering then parsing is the identity; parse refuses every other spelling',()=>{
  const rand=rng(7);
  const bytes=()=>Uint8Array.from({length:32},()=>Math.floor(rand()*256));
  for(let i=0;i<200;i++){
    const network=rand()<.5?'test':'public',net=snap([2,1,1],network);
    const c=challenge(net,net.keys[Math.floor(rand()*net.keys.length)].key,network,Math.floor(rand()*4e12),bytes);
    assert.deepEqual(parse(message(c)),c);
  }
  const text=message(fresh(snap(),1)),lines=text.split('\n');
  for(const bad of [text+'\n','\n'+text,text.replaceAll('\n','\r\n'),lines.slice(0,6).join('\n'),[...lines,'extra'].join('\n'),
    ' '+text,text.replace(/Nonce [0-9a-f]+/,m=>m.toUpperCase()),text.replace('Account','account'),
    text.replace('Test SDF','Test SDG'),text.replace('v1','v2'),'',null,undefined,42])
    assert.throws(()=>parse(bad),/Not an Afterlight attestation message/);
  // Any single-character edit either fails or yields a message that renders back to itself.
  for(let i=0;i<300;i++){
    const at=Math.floor(rand()*text.length),edit=text.slice(0,at)+String.fromCharCode(32+Math.floor(rand()*95))+text.slice(at+1);
    try{assert.equal(message(parse(edit)),edit);}catch(e){assert.match(e.message,/Not an Afterlight|Invalid attestation/);}
  }
});

test('a challenge is only made for an active Ed25519 signer on the loaded network',()=>{
  const net=snap();
  const c=fresh(net,0);
  assert.deepEqual(Object.keys(c).sort(),['account','issued','network','nonce','signer']);
  assert.equal(c.account,keys[0]);
  assert.equal(c.issued,'2026-12-20T12:00:00.000Z');
  assert.match(c.nonce,/^[0-9a-f]{64}$/);
  assert.equal(fresh(net,2).signer,keys[2]);
  const preauth='T'+keys[1].slice(1);
  const cases=[
    [keys[3],'not in the account'],[preauth,'pre-authorized signer'],['',''],[undefined,''],
    [keys[1],'zero weight',{...net,keys:net.keys.map(k=>k.key===keys[1]?{...k,weight:0}:k)}],
    [keys[1],'other network',{...net,network:'public'},'test'],
    [keys[1],'sample network',{...net,network:'sample'},'sample'],
    [keys[1],'unknown network',net,'mainnet'],
  ];
  for(const [signer,why,snapshot=net,network=snapshot.network] of cases)
    assert.throws(()=>challenge(snapshot,signer,network,T,random()),/Only an active|Attest on the public|Invalid account/,why);
  for(const now of [NaN,Infinity,'x',undefined,9e15])assert.throws(()=>challenge(net,keys[1],'test',now,random()),/Invalid time/);
  for(const bad of [()=>new Uint8Array(31),()=>new Uint8Array(33),()=>[1,2],()=>undefined])
    assert.throws(()=>challenge(net,keys[1],'test',T,bad),/Invalid randomness/);
  assert.throws(()=>challenge({...net,limits:{}},keys[1],'test',T,random()),/Invalid account snapshot/);
  // A key that left the account is refused even though it once signed.
  assert.throws(()=>challenge(snap([2,1]),keys[2],'test',T,random()),/Only an active/);
});

test('real SEP-53 signatures verify, and any change to any field, key or signature fails',()=>{
  const c=fresh(snap(),1),record=wire(c,1);
  assert.equal(verify(record,Keypair),true);
  assert.equal(verify({...record,received:'2026-12-21T00:00:00.000Z',origin:'local'},Keypair),true);
  assert.equal(check(c,record.signature,Keypair),true);
  const other=fresh(snap(),0);
  const flip=s=>s.slice(0,10)+(s[10]==='A'?'B':'A')+s.slice(11);
  const rand=rng(3),hex='0123456789abcdef';
  const edits=[
    r=>({...r,account:keys[3]}),r=>({...r,signer:keys[2]}),r=>({...r,network:'public'}),
    r=>({...r,issued:new Date(Date.parse(r.issued)+1).toISOString()}),
    r=>({...r,nonce:r.nonce.slice(0,-1)+hex[(hex.indexOf(r.nonce.at(-1))+1)%16]}),
    r=>({...r,signature:flip(r.signature)}),r=>({...r,signature:wire(other,0).signature}),
    r=>({...r,signature:r.signature.slice(0,-2)}),r=>({...r,signature:''}),r=>({...r,signature:undefined}),
  ];
  for(let i=0;i<150;i++){
    const edit=edits[Math.floor(rand()*edits.length)];
    assert.equal(verify(edit(record),Keypair),false);
  }
  // The same signature never verifies for a different signer key.
  assert.equal(verify({...record,signer:keys[0]},Keypair),false);
  // Nor does a signature over a different header.
  const forged=Buffer.from(pairs[1].signMessage(message(c).replace('attestation v1','attestation v2'))).toString('base64');
  assert.equal(verify({...record,signature:forged},Keypair),false);
  // Transaction signatures and wallet-check signatures are different domains.
  const txLike=Buffer.from(pairs[1].sign(Buffer.alloc(32,9))).toString('base64');
  assert.equal(verify({...record,signature:txLike},Keypair),false);
});

test('verify fails closed on malformed records and a broken Keypair',()=>{
  const record=wire(fresh(snap(),1),1);
  for(const bad of [null,undefined,'x',42,[],{}])assert.equal(verify(bad,Keypair),false);
  assert.equal(verify(record,undefined),false);
  assert.equal(verify(record,{fromPublicKey(){throw Error('boom');}}),false);
  assert.equal(verify(record,{fromPublicKey:()=>({verifyMessage:()=>{throw Error('boom');}})}),false);
  assert.equal(verify(record,{fromPublicKey:()=>({verifyMessage:()=>true})}),true);
});

test('only the canonical base64 spelling of a signature is accepted',()=>{
  const record=wire(fresh(snap(),1),1);
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const last=record.signature.at(-3),twin=alphabet[alphabet.indexOf(last)^1];
  const loose=record.signature.slice(0,-3)+twin+'==';
  assert.deepEqual(Buffer.from(loose,'base64'),Buffer.from(record.signature,'base64'));
  assert.notEqual(loose,record.signature);
  assert.equal(verify({...record,signature:loose},Keypair),false);
  assert.equal(verify({...record,signature:record.signature.replaceAll('+','-')},Keypair),false);
  assert.throws(()=>importRecords(empty(),[{...record,signature:loose}],T,Keypair,snap()),/Attestation 1 is invalid/);
});

test('a local attestation consumes its challenge and is recorded with this device\'s receipt time',()=>{
  const c=fresh(snap(),1),s0=begin(empty(),c,T);
  const input=structuredClone(s0);
  const a=answer(c,1),s1=accept(s0,a,T+5*minute,Keypair);
  assert.deepEqual(s0,input);
  assert.equal(s1.pending.length,0);
  assert.deepEqual(s1.records,[{format:'afterlight-attestation',version:1,...a,received:new Date(T+5*minute).toISOString(),origin:'local'}]);
  assert.throws(()=>accept(s1,a,T+6*minute,Keypair),/does not answer a challenge/);
  assert.throws(()=>accept(s0,a,T+6*minute,{fromPublicKey:undefined}),/Invalid signature/);
});

test('accept refuses unknown, altered, extra-field, expired, future and badly signed answers',()=>{
  const net=snap(),c=fresh(net,1),s=begin(empty(),c,T),a=answer(c,1);
  assert.throws(()=>accept(empty(),a,T,Keypair),/does not answer a challenge/);
  for(const edit of [{signer:keys[2]},{account:keys[3]},{network:'public'},{issued:new Date(T-1).toISOString()},{nonce:'0'.repeat(64)}])
    assert.throws(()=>accept(s,{...a,...edit},T,Keypair),/does not answer a challenge|Invalid/);
  for(const bad of [{...a,origin:'local'},{...a,received:'x'},{...a,format:'afterlight-attestation'},null,'x',{...a,signature:undefined}])
    assert.throws(()=>accept(s,bad,T,Keypair),/Invalid (attestation|signature)/);
  // Wrong key, truncated, replayed from another challenge.
  assert.throws(()=>accept(s,{...a,signature:sign(c,2)},T,Keypair),/Invalid signature/);
  assert.throws(()=>accept(s,{...a,signature:a.signature.slice(0,-4)+'AAAA'},T,Keypair),/Invalid signature/);
  assert.throws(()=>accept(s,{...a,signature:sign(fresh(net,1,T+1),1)},T,Keypair),/Invalid signature/);
  assert.throws(()=>accept(s,a,NaN,Keypair),/Invalid time/);
  // A valid signature over different fields is still not an answer to this challenge.
  const key=index=>({...c,signer:keys[index]});
  for(const [other,i] of [[key(2),2],[{...c,account:keys[2]},1],[{...c,network:'public'},1],[{...c,issued:new Date(T+1).toISOString()},1]])
    assert.throws(()=>accept(s,answer(other,i),T+2,Keypair),/does not answer a challenge/);
  // A failed paste leaves the challenge pending so the signer can retry.
  assert.equal(accept(s,a,T,Keypair).records.length,1);
  // Answering one challenge leaves the others pending.
  const second=fresh(net,2),both=begin(s,second,T);
  assert.deepEqual(accept(both,a,T,Keypair).pending,[second]);
});

test('a challenge is good for exactly seven days and never before it was issued',()=>{
  const c=fresh(snap(),1),a=answer(c,1),s=begin(empty(),c,T);
  assert.equal(accept(s,a,T+7*day,Keypair).records.length,1);
  assert.throws(()=>accept(s,a,T+7*day+1,Keypair),/expired or is dated in the future/);
  assert.equal(accept(s,a,T,Keypair).records.length,1);
  assert.throws(()=>accept(s,a,T-1,Keypair),/expired or is dated in the future/);
  assert.throws(()=>begin(empty(),c,T-1),/Invalid attestation challenge/);
  assert.throws(()=>begin(empty(),c,T+7*day+1),/Invalid attestation challenge/);
});

test('beginning a challenge drops expired ones, refuses a reused nonce and keeps at most 64',()=>{
  const net=snap(),old=fresh(net,1,T);
  let s=begin(empty(),old,T);
  const later=fresh(net,2,T+8*day);
  s=begin(s,later,T+8*day);
  assert.deepEqual(s.pending,[later]);
  assert.throws(()=>begin(s,later,T+8*day),/store is invalid/);
  assert.throws(()=>begin(s,{...later,extra:1},T+8*day),/Invalid attestation challenge/);
  let many=empty();
  const made=[];
  for(let i=0;i<70;i++){
    const c={...fresh(net,1,T+i),nonce:i.toString(16).padStart(64,'0')};
    made.push(c);
    many=begin(many,c,T+i);
  }
  assert.equal(many.pending.length,64);
  assert.deepEqual(many.pending,made.slice(-64));
});

test('imported attestations are marked claimed, checked and bounded by a five minute skew',()=>{
  const net=snap(),c=fresh(net,1,T+5*minute),r=wire(c,1);
  const s=importRecords(empty(),[r],T,Keypair,snap());
  assert.deepEqual(s.records,[{...r,received:new Date(T).toISOString(),origin:'imported'}]);
  const late=wire({...fresh(net,1,T+5*minute+1)},1);
  assert.throws(()=>importRecords(empty(),[late],T,Keypair,snap()),/Attestation 1 is invalid or dated in the future/);
  assert.equal(importRecords(empty(),[wire(fresh(net,2,T+5*minute),2)],T,Keypair,snap()).records.length,1);
  for(const bad of [{...r,signature:wire(fresh(net,1),1).signature},{...r,signer:keys[2]},{...r,received:new Date(T).toISOString()},
    {...r,origin:'local'},{...r,format:'x'},{...r,version:2},null,'x'])
    assert.throws(()=>importRecords(empty(),[bad],T,Keypair,snap()),/Attestation 1 is invalid/);
  assert.throws(()=>importRecords(empty(),{},T,Keypair,snap()),/Import a list/);
  assert.throws(()=>importRecords(empty(),Array(501).fill(r),T,Keypair,snap()),/Import a list/);
});

test('importing is idempotent and all or nothing, and a nonce cannot change meaning',()=>{
  const net=snap(),a=wire(fresh(net,1,T-day),1),b=wire(fresh(net,2,T-day),2);
  const once=importRecords(empty(),[a,b,a],T,Keypair,snap());
  assert.equal(once.records.length,2);
  assert.deepEqual(importRecords(once,[a,b],T+day,Keypair,snap()).records,once.records);
  const input=structuredClone(once);
  assert.throws(()=>importRecords(once,[wire(fresh(net,0,T-day),0),{...b,signature:'x'}],T,Keypair,snap()),/Attestation 2 is invalid/);
  assert.deepEqual(once,input);
  // The same nonce signed for a different signer is a conflict, not a duplicate.
  const clash=wire({...fresh(net,0,T-day),nonce:a.nonce},0);
  assert.throws(()=>importRecords(once,[clash],T,Keypair,snap()),/reuses a nonce/);
  // An import that answers a pending challenge consumes it.
  const c=fresh(net,0,T),pend=begin(empty(),c,T);
  const merged=importRecords(pend,[wire(c,0)],T+minute,Keypair,snap());
  assert.equal(merged.pending.length,0);
  assert.equal(merged.records[0].origin,'imported');
});

test('an import cannot cancel a pending challenge with a lookalike that reuses its nonce',()=>{
  const net=snap(), c=fresh(net,1);
  const s=begin(empty(),c,T);
  const lookalike={...c,signer:keys[2]};
  assert.throws(()=>importRecords(s,[wire(lookalike,2)],T,Keypair,net),/pending challenge with different content/);
  const done=importRecords(s,[wire(c,1)],T,Keypair,net);
  assert.equal(done.pending.length,0,'the exact answer consumes the challenge');
  assert.equal(accept(s,answer(c,1),T,Keypair).records.length,1,'the genuine local answer still records');
});

test('records and the export round trip between devices',()=>{
  const s=attested([0,1]);
  const out=exportRecords(s);
  assert.equal(out.length,2);
  assert.ok(out.every(r=>!('received' in r)&&!('origin' in r)));
  const there=importRecords(empty(),JSON.parse(JSON.stringify(out)),T+day,Keypair,snap());
  assert.deepEqual(exportRecords(there),out);
  assert.deepEqual(status(there,T+day),{0:'claimed',1:'claimed',2:'missing'});
  assert.deepEqual(freshness(there,snap(),T+day).map(f=>f.origin).sort(),['imported','imported',null]);
});

test('freshness: exactly ninety days is stale and the signed date decides, not the receipt',()=>{
  const s=attested([0,1,2]);
  const net=snap();
  assert.deepEqual(freshness(s,net,T+90*day-1)[0],{signer:keys[0],weight:2,status:'fresh',issued:new Date(T).toISOString(),ageDays:89,origin:'local'});
  assert.equal(freshness(s,net,T+90*day)[0].status,'stale');
  assert.equal(freshness(s,net,T+90*day)[0].ageDays,90);
  assert.equal(freshness(s,net,T+30*day,30)[0].status,'stale');
  assert.equal(freshness(s,net,T+30*day-1,30)[0].status,'fresh');
  assert.throws(()=>freshness(s,net,T,0),/Invalid staleness/);
  assert.throws(()=>freshness(s,net,T,1.5),/Invalid staleness/);
  assert.throws(()=>freshness(s,net,NaN),/Invalid time/);
  // Replaying an old, valid signature received today does not make it fresh again.
  const stale=wire(fresh(net,1,T-100*day),1);
  const replayed=importRecords(empty(),[stale],T,Keypair,snap());
  assert.equal(replayed.records[0].received,new Date(T).toISOString());
  assert.deepEqual(status(replayed,T),{0:'missing',1:'claimed',2:'missing'});
  // A record dated a few minutes ahead by its signer reads as age zero, never negative, and is still only claimed.
  const early=importRecords(empty(),[wire(fresh(net,2,T+4*minute),2)],T,Keypair,snap());
  const ahead=freshness(early,net,T).find(f=>f.signer===keys[2]);
  assert.deepEqual([ahead.status,ahead.ageDays],['claimed',0]);
  // A local record decides over an imported one, and an older local record never replaces a newer one.
  const mixed=importRecords(attested([1],T-10*day,T-10*day),[stale],T,Keypair,snap());
  const one=freshness(mixed,net,T).find(f=>f.signer===keys[1]);
  assert.equal(one.issued,new Date(T-10*day).toISOString());
  assert.equal(one.status,'fresh');
});

test('freshness ignores other accounts, networks and keys that left the account',()=>{
  const s=attested([0,1,2]);
  const none={0:'missing',1:'missing',2:'missing'};
  assert.deepEqual(status(s,T,{...snap(),network:'public'}),none);
  assert.deepEqual(status(s,T,{...snap(),address:keys[1]}),none);
  assert.deepEqual(status(s,T,snap([2,1])),{0:'fresh',1:'fresh'});
  assert.deepEqual(status(s,T,snap([2,0,1])),{0:'fresh',2:'fresh'});
  assert.deepEqual(status(empty(),T),none);
});

test('a pre-signed future-dated import stays claimed and never counts as fresh',()=>{
  const net=snap(),ahead=wire(fresh(net,1,T+200*day),1);
  const none=importRecords(empty(),[ahead],T+200*day,Keypair,net);
  const row=freshness(none,net,T+200*day).find(f=>f.signer===keys[1]);
  assert.deepEqual([row.status,row.origin,row.ageDays],['claimed','imported',0]);
  assert.equal(freshness(none,net,T+200*day).filter(f=>f.status==='fresh').length,0);
  // A claimed date never hides what this device saw: the local record still decides, here stale.
  const old=attested([1],T-100*day,T-100*day);
  const both=importRecords(old,[wire(fresh(net,1,T),1)],T,Keypair,net);
  const one=freshness(both,net,T).find(f=>f.signer===keys[1]);
  assert.deepEqual([one.status,one.origin,one.issued],['stale','local',new Date(T-100*day).toISOString()]);
});

const nonce=n=>n.toString(16).padStart(64,'0');
// A valid wire record from any keypair, for accounts and signers the test does not own a snapshot for.
const signed=(account,signer,kp,at,n,network='test')=>wire({account,signer,network,issued:new Date(at).toISOString(),nonce:nonce(n)},0,kp);

test('an import keeps only records for the loaded account, network and active signers',()=>{
  const net=snap(),mine=wire(fresh(net,1),1);
  const foreign=[signed(keys[0],keys[1],pairs[1],T,1,'public'),signed(keys[3],keys[3],pairs[3],T,2),signed(keys[0],keys[4],pairs[4],T,3)];
  const base=attested([0]),s=importRecords(base,[...foreign,mine],T,Keypair,net);
  assert.deepEqual(s.records.map(r=>r.nonce).sort(),[...base.records.map(r=>r.nonce),mine.nonce].sort());
  // A forged record for another account is skipped unread, but a malformed one still refuses the file.
  const bogus={...foreign[0],signature:mine.signature};
  assert.deepEqual(importRecords(empty(),[bogus],T,Keypair,net).records,[]);
  assert.throws(()=>importRecords(empty(),[{...foreign[0],nonce:'x'}],T,Keypair,net),/Attestation 1 is invalid/);
  assert.throws(()=>importRecords(empty(),[mine],T,Keypair,null),Error);
});

test('an import cannot evict local attestations, however many records it carries',()=>{
  const net=snap(),local=attested([0,1,2]);
  const strangers=Array.from({length:500},(_,i)=>{
    const kp=Keypair.random();
    return signed(kp.publicKey(),kp.publicKey(),kp,T+i,i+1);
  });
  const flooded=importRecords(local,strangers,T+day,Keypair,net);
  assert.deepEqual(flooded,local);
  assert.deepEqual(status(flooded,T+day),{0:'fresh',1:'fresh',2:'fresh'});
  // A signer who signs many records leaves one imported slot, the newest.
  const spam=Array.from({length:50},(_,i)=>signed(keys[0],keys[1],pairs[1],T-i*minute,1000+i));
  const s=importRecords(local,spam,T,Keypair,net);
  assert.equal(s.records.length,local.records.length+1);
  assert.equal(s.records.find(r=>r.origin==='imported').issued,new Date(T).toISOString());
  assert.deepEqual(status(s,T),{0:'fresh',1:'fresh',2:'fresh'});
});

test('beyond 500 slots imported records are dropped before local ones',()=>{
  const net=snap([2,1,1,1]),at=new Date(T).toISOString();
  const records=Array.from({length:499},(_,i)=>{
    const kp=Keypair.random(),{received,origin,...r}={...signed(keys[0],kp.publicKey(),kp,T,i+1),received:at,origin:'local'};
    return {...r,received,origin};
  });
  const s=importRecords({version:1,pending:[],records},[1,2,3].map(i=>signed(keys[0],keys[i],pairs[i],T+i,2000+i)),T+minute,Keypair,net);
  assert.equal(s.records.length,500);
  assert.equal(s.records.filter(r=>r.origin==='local').length,499);
  assert.equal(s.records.find(r=>r.origin==='imported').signer,keys[3]);
});

test('accepting again for the same signer keeps only the newest local record',()=>{
  const net=snap(),s=attested([1],T-day,T-day),c=fresh(net,1,T);
  const next=accept(begin(s,c,T),answer(c,1),T,Keypair);
  assert.deepEqual(next.records.map(r=>r.issued),[new Date(T).toISOString()]);
});

test('freshness never lowers when a newer valid attestation is added (seeded property)',()=>{
  const rand=rng(11),net=snap();
  for(let round=0;round<30;round++){
    let s=empty();
    const now=T;
    // The device clock only moves forward: a record dated after the clock is dropped (see ATT-1).
    const times=Array.from({length:6},()=>T-Math.floor(rand()*120)*day).sort((x,y)=>x-y);
    for(const at of times){
      const i=Math.floor(rand()*3);
      const before=freshness(s,net,now);
      const c=fresh(net,i,at);
      s=accept(begin(s,c,at),answer(c,i),at,Keypair);
      const after=freshness(s,net,now);
      before.forEach((f,j)=>{
        if(f.status==='fresh')assert.equal(after[j].status,'fresh');
        if(f.status==='stale'&&after[j].status==='stale')assert.ok(after[j].ageDays<=f.ageDays);
        if(after[j].issued&&f.issued)assert.ok(after[j].issued>=f.issued);
      });
    }
  }
});

test('stored state is exact and every signature is verified again on load',()=>{
  const store=storage();
  assert.deepEqual(load(Keypair,store,T),empty());
  const s=attested([0,1]);
  save(s,store);
  assert.deepEqual(load(Keypair,store,T),s);
  const raw=JSON.parse(store.getItem(storageKey));
  const reject=value=>{
    store.setItem(storageKey,typeof value==='string'?value:JSON.stringify(value));
    assert.throws(()=>load(Keypair,store,T),/saved attestations are invalid/);
  };
  reject('not json');
  reject({...raw,extra:1});
  reject({...raw,version:2});
  reject({...raw,records:[{...raw.records[0],extra:1}]});
  reject({...raw,records:[{...raw.records[0],origin:'cloud'}]});
  reject({...raw,records:[{...raw.records[0],issued:new Date(T+day).toISOString()}]});
  reject({...raw,records:[{...raw.records[0],signature:raw.records[1].signature}]});
  reject({...raw,records:[{...raw.records[0],signature:'AAAA'}]});
  reject({...raw,records:[raw.records[0],raw.records[0]]});
  reject({...raw,records:Array(501).fill(raw.records[0])});
  reject({...raw,pending:[raw.records[0]]});
  reject({...raw,pending:Array(65).fill(fresh(snap(),1))});
  assert.throws(()=>save({...s,extra:1},store),/store is invalid/);
  for(const signature of ['AAAA',42,null,['x']])
    assert.throws(()=>save({...s,records:[{...s.records[0],signature}]},store),/store is invalid/);
  store.setItem(storageKey,JSON.stringify(s));
  assert.throws(()=>load(undefined,store,T),/saved attestations are invalid/);
});

// A fake Freighter bridge: every request is answered from `respond`.
function bridge(respond){
  const origin='https://afterlight.test',listeners=new Set(),seen=[];
  const win={
    addEventListener:(t,f)=>listeners.add(f),removeEventListener:(t,f)=>listeners.delete(f),
    postMessage(request){
      seen.push(request);
      queueMicrotask(()=>{
        const reply=respond(request);
        for(const f of [...listeners])f({source:win,origin,data:{source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...reply}});
      });
    },
  };
  return {win,seen,origin};
}
async function withWallet(respond,run){
  const b=bridge(respond),had=Object.getOwnPropertyDescriptor(globalThis,'window'),loc=Object.getOwnPropertyDescriptor(globalThis,'location');
  Object.defineProperty(globalThis,'window',{value:b.win,configurable:true,writable:true});
  Object.defineProperty(globalThis,'location',{value:{origin:b.origin},configurable:true,writable:true});
  try{return await run(b);}
  finally{
    if(had)Object.defineProperty(globalThis,'window',had);else delete globalThis.window;
    if(loc)Object.defineProperty(globalThis,'location',loc);else delete globalThis.location;
  }
}
const wallet=(pair,network='test',over={})=>request=>{
  switch(request.type){
    case 'REQUEST_NETWORK_DETAILS':return {networkDetails:{networkPassphrase:over.passphrase??passphrases[network]}};
    case 'REQUEST_PUBLIC_KEY':return {publicKey:over.publicKey??pair.publicKey()};
    case 'SUBMIT_BLOB':return {signedBlob:over.signature??Buffer.from(pair.signMessage(request.blob)).toString('base64'),
      signerAddress:over.signer??pair.publicKey()};
    default:return {apiError:'unexpected'};
  }
};

test('the wallet signs only the rendered challenge for the signer on the right network',async()=>{
  const c=fresh(snap(),1);
  await withWallet(wallet(pairs[1]),async b=>{
    const signature=await attestWallet(c,new AbortController().signal,Keypair);
    assert.equal(signature,sign(c,1));
    const blobs=b.seen.filter(r=>r.type==='SUBMIT_BLOB');
    assert.equal(blobs.length,1);
    assert.equal(blobs[0].blob,message(c));
    assert.equal(blobs[0].accountToSign,keys[1]);
    assert.equal(blobs[0].networkPassphrase,passphrases.test);
    assert.equal(accept(begin(empty(),c,T),{...c,signature},T,Keypair).records.length,1);
  });
});

test('the wallet refuses a bad challenge, the wrong account, the wrong network and a bad signature before or after signing',async()=>{
  const c=fresh(snap(),1),signal=()=>new AbortController().signal;
  const blobs=b=>b.seen.filter(r=>r.type==='SUBMIT_BLOB').length;
  await withWallet(wallet(pairs[1]),async b=>{
    for(const bad of [null,'Afterlight signer attestation v1',{...c,nonce:'x'},{...c,issued:c.issued+'\nSigner '+keys[2]},{...c,network:'sample'}])
      await assert.rejects(attestWallet(bad,signal(),Keypair),e=>/Invalid attestation challenge/.test(walletError(e)));
    assert.equal(b.seen.length,0);
  });
  await withWallet(wallet(pairs[2]),async b=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/Select the signer account/.test(walletError(e)));
    assert.equal(blobs(b),0);
  });
  await withWallet(wallet(pairs[1],'test',{passphrase:passphrases.public}),async b=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/same network/.test(walletError(e)));
    assert.equal(blobs(b),0);
  });
  await withWallet(wallet(pairs[1],'test',{signer:keys[2]}),async()=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/cancelled or unavailable/.test(walletError(e)));
  });
  await withWallet(wallet(pairs[1],'test',{signature:sign(fresh(snap(),1,T+1),1)}),async()=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/Invalid wallet signature/.test(walletError(e)));
  });
  await withWallet(wallet(pairs[1],'test',{signature:42}),async()=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/cancelled or unavailable/.test(walletError(e)));
  });
  let calls=0;
  await withWallet(request=>request.type==='REQUEST_PUBLIC_KEY'&&++calls>1?{publicKey:keys[3]}:wallet(pairs[1])(request),async()=>{
    await assert.rejects(attestWallet(c,signal(),Keypair),e=>/changed/.test(walletError(e)));
  });
  await withWallet(wallet(pairs[1]),async()=>{
    const ctrl=new AbortController();
    ctrl.abort(new Error('stop'));
    await assert.rejects(attestWallet(c,ctrl.signal,Keypair),/stop/);
  });
});

// A just-enough DOM: no markup parsing, so anything that is not text or a property cannot appear.
class El{
  constructor(tag){Object.assign(this,{tag,children:[],attrs:{},handlers:{},className:'',own:'',value:'',clicked:0});}
  set textContent(v){this.children=[];this.own=String(v);}
  get textContent(){return this.own+this.children.map(c=>c.textContent).join('');}
  append(...nodes){for(const n of nodes)this.children.push(typeof n==='string'?Object.assign(new El('#text'),{own:n}):n);}
  replaceChildren(...nodes){this.children=[];this.own='';this.append(...nodes);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(t,f){(this.handlers[t]??=[]).push(f);}
  fire(t){for(const f of this.handlers[t]??[])f();}
  click(){this.clicked++;this.fire('click');}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
}
const named=(root,tag,text)=>root.all().filter(e=>e.tag===tag&&(text===undefined||e.textContent===text));
const settle=()=>new Promise(r=>setTimeout(r,5));
async function withDom(run,clipboard={writeText:async()=>{}}){
  const links=[],made=document=>document;
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document'),nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:{createElement:tag=>{const e=new El(tag);if(tag==='a')links.push(e);return e;}}});
  Object.defineProperty(globalThis,'navigator',{configurable:true,writable:true,value:{clipboard}});
  try{return await run(links,made);}
  finally{
    if(saved)Object.defineProperty(globalThis,'document',saved);else delete globalThis.document;
    Object.defineProperty(globalThis,'navigator',nav);
  }
}

test('the attestation panel shows every signer, its freshness and a request button, as text only',async()=>{
  const {renderAttest}=await import('../web/attest-ui.mjs');
  const net=snap([2,1,1,1]),old=attested([1],T-100*day,T-100*day,net),c=fresh(net,0,T);
  const s=importRecords(accept(begin(old,c,T),answer(c,0),T,Keypair),[wire(fresh(net,2,T-100*day),2)],T,Keypair,net);
  const rows=freshness(s,net,T);
  const started=[];
  await withDom(()=>{
    const box=new El('div');
    renderAttest(box,{rows,other:2,challenge:null,notice:'<img src=x onerror=alert(1)>'},{start:k=>started.push(k)});
    const text=box.textContent;
    assert.match(text,/Fresh · signed today/);
    assert.match(text,/Stale · signed 100 days ago/);
    assert.match(text,/Claimed, not verified · signed 100 days ago/);
    assert.match(text,/Not attested/);
    assert.match(text,/2 signers of other kinds .* cannot attest/);
    assert.match(text,/The signer chose this date, so it is not treated as fresh/);
    assert.match(text,/<img src=x onerror=alert\(1\)>/);
    assert.equal(named(box,'img').length,0);
    const states=box.all().filter(e=>['met','short','danger'].includes(e.className)).map(e=>e.className).sort();
    assert.deepEqual(states,['danger','met','short','short']);
    const asks=named(box,'button').filter(b=>/^Request/.test(b.textContent));
    assert.equal(asks.length,4);
    assert.deepEqual(asks.map(b=>b.textContent).sort(),['Request attestation','Request new attestation','Request new attestation','Request new attestation']);
    asks.forEach(b=>b.click());
    assert.deepEqual(started.sort(),rows.map(r=>r.signer).sort());
    assert.equal(named(box,'textarea').length,0);
    assert.equal(named(box,'small').filter(e=>/signer chose this date/.test(e.textContent)).length,1);
    renderAttest(box,{rows:rows.map(r=>({...r,origin:'local'})),other:0,challenge:null},{});
    assert.doesNotMatch(box.textContent,/signer chose this date|other kinds/);
  });
});

test('the challenge can be copied, downloaded, signed by wallet and answered with a pasted signature',async()=>{
  const {renderAttest}=await import('../web/attest-ui.mjs');
  const c=fresh(snap(),1),text=message(c),calls=[],copied=[];
  const on={start(){},submit:s=>calls.push(s),import:()=>{},export:()=>'[]',wallet:()=>calls.push('wallet')};
  await withDom(async links=>{
    const box=new El('div');
    renderAttest(box,{rows:freshness(empty(),snap(),T),other:0,challenge:{signer:c.signer,text},notice:''},on);
    const [message_,pasted]=named(box,'textarea');
    assert.equal(message_.value,text);
    assert.equal(message_.attrs.readonly,'');
    named(box,'button','Copy message')[0].click();
    await settle();
    assert.deepEqual(copied,[text]);
    assert.match(box.textContent,/Copied\./);
    named(box,'button','Download message')[0].click();
    assert.match(links.at(-1).download,/^afterlight-attestation-G[A-Z2-7]{7}\.txt$/);
    assert.equal(links.at(-1).clicked,1);
    named(box,'button','Sign with wallet')[0].click();
    pasted.value='  c2lnbmF0dXJl\n';
    named(box,'button','Record attestation')[0].click();
    assert.deepEqual(calls,['wallet','c2lnbmF0dXJl']);
    named(box,'button','Export attestations')[0].click();
    assert.equal(links.at(-1).download,'afterlight-attestations.json');
    // Without a wallet bridge the wallet button is absent.
    renderAttest(box,{rows:[],other:0,challenge:{signer:c.signer,text},notice:''},{...on,wallet:undefined});
    assert.equal(named(box,'button','Sign with wallet').length,0);
  },{writeText:async t=>{copied.push(t);}});
  await withDom(async()=>{
    const box=new El('div');
    renderAttest(box,{rows:[],other:0,challenge:{signer:c.signer,text},notice:''},on);
    named(box,'button','Copy message')[0].click();
    await settle();
    assert.match(box.textContent,/Copy failed/);
  },{writeText:async()=>{throw Error('denied');}});
});

test('imported files are read once, size-limited and never parsed in the panel',async()=>{
  const {renderAttest}=await import('../web/attest-ui.mjs');
  const got=[];
  const on={start(){},submit(){},import:t=>got.push(t),export:()=>'[]'};
  await withDom(async()=>{
    const box=new El('div');
    renderAttest(box,{rows:[],other:0,challenge:null,notice:''},on);
    const input=named(box,'input')[0];
    assert.equal(input.attrs.type,'file');
    input.fire('change');
    input.files=[{size:12,text:async()=>'{"records":[]}'}];
    input.fire('change');
    await settle();
    assert.deepEqual(got,['{"records":[]}']);
    input.files=[{size:1e6+1,text:async()=>assert.fail('read a huge file')}];
    input.fire('change');
    assert.match(box.textContent,/too large/);
    input.files=[{size:1,text:async()=>{throw Error('io');}}];
    input.fire('change');
    await settle();
    assert.match(box.textContent,/Could not read that file/);
    assert.equal(got.length,1);
  });
});

test('the panels never write markup',async()=>{
  const {readFileSync}=await import('node:fs');
  for(const file of ['attest-ui.mjs','org-ui.mjs','attest.mjs','org.mjs'])
    assert.doesNotMatch(readFileSync(new URL('../web/'+file,import.meta.url),'utf8'),
      /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});

test('a local record from a fast clock never reads fresh and cannot shadow a later honest one (ATT-1)',()=>{
  const net=snap(),ahead=T+365*day,c=fresh(net,1,ahead);
  const fast=accept(begin(empty(),c,ahead),answer(c,1),ahead,Keypair);
  // The clock is corrected: the record is dated after now, so it is never fresh.
  const row=freshness(fast,net,T+200*day).find(f=>f.signer===keys[1]);
  assert.notEqual(row.status,'fresh');
  assert.equal(row.status,'missing');
  // Attesting again at the correct time is recorded and evicts the future-dated record.
  const honest=fresh(net,1,T+200*day);
  const fixed=accept(begin(fast,honest,T+200*day),answer(honest,1),T+200*day,Keypair);
  assert.deepEqual(fixed.records.map(r=>r.issued),[honest.issued]);
  assert.equal(freshness(fixed,net,T+200*day).find(f=>f.signer===keys[1]).status,'fresh');
  // Once the bad date passes, only the honest record counts, and it is 200 days old.
  const later=freshness(fixed,net,T+400*day).find(f=>f.signer===keys[1]);
  assert.deepEqual([later.status,later.issued,later.ageDays],['stale',honest.issued,200]);
});

test('accept refuses an answer that a newer record of the same signer would discard (ATT-1)',()=>{
  const net=snap(),old=fresh(net,1,T-day),now=fresh(net,1,T);
  const s=accept(begin(begin(empty(),old,T-day),now,T),answer(now,1),T,Keypair);
  assert.throws(()=>accept(s,answer(old,1),T,Keypair),/newer attestation/);
});

test('local and imported records must carry dates this device could have written (ATT-2, ATT-3)',()=>{
  const store=storage(),net=snap();
  const record=(at,received,origin)=>({...wire(fresh(net,1,at),1),received:new Date(received).toISOString(),origin});
  const reject=records=>{
    store.setItem(storageKey,JSON.stringify({version:1,pending:[],records}));
    assert.throws(()=>load(Keypair,store,T),/saved attestations are invalid/);
  };
  // A pre-signed message dated years ahead, relabelled as made on this device.
  reject([record(T+3650*day,T,'local')]);
  // Received more than seven days after its challenge was issued: no local challenge lives that long.
  reject([record(T-8*day,T,'local')]);
  // An import dated more than five minutes after it was received.
  reject([record(T+day,T,'imported')]);
  // Received after this device's current time: the clock was set back.
  store.setItem(storageKey,JSON.stringify({version:1,pending:[],records:[record(T+day,T+day,'local')]}));
  assert.throws(()=>load(Keypair,store,T),/after this device's current time/);
  assert.equal(load(Keypair,store,T+day).records.length,1);
  // Boundaries that accept() and importRecords() themselves produce still load.
  for(const ok of [record(T-7*day,T,'local'),record(T,T,'local'),record(T+4*minute,T,'imported'),record(T-100*day,T,'imported')]){
    store.setItem(storageKey,JSON.stringify({version:1,pending:[],records:[ok]}));
    assert.equal(load(Keypair,store,T).records.length,1);
  }
});
