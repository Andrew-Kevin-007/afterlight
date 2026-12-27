import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {validateAccountReceipt,verifyAccountReceipt,verifyRecordedRace} from '../web/verify-account.mjs';
import {horizonRecord} from '../web/testnet-read.mjs';
import {accountRun} from '../web/account-run.mjs';
import {hex,network} from '../web/account-keys.mjs';
import {exitTransaction} from '../web/account-transport.mjs';

const {xdr}=sdk;
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const receipt=JSON.parse(read('../web/payroll.receipt.json'));
// Horizon's public records of three recorded runs, saved on 23 December 2026.
const records=JSON.parse(read('fixtures/payroll-horizon.json'));
const standard={receipt:accountRun,records:JSON.parse(read('fixtures/standard-horizon.json'))};
const isolation=JSON.parse(read('fixtures/isolation-run.json'));
const step=name=>{
  const at=receipt.transactions.findIndex(t=>t.step===name);
  assert.ok(at>=0,name);
  return at;
};
const parse=outcome=>xdr.InvokeHostFunctionSuccessPreImage.fromXDR(outcome,'base64');

// Answers from RPC, or none once its history has rolled off. Horizon keeps answering from `rows`.
async function verify(t,{report=receipt,rows=records,rpc=()=>({status:'NOT_FOUND'}),missing=404,network:passphrase=()=>network}={}) {
  const asked=[];
  class Server {
    async getNetwork(){return {passphrase:passphrase()};}
    async getTransaction(hash){return rpc(hash);}
  }
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(options.credentials,'omit');
    const hash=/^https:\/\/horizon-testnet\.stellar\.org\/transactions\/([0-9a-f]{64})$/.exec(url)[1];
    asked.push(hash);
    const row=rows.find(r=>r.hash===hash);
    return row?Response.json(row):new Response('{}',{status:missing});
  });
  try { return {...await verifyAccountReceipt(report,{...sdk,rpc:{...sdk.rpc,Server}}),asked}; }
  finally { t.mock.restoreAll(); }
}
// Copy a run, change some rows of the copy and verify it.
function altered(t,change,run={receipt,records}) {
  const report=structuredClone(run.receipt),rows=structuredClone(run.records);
  const row=name=>{
    const entry=report.transactions.find(r=>r.step===name);
    assert.ok(entry,name);
    return {entry,record:rows.find(r=>r.hash===entry.hash)};
  };
  change(row,rows);
  return verify(t,{report,rows});
}
const refused=(t,change,reason=/does not match Stellar Testnet/,run)=>assert.rejects(altered(t,change,run),reason);
// Rewrite what a call returned or emitted, and make Horizon commit to the forgery as well.
function forge({entry,record},edit) {
  const outcome=parse(entry.outcome),before=hex(sdk.hash(outcome.toXdr()));
  const changed=new xdr.InvokeHostFunctionSuccessPreImage({returnValue:outcome.returnValue,events:outcome.events,...edit(outcome)});
  const bytes=Buffer.from(record.result_xdr,'base64').toString('hex');
  assert.equal(bytes.split(before).length,2);
  record.result_xdr=Buffer.from(bytes.replace(before,hex(sdk.hash(changed.toXdr()))),'hex').toString('base64');
  entry.outcome=changed.toXdr('base64');
}

// Sign nothing: change the call in the public envelope, then use its new hash everywhere.
function rewrite({entry,record},edit) {
  const envelope=xdr.TransactionEnvelope.fromXDR(record.envelope_xdr,'base64');
  edit(envelope.value.tx.operations[0].body.value.hostFunction.value);
  assert.notEqual(envelope.toXdr('base64'),record.envelope_xdr);
  record.envelope_xdr=envelope.toXdr('base64');
  entry.hash=record.hash=hex(sdk.TransactionBuilder.fromXDR(record.envelope_xdr,network).hash());
}
const set=(struct,name,value)=>{struct.value.find(e=>e.key.value.toString()===name).val=value;};
const get=(struct,name)=>struct.value.find(e=>e.key.value.toString()===name);
const u32=xdr.ScVal.scvU32,number=(value,type)=>sdk.nativeToScVal(value,{type});

test('a published receipt still verifies after Testnet RPC drops its history',async t=>{
  const {count,asked}=await verify(t);
  assert.equal(count,13);
  assert.deepEqual(asked,receipt.transactions.filter(r=>r.hash).map(r=>r.hash));
  // The console accepts the same file.
  assert.ok(Buffer.byteLength(read('../web/payroll.receipt.json'))<=32768);
  assert.match(read('../web/lookup.js'),/file\.size > 32768/);
});

test('without saved results an expired receipt is refused, never assumed',async t=>{
  for(const {outcome,step:name} of receipt.transactions)
    if(outcome)await refused(t,row=>{delete row(name).entry.outcome;},/no copy/);
  await refused(t,(_,rows)=>{rows.pop();},/no record/);
  await assert.rejects(verify(t,{rows:[],missing:503}),/did not answer/);
});

test('an outage, a missing record and a mismatch are told apart',async t=>{
  const last=receipt.transactions.at(-1);
  const fails=async(run,reason,row)=>assert.rejects(run,error=>{
    assert.deepEqual([error.reason,error.row],[reason,row]);
    return true;
  });
  const down=()=>{throw TypeError('fetch failed');};
  await fails(verify(t,{rows:[],missing:503}),'unavailable',1);
  await fails(verify(t,{rows:[],missing:429}),'unavailable',1);
  await fails(verify(t,{rpc:down}),'unavailable',1);
  await fails(verify(t,{network:down}),'unavailable',undefined);
  await fails(verify(t,{rows:[]}),'missing',1);
  await fails(altered(t,row=>{delete row(last.step).entry.outcome;}),'missing',receipt.transactions.length);
  await fails(altered(t,row=>{row(last.step).entry.ledger++;}),undefined,receipt.transactions.length);
  await fails(altered(t,()=>{},{receipt:{...receipt,staff:[...receipt.staff].reverse()},records}),undefined,undefined);
});

test('a public record is read once, and every failure to read it says why',async t=>{
  const read=async answer=>{
    const fetch=t.mock.method(globalThis,'fetch',answer);
    try{return await horizonRecord('a'.repeat(64));}
    finally{assert.equal(fetch.mock.callCount(),1);t.mock.restoreAll();}
  };
  assert.deepEqual(await read(async()=>Response.json({ledger:1})),{ledger:1});
  const reason=expected=>error=>error.reason===expected;
  await assert.rejects(read(async()=>new Response('{}',{status:404})),reason('missing'));
  for(const answer of [async()=>new Response('{}',{status:500}),async()=>new Response('<html>'),async()=>{throw TypeError('offline');}])
    await assert.rejects(read(answer),reason('unavailable'));
});

test('a saved result must match the hash that Stellar recorded',async t=>{
  for(const {outcome,step:name} of receipt.transactions) if(outcome) await refused(t,row=>{
    const {entry}=row(name),bytes=Buffer.from(entry.outcome,'base64');
    bytes[bytes.length-1]^=1;
    entry.outcome=bytes.toString('base64');
  });
  await refused(t,row=>{
    const a=row('Pay invoice A').entry,b=row('Pay invoice B during recovery').entry;
    [a.outcome,b.outcome]=[b.outcome,a.outcome];
  });
});

test('a matching hash does not replace the payment and recovery checks',async t=>{
  const yes=xdr.ScVal.scvBool(true),no=xdr.ScVal.scvBool(false);
  const transfers=parse(receipt.transactions[step('Pay invoice A')].outcome).events;
  await refused(t,row=>forge(row('Skip paid invoice A'),()=>({returnValue:yes})));
  await refused(t,row=>forge(row('Skip paid invoice A'),({events})=>({events:[...transfers,...events]})));
  await refused(t,row=>forge(row('Pay invoice B during recovery'),()=>({returnValue:no})));
  await refused(t,row=>forge(row('Pay invoice B during recovery'),()=>({events:transfers})));
  for(const name of receipt.transactions.filter(r=>r.outcome).slice(1).map(r=>r.step))
    await refused(t,row=>forge(row(name),()=>({events:[]})));
  // The contract says it paid, but the token reports no transfer.
  await refused(t,row=>forge(row('Daily key paid 10 XLM'),({events})=>({events:
    events.filter(e=>e.body.value.topics[0].value.toString()!=='transfer')})));
  // An unedited rewrite still passes, so the refusals above come from the edits.
  const report=structuredClone(receipt),rows=structuredClone(records);
  const entry=report.transactions[step('Skip paid invoice A')];
  forge({entry,record:rows.find(r=>r.hash===entry.hash)},()=>({}));
  assert.equal((await verify(t,{report,rows})).count,13);
});

test('a refused request must have failed in the contract under a replaced epoch',async t=>{
  const failed=receipt.transactions.filter(r=>r.result==='failed on ledger');
  assert.equal(failed.length,2);
  for(const {step:name} of failed){
    await refused(t,row=>{row(name).record.successful=true;});
    // The same envelope refused for resources says nothing about the permission.
    await refused(t,row=>{
      const {record}=row(name),bytes=Buffer.from(record.result_xdr,'base64');
      const code=bytes.length-8;
      assert.equal(bytes.readInt32BE(code),-2);
      bytes.writeInt32BE(-3,code);
      record.result_xdr=bytes.toString('base64');
    });
  }
  // Payments belong to the epoch they were made in, before and after the recovery.
  await refused(t,row=>rewrite(row('Daily key paid 10 XLM'),call=>set(call.args[0],'epoch',u32(1))));
  await refused(t,row=>rewrite(row('Replacement key paid 1 XLM'),call=>set(call.args[0],'epoch',u32(0))));
});

test('a refused request must be a complete payment request for a replaced epoch',async t=>{
  // Horizon reports a malformed call as the same failure, so only the request itself can tell them apart.
  for(const [name,at] of [['Old daily key refused',0],['Unused key 1,000 refused',2]]){
    for(const edit of [
      call=>{call.args[at]=xdr.ScVal.scvMap([get(call.args[at],'epoch')]);},
      call=>{call.args.pop();},
      call=>{call.args.push(call.args.at(-1));},
      call=>{call.args[call.args.length-1]=xdr.ScVal.scvBytes(new Uint8Array(3308));},
      call=>set(call.args[at],'epoch',xdr.ScVal.scvVoid()),
      call=>set(call.args[at],'epoch',u32(1)),
      call=>set(call.args[at],'amount',number(0,'i128')),
      call=>set(call.args[at],'to',get(call.args[at],'asset').val),
      call=>set(call.args[at],'asset',get(call.args[at],'to').val),
    ])await refused(t,row=>rewrite(row(name),edit));
    // A field that the checker does not judge may change, so the refusals above come from the edits.
    assert.equal((await altered(t,row=>rewrite(row(name),call=>set(call.args[at],'nonce',number(9,'u64'))))).count,13);
  }
  // An old order says nothing about a permission issued after the recovery.
  await refused(t,row=>rewrite(row('Unused key 1,000 refused'),call=>set(call.args[0],'epoch',u32(1))));
  await refused(t,row=>rewrite(row('Unused key 1,000 refused'),call=>set(call.args[0],'asset',get(call.args[2],'to').val)));
});

test('the permission that moved nothing is the one that paid before',async t=>{
  const [paid,revoked,other]=isolation.receipt.transactions.slice(5).map(r=>r.step);
  assert.deepEqual([paid,other],['App 1 paid 1 XLM','App 2 paid 1 XLM']);
  assert.equal((await altered(t,()=>{},isolation)).count,7);
  // The same app can hold a second permission. Revoking that one leaves the first alive.
  await refused(t,row=>rewrite(row(revoked),call=>set(call.args[0],'serial',number(7,'u64'))),undefined,isolation);
  await refused(t,row=>rewrite(row(other),call=>{
    const {args}=xdr.TransactionEnvelope.fromXDR(row(paid).record.envelope_xdr,'base64')
      .value.tx.operations[0].body.value.hostFunction.value;
    set(call.args[0],'key',get(args[0],'key').val);
  }),undefined,isolation);
});

test('a receipt tells whether the waiting payment could have left before the recovery',async t=>{
  const outcome=async change=>{
    const {count,stopped}=await altered(t,change,standard);
    return [count,stopped];
  };
  assert.deepEqual(await outcome(()=>{}),[11,true]);
  const {ledger}=accountRun.transactions.find(r=>r.step==='Recover with one proof');
  for(const [ready,stopped] of [[ledger+1,true],[ledger,false],[ledger-1,false]])
    assert.deepEqual(await outcome(row=>forge(row('Queue 300 XLM'),({events})=>{
      set(events.find(e=>e.body.value.topics[0].value.toString()==='waiting').body.value.data,'ready_ledger',u32(ready));
    })),[11,stopped]);
  assert.equal((await verify(t)).stopped,false);
});

test('the ledger, the outcome and the result code must all agree',async t=>{
  const last='Replacement key paid 1 XLM',lock='Disable the original key';
  await refused(t,row=>{row(last).entry.ledger++;});
  await refused(t,row=>{row(last).record.successful=false;});
  await refused(t,row=>{row(last).record.successful='true';});
  await refused(t,row=>{
    const {record}=row(lock),bytes=Buffer.from(record.result_xdr,'base64');
    assert.equal(bytes.readInt32BE(8),0);
    bytes.writeInt32BE(-1,8);
    record.result_xdr=bytes.toString('base64');
  });
});

test('recent history needs the exact revoked-permission error',async t=>{
  const answer=code=>hash=>{
    const row=receipt.transactions.find(r=>r.hash===hash),record=records.find(r=>r.hash===hash);
    const outcome=row.outcome&&parse(row.outcome);
    return {txHash:hash,ledger:row.ledger,status:record.successful?'SUCCESS':'FAILED',
      envelopeXdr:xdr.TransactionEnvelope.fromXDR(record.envelope_xdr,'base64'),
      resultXdr:xdr.TransactionResult.fromXDR(record.result_xdr,'base64'),
      returnValue:outcome?.returnValue,resultMetaXdr:{value:{operations:[{events:outcome?.events??[]}]}},
      diagnosticEventsXdr:record.successful?[]:[{event:{body:{value:{topics:[
        {type:'scvError',value:{type:'sceContract',contractCode:code}}]}}}}]};
  };
  const {count,asked}=await verify(t,{rpc:answer(5)});
  assert.deepEqual([count,asked],[13,[]]);
  await assert.rejects(verify(t,{rpc:answer(4)}));
  // Receipts saved before results were copied keep working while RPC has them.
  const older=structuredClone(receipt);
  for(const row of older.transactions)delete row.outcome;
  assert.equal((await verify(t,{report:older,rpc:answer(5)})).count,13);
});

test('saved results are bounded base64 on successful rows only',()=>{
  const at=step('Daily key paid 10 XLM');
  for(const outcome of ['','%%%%',42,null,'A'.repeat(4100),{}]){
    const report=structuredClone(receipt);
    report.transactions[at].outcome=outcome;
    assert.throws(()=>validateAccountReceipt(report));
  }
  const report=structuredClone(receipt);
  report.transactions.find(r=>r.result==='failed on ledger').outcome='AAAA';
  assert.throws(()=>validateAccountReceipt(report));
});

test('payroll_evidence_extracts_metering_from_the_envelope_and_timing_from_stellar',async t=>{
  const rows=structuredClone(records);
  rows[8].created_at='2026-12-22T20:33:12Z';
  rows[9].created_at='2026-12-22T20:34:07Z';
  const report=structuredClone(receipt);
  // The dashboard must disregard all unverified captions, clocks and budgets.
  report.transactions[9].step='Another invoice';
  report.transactions[9].feeStroops='0';
  report.snapshots=[];
  const {payroll}=await verify(t,{report,rows});
  assert.equal(payroll.complete,true);
  assert.equal(payroll.secondsBeforeActivation,55);
  assert.deepEqual(payroll.duringRecovery,[1]);
  assert.equal(payroll.fees,'3131869');
  assert.deepEqual(payroll.proof,{bytes:96477,instructions:363239378,writable:1});
  assert.equal(payroll.timeline[8].label,'Invoice B · 150 XLM');
  delete rows[8].created_at;
  assert.equal((await verify(t,{report,rows})).payroll.secondsBeforeActivation,null);
});

// Synthetic variation on the public Horizon fixture. No signing, submission or
// generated records on disk. A second source pays B and the operator skips B.
function relayed(){
  const report=structuredClone(receipt),rows=structuredClone(records);
  const editEnvelope=(entry,record,change)=>{
    const envelope=xdr.TransactionEnvelope.fromXDR(record.envelope_xdr,'base64');
    change(envelope.value.tx);
    record.envelope_xdr=envelope.toXdr('base64');
    entry.hash=record.hash=hex(sdk.TransactionBuilder.fromXDR(record.envelope_xdr,network).hash());
  };
  report.exit=report.to;
  const setup=sdk.TransactionBuilder.fromXDR(rows[1].envelope_xdr,network);
  const sequence=(setup.innerTransaction??setup).sequence;
  const hash=exitTransaction(sdk,report.owner,sequence,report.exit,report.expires).hash();
  report.exitHash=hex(hash);
  editEnvelope(report.transactions[2],rows[2],tx=>{tx.operations[0].body.value.signer.key.preAuthTx.value=hash;});
  const attempt=report.transactions[9],original=structuredClone(rows[8]);
  const independent={ledger:original.ledger,invoice:1,outcome:attempt.outcome};
  editEnvelope(independent,original,tx=>{
    tx.sourceAccount=xdr.TransactionEnvelope.fromXDR(rows[10].envelope_xdr,'base64').value.tx.sourceAccount;
  });
  rows.push(original);
  report.independentSettlements=[independent];
  attempt.ledger=rows[8].ledger=original.ledger+1;
  Object.assign(attempt,{invoice:1,paid:false});
  forge({entry:attempt,record:rows[8]},()=>{
    const skipped=parse(report.transactions[8].outcome);
    skipped.events[0].body.value.topics[1]=u32(1);
    return {events:skipped.events,returnValue:skipped.returnValue};
  });
  return {report,rows};
}

test('a_skipped_operator_call_needs_the_separate_transfer_for_full_verification',async t=>{
  const run=relayed();
  const {count,payroll}=await verify(t,run);
  assert.equal(count,14);
  assert.equal(payroll.complete,true);
  assert.deepEqual(payroll.external,[1]);
  assert.deepEqual(payroll.timeline[8].replay,{
    authority:'Frozen',invoices:['Paid','Paid'],delivered:300,transferred:150,
  });
  assert.equal(payroll.timeline[9].replay.transferred,0);
  assert.equal(payroll.timeline[9].replay.delivered,300);
  assert.equal(payroll.timeline.at(-1).replay.authority,'New key');
  assert.deepEqual(payroll.duringRecovery,[1]);
  assert.deepEqual(payroll.timeline.slice(8,10).map(t=>t.label),['Separate relay · B · 150 XLM','Invoice B · skipped, 0 XLM']);
  delete run.report.independentSettlements;
  const partial=await verify(t,run);
  assert.equal(partial.payroll.complete,false);
  assert.ok(partial.payroll.timeline.every(row=>!row.replay));
  assert.deepEqual(partial.payroll.missing,[1]);
  assert.deepEqual(partial.payroll.duringRecovery,[]);
  delete run.report.exit;
  await assert.rejects(verify(t,run));
});

test('a_separate_payment_cannot_be_relabelled_repeated_or_moved_across_recovery',async t=>{
  for(const change of [
    r=>{r.exit=r.staff[0];},
    r=>{r.transactions[9].paid=true;},
    r=>{r.independentSettlements[0].invoice=0;},
    r=>{r.independentSettlements.push(r.independentSettlements[0]);},
    r=>{r.independentSettlements[0].outcome=r.transactions[6].outcome;},
    r=>{r.independentSettlements[0].ledger++;},
    r=>{r.independentSettlements[0].hash=r.transactions[9].hash;},
  ]){
    const run=relayed();
    change(run.report);
    await assert.rejects(verify(t,run));
  }
  const {report,rows}=relayed();
  report.independentSettlements[0].ledger=rows.at(-1).ledger=report.transactions[7].ledger;
  const {payroll}=await verify(t,{report,rows});
  assert.equal(payroll.complete,true);
  assert.ok(payroll.timeline.every(row=>!row.replay));
  assert.deepEqual(payroll.duringRecovery,[],'A shared ledger cannot establish order by itself.');
});

test('two_relay_calls_in_one_ledger_require_distinct_sources_and_one_transfer',async t=>{
  const report=JSON.parse(read('../web/race.receipt.json'));
  const rows=JSON.parse(read('fixtures/race-horizon.json'));
  class Server {
    async getNetwork(){return {passphrase:network};}
    async getTransaction(){return {status:'NOT_FOUND'};}
  }
  t.mock.method(globalThis,'fetch',async url=>Response.json(rows.find(row=>url.endsWith(row.hash))));
  const run=r=>verifyRecordedRace({...sdk,rpc:{...sdk.rpc,Server}},r);
  const [a,b]=await run(report);
  assert.equal(a.ledger,b.ledger);
  assert.notEqual(a.source,b.source);
  assert.deepEqual([a.paid,b.paid],[false,true]);
  for(const edit of [
    r=>r.attempts.pop(),
    r=>{r.attempts[0]=r.attempts[1];},
    r=>{r.identity.staff=[r.identity.owner];},
    r=>{r.attempts[0].outcome=r.attempts[1].outcome;},
    r=>{r.attempts[1].ledger++;},
  ]){
    const copy=structuredClone(report);
    edit(copy);
    await assert.rejects(run(copy));
  }
});
