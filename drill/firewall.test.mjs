import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {customPolicy,sample} from '../web/policy.mjs';
import {check,decodeChange} from '../web/firewall.mjs';

const keysOf=s=>assess(s).signers.map(k=>k.key);
const codes=r=>r.reasons.map(x=>x.code);
const edit=(s,change)=>({...s,...change,limits:{...s.limits,...change.limits}});
const weigh=(s,key,weight)=>({...s,keys:s.keys.map(k=>k.key===key?{...k,weight}:k)});
// Valid G addresses outside the fictional sample set.
const many=Array.from({length:8},(_,i)=>sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32,i+1)).publicKey());

test('an unchanged layout is allowed with no reasons',()=>{
  const s=sample();
  assert.deepEqual(check(s,structuredClone(s),undefined,keysOf(s)),{verdict:'allow',reasons:[],placed:[]});
});

test('a threshold no key set can reach blocks',()=>{
  const s=sample(), r=check(s,edit(s,{limits:{high_threshold:4}}),undefined,keysOf(s));
  assert.equal(r.verdict,'block');
  assert.deepEqual(r.reasons.filter(x=>x.level==='block').map(x=>[x.code,x.action]),[['unreachable','changes']]);
});

test('removing a held key so the held keys cannot pay blocks, even though others still can',()=>{
  const s=sample(), [a,b]=keysOf(s);
  const after={...s,keys:s.keys.filter(k=>k.key!==b)};
  assert.ok(assess(after).payments.canAuthorize);
  const r=check(s,after,undefined,[a,b]);
  assert.equal(r.verdict,'block');
  assert.ok(r.reasons.some(x=>x.code==='authority'&&x.action==='payments'));
  // Held keys that could not pay before lose nothing.
  assert.ok(!check(s,after,undefined,[a]).reasons.some(x=>x.code==='authority'));
});

test('a new single device theft warns with the device and attacker count',()=>{
  const s=customPolicy([1,1,1],1,2,2), [a]=keysOf(s);
  const r=check(s,weigh(s,a,2),undefined,keysOf(s));
  assert.equal(r.verdict,'warn');
  const theft=r.reasons.filter(x=>x.code==='single-point');
  assert.deepEqual(theft.map(x=>[x.action,x.kind,x.device]),[['payments','attack',0],['changes','attack',0]]);
  assert.match(theft[0].text,/Stealing Device A alone/);
  assert.deepEqual(r.reasons.filter(x=>x.code==='attackers').map(x=>x.action),['payments','changes']);
});

test('shared devices are judged as one: only newly critical devices are reported',()=>{
  const s=customPolicy([1,1,1],1,2,2);
  // Device A holds two keys, so losing it already stopped both actions.
  const r=check(s,edit(s,{limits:{med_threshold:3,high_threshold:3}}),[0,0,1],keysOf(s));
  assert.deepEqual(r.reasons.filter(x=>x.code==='single-point').map(x=>[x.action,x.kind,x.device]),
    [['payments','lockout',1],['changes','lockout',1]]);
  assert.match(r.reasons[0].text,/Losing Device B alone/);
});

test('payments rising above key changes warns',()=>{
  const s=customPolicy([1,1,1],1,2,2);
  const r=check(s,edit(s,{limits:{med_threshold:3}}),undefined,keysOf(s));
  assert.equal(r.verdict,'warn');
  assert.ok(codes(r).includes('order'));
  // Already out of order before: not introduced by this change.
  const odd=customPolicy([1,1,1],1,3,2);
  assert.ok(!codes(check(odd,edit(odd,{limits:{low_threshold:2}}),undefined,keysOf(odd))).includes('order'));
});

test('an added signer of a type the model cannot judge warns',()=>{
  const s=sample(), r=check(s,{...s,other:1},undefined,keysOf(s));
  assert.deepEqual([r.verdict,codes(r)],['warn',['unmodelled']]);
});

test('new keys are placed on fresh devices and reported',()=>{
  const s=sample(), [a,b,c]=keysOf(s), key=customPolicy(Array(4).fill(1),1,1,1).keys[3].key;
  const after={...s,keys:[...s.keys.filter(k=>k.key!==c),{key,type:'ed25519_public_key',weight:1}]};
  const r=check(s,after,[0,1,1],[a,b]);
  assert.deepEqual(r.placed,[{key,device:2}]);
  // Key changes need all three keys, so the new device is a new single point.
  assert.deepEqual(r.reasons.map(x=>[x.code,x.action,x.kind,x.device]),[['single-point','changes','lockout',2]]);
  assert.match(r.reasons[0].text,/Losing Device C alone/);
});

test('more than twelve devices still blocks but says what was not checked',()=>{
  const s=customPolicy(Array(8).fill(1),1,2,3), keys=keysOf(s);
  const extra=Array.from({length:6},(_,i)=>({key:many[i],type:'ed25519_public_key',weight:1}));
  const wide={...s,keys:[...s.keys,...extra]};
  const r=check(wide,edit(wide,{limits:{high_threshold:255}}),undefined,keys);
  assert.deepEqual(r.reasons.map(x=>[x.level,x.code]),[['block','unreachable'],['warn','too-large']]);
});

test('check rejects mismatched accounts and unknown held keys',()=>{
  const s=sample(), other={...s,network:'test'};
  assert.throws(()=>check(s,other,undefined,[]),/same account and network/);
  assert.throws(()=>check(s,s,undefined,[many[0]]),/Unknown available signer/);
  assert.throws(()=>check(s,s,[0,0],[]),/Assign every key/);
});

// Property: block exactly when an action becomes unreachable or the held keys
// lose authority, checked with plain assess() calls only.
function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
function layout(rand){
  const pick=n=>Math.floor(rand()*n);
  const weights=Array.from({length:1+pick(6)},()=>[1,1,2,3,5,255][pick(6)]);
  const top=Math.min(255,weights.reduce((n,w)=>n+w,0)+1);
  const s=customPolicy(weights,pick(top+1),pick(top+1),pick(top+1));
  const keys=keysOf(s), groups=1+pick(keys.length);
  return {s,devices:keys.map(()=>pick(groups)),held:keys.filter(()=>rand()<.6)};
}
function mutate(rand,s){
  const pick=n=>Math.floor(rand()*n), next=structuredClone(s);
  for(let n=1+pick(3);n--;){
    const k=next.keys[pick(next.keys.length)];
    switch(pick(5)){
      case 0:next.limits[['low_threshold','med_threshold','high_threshold'][pick(3)]]=pick(12);break;
      case 1:if(k)k.weight=pick(6);break;
      case 2:if(next.keys.length>1)next.keys.splice(next.keys.indexOf(k),1);break;
      case 3:{const key=many.find(m=>!next.keys.some(x=>x.key===m));if(key)next.keys.push({key,type:'ed25519_public_key',weight:1+pick(4)});break;}
      default:next.other=Math.min(next.other+1,1);
    }
  }
  return next;
}
const reach=(s,held)=>{
  const all=assess(s), keep=new Set(held);
  const mine=assess(s,all.signers.map(k=>k.key).filter(k=>!keep.has(k)));
  return ['low','payments','changes'].map(a=>[all[a].canAuthorize,mine[a].canAuthorize]);
};

test('property: block exactly when an action is lost or the held keys lose authority',()=>{
  const rand=rng(20261220);
  let blocks=0, warns=0, allows=0;
  for(let i=0;i<600;i++){
    const {s,devices,held}=layout(rand), after=mutate(rand,s);
    const r=check(s,after,devices,held), was=reach(s,held), now=reach(after,held);
    const expected=was.some(([any,mine],a)=>(any&&!now[a][0])||(mine&&!now[a][1]));
    assert.equal(r.verdict==='block',expected,JSON.stringify({s,after,devices,held}));
    assert.equal(r.reasons.some(x=>x.level==='block'),expected);
    assert.equal(r.verdict==='allow',!r.reasons.length);
    if(r.verdict==='block')blocks++; else if(r.verdict==='warn')warns++; else allows++;
  }
  // The generator reaches every verdict often enough to mean something.
  assert.ok(blocks>60&&warns>60&&allows>30,JSON.stringify({blocks,warns,allows}));
});

// ---------------------------------------------------------------------------
// Envelope decoding. The SDK is vendored; nothing here touches a network.

const pair=i=>sdk.Keypair.fromRawEd25519Seed(Buffer.alloc(32,40+i));
const [owner,phone,laptop,stranger]=[0,1,2,3].map(i=>pair(i).publicKey());
const account={address:owner,network:'test',other:0,limits:{low_threshold:1,med_threshold:2,high_threshold:2},
  keys:[owner,phone,laptop].map(key=>({key,type:'ed25519_public_key',weight:1}))};
function envelope(ops,{source=owner,network=sdk.Networks.TESTNET}={}){
  const tx=new sdk.TransactionBuilder(new sdk.Account(source,'7'),{fee:'100',networkPassphrase:network});
  for(const op of ops)tx.addOperation(op);
  return tx.setTimeout(900).build();
}
const xdrOf=(ops,options)=>envelope(ops,options).toXDR();
const op=sdk.Operation;
function withSdk(t){
  globalThis.StellarSdk=sdk;
  t.after(()=>{delete globalThis.StellarSdk;});
}

test('decodes signer, weight and threshold changes into an after snapshot',t=>{
  withSdk(t);
  const r=decodeChange(xdrOf([
    op.setOptions({signer:{ed25519PublicKey:stranger,weight:2}}),
    op.setOptions({signer:{ed25519PublicKey:laptop,weight:0}}),
    op.setOptions({signer:{ed25519PublicKey:phone,weight:3}}),
    op.setOptions({masterWeight:0,lowThreshold:2,medThreshold:3,highThreshold:4}),
  ]),account,'test');
  assert.deepEqual(r.after,{address:owner,network:'test',other:0,limits:{low_threshold:2,med_threshold:3,high_threshold:4},
    keys:[{key:phone,type:'ed25519_public_key',weight:3},{key:stranger,type:'ed25519_public_key',weight:2}]});
  assert.deepEqual(r.operations.map(o=>[o.index,o.type,o.judged]),[[0,'setOptions',true],[1,'setOptions',true],[2,'setOptions',true],[3,'setOptions',true]]);
  assert.equal(r.complete,true);
  assert.deepEqual(account.keys.map(k=>k.weight),[1,1,1],'input is not mutated');
});

test('other operations and other accounts are listed as not judged',t=>{
  withSdk(t);
  const r=decodeChange(xdrOf([
    op.payment({destination:stranger,asset:sdk.Asset.native(),amount:'5'}),
    op.setOptions({source:stranger,masterWeight:0}),
    op.accountMerge({destination:stranger}),
  ]),account,'test');
  assert.deepEqual(r.after,{address:owner,network:'test',other:0,keys:account.keys,limits:account.limits});
  assert.deepEqual(r.operations.map(o=>[o.type,o.judged]),[['payment',false],['setOptions',false],['accountMerge',false]]);
  assert.match(r.operations[1].note,/another account/);
  assert.match(r.operations[2].note,/not judged/i);
  assert.equal(r.complete,false);
});

test('a set-options op from another source still changes this account when it names it',t=>{
  withSdk(t);
  const r=decodeChange(xdrOf([op.setOptions({source:owner,highThreshold:3})],{source:stranger}),account,'test');
  assert.equal(r.after.limits.high_threshold,3);
  assert.equal(r.complete,true);
});

test('muxed sources resolve to the base account',t=>{
  withSdk(t);
  const muxed=new sdk.MuxedAccount(new sdk.Account(owner,'7'),'42');
  const tx=new sdk.TransactionBuilder(muxed,{fee:'100',networkPassphrase:sdk.Networks.TESTNET})
    .addOperation(op.setOptions({medThreshold:1})).setTimeout(900).build();
  assert.match(tx.source,/^M/);
  assert.equal(decodeChange(tx.toXDR(),account,'test').after.limits.med_threshold,1);
});

test('unmodelled signer types are counted when added and flagged when removed',t=>{
  withSdk(t);
  const hash=Buffer.alloc(32,9);
  const added=decodeChange(xdrOf([op.setOptions({signer:{preAuthTx:hash,weight:1}})]),account,'test');
  assert.equal(added.after.other,1);
  assert.equal(added.operations[0].judged,true);
  assert.match(added.operations[0].note,/not modelled/);
  assert.deepEqual(codes(check(account,added.after,undefined,[owner,phone])),['unmodelled']);
  const removed=decodeChange(xdrOf([op.setOptions({signer:{sha256Hash:hash,weight:0}})]),{...account,other:1},'test');
  assert.equal(removed.after.other,1);
  assert.equal(removed.operations[0].judged,false);
  assert.equal(removed.complete,false);
});

test('settings beyond signers in a set-options op are applied for signers and listed as not judged',t=>{
  withSdk(t);
  const r=decodeChange(xdrOf([op.setOptions({homeDomain:'example.org',setFlags:2,highThreshold:3})]),account,'test');
  assert.equal(r.after.limits.high_threshold,3);
  assert.equal(r.operations[0].judged,false);
  assert.match(r.operations[0].note,/set flags, home domain/);
});

test('fee-bump envelopes decode their inner transaction',t=>{
  withSdk(t);
  const inner=envelope([op.setOptions({signer:{ed25519PublicKey:phone,weight:0}})]);
  const bump=sdk.TransactionBuilder.buildFeeBumpTransaction(stranger,'200',inner,sdk.Networks.TESTNET);
  const r=decodeChange(bump.toXDR(),account,'test');
  assert.deepEqual(r.after.keys.map(k=>k.key),[owner,laptop]);
});

test('decode then check: removing a held key in a pasted envelope blocks',t=>{
  withSdk(t);
  const {after}=decodeChange(' '+xdrOf([op.setOptions({signer:{ed25519PublicKey:phone,weight:0}})])+'\n',account,'test');
  const r=check(account,after,undefined,[owner,phone]);
  assert.equal(r.verdict,'block');
  assert.deepEqual(r.reasons.filter(x=>x.level==='block').map(x=>[x.code,x.action]),[['authority','payments'],['authority','changes']]);
});

test('decodeChange refuses bad input',t=>{
  assert.throws(()=>decodeChange(xdrOf([op.setOptions({medThreshold:1})]),account,'test'),/Stellar library/);
  withSdk(t);
  const good=xdrOf([op.setOptions({medThreshold:1})]);
  assert.throws(()=>decodeChange(good,account,'public'),/network/);
  assert.throws(()=>decodeChange(good,{...account,network:'sample'},'sample'),/network/);
  assert.throws(()=>decodeChange('not xdr',account,'test'),/envelope/);
  assert.throws(()=>decodeChange(42,account,'test'),/envelope/);
  assert.throws(()=>decodeChange(good,{...account,keys:'x'},'test'),/Invalid account snapshot/);
  assert.throws(()=>decodeChange(xdrOf([op.setOptions({signer:{ed25519PublicKey:owner,weight:1}})]),account,'test'),/master key/);
  const full={...account,keys:[...account.keys]};
  for(let i=0;i<18;i++)full.keys.push({key:pair(10+i).publicKey(),type:'ed25519_public_key',weight:1});
  assert.throws(()=>decodeChange(xdrOf([op.setOptions({signer:{ed25519PublicKey:stranger,weight:1}})]),full,'test'),/Operation 1 leaves an invalid/);
});

test('a low threshold out of reach blocks: the account could not send any transaction, even an undo',()=>{
  const s=sample(), keys=keysOf(s);
  const r=check(s,edit(s,{limits:{low_threshold:255}}),undefined,keys);
  assert.equal(r.verdict,'block');
  assert.deepEqual(r.reasons.filter(x=>x.level==='block').map(x=>[x.code,x.action]),[['unreachable','low']]);
  // Others could still meet it, but not the keys the team holds.
  const held=check(s,edit(s,{limits:{low_threshold:3}}),undefined,keys.slice(0,2));
  assert.ok(held.reasons.some(x=>x.code==='authority'&&x.action==='low'));
});

test('with the account\'s special signers, weight changes and removals are judged exactly',t=>{
  withSdk(t);
  const hash=Buffer.alloc(32,9), id=sdk.StrKey.encodeSha256Hash(hash), special=[{type:'sha256_hash',key:id,weight:1}];
  const held={...account,other:1};
  const reweigh=decodeChange(xdrOf([op.setOptions({signer:{sha256Hash:hash,weight:2}})]),held,'test',special);
  assert.equal(reweigh.after.other,1);
  assert.equal(reweigh.complete,true);
  assert.ok(!codes(check(held,reweigh.after,undefined,[owner,phone])).includes('unmodelled'));
  const removed=decodeChange(xdrOf([op.setOptions({signer:{sha256Hash:hash,weight:0}})]),held,'test',special);
  assert.equal(removed.after.other,0);
  assert.equal(removed.complete,true);
  const absent=decodeChange(xdrOf([op.setOptions({signer:{preAuthTx:hash,weight:0}})]),held,'test',special);
  assert.equal(absent.after.other,1);
  const added=decodeChange(xdrOf([op.setOptions({signer:{preAuthTx:hash,weight:1}})]),held,'test',special);
  assert.equal(added.after.other,2);
  assert.throws(()=>decodeChange(xdrOf([]),held,'test',[]),/do not match/);
});
