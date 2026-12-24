// Read-only by default. Writes only through a fresh disposable Testnet sponsor.
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {checkLifetime,storageFootprint,contractFootprint,inspectStorage} from '../web/account-transport.mjs';
import {validateAccountReceipt} from '../web/verify-account.mjs';
import {accountHash,payrollHash,verifier,verifierHash,proofDependencies} from '../web/account-deployment.mjs';
import {check,network,hex} from '../web/account-keys.mjs';
import {WASM_HASH} from '../web/lifeboat.mjs';
import {transport} from '../web/lifeboat-transport.mjs';
import {affordable,planBatches,storageLimits} from './storage-plan.mjs';

const [subject,mode,...extra]=process.argv.slice(2);
if(!subject||extra.length||![undefined,'--extend-testnet','--restore-testnet'].includes(mode))
  throw Error('Usage: node drill/lifetime.mjs receipt.json|--demo|--gate1 [--extend-testnet | --restore-testnet]');
const day=17280,lifetime=90*day;
// Code and verifiers that every new public run loads. Accounts deployed by a run have their own lifetime.
const demo=[[null,accountHash],[null,payrollHash],[null,WASM_HASH],[verifier,verifierHash],...proofDependencies];
// Our Gate 1 and 2 deployments of 16 December (docs/gates/results.md). Nothing uses them, so they lapse
// on their own and exercise real restoration.
const gates=[
  ['CAPQGCXDCIKRCGRXGMP5ZAKSVKICFILKTQCB6FTX3Z6PLJF4X6C4ORRT','24d45e0fff822b3d619123968fab276bc5c4f80e47030d33d31fc6d92a23b3f9'],
  ['CBII35FKIABOAPHLUSOLBFHBW2AALI2JTU233ESDOIZ6V7Y4MJIF4ZNF','c86cb81743c3454043da27ce49a2cddf4efb9f54a2438e8c03c2f3f2885fa675'],
  ['CDYYY7Z6MQ4YUSDA67TK6FBCAKLH53MFHRKMYXYND7Q23E2TNDI7UPSA','07da8c2157c5d6f04f7e1879acfd60134ebe8e5ab647b8453a53fdc023b4fe3e'],
  ['CDCDKL5VDWJCR4DQHIK6EZKNSECJEIVU77IDNBYW2OSB3SR7BUC5PTWD','99a37abc4438673329c3ae403f224f1852dcbda6db29d9a715f0d56264fc475f'],
  ['CAWNR6CBNESSBZ5XBTURF6ZBYKCLLGSITNBEFOKX46L67Y67XCDVHBT2','0d49f84b5829ee176d8eda1d8c95e7b2d7af0f6ccbff1f43cef3542279f08769'],
  ['CCQ654GBUMMYFXL6HI4NXYGFWQ3Y3BCYGRIV2SM34Y5BUJEPIPWHIBBG','10fd3b9bf1fa34a5ab86b52b0dc50f9acc16d33272117ed23c803d14b72c7c23'],
];
const shared={'--demo':demo,'--gate1':gates}[subject];
check(subject!=='--gate1'||mode!=='--extend-testnet','The gate deployments are meant to lapse.');
const report=shared?null:validateAccountReceipt(JSON.parse(readFileSync(subject,'utf8')));
const hash=report?.staff?payrollHash:accountHash;
const footprint=shared?contractFootprint(sdk,shared):storageFootprint(sdk,report.contract,hash);

const chain=transport(sdk),{server}=chain;
check((await server.getNetwork()).passphrase===network);
const inspect=()=>inspectStorage(sdk,server,footprint);
// A ledger entry adds its last-modified ledger and extension field to the data.
const size=row=>row.val.toXdr().length+8;
const limit=await storageLimits(sdk,server);
// The gate deployments are small. A lower ceiling makes them take several transactions, as an account's verifiers do.
if(subject==='--gate1')limit.bytes=22500;

async function submit(payer,batch,restore,since,held){
  const data=new sdk.SorobanDataBuilder();
  if(restore)data.setReadWrite(batch.keys);
  else data.setReadOnly(batch.keys);
  const {values:[source]}=await chain.entries([payer],since);
  const {op,draft,sim,fee}=await affordable(async extendTo=>{
    const op=restore?sdk.Operation.restoreFootprint({}):sdk.Operation.extendFootprintTtl({extendTo});
    const draft=new sdk.TransactionBuilder(new sdk.Account(payer.publicKey(),String(source.seqNum)),
      {fee:'1000',networkPassphrase:network}).addOperation(op).setSorobanData(data.build()).setTimeout(180).build();
    const sim=await server.simulateTransaction(draft);
    check(sdk.rpc.Api.isSimulationSuccess(sim)&&!sdk.rpc.Api.isSimulationRestore(sim),'Storage preflight failed.');
    return {op,draft,sim,fee:BigInt(sim.minResourceFee)+BigInt(draft.fee)};
  },held,restore?day:lifetime,day);
  const tx=sdk.rpc.assembleTransaction(draft,sim).build();
  const body=tx.toEnvelope().value.tx,encode=k=>k.toXdr('hex');
  check(tx.source===payer.publicKey()&&tx.sequence===draft.sequence&&body.operations.length===1&&
    encode(body.operations[0])===encode(op)&&BigInt(tx.fee)===fee,'Unexpected operation or fee.');
  const {footprint:fp,writeBytes,diskReadBytes}=body.ext.value.resources;
  const actual=restore?fp.readWrite:fp.readOnly;
  check((restore?fp.readOnly:fp.readWrite).length===0&&
    actual.map(encode).sort().join()===batch.keys.map(encode).sort().join(),'Unexpected storage footprint.');
  check(Math.max(writeBytes,diskReadBytes)<=limit.bytes,'The transaction needs more than the planned storage.');
  tx.sign(payer);
  const id=hex(tx.hash());
  const sent=await server.sendTransaction(tx);
  check(sent.status==='PENDING'&&sent.hash===id,'Storage submission refused.');
  const result=await server.pollTransaction(id,{attempts:40});
  check(result.status==='SUCCESS'&&result.txHash===id,'Storage transaction '+id+': '+result.status+'.');
  return {ledger:result.ledger,id};
}

// Entries are selected from the ledger, so running this again after a failure continues where it stopped.
async function maintain(){
  const restore=mode==='--restore-testnet';
  const {ledger,until,rows}=await inspect();
  check(restore||until.every(n=>n>=ledger),'Restore archived storage before extending it.');
  const due=footprint.keys.map((key,i)=>({key,bytes:size(rows[i])}))
    .filter((_,i)=>until[i]<(restore?ledger:ledger+lifetime-day));
  if(!due.length){
    console.log((restore?'No archived entries.':'Storage already extended.')+' No transaction submitted.');
    return;
  }
  const plan=planBatches(due,limit),payer=sdk.Keypair.random();
  await chain.fund(payer);
  let last=0;
  for(const [i,batch] of plan.entries()){
    const held=restore?0:Math.min(...batch.keys.map(key=>until[footprint.keys.indexOf(key)]))-ledger;
    const {ledger:at,id}=await submit(payer,batch,restore,last,held);
    last=at;
    console.log(`${mode} ${i+1}/${plan.length} · ${batch.keys.length} entries, ${batch.bytes} bytes · ledger ${at} ${id}`);
  }
  const after=await inspect();
  check(after.ledger>=last&&!after.archived.length&&(restore||after.until.every(n=>n>=ledger+lifetime-day)),
    'Some storage is still due. Run the same command again.');
}
if(mode)await maintain();

const {ledger,until,rows,archived}=await inspect();
if(archived.length){
  const due=footprint.keys.map((key,i)=>({key,bytes:size(rows[i])})).filter((_,i)=>until[i]<ledger);
  console.log({ledger,archived:due.length,bytes:due.reduce((n,row)=>n+row.bytes,0),
    transactions:planBatches(due,limit).length});
  process.exitCode=2;
}else if(shared){
  const first=Math.min(...until),days=Math.floor((first-ledger)/day);
  console.log({ledger,until:first,days});
  if(subject==='--demo'&&days<14)process.exitCode=2;
}else{
  const status=await checkLifetime(sdk,server,report.contract,hash,report.expires);
  const remaining=report.expires-status.ledger;
  console.log(JSON.stringify({...status,remaining,expirySource:'supplied receipt'},null,2));
  if(status.margin<100||remaining<=100)process.exitCode=2;
}
