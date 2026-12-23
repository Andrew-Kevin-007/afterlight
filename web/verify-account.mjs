import {check, hex, network, unit} from './account-keys.mjs';
import {accountHash,legacyHash,payrollHash,verifier} from './account-deployment.mjs';
import {wasRevoked} from './account-transport.mjs';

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
    last=row.ledger;
    hashes.add(row.hash);
  });
  return report;
}

// Reconstruct the operations and check their result events. Local key counts and
// pre-inclusion refusals cannot be independently attested from transaction hashes.
export async function verifyAccountReceipt(input,sdk=globalThis.StellarSdk) {
  const r=validateAccountReceipt(input);
  check(sdk.Networks.TESTNET===network && sdk.Asset.native().contractId(network)===r.asset);
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await server.getNetwork()).passphrase===network);
  const rows=[];
  for (const row of r.transactions) {
    if (!row.hash) continue;
    const tx=await server.getTransaction(row.hash);
    check(tx.txHash===row.hash && tx.ledger===row.ledger &&
      tx.status===(row.result==='success'?'SUCCESS':'FAILED'));
    const wrapper=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    check(hex(wrapper.hash())===row.hash);
    const inner=wrapper.innerTransaction ?? wrapper;
    const ops=inner.operations;
    if (row.proofBytes!==undefined) {
      const f=inner.toEnvelope().value.tx.ext.value.resources.footprint;
      check(ops[0].func.value.functionName.toString()==='recover' &&
        row.proofBytes===sdk.scValToNative(ops[0].func.value.args[0]).length &&
        row.writable===f.readWrite.length && row.feeStroops===String(tx.resultXdr.feeCharged));
    }
    rows.push({tx,source:inner.source,ops,op:ops[0]});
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
    sdk.scValToNative(setup.tx.returnValue)===r.contract);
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
  for (const [i,row] of rows.slice(3).entries()) {
    const call=row.op.func.value;
    check(sdk.Address.fromScAddress(call.contractAddress).toString()===r.contract &&
      call.functionName.toString()===methods[i]);
    if (!events[i]) { check(wasRevoked(row.tx)); continue; }
    const logs=row.tx.resultMetaXdr.value.operations[0].events;
    if(events[i]==='settlement'){
      const id=i===5?1:0,paid=i!==4;
      check(sdk.scValToNative(call.args[0])===id&&sdk.scValToNative(row.tx.returnValue)===paid);
      const transfers=logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
      check(transfers.length===Number(paid));
      if(paid){
        const t=transfers[0],{topics,data}=t.body.value;
        check(sdk.StrKey.encodeContract(t.contractId.value)===r.asset&&sdk.scValToNative(topics[1])===r.owner&&
          sdk.scValToNative(topics[2])===r.staff[id]&&sdk.scValToNative(data)===150n*unit);
      }
    }
    if(guard&&i>=1){
      const permission=sdk.scValToNative(call.args[0]);
      const first=sdk.scValToNative(rows[4].op.func.value.args[0]);
      check(permission.cap===5n*unit&&permission.asset===r.asset&&
        (hex(permission.key)===hex(first.key))===(i!==3));
      if(i===2)check(sdk.scValToNative(row.tx.returnValue)===false &&
        sdk.scValToNative(call.args[2]).amount===6n*unit &&
        !logs.some(e=>e.body.value.topics[0]?.value?.toString()==='transfer'));
    }
    check(logs.some(e=>e.contractId && sdk.StrKey.encodeContract(e.contractId.value)===r.contract &&
      e.body.value.topics[0].value.toString()===events[i]));
    if (events[i]==='paid' || events[i]==='released') {
      const transfer=logs.find(e=>e.contractId && sdk.StrKey.encodeContract(e.contractId.value)===r.asset &&
        e.body.value.topics[0].value.toString()==='transfer');
      const {topics,data}=transfer.body.value;
      check(sdk.scValToNative(topics[1])===r.owner && sdk.scValToNative(topics[2])===r.to &&
        sdk.scValToNative(data)===(i===0?10n:events[i]==='released'?300n:1n)*unit);
    }
    if (events[i]==='waiting') check(sdk.scValToNative(call.args[0]).amount===300n*unit);
  }
  return rows.length;
}
