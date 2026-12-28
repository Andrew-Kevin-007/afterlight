import {check,hex,network,unit} from './account-keys.mjs';
import {payrollHash,verifier} from './account-deployment.mjs';
import {exitTransaction} from './account-transport.mjs';
import {included} from './verify-account.mjs';
import {answered} from './testnet-read.mjs';

// Verify selected ledger records only. HTTP responses, the pre-inclusion refusal,
// device identities and the absence of intervening calls cannot be proven here.
export async function verifyService(sdk,receipt){
  const {identity:r,events}=receipt;
  const decode=sdk.scValToNative;
  check(receipt.format==='afterlight-agent-v1'&&receipt.network===network&&
    sdk.Networks.TESTNET===network&&r.asset===sdk.Asset.native().contractId(network));
  check(Array.isArray(events)&&events.length===8&&events[3].result==='rejected at submission'&&
    !events[3].hash&&!events[3].ledger);
  const rows=events.filter((_,i)=>i!==3);
  check(rows.every((e,i)=>e.result==='success'&&typeof e.hash==='string'&&/^[0-9a-f]{64}$/.test(e.hash)&&
    Number.isSafeInteger(e.ledger)&&e.ledger>(rows[i-1]?.ledger??0)&&
    (e.outcome===undefined||typeof e.outcome==='string'&&e.outcome.length<=4096)));
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await answered(server.getNetwork())).passphrase===network);
  async function read(row){
    const {tx,returnValue,logs}=await included(sdk,server,row);
    const wrapper=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    check(hex(wrapper.hash())===row.hash);
    const inner=wrapper.innerTransaction??wrapper;
    return {ledger:row.ledger,hash:row.hash,source:inner.source,sequence:inner.sequence,
      ops:inner.operations,op:inner.operations[0],returnValue,logs};
  }
  const records=[];
  for(let i=0;i<rows.length;i+=3)records.push(...await Promise.all(rows.slice(i,i+3).map(read)));
  const [funding,setup,lock,first,recovery,second,activation]=records;
  check(funding.ops.some(op=>op.type==='createAccount'&&op.destination===r.owner)&&
    records.slice(1).every(tx=>tx.ops.length===1));
  const deployment=setup.op.func.value;
  const args=deployment.constructorArgs;
  check(hex(deployment.executable.value.value)===payrollHash&&setup.source===r.owner&&
    decode(setup.returnValue)===r.contract&&args.length===9&&decode(args[0])===r.owner&&
    decode(args[4])===r.expires&&decode(args[5])===60&&decode(args[6])===verifier&&decode(args[7])===false);
  const limits=decode(args[3]),lines=decode(args[8]);
  check(limits.length===1&&limits[0][0]===r.asset&&limits[0][1]===25n*unit&&
    lines.length===2&&Array.isArray(r.staff)&&r.staff.length===2&&new Set(r.staff).size===2&&
    lines.every(([to,amount],i)=>to===r.staff[i]&&amount===unit));
  const change=lock.op;
  check(change.type==='setOptions'&&change.source===r.owner&&change.masterWeight===0&&
    [change.lowThreshold,change.medThreshold,change.highThreshold,change.signer.weight].every(x=>x===1)&&
    hex(change.signer.preAuthTx)===r.exitHash&&
    hex(exitTransaction(sdk,r.owner,setup.sequence,r.exit,r.expires).hash())===r.exitHash);
  function invocation(tx,method,event){
    const call=tx.op.func.value;
    check(sdk.Address.fromScAddress(call.contractAddress).toString()===r.contract&&
      call.functionName.toString()===method);
    const matches=tx.logs.filter(e=>e.contractId&&sdk.StrKey.encodeContract(e.contractId.value)===r.contract&&
      e.body.value.topics[0]?.value?.toString()===event);
    check(matches.length===1);
    return matches[0].body.value;
  }
  function settlement(tx,i){
    const event=invocation(tx,'settle','settlement');
    const args=tx.op.func.value.args;
    check(args.length===1&&decode(args[0])===i&&decode(tx.returnValue)===true&&
      decode(event.topics[1])===i&&decode(event.data).paid===true);
    const transfers=tx.logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
    check(transfers.length===1&&sdk.StrKey.encodeContract(transfers[0].contractId.value)===r.asset);
    const {topics,data}=transfers[0].body.value;
    check(decode(topics[1])===r.owner&&decode(topics[2])===r.staff[i]&&decode(data)===unit);
  }
  settlement(first,0);
  invocation(recovery,'recover','recovering');
  settlement(second,1);
  invocation(activation,'finish','recovered');
  check(first.source!==second.source&&![first.source,second.source].includes(r.owner));
  const link=({ledger,hash,source})=>({ledger,hash,source});
  return {count:records.length,first:link(first),second:link(second),recovery:link(recovery),
    activation:link(activation),owner:r.owner,contract:r.contract};
}
