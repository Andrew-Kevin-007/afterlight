import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '@stellar/stellar-sdk';
import {assess,compare} from '../web/scenarios.mjs';
import {customPolicy,sample} from '../web/policy.mjs';
import {compile,fixes} from '../web/compiler.mjs';
import {plan,build,replace,defaultFee,validity} from '../web/remedy.mjs';

const {Networks,StrKey,TransactionBuilder}=sdk;
const real=i=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,i));
const on=(snapshot,network='test')=>({...snapshot,network});
const keysOf=s=>assess(s).signers.map(k=>k.key);
const account=(p,extra)=>({address:p.address,sequence:'4294967296',network:'test',...extra});
const decode=(xdr,network=Networks.TESTNET)=>TransactionBuilder.fromXDR(xdr,network);
const filled=fix=>fix.changes.filter(c=>c.placeholder).reduce((f,c,i)=>replace(f,c.key,real(200+i)),fix);

// Nothing here may reach a network: any fetch fails the test.
let saved;
before(()=>{saved=globalThis.fetch;globalThis.fetch=()=>{throw Error('network call in a test');};});
after(()=>{globalThis.fetch=saved;});

// before: weights [2,2,1] at 1/2/3. The changes are listed out of order on purpose.
function mixed(){
  const before=on(customPolicy([2,2,1],1,2,3)), [a,b,c]=before.keys.map(k=>k.key), d=real(7);
  const snapshot={...before,limits:{...before.limits,high_threshold:4},
    keys:[{...before.keys[0],weight:1},before.keys[1],{...before.keys[2],weight:2},{key:d,type:'ed25519_public_key',weight:1}]};
  const changes=[
    {type:'threshold',field:'high_threshold',from:3,to:4},
    {type:'weight',key:a,from:2,to:1},
    {type:'add',key:d,weight:1,device:3},
    {type:'weight',key:c,from:1,to:2},
  ];
  return {before,fix:{changes,snapshot,devices:assess(snapshot).signers.map((_,i)=>i),resolves:[]},keys:[a,b,c],d};
}

test('operations run add, raise, thresholds, lower, and every state is checked',()=>{
  const {before,fix,keys:[a,,c],d}=mixed(), p=plan(fix,keysOf(before));
  assert.deepEqual(p.steps.map(s=>s.kind),['add','raise','thresholds','lower']);
  assert.deepEqual(p.operations,[{key:d,to:1},{key:c,to:2},{limits:{high_threshold:4}},{key:a,to:1}]);
  assert.deepEqual(p.steps[2].changes,[{field:'high_threshold',from:3,to:4}]);
  assert.match(p.steps[2].text,/key-change threshold from 3 to 4/);
  assert.equal(p.steps[0].from,null);
  assert.equal(compare(p.before,before).changed,false);
  assert.equal(compare(p.after,fix.snapshot).changed,false);
  assert.deepEqual(p.outcome,compile(fix.snapshot,fix.devices));
  assert.deepEqual(p.physical,[]);
});

test('XDR round-trips through the vendored SDK and matches the preview',()=>{
  const {before,fix,keys:[a,,c],d}=mixed(), p=plan(fix,keysOf(before));
  const started=Math.floor(Date.now()/1000), {xdr,preview}=build(p,account(p),sdk);
  const tx=decode(xdr);
  assert.equal(tx.source,before.address);
  assert.equal(tx.sequence,'4294967297');
  assert.equal(tx.fee,String(defaultFee*4));
  assert.equal(tx.signatures.length,0,'never signed');
  assert.equal(tx.timeBounds.minTime,'0');
  const left=Number(tx.timeBounds.maxTime)-started;
  assert.ok(left>=validity&&left<=validity+5,`15-minute bound, got ${left}`);
  assert.equal(validity,15*60);
  const ops=tx.operations;
  assert.ok(ops.every(o=>o.type==='setOptions'&&o.source===undefined));
  assert.deepEqual(ops[0].signer,{ed25519PublicKey:d,weight:1});
  assert.deepEqual(ops[1].signer,{ed25519PublicKey:c,weight:2});
  assert.equal(ops[2].highThreshold,4);
  assert.equal(ops[2].medThreshold,undefined);
  assert.equal(ops[3].masterWeight,1,'the account key uses masterWeight, never a signer entry');
  assert.equal(ops[3].signer,undefined);
  assert.equal(a,before.address);
  assert.deepEqual({source:preview.source,network:preview.network,passphrase:preview.passphrase,sequence:preview.sequence,fee:preview.fee},
    {source:before.address,network:'test',passphrase:Networks.TESTNET,sequence:'4294967297',fee:String(defaultFee*4)});
  assert.equal(preview.validUntil,new Date(Number(tx.timeBounds.maxTime)*1000).toISOString());
  assert.deepEqual(preview.operations,p.steps);
  assert.match(preview.operations[3].text,/account key .* from 2 to 1/);
  assert.deepEqual(preview.after.report,compile(fix.snapshot,fix.devices));
  assert.deepEqual(preview.after.limits,fix.snapshot.limits);
  assert.deepEqual(preview.after.signers,assess(fix.snapshot).signers.map(({key,weight})=>({key,weight})));
  assert.match(preview.notice,/review in your wallet/i);
});

test('fee is a parameter with a sane default and bounds',()=>{
  const {before,fix}=mixed(), p=plan(fix,keysOf(before));
  assert.equal(decode(build(p,account(p,{fee:250}),sdk).xdr).fee,'1000');
  for(const fee of [99,0,1.5,'1000',2**31])assert.throws(()=>build(p,account(p,{fee}),sdk),/fee/i,String(fee));
});

test('SEP-7 URI is URL-encoded with the passphrase of the chosen network',()=>{
  const {before,fix}=mixed(), p=plan(fix,keysOf(before)), {xdr,uri}=build(p,account(p),sdk);
  const prefix='web+stellar:tx?xdr=';
  assert.ok(uri.startsWith(prefix));
  assert.match(xdr,/[+/=]/,'the XDR needs encoding');
  assert.equal(uri,`${prefix}${encodeURIComponent(xdr)}&network_passphrase=${encodeURIComponent(Networks.TESTNET)}`);
  assert.doesNotMatch(uri.slice(prefix.length).split('&')[0],/[+/= ;]/);
  assert.match(uri,/network_passphrase=Test%20SDF%20Network%20%3B%20September%202015$/);
  const params=new URL(uri).searchParams;
  assert.equal(params.get('xdr'),xdr);
  assert.equal(params.get('network_passphrase'),Networks.TESTNET);
  assert.doesNotMatch(uri,/Public%20Global/);

  const pub=mixed(), main={...pub.fix,snapshot:on(pub.fix.snapshot,'public')};
  const q=plan(main,keysOf(pub.before)), built=build(q,account(q,{network:'public'}),sdk);
  assert.equal(new URL(built.uri).searchParams.get('network_passphrase'),Networks.PUBLIC);
  assert.equal(decode(built.xdr,Networks.PUBLIC).source,q.address);
  assert.equal(built.preview.passphrase,Networks.PUBLIC);
  assert.match(built.preview.notice,/mainnet/i);
  assert.match(built.preview.notice,/review in your wallet/i);
});

test('build refuses the wrong network, source, sequence or an empty plan',()=>{
  const {before,fix}=mixed(), p=plan(fix,keysOf(before));
  assert.throws(()=>build(p,account(p,{network:'public'}),sdk),/network/);
  assert.throws(()=>build(p,account(p,{network:'sample'}),sdk),/network/);
  assert.throws(()=>build(p,account(p,{address:real(9)}),sdk),/source/);
  for(const sequence of ['abc','-1','1.5',4,'9223372036854775807','99999999999999999999'])
    assert.throws(()=>build(p,account(p,{sequence}),sdk),/sequence/,String(sequence));
  assert.equal(decode(build(p,account(p,{sequence:'9223372036854775806'}),sdk).xdr).sequence,'9223372036854775807');
  const fictional={...fix,snapshot:{...fix.snapshot,network:'sample'}}, s=plan(fictional,keysOf(before));
  assert.throws(()=>build(s,account(s),sdk),/network/,'sample accounts never get a transaction');
  assert.throws(()=>build(p,account(p),{}),/Stellar library/);

  const laptop=on(customPolicy([1,1,1],1,2,2)), [move]=fixes(laptop,[0,0,1],keysOf(laptop));
  assert.deepEqual(move.changes.map(c=>c.type),['move']);
  const m=plan(move,keysOf(laptop));
  assert.deepEqual(m.operations,[]);
  assert.equal(m.physical.length,1);
  assert.match(m.physical[0].text,/physical step.*no transaction/);
  assert.throws(()=>build(m,account(m),sdk),/no transaction/);
});

test('placeholder signers are rejected until replaced with a real G address',()=>{
  const snapshot=on(sample()), [fix]=fixes(snapshot,undefined,keysOf(snapshot));
  const add=fix.changes[0];
  assert.equal(add.placeholder,true);
  assert.throws(()=>plan(fix,keysOf(snapshot)),/real G address/);
  const sneaky={...fix,changes:[{...add,placeholder:false}]};
  assert.throws(()=>plan(sneaky,keysOf(snapshot)),/real G address/,'a fictional key stays a placeholder');
  const flagged=replace(fix,add.key,real(43));
  assert.throws(()=>plan({...flagged,changes:[{...flagged.changes[0],placeholder:true}]},keysOf(snapshot)),/real G address/,'a flagged placeholder is never built');
  for(const key of ['GABC',snapshot.address,snapshot.keys[1].key,customPolicy(Array(8).fill(1),1,1,1).keys[7].key,add.key])
    assert.throws(()=>replace(fix,add.key,key),/real G address/,key);
  assert.throws(()=>replace(fix,real(1),real(2)),/No new signer/);

  const done=replace(fix,add.key,real(42));
  assert.deepEqual(fix.changes[0],add,'replace does not mutate');
  assert.equal(done.changes[0].key,real(42));
  assert.equal(done.changes[0].placeholder,false);
  assert.ok(done.snapshot.keys.some(k=>k.key===real(42))&&!done.snapshot.keys.some(k=>k.key===add.key));
  const device=f=>new Map(assess(f.snapshot).signers.map((s,i)=>[s.key,f.devices[i]]));
  assert.equal(device(done).get(real(42)),device(fix).get(add.key),'the new key keeps its device');
  assert.deepEqual(compile(done.snapshot,done.devices),compile(fix.snapshot,fix.devices));
  const p=plan(done,keysOf(snapshot)), tx=decode(build(p,account(p),sdk).xdr);
  assert.deepEqual(tx.operations.map(o=>o.signer),[{ed25519PublicKey:real(42),weight:add.weight}]);
});

test('an illegal intermediate state is rejected even when the end state is legal',()=>{
  // Twenty extra signers: adding before removing would briefly hold twenty-one.
  const keys=Array.from({length:21},(_,i)=>({key:real(i+1),type:'ed25519_public_key',weight:1}));
  const before={address:keys[0].key,network:'test',other:0,limits:{low_threshold:1,med_threshold:2,high_threshold:2},keys};
  const fresh=real(99), gone=keys[20].key;
  const snapshot={...before,keys:[...keys.slice(0,20),{key:fresh,type:'ed25519_public_key',weight:1}]};
  const fix={changes:[{type:'weight',key:gone,from:1,to:0},{type:'add',key:fresh,weight:1}],snapshot,devices:assess(snapshot).signers.map((_,i)=>i)};
  assert.doesNotThrow(()=>assess(snapshot));
  assert.throws(()=>plan(fix,keysOf(before)),/After step 1, the account would be invalid/);
});

test('the held keys must reach the key-change threshold before and after every step',()=>{
  const {before,fix,keys:[a,b,c]}=mixed();
  assert.throws(()=>plan(fix,[c]),/Now, the keys you hold could not approve key changes/);
  assert.throws(()=>plan(fix,[real(5)]),/Unknown available signer/);
  assert.throws(()=>plan(fix,'x'),/Unknown available signer/);
  // a and b hold 4 of weight now, then 3 once a drops to 1: below the new threshold of 4.
  assert.throws(()=>plan(fix,[a,b]),/After step 4, the keys you hold could not approve key changes/);
  assert.doesNotThrow(()=>plan(fix,[a,b,c]));
  assert.ok(keysOf(before).includes(a));
});

test('malformed fixes are rejected',()=>{
  const {before,fix}=mixed(), held=keysOf(before);
  for(const bad of [undefined,{},{...fix,changes:[]},{...fix,changes:[{type:'remove',key:real(1)}]},
    {...fix,changes:[{type:'threshold',field:'bogus',from:1,to:2}]}])
    assert.throws(()=>plan(bad,held),/Unsupported fix/);
  // b is at 2 in the after-state, so a change that sets it to 3 contradicts it.
  const drift={...fix,changes:[...fix.changes,{type:'weight',key:before.keys[1].key,from:1,to:3}]};
  assert.throws(()=>plan(drift,held),/does not match/);
  const master={...fix,changes:[{type:'add',key:before.address,weight:1}]};
  assert.throws(()=>plan(master,held),/real G address/);
});

// Independent replay of decoded set-options, sharing no code with remedy.mjs.
function replay(snapshot,ops){
  const names={lowThreshold:'low_threshold',medThreshold:'med_threshold',highThreshold:'high_threshold'};
  let keys=new Map(snapshot.keys.map(k=>[k.key,k.weight])), limits={...snapshot.limits};
  for(const o of ops){
    assert.equal(o.type,'setOptions');
    if(o.masterWeight!==undefined)keys.set(snapshot.address,o.masterWeight);
    if(o.signer){if(o.signer.weight)keys.set(o.signer.ed25519PublicKey,o.signer.weight);else keys.delete(o.signer.ed25519PublicKey);}
    for(const [sdkName,field] of Object.entries(names))if(o[sdkName]!==undefined)limits[field]=o[sdkName];
  }
  return {...snapshot,limits,keys:[...keys].map(([key,weight])=>({key,type:'ed25519_public_key',weight}))};
}
function rng(seed){
  return()=>{
    seed=seed+0x6D2B79F5|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return((t^t>>>14)>>>0)/4294967296;
  };
}
test('every compiler fix plans, builds and decodes to the compiler after-state',()=>{
  const rand=rng(20261220), pick=n=>Math.floor(rand()*n), seen={built:0,physical:0};
  for(let i=0;i<60;i++){
    const weights=Array.from({length:1+pick(5)},()=>[1,1,2,3,5][pick(5)]);
    const top=weights.reduce((n,w)=>n+w,0)+1, snapshot=on(customPolicy(weights,pick(top),pick(top),pick(top)));
    const devices=weights.map(()=>pick(weights.length)), held=keysOf(snapshot);
    for(const raw of fixes(snapshot,devices,held)){
      const fix=filled(raw), p=plan(fix,held);
      assert.equal(compare(p.after,fix.snapshot).changed,false);
      if(!p.operations.length){seen.physical++;continue;}
      const {xdr,preview}=build(p,account(p),sdk), tx=decode(xdr);
      assert.equal(compare(replay(snapshot,tx.operations),fix.snapshot).changed,false,`layout ${i}`);
      assert.deepEqual(preview.after.report,compile(fix.snapshot,fix.devices));
      seen.built++;
    }
  }
  assert.ok(seen.built>20&&seen.physical>0,JSON.stringify(seen));
});

test('the held keys must keep the low threshold so the account can always act again',()=>{
  // Found in review: lowering B from 2 to 1 leaves total weight 2 under low 3.
  const before=on(customPolicy([2,1],3,2,2)), [b,a]=keysOf(before);
  const snapshot={...before,keys:before.keys.map(k=>k.key===b?{...k,weight:1}:k)};
  const fix={changes:[{type:'weight',key:b,from:2,to:1}],snapshot,devices:[0,1],resolves:[]};
  assert.throws(()=>plan(fix,[a,b]),/After step 1, the keys you hold could not send any transaction/);
});
