// A separate operator needs only the public receipt. Never accept a network or key from it.
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {verifyAccountReceipt} from '../web/verify-account.mjs';
import {payrollHash} from '../web/account-deployment.mjs';
import {transport} from '../web/lifeboat-transport.mjs';
import {submitContract} from '../web/account-fees.mjs';
import {network,check,hex,unit} from '../web/account-keys.mjs';

const [mode,path,index,...extras]=process.argv.slice(2);
if(!path||extras.length||!(mode==='verify'&&!index||mode==='--settle-testnet'&&['0','1'].includes(index)))
  throw Error('Use verify receipt.json or --settle-testnet receipt.json 0|1');
const r=JSON.parse(readFileSync(path,'utf8'));
check(r.network===network&&r.format==='afterlight-account-v1'&&r.staff?.length===2);
if(mode==='verify'){
  const {count,payroll}=await verifyAccountReceipt(r,sdk);
  check(payroll);
  console.log(count+' Stellar Testnet transactions matched.');
  if(!payroll.complete){
    console.log('Partial evidence. Missing the original transfer for invoice '+payroll.missing.map(i=>i?'B':'A').join(' and ')+'.');
    process.exitCode=2;
  }else{
    console.log('A paid once. A retry skipped. '+(payroll.duringRecovery.includes(1)?
      'B paid during recovery.':'B paid once. Settlement during recovery was not established.'));
    if(payroll.secondsBeforeActivation)console.log('B was paid '+payroll.secondsBeforeActivation+' seconds before activation.');
  }
  console.log('Recovery proof',payroll.proof.bytes,'bytes. Declared',payroll.proof.instructions,'instructions.');
  console.log('Fees for these records',payroll.fees,'stroops.');
}else{
  const chain=transport(sdk);
  check((await chain.server.getNetwork()).passphrase===network);
  const contract=new sdk.Contract(r.contract);
  check(hex(sdk.hash(await chain.server.getContractWasmByContractId(r.contract)))===payrollHash);
  const payer=sdk.Keypair.random();
  await chain.fund(payer);
  const {values:[source]}=await chain.entries([payer]);
  const read=async method=>{
    const res=await chain.server.simulateTransaction(chain.build(payer,source.seqNum,[contract.call(method)]));
    check(sdk.rpc.Api.isSimulationSuccess(res)&&!!res.result);
    return sdk.scValToNative(res.result.retval);
  };
  const {account}=await read('state'),batch=await read('payroll');
  check(account.owner===r.owner&&account.assets[0]===sdk.Asset.native().contractId(network)&&
    batch.lines.length===2&&batch.lines.every(([to,v],i)=>to===r.staff[i]&&v===150n*unit));
  const result=await submitContract(sdk,chain,payer,payer,contract.call('settle',chain.u32(Number(index))),{limit:unit});
  console.log(result.ledger,result.txHash,sdk.scValToNative(result.returnValue)?'Paid':'Already paid. Skipped.');
}
