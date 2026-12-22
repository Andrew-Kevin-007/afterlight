import {check, hex, network, unit} from './account-keys.mjs';
import {accountHash,verifier} from './account-deployment.mjs';
import {wasRevoked} from './account-transport.mjs';

export function validateAccountReceipt(report) {
  check(report?.format === 'afterlight-account-v1' && report.network === network && report.complete === true);
  check([report.owner,report.to].every(a=>typeof a==='string' && /^G[A-Z2-7]{55}$/.test(a)) &&
    report.owner !== report.to && /^C[A-Z2-7]{55}$/.test(report.contract) && /^[a-f0-9]{64}$/.test(report.exitHash));
  const list = report.transactions;
  check(Array.isArray(list) && [12,13].includes(list.length) && list[3].code==='tx_bad_auth' &&
    list[3].result==='rejected at submission' && !list[3].hash && !list[3].ledger);
  const hashes = new Set();
  let last=0;
  list.forEach((row,i)=>{
    if (i===3) return;
    check(row.result === ([2,3].includes(list.length-i) ? 'failed on ledger' : 'success') &&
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
  check(setup.source===r.owner && sdk.scValToNative(args[0])===r.owner &&
    sdk.scValToNative(args[6])===verifier && hex(setup.op.func.value.executable.value.value)===accountHash &&
    sdk.scValToNative(setup.tx.returnValue)===r.contract);
  const limits=sdk.scValToNative(args[3]);
  check(limits.length===1 && limits[0][0]===r.asset && limits[0][1]===100n*unit &&
    sdk.scValToNative(args[4])===r.expires && sdk.scValToNative(args[5])===60);
  const lock=rows[2].op;
  check(lock.type==='setOptions' && lock.source===r.owner && lock.masterWeight===0 &&
    [lock.lowThreshold,lock.medThreshold,lock.highThreshold,lock.signer.weight].every(n=>n===1) &&
    hex(lock.signer.preAuthTx)===r.exitHash);
  const methods=['pay','spend','pay','recover','finish','pay','spend','pay'];
  const events=['paid','paid','waiting','recovering','recovered',null,null,'paid'];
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
