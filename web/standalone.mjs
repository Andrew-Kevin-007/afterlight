import {check,hex,network} from './account-keys.mjs';
import {horizonRecord} from './testnet-read.mjs';

// A receipt attests only to the public native transfer. The original browser,
// controller state and website availability cannot be inferred from a transfer.
export function inspectTransfer(sdk,{hash,ledger,outcome},record){
  const {xdr,scValToNative:decode}=sdk;
  check(sdk.Networks.TESTNET===network&&/^[a-f0-9]{64}$/.test(hash)&&record.hash===hash&&
    Number.isSafeInteger(ledger)&&ledger>0&&record.ledger===ledger&&record.successful===true);
  const tx=sdk.TransactionBuilder.fromXDR(record.envelope_xdr,network);
  const result=xdr.TransactionResult.fromXDR(record.result_xdr,'base64');
  check(hex(tx.hash())===hash&&tx.operations.length===1&&result.result.type==='txSuccess');
  const op=tx.operations[0],res=result.result.value[0].value;
  check(op.type==='invokeHostFunction'&&!op.source&&op.func.type==='hostFunctionTypeInvokeContract'&&
    res.type==='invokeHostFunction'&&res.value.type==='invokeHostFunctionSuccess');
  const call=op.func.value;
  const contract=sdk.Address.fromScAddress(call.contractAddress).toString();
  check(call.functionName.toString()==='settle'&&call.args.length===1&&call.args[0].type==='scvU32');
  const row=decode(call.args[0]);
  check(row<32&&typeof outcome==='string'&&outcome.length<=4096);
  const saved=xdr.InvokeHostFunctionSuccessPreImage.fromXDR(outcome,'base64');
  check(hex(sdk.hash(saved.toXdr()))===hex(res.value.value.value)&&decode(saved.returnValue)===true);
  const events=name=>saved.events.filter(e=>e.body.value.topics[0]?.value?.toString()===name);
  const settle=events('settlement'),transfer=events('transfer');
  check(settle.length===1&&transfer.length===1&&sdk.StrKey.encodeContract(settle[0].contractId.value)===contract&&
    sdk.StrKey.encodeContract(transfer[0].contractId.value)===sdk.Asset.native().contractId(network));
  const event=settle[0].body.value,{topics,data}=transfer[0].body.value;
  check(decode(event.topics[1])===row&&decode(event.data)?.paid===true&&decode(data)>0n);
  return {contract,row,owner:decode(topics[1]),to:decode(topics[2]),amount:decode(data),source:tx.source,
    hash,ledger,fee:result.feeCharged};
}

export async function verifyTransfer(sdk,receipt){
  check(sdk.Networks.TESTNET===network);
  check(receipt?.format==='afterlight-transfer-v1'&&receipt.network===network&&
    typeof receipt.hash==='string'&&/^[a-f0-9]{64}$/.test(receipt.hash));
  return inspectTransfer(sdk,receipt,await horizonRecord(receipt.hash));
}
