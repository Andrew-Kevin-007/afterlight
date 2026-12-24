import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as sdk from '@stellar/stellar-sdk';
import {accountRun} from '../web/account-run.mjs';
import {accountHash,verifierHash,verifier} from '../web/account-deployment.mjs';
import {exposureAt,xlm} from '../web/exposure.mjs';
import {wasRevoked} from '../web/account-transport.mjs';
import {validateAccountReceipt} from '../web/verify-account.mjs';
import {dailyKey,digests,issueGrants,network,unit} from '../web/account-keys.mjs';
import {prove} from '../web/account-proof.mjs';

function snapshot() {
  const at = {ledger:51,time:120n,revision:3n,epoch:7};
  const state = {at,account:{revision:3n,epoch:7,recovery:['On']}};
  const exposure = {at,balance:1000n,daily:100n,left:90n,allowance:999n,first:3,next:6,
    ready:300n,waiting:40n,now:390n};
  const pay = {id:3,amount:300n,ready_time:120n,ready_ledger:51,released:false};
  const pages = [{at,first:3,next:6,payments:[pay,{...pay,id:4,released:true}]},
    {at,first:3,next:6,payments:[{...pay,id:5,amount:40n,ready_ledger:52}]}];
  return {state,exposure,pages};
}

test('budget plus eligible payments counts released and future orders zero times',()=>{
  const data = snapshot(), s = exposureAt(data);
  assert.equal(s.managed,390n);
  assert.equal(s.total,null);
  assert.deepEqual(s.payments.map(p=>p.id),[3,5]);
  assert.equal(s.waiting,40n);
  data.pages[1].payments[0].ready_ledger=51;
  data.pages[1].payments[0].ready_time=121n;
  assert.equal(exposureAt(data).managed,390n);
  data.pages[1].payments[0].ready_time=120n;
  assert.throws(()=>exposureAt(data));
  Object.assign(data.exposure,{ready:340n,waiting:0n,now:430n});
  assert.equal(exposureAt(data).managed,430n);
});

test('contract and account totals distinguish prior approvals during recovery',()=>{
  const data=snapshot();
  Object.assign(data.exposure,{first:6,waiting:0n,ready:0n,now:0n});
  data.pages=[];
  data.state.account.recovery=['Pending'];
  assert.equal(exposureAt(data).total,null);
  data.external=[];
  assert.equal(exposureAt(data).total,0n);
  data.external.push({id:'prior allowance',ledger:51,amount:25n});
  assert.equal(exposureAt(data).total,25n);
  data.external.push({...data.external[0]});
  assert.throws(()=>exposureAt(data));
  data.external=[{id:'other',ledger:50,amount:500n}];
  assert.throws(()=>exposureAt(data));
});

test('allowance, balance and independent approvals bound spending at one ledger',()=>{
  const data=snapshot();
  data.external=[{id:'other',ledger:51,amount:1000n}];
  Object.assign(data.exposure,{allowance:10n,now:10n});
  assert.equal(exposureAt(data).managed,10n);
  assert.equal(exposureAt(data).total,1000n);
  Object.assign(data.exposure,{balance:3n,now:3n});
  assert.equal(exposureAt(data).managed,3n);
  assert.equal(exposureAt(data).total,3n);
  assert.equal(xlm(1000n*unit+1n),'1,000.0000001');
  assert.throws(()=>xlm(-1n));
});

test('missing, cross-epoch, mixed-ledger or inconsistent snapshots fail closed',()=>{
  for(const edit of [
    d=>d.pages.pop(), d=>d.pages.reverse(), d=>d.pages[0].payments[0].id++,
    d=>d.pages[1].at={...d.state.at,revision:2n}, d=>d.state.at={...d.state.at,ledger:50},
    d=>d.state.account.epoch++, d=>d.exposure.left=-1n, d=>d.exposure.daily=0n,
    d=>d.pages[1].payments[0].released=true,d=>d.exposure.ready=0n,
    d=>d.pages[0].payments[0].amount=0n,d=>d.exposure.balance=3.14,
  ]) {
    const data=snapshot();
    edit(data);
    assert.throws(()=>exposureAt(data));
  }
});

test('receipt checks reject duplicate, missing, reordered and wrong-network events before RPC',()=>{
  assert.equal(validateAccountReceipt(accountRun),accountRun);
  assert.ok(Buffer.byteLength(JSON.stringify(accountRun))<16384);
  for(const edit of [
    r=>r.transactions[0].hash=r.transactions[1].hash, r=>r.transactions.pop(),
    r=>r.transactions[3].hash=r.transactions[0].hash, r=>r.transactions.reverse(),
    r=>r.transactions[9].result='success', r=>r.complete=false, r=>r.network=sdk.Networks.PUBLIC,
  ]) {
    const data=structuredClone(accountRun);
    edit(data);
    assert.throws(()=>validateAccountReceipt(data));
  }
  const failed=code=>({diagnosticEventsXdr:[{event:{body:{value:{topics:[
    {type:'scvError',value:{type:'sceContract',contractCode:code}},
  ]}}}}]});
  assert.equal(wasRevoked({}),false);
  assert.equal(wasRevoked(failed(4)),false);
  assert.equal(wasRevoked(failed(5)),true);
});

test('browser and deployment pin the same prover and Testnet module hashes',async()=>{
  const manifest=JSON.parse(readFileSync(new URL('account-deploy.receipt.json',import.meta.url)));
  assert.equal(manifest.network,network);
  assert.equal(manifest.hashes.account,accountHash);
  assert.equal(manifest.hashes.verifier,verifierHash);
  assert.equal(manifest.instances.verifier,verifier);
  const wasm=readFileSync(new URL('../web/pokos_web.wasm',import.meta.url));
  const hash=createHash('sha256').update(wasm).digest('hex');
  const worker=readFileSync(new URL('../web/account-proof-worker.mjs',import.meta.url),'utf8');
  assert.ok(worker.includes(hash));
  assert.deepEqual(WebAssembly.Module.imports(await WebAssembly.compile(wasm)),[]);
  const seed=new Uint8Array(32).fill(1);
  await assert.rejects(prove(new Uint8Array(),seed,new Uint8Array(32)));
  assert.equal(seed.every(byte=>!byte),true);
});

test('real app keys have distinct signed caps, expiries and identifiers',async()=>{
  const daily=await dailyKey(), {contract,owner,asset}=accountRun;
  const digest=digests(sdk,contract,owner,new Uint8Array(32));
  const grants=await issueGrants({daily,asset,count:3,digest,epoch:0,expires:123n});
  assert.equal(new Set(grants.map(g=>Buffer.from(g.id).toString('hex'))).size,3);
  for(const [i,g] of grants.entries()) {
    assert.equal(g.permission.cap,5n*unit);
    assert.equal(g.permission.serial,BigInt(i));
    assert.equal(g.permission.expires,123n);
    assert.equal(g.permit.length,3309);
    assert.deepEqual(digest.permission(g.permission),g.id);
  }
  assert.equal(network,sdk.Networks.TESTNET);
  await assert.rejects(issueGrants({count:1001}));
});

test('payroll receipt checks distinguish the interrupted batch from other runs',async()=>{
  const receipt=JSON.parse(readFileSync(new URL('../web/payroll.receipt.json',import.meta.url)));
  assert.equal(validateAccountReceipt(receipt).transactions.length,14);
  const {payrollHash}=await import('../web/account-deployment.mjs');
  const deploy=JSON.parse(readFileSync(new URL('./payroll-deploy.receipt.json',import.meta.url)));
  assert.equal(payrollHash,deploy.hashes.account);
  const duplicate=structuredClone(receipt);
  duplicate.transactions[8]=duplicate.transactions[6];
  assert.throws(()=>validateAccountReceipt(duplicate));
});
test('recovery request is bound to the receiver and test network',async()=>{
  const {receiver,readKey}=await import('../web/continuity.mjs');
  const a=await receiver(sdk),b=await receiver(sdk);
  assert.equal(readKey(a.request).length,1952);
  assert.throws(()=>readKey({...a.request,network:sdk.Networks.PUBLIC}));
  await assert.rejects(a.resume(b.request));
});

test('standby codes are bounded public account coordinates, never transactions',async()=>{
  const {parseExit}=await import('../web/continuity.mjs');
  const {owner}=accountRun;
  assert.deepEqual(parseExit(sdk,owner+'.100.9007199254740993'),{owner,expiry:100,seq:9007199254740993n});
  for(const code of ['bad.1.2',owner+'.100.2.3',owner+'.4294967295.1',owner+'.0.3',
    owner+'.100.-1',owner+'.100.9223372036854775807',owner+'.100.01',owner+'.1.1e3'])
    assert.throws(()=>parseExit(sdk,code));
});

test('contract lifetime check rejects missing entries and unpinned code',async()=>{
  const {checkLifetime}=await import('../web/account-transport.mjs');
  const {contract,expires}=accountRun;
  const empty={getLedgerEntries:async()=>({entries:[],latestLedger:1})};
  await assert.rejects(checkLifetime(sdk,empty,contract,accountHash,expires),/unavailable/);
  await assert.rejects(checkLifetime(sdk,empty,contract,'0'.repeat(64),expires));
  const altered={getLedgerEntries:async(...keys)=>({latestLedger:1,
    entries:keys.map(key=>({key,liveUntilLedgerSeq:expires+100,value:null,
      val:{value:{val:{value:{executable:{type:'contractExecutableWasm',value:{value:new Uint8Array(32)}}}}}}}))})};
  await assert.rejects(checkLifetime(sdk,altered,contract,accountHash,expires),/inconsistent/);
});

test('storage inspection detects archived rows even when RPC returns their values',async()=>{
  const {contractFootprint,inspectStorage}=await import('../web/account-transport.mjs');
  const code=Uint8Array.of(1,2,3),digest=sdk.hash(code);
  const footprint=contractFootprint(sdk,[[accountRun.contract,Buffer.from(digest).toString('hex')]]);
  const [instance,wasm]=footprint.keys;
  const executable={type:'contractExecutableWasm',value:{value:digest}};
  const entries=[
    {key:wasm,liveUntilLedgerSeq:0,val:{value:{code}}},
    {key:instance,liveUntilLedgerSeq:20,val:{value:{val:{value:{executable}}}}}
  ];
  const server={getLedgerEntries:async()=>({latestLedger:20,entries})};
  const read=()=>inspectStorage(sdk,server,footprint);
  assert.deepEqual((await read()).archived,[wasm]);
  entries[0].liveUntilLedgerSeq=21;
  entries[1].liveUntilLedgerSeq=19;
  assert.deepEqual((await read()).archived,[instance]);
  entries[1].liveUntilLedgerSeq=21;
  assert.deepEqual((await read()).archived,[]);
  entries[0].liveUntilLedgerSeq=0;
  entries[0].val.value.code=Uint8Array.of(1,2,4);
  await assert.rejects(read(),/inconsistent/);
  entries.pop();
  await assert.rejects(read(),/unavailable/);
});

test('uploaded code can be watched without a contract that uses it',async()=>{
  const {contractFootprint,inspectStorage}=await import('../web/account-transport.mjs');
  const code=Uint8Array.of(1,2,3),digest=Buffer.from(sdk.hash(code)).toString('hex');
  const footprint=contractFootprint(sdk,[[null,digest]]);
  assert.deepEqual(footprint.keys.map(k=>k.type),['contractCode']);
  assert.deepEqual(footprint.hashes,[digest]);
  // A shared set lists each contract as two entries and each code-only item as one, in order.
  const mixed=contractFootprint(sdk,[[null,accountHash],[verifier,verifierHash]]);
  assert.deepEqual(mixed.keys.map(k=>k.type),['contractCode','contractData','contractCode']);
  assert.deepEqual(mixed.hashes,[accountHash,verifierHash,verifierHash]);
  const entry={key:footprint.keys[0],liveUntilLedgerSeq:20,val:{value:{code}}};
  const read=()=>inspectStorage(sdk,{getLedgerEntries:async()=>({latestLedger:20,entries:[entry]})},footprint);
  assert.deepEqual((await read()).archived,[]);
  entry.liveUntilLedgerSeq=19;
  assert.deepEqual((await read()).archived,footprint.keys);
  entry.val.value.code=Uint8Array.of(1,2,4);
  await assert.rejects(read(),/inconsistent/);
});
