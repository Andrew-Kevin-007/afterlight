import {hex, network, unit} from './account-keys.mjs';
import {accountHash,legacyHash,payrollHash,verifier} from './account-deployment.mjs';
import {outcomeOf,wasRevoked} from './account-transport.mjs';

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
  let last=0;
  list.forEach((row,i)=>{
    if (i===3) return;
    check(row.result === (list.length!==8 && [2,3].includes(list.length-i) ? 'failed on ledger' : 'success') &&
      typeof row.hash === 'string' && /^[0-9a-f]{64}$/.test(row.hash) && !hashes.has(row.hash) &&
      Number.isSafeInteger(row.ledger) && row.ledger>last);
    check(row.outcome===undefined || row.result==='success' && typeof row.outcome==='string' &&
      row.outcome.length<=4096 && /^[A-Za-z0-9+/]+={0,2}$/.test(row.outcome));
    last=row.ledger;
    hashes.add(row.hash);
  });
  return report;
}

// Testnet RPC drops results after about a week. Horizon keeps the envelope and result code.
async function fromHorizon({TransactionEnvelope,TransactionResult},hash) {
  const response=await fetch('https://horizon-testnet.stellar.org/transactions/'+hash,{
    cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(20000)});
  check(response.ok,response.status===404?'Stellar Testnet has no record of a transaction in this receipt.':
    'Stellar Horizon did not answer. Try again later.');
  const r=await response.json();
  check(typeof r.successful==='boolean');
  return {txHash:r.hash,ledger:r.ledger,status:r.successful?'SUCCESS':'FAILED',
    envelopeXdr:TransactionEnvelope.fromXDR(r.envelope_xdr,'base64'),
    resultXdr:TransactionResult.fromXDR(r.result_xdr,'base64')};
}

// A successful call's result is the hash of its return value and events. Bytes saved in the receipt
// are therefore as good as the ledger's own. Only RPC can explain why a call was refused.
async function included(sdk,server,row) {
  const {xdr}=sdk, success=row.result==='success';
  const recent=await server.getTransaction(row.hash), expired=recent.status==='NOT_FOUND';
  const tx=expired?await fromHorizon(xdr,row.hash):recent;
  check(tx.txHash===row.hash && tx.ledger===row.ledger && tx.status===(success?'SUCCESS':'FAILED'));
  const outer=tx.resultXdr.result;
  const result=outer.type==='txFeeBumpInnerSuccess'?outer.value.result.result:outer;
  check(result.type===(success?'txSuccess':'txFailed'));
  const {type,value}=result.value[0].value;
  if (type!=='invokeHostFunction') return {tx};
  if (!success) return {tx,refused:expired?value.type==='invokeHostFunctionTrapped':wasRevoked(tx)};
  check(value.type==='invokeHostFunctionSuccess' && (row.outcome || !expired),
    'Testnet no longer serves this result and the receipt has no copy.');
  const outcome=row.outcome?xdr.InvokeHostFunctionSuccessPreImage.fromXDR(row.outcome,'base64'):outcomeOf(sdk,tx);
  check(hex(sdk.hash(outcome.toXdr()))===hex(value.value.value));
  return {tx,returnValue:outcome.returnValue,logs:outcome.events};
}

// Reconstruct the operations and check their result events. Local key counts and
// pre-inclusion refusals cannot be independently attested from transaction hashes.
// `stopped` means that recovery came before the waiting payment could be released.
export async function verifyAccountReceipt(input,sdk=globalThis.StellarSdk) {
  const r=validateAccountReceipt(input);
  check(sdk.Networks.TESTNET===network && sdk.Asset.native().contractId(network)===r.asset);
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await server.getNetwork()).passphrase===network);
  const rows=[];
  for (const row of r.transactions) {
    if (!row.hash) continue;
    const {tx,...result}=await included(sdk,server,row);
    const wrapper=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    check(hex(wrapper.hash())===row.hash);
    const inner=wrapper.innerTransaction ?? wrapper;
    const ops=inner.operations;
    if (row.proofBytes!==undefined) {
      const {footprint:f,instructions}=inner.toEnvelope().value.tx.ext.value.resources;
      check(ops[0].func.value.functionName.toString()==='recover' &&
        row.proofBytes===sdk.scValToNative(ops[0].func.value.args[0]).length &&
        (row.instructions===undefined || row.instructions===instructions) &&
        row.writable===f.readWrite.length && row.feeStroops===String(tx.resultXdr.feeCharged));
    }
    rows.push({...result,ledger:row.ledger,source:inner.source,ops,op:ops[0]});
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
  for (const [i,row] of rows.slice(3).entries()) {
    const call=row.op.func.value;
    check(sdk.Address.fromScAddress(call.contractAddress).toString()===r.contract &&
      call.functionName.toString()===methods[i]);
    if (!events[i]) { check(row.refused && epochOf(call)<epoch); continue; }
    const {logs}=row;
    if(events[i]==='settlement'){
      const id=i===5?1:0,paid=i!==4;
      check(sdk.scValToNative(call.args[0])===id&&sdk.scValToNative(row.returnValue)===paid);
      const transfers=logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
      check(transfers.length===Number(paid));
      if(paid){
        const t=transfers[0],{topics,data}=t.body.value;
        check(sdk.StrKey.encodeContract(t.contractId.value)===r.asset&&sdk.scValToNative(topics[1])===r.owner&&
          sdk.scValToNative(topics[2])===r.staff[id]&&sdk.scValToNative(data)===150n*unit);
      }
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
  return {count:rows.length,stopped};
}
