import {hex, network, unit} from './account-keys.mjs';
import {accountHash,legacyHash,payrollHash,verifier} from './account-deployment.mjs';
import {exitTransaction,outcomeOf,wasRevoked} from './account-transport.mjs';
import {answered,failure,horizonRecord} from './testnet-read.mjs';

function check(ok, reason = 'The receipt is incomplete or does not match Stellar Testnet.') {
  if (!ok) throw Error(reason);
}

export function validateAccountReceipt(report) {
  check(report?.format === 'afterlight-account-v1' && report.network === network && report.complete === true);
  check([report.owner,report.to].every(a=>typeof a==='string' && /^G[A-Z2-7]{55}$/.test(a)) &&
    report.owner !== report.to && /^C[A-Z2-7]{55}$/.test(report.contract) && /^[a-f0-9]{64}$/.test(report.exitHash));
  const list = report.transactions;
  check(Array.isArray(list) && [8,12,13,14].includes(list.length) && list[3].code==='tx_bad_auth' &&
    list[3].result==='rejected at submission' && !list[3].hash && !list[3].ledger);
  const hashes = new Set();
  const validRecord=row=>{
    check(typeof row.hash==='string' && /^[0-9a-f]{64}$/.test(row.hash) && !hashes.has(row.hash) &&
      Number.isSafeInteger(row.ledger) && row.ledger>0);
    check(row.outcome===undefined || typeof row.outcome==='string' &&
      row.outcome.length<=4096 && /^[A-Za-z0-9+/]+={0,2}$/.test(row.outcome));
    hashes.add(row.hash);
  };
  let last=0;
  list.forEach((row,i)=>{
    if (i===3) return;
    validRecord(row);
    check(row.result === (list.length!==8 && [2,3].includes(list.length-i) ? 'failed on ledger' : 'success') &&
      row.ledger>last && (row.result==='success'||row.outcome===undefined));
    last=row.ledger;
  });
  if(report.exit!==undefined||report.independentSettlements!==undefined){
    check(list.length===14&&typeof report.exit==='string'&&/^G[A-Z2-7]{55}$/.test(report.exit));
    const extra=report.independentSettlements===undefined?[]:report.independentSettlements;
    check(Array.isArray(extra)&&extra.length<=2&&new Set(extra.map(r=>r.invoice)).size===extra.length);
    for(const row of extra){
      validRecord(row);
      check([0,1].includes(row.invoice)&&row.ledger>=list[1].ledger&&row.ledger<=list[row.invoice?9:6].ledger);
    }
  }
  return report;
}

// Testnet RPC drops results after about a week. Horizon keeps the envelope and result code.
async function fromHorizon({TransactionEnvelope,TransactionResult},hash) {
  const r=await horizonRecord(hash);
  check(typeof r.successful==='boolean');
  return {txHash:r.hash,ledger:r.ledger,status:r.successful?'SUCCESS':'FAILED',createdAt:Date.parse(r.created_at)/1000,
    envelopeXdr:TransactionEnvelope.fromXDR(r.envelope_xdr,'base64'),
    resultXdr:TransactionResult.fromXDR(r.result_xdr,'base64')};
}

// A successful call's result is the hash of its return value and events. Bytes saved in the receipt
// are therefore as good as the ledger's own. Only RPC can explain why a call was refused.
export async function included(sdk,server,row) {
  const {xdr}=sdk, success=row.result==='success';
  const recent=await answered(server.getTransaction(row.hash)), expired=recent.status==='NOT_FOUND';
  const tx=expired?await fromHorizon(xdr,row.hash):recent;
  check(tx.txHash===row.hash && tx.ledger===row.ledger && tx.status===(success?'SUCCESS':'FAILED'));
  const outer=tx.resultXdr.result;
  const result=outer.type==='txFeeBumpInnerSuccess'?outer.value.result.result:outer;
  check(result.type===(success?'txSuccess':'txFailed'));
  const {type,value}=result.value[0].value;
  if (type!=='invokeHostFunction') return {tx};
  if (!success) return {tx,refused:expired?value.type==='invokeHostFunctionTrapped':wasRevoked(tx),expired};
  check(value.type==='invokeHostFunctionSuccess');
  if (expired && !row.outcome) throw failure('missing','Testnet no longer serves a result in this receipt, and the receipt has no copy.');
  const outcome=row.outcome?xdr.InvokeHostFunctionSuccessPreImage.fromXDR(row.outcome,'base64'):outcomeOf(sdk,tx);
  check(hex(sdk.hash(outcome.toXdr()))===hex(value.value.value));
  return {tx,returnValue:outcome.returnValue,logs:outcome.events};
}

// A receipt records an operator's attempts. Payment evidence is the token transfer
// plus the pinned account's matching settlement event, whoever submitted the call.
function settlement(sdk,r,row,id){
  const call=row.op.func.value;
  check(row.ops.length===1&&sdk.Address.fromScAddress(call.contractAddress).toString()===r.contract&&
    call.functionName.toString()==='settle'&&call.args.length===1&&sdk.scValToNative(call.args[0])===id);
  const paid=sdk.scValToNative(row.returnValue);
  const events=row.logs.filter(e=>e.contractId&&sdk.StrKey.encodeContract(e.contractId.value)===r.contract&&
    e.body.value.topics[0]?.value?.toString()==='settlement');
  check(events.length===1&&typeof paid==='boolean');
  const event=events[0].body.value;
  check(sdk.scValToNative(event.topics[1])===id&&sdk.scValToNative(event.data).paid===paid);
  const transfers=row.logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
  check(transfers.length===Number(paid));
  if(paid){
    const t=transfers[0],{topics,data}=t.body.value;
    check(sdk.StrKey.encodeContract(t.contractId.value)===r.asset&&sdk.scValToNative(topics[1])===r.owner&&
      sdk.scValToNative(topics[2])===r.staff[id]&&sdk.scValToNative(data)===150n*unit);
  }
  return paid;
}

// Each source must independently submit the same fixed 150 XLM row.
// The return value, settlement event and native transfer must all agree.
export async function verifyRecordedRace(sdk,{identity,attempts}){
  check(identity.asset===sdk.Asset.native().contractId(network)&&attempts.length===2);
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await answered(server.getNetwork())).passphrase===network);
  const rows=await Promise.all(attempts.map(async row=>{
    check(/^[0-9a-f]{64}$/.test(row.hash)&&row.outcome?.length<=4096);
    return included(sdk,server,{...row,result:'success'});
  }));
  return raceResults(sdk,identity,rows);
}

export function verifyRace(sdk,identity,attempts){
  const rows=attempts.map(tx=>{
    const outcome=outcomeOf(sdk,tx);
    const result=tx.resultXdr.result;
    const innerResult=result.type==='txFeeBumpInnerSuccess'?result.value.result.result:result;
    check(innerResult.type==='txSuccess');
    const opResult=innerResult.value[0].value;
    check(opResult.type==='invokeHostFunction'&&opResult.value.type==='invokeHostFunctionSuccess'&&
      hex(sdk.hash(outcome.toXdr()))===hex(opResult.value.value.value));
    return {tx,returnValue:outcome.returnValue,logs:outcome.events};
  });
  return raceResults(sdk,identity,rows);
}

function raceResults(sdk,identity,attempts){
  check(attempts.length===2&&identity.staff.length===1);
  const results=attempts.map(({tx,returnValue,logs})=>{
    check(tx.status==='SUCCESS'&&Number.isSafeInteger(tx.ledger)&&tx.ledger>0);
    const envelope=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    const hash=hex(envelope.hash());
    check(hash===tx.txHash);
    const inner=envelope.innerTransaction??envelope;
    const ops=inner.operations;
    const paid=settlement(sdk,identity,{ops,op:ops[0],returnValue,logs},0);
    return {hash,source:inner.source,paid,ledger:tx.ledger,fee:tx.resultXdr.feeCharged};
  });
  check(results[0].source!==results[1].source&&results[0].hash!==results[1].hash);
  check(results.filter(r=>r.paid).length===1);
  check(results.find(r=>r.paid).ledger<=results.find(r=>!r.paid).ledger);
  return results;
}

function payrollEvidence(rows,originals,external){
  const recovery=rows[6],activation=rows[9];
  const timeline=rows.map(({ledger,hash,createdAt,feeStroops},index)=>({
    hash,ledger,createdAt,feeStroops,
    label:['Accounts created','Payroll approved','Original key disabled','Daily payment · 10 XLM',
      'App payment · 1 XLM',null,'Recovery started',null,null,'Replacement activated',
      'Old daily request failed','Old app request failed','Replacement paid 1 XLM'][index],
  }));
  for(const [index,id] of [[5,0],[7,0],[8,1]]){
    timeline[index].label='Invoice '+(id?'B':'A')+(originals[id]===rows[index]?' · 150 XLM':' · skipped, 0 XLM');
  }
  for(const id of external){
    const {hash,ledger,createdAt,feeStroops}=originals[id];
    timeline.push({hash,ledger,createdAt,feeStroops,label:'Separate relay · '+(id?'B':'A')+' · 150 XLM'});
  }
  timeline.sort((a,b)=>a.ledger-b.ledger);
  const missing=[0,1].filter(id=>!originals[id]);
  // Reconstruct only the checked operations. Never trust a receipt's client snapshots.
  // Skip playback when the original transfer or the order of two calls is unknown.
  const ordered=!missing.length&&timeline.every((row,i)=>!i||timeline[i-1].ledger<row.ledger);
  if(ordered){
    for(const step of timeline){
      const at=step.ledger;
      const paid=originals.map(row=>row.ledger<=at);
      step.replay={
        authority:at<rows[1].ledger?'Setup':at<rows[2].ledger?'Lock pending':
          at<recovery.ledger?'Daily key':at<activation.ledger?'Frozen':'New key',
        invoices:paid.map(sent=>sent?'Paid':at<rows[1].ledger?'Pending':'Approved'),
        delivered:paid.filter(Boolean).length*150,
        transferred:originals.some(row=>row.ledger===at)?150:0,
      };
    }
  }
  // Equal ledger numbers do not establish transaction order. Claim timing only
  // when the transfer is strictly between the two recovery ledgers.
  const duringRecovery=[0,1].filter(id=>originals[id]?.ledger>recovery.ledger&&originals[id].ledger<activation.ledger);
  const secondsBeforeActivation=activation.createdAt&&originals[1]?.createdAt?
    activation.createdAt-originals[1].createdAt:null;
  return {complete:!missing.length,missing,external,duringRecovery,timeline,
    secondsBeforeActivation:duringRecovery.includes(1)&&Number.isSafeInteger(secondsBeforeActivation)&&secondsBeforeActivation>0?
      secondsBeforeActivation:null,
    proof:recovery.proof,fees:timeline.reduce((fee,t)=>fee+BigInt(t.feeStroops),0n).toString(),
    diagnostics:!rows[10].expired&&!rows[11].expired};
}

// Reconstruct the operations and check their result events. Local key counts and
// pre-inclusion refusals cannot be independently attested from transaction hashes.
// An error with a `reason` says that Stellar could not settle the question. Any other error is a
// mismatch, and `row` counts the transaction that differs when a single one does.
// `stopped` means that recovery came before the waiting payment could be released.
export async function verifyAccountReceipt(input,sdk=globalThis.StellarSdk,onProgress) {
  const r=validateAccountReceipt(input);
  check(sdk.Networks.TESTNET===network && sdk.Asset.native().contractId(network)===r.asset);
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await answered(server.getNetwork())).passphrase===network);
  let matched=0;
  const extra=r.independentSettlements??[],total=r.transactions.length-1+extra.length;
  async function read(row) {
    const {tx,...result}=await included(sdk,server,row);
    const wrapper=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    check(hex(wrapper.hash())===row.hash);
    const inner=wrapper.innerTransaction ?? wrapper;
    const ops=inner.operations;
    let proof;
    if (ops[0].func?.value?.functionName?.toString()==='recover') {
      const {footprint:f,instructions}=inner.toEnvelope().value.tx.ext.value.resources;
      proof={bytes:sdk.scValToNative(ops[0].func.value.args[0]).length,instructions,writable:f.readWrite.length};
    }
    if(row.proofBytes!==undefined){
      check(proof && row.proofBytes===proof.bytes &&
        (row.instructions===undefined || row.instructions===proof.instructions) &&
        row.writable===proof.writable && row.feeStroops===String(tx.resultXdr.feeCharged));
    }
    onProgress?.(++matched,total);
    // RPC may encode seconds as a decimal string even when SDK declarations
    // say number. Treat missing timestamps as unavailable, never as epoch zero.
    const createdAt=Number(tx.createdAt);
    return {...result,ledger:row.ledger,hash:row.hash,createdAt:Number.isSafeInteger(createdAt)&&createdAt>0&&createdAt<1e11?createdAt:null,
      proof,feeStroops:String(tx.resultXdr.feeCharged),source:inner.source,sequence:inner.sequence,ops,op:ops[0]};
  }
  // Bound parallel requests and preserve receipt order, including which row
  // first disagreed. Wait for each group before making any more requests.
  const rows=[];
  for(let start=0;start<r.transactions.length;start+=3){
    const group=r.transactions.slice(start,start+3);
    const results=await Promise.allSettled(group.map(row=>row.hash?read(row):null));
    for(const [i,result] of results.entries()){
      if(result.status==='rejected')throw Object.assign(result.reason,{row:start+i+1});
      if(result.value)rows.push(result.value);
    }
  }
  check(rows[0].ops.some(o=>o.type==='createAccount' && o.destination===r.owner));
  check(rows.slice(1).every(x=>x.ops.length===1));
  const setup=rows[1], args=setup.op.func.value.constructorArgs;
  const guard=rows.length===7;
  const wasm=hex(setup.op.func.value.executable.value.value);
  const payroll=rows.length===13;
  if(payroll){
    check(wasm===payrollHash&&args.length===9&&sdk.scValToNative(args[7])===false);
    const lines=sdk.scValToNative(args[8]);
    check(lines.length===2&&Array.isArray(r.staff)&&r.staff.length===2&&
      new Set([r.owner,r.to,...r.staff]).size===4&&
      lines.every(([dest,value],i)=>dest===r.staff[i]&&value===150n*unit));
  }else check(!r.staff&&(wasm===legacyHash ? !guard&&args.length===7 :
    wasm===accountHash&&args.length===8&&sdk.scValToNative(args[7])===guard));
  check(setup.source===r.owner && sdk.scValToNative(args[0])===r.owner &&
    sdk.scValToNative(args[6])===verifier &&
    sdk.scValToNative(setup.returnValue)===r.contract);
  const limits=sdk.scValToNative(args[3]);
  check(limits.length===1 && limits[0][0]===r.asset && limits[0][1]===100n*unit &&
    sdk.scValToNative(args[4])===r.expires && sdk.scValToNative(args[5])===60);
  const lock=rows[2].op;
  check(lock.type==='setOptions' && lock.source===r.owner && lock.masterWeight===0 &&
    [lock.lowThreshold,lock.medThreshold,lock.highThreshold,lock.signer.weight].every(n=>n===1) &&
    hex(lock.signer.preAuthTx)===r.exitHash);
  if(r.exit!==undefined)check(r.exit!==r.owner&&hex(exitTransaction(sdk,r.owner,setup.sequence,r.exit,r.expires).hash())===r.exitHash);
  const methods=guard?['pay','spend','spend','spend']:['pay','spend','pay','recover','finish','pay','spend','pay'];
  const events=guard?['paid','paid','revoked','paid']:['paid','paid','waiting','recovering','recovered',null,null,'paid'];
  if(payroll){
    methods.splice(2,2,'settle','recover','settle','settle');
    events.splice(2,2,'settlement','recovering','settlement','settlement');
  }
  if (rows.length===12) {
    methods.splice(3,0,'release');
    events.splice(3,0,'released');
  }
  // The newest epoch that a complete payment request names. The pinned contract refuses every older one.
  const epochOf=call=>{
    const args=call.args.map(a=>sdk.scValToNative(a)), spend=call.functionName.toString()==='spend';
    const parts=spend?[args[0],args[2]]:[args[0]], order=parts.at(-1);
    check(args.length===(spend?4:2) && args.at(-1)?.length===3309 && order?.to===r.to && order.amount>0n &&
      parts.every(p=>Number.isInteger(p?.epoch) && p.asset===r.asset));
    return Math.max(...parts.map(p=>p.epoch));
  };
  let epoch=0, releasable, stopped=false;
  const originals=[],external=[];
  for (const [i,row] of rows.slice(3).entries()) {
    const call=row.op.func.value;
    check(sdk.Address.fromScAddress(call.contractAddress).toString()===r.contract &&
      call.functionName.toString()===methods[i]);
    if (!events[i]) { check(row.refused && epochOf(call)<epoch); continue; }
    const {logs}=row;
    if(events[i]==='settlement'){
      const id=i===5?1:0,paid=settlement(sdk,r,row,id);
      const claim=r.transactions[i+4];
      check((claim.invoice===undefined||claim.invoice===id)&&(claim.paid===undefined||claim.paid===paid));
      // Legacy receipts require the original pay/skip/pay sequence. A shared run
      // can skip the first attempt too if a separate payer got there first.
      check(i===4?!paid:r.exit!==undefined||paid);
      if(paid)originals[id]=row;
      continue;
    }
    if(guard&&i>=1){
      // The permission that paid is the one that gets revoked. The last payment belongs to another app's key.
      const permission=sdk.scValToNative(call.args[0]), paid=rows[4].op.func.value.args[0];
      check(permission.cap===5n*unit&&permission.asset===r.asset&&(i===3?
        hex(permission.key)!==hex(sdk.scValToNative(paid).key):call.args[0].toXdr('hex')===paid.toXdr('hex')));
      if(i===2)check(sdk.scValToNative(row.returnValue)===false &&
        sdk.scValToNative(call.args[2]).amount===6n*unit &&
        !logs.some(e=>e.body.value.topics[0]?.value?.toString()==='transfer'));
    }
    const event=logs.find(e=>e.contractId && sdk.StrKey.encodeContract(e.contractId.value)===r.contract &&
      e.body.value.topics[0].value.toString()===events[i]);
    check(event);
    if (events[i]==='recovering') {
      epoch=sdk.scValToNative(event.body.value.data).epoch;
      stopped=row.ledger<releasable;
    }
    if (events[i]==='paid') check(epochOf(call)===epoch);
    if (events[i]==='paid' || events[i]==='released') {
      const transfer=logs.find(e=>e.contractId && sdk.StrKey.encodeContract(e.contractId.value)===r.asset &&
        e.body.value.topics[0].value.toString()==='transfer');
      check(transfer);
      const {topics,data}=transfer.body.value;
      check(sdk.scValToNative(topics[1])===r.owner && sdk.scValToNative(topics[2])===r.to &&
        sdk.scValToNative(data)===(i===0?10n:events[i]==='released'?300n:1n)*unit);
    }
    if (events[i]==='waiting') {
      check(sdk.scValToNative(call.args[0]).amount===300n*unit);
      releasable=sdk.scValToNative(event.body.value.data).ready_ledger;
    }
  }
  if(!payroll)return {count:rows.length,stopped};
  for(const record of extra){
    const id=record.invoice;
    const row=await read({...record,result:'success'});
    check(!originals[id]&&settlement(sdk,r,row,id)&&row.source!==rows[id?8:5].source);
    originals[id]=row;
    external.push(id);
  }
  return {count:total,stopped,payroll:payrollEvidence(rows,originals,external)};
}
