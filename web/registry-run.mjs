import {check,hex,network,random32,unit} from './account-keys.mjs';
import {deploymentAddress,outcomeOf} from './account-transport.mjs';
import {submitContract} from './account-fees.mjs';
import {transport} from './lifeboat-transport.mjs';
import {imports,payment,registryWasm,verifyCommitments} from './verify-commitments.mjs';

// Testnet only. No key, transaction, contract address or service endpoint is accepted
// from a visitor. The relay has its own key and never signs a treasury debit.
export async function runRegistry(sdk,progress=()=>{}){
  const {Address,Asset,Contract,Keypair,Operation,scValToNative}=sdk;
  const chain=transport(sdk);
  const {server,entries,id}=chain;
  progress('Checking the Testnet network and registry code…');
  check((await server.getNetwork()).passphrase===network);
  const wasmHash=Uint8Array.from(registryWasm.match(/../g),h=>parseInt(h,16));
  check(hex(sdk.hash(await server.getContractWasmByHash(wasmHash)))===registryWasm);
  const [owner,relay,to]=Array.from({length:3},()=>Keypair.random());
  progress('Opening a disposable treasury, a relay and one recipient…');
  await chain.fund(owner);
  const opens=await chain.client(owner,()=>{}).classic('Open accounts',[
    Operation.createAccount({destination:id(relay),startingBalance:'100'}),
    Operation.createAccount({destination:id(to),startingBalance:'2'})
  ]);
  const start=(await entries([to],opens)).values[0].balance;
  check(start===2n*unit);
  const asset=Asset.native().contractId(network);
  const deployment=Operation.createCustomContract({
    address:new Address(id(owner)),wasmHash,salt:random32(),
    constructorArgs:[id(owner),asset].map(a=>new Address(a).toScVal())
  });
  const contract=deploymentAddress(sdk,deployment);
  const transactions=[];
  const receipt={format:'afterlight-commitments-v1',network,contract,asset,wasmHash:registryWasm,
    treasury:id(owner),recipient:id(to),relay:id(relay),opens,expires:opens+5000,transactions};
  async function invoke(step,source,operation,expected){
    progress((transactions.length+1)+'/8 · '+step+'…');
    const tx=await submitContract(sdk,chain,source,source,operation,{limit:10n*unit});
    check(scValToNative(tx.returnValue)===expected);
    transactions.push({step,result:'success',hash:tx.txHash,ledger:tx.ledger,
      outcome:outcomeOf(sdk,tx).toXdr('base64'),feeStroops:String(tx.resultXdr.feeCharged)});
  }
  await invoke('Deploy registry',owner,deployment,contract);
  const registry=new Contract(contract);
  const {steps,conflict}=imports(sdk,receipt);
  for(const [step,method,arg,expected] of steps){
    await invoke(step,method==='fund'?owner:relay,registry.call(method,arg),expected);
  }
  progress('Checking the recipient balance and simulating a changed invoice…');
  const {values:[recipient,treasury]}=await entries([to,owner],transactions.at(-1).ledger);
  check(recipient.balance-start===3n*payment);
  const changed=chain.build(owner,treasury.seqNum,[registry.call('fund',conflict)]);
  const sim=await server.simulateTransaction(changed);
  check(sdk.rpc.Api.isSimulationError(sim)&&sim.error.includes('Contract, #2)'),
    'Testnet did not confirm the expected refusal for a changed invoice.');
  progress('Reading back the deployment, imports and transfers from Stellar…');
  await verifyCommitments(sdk,receipt);
  return receipt;
}
