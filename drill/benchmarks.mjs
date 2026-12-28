// Read-only. Recalculate charges from Stellar results, never from receipt summaries.
import {readFileSync} from 'node:fs';
import {cpus} from 'node:os';
import * as sdk from '@stellar/stellar-sdk';
import {check,dailyKey,digests,issueGrants,network,random32} from '../web/account-keys.mjs';
import {verifyAccountReceipt,verifyRecordedRace} from '../web/verify-account.mjs';
import {instructionLimit} from '../web/proof-check.mjs';
import {transport} from '../web/lifeboat-transport.mjs';

const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)));
const receipt=name=>read('../web/'+name+'.receipt.json');

async function localGrants(){
  // The scope and daily key are disposable. No granted key is funded or used on-chain.
  const daily=await dailyKey();
  const digest=digests(sdk,sdk.StrKey.encodeContract(random32()),
    sdk.Keypair.random().publicKey(),random32());
  const issue=count=>issueGrants({daily,digest,count,asset:sdk.Asset.native().contractId(network),
    epoch:0,expires:BigInt(Math.floor(Date.now()/1000)+3600)});
  await issue(1);
  const timings=[];
  for(const count of [1,10,100,1000]){
    const samplesMs=[];
    for(let trial=0;trial<3;trial++){
      const start=performance.now();
      const grants=await issue(count);
      const elapsed=performance.now()-start;
      check(grants.length===count);
      samplesMs.push(Number(elapsed.toFixed(2)));
    }
    timings.push({count,samplesMs,medianMs:[...samplesMs].sort((a,b)=>a-b)[1]});
  }
  return {node:process.version,platform:process.platform,arch:process.arch,cpu:cpus()[0]?.model,timings};
}

async function payrollTrace(name,client,limit){
  const {count,payroll:p}=await verifyAccountReceipt(receipt(name),client);
  check(p.complete&&p.duringRecovery.includes(1)&&p.timeline.every(x=>x.replay));
  const steps=p.timeline.map(({label,ledger,createdAt,feeStroops,hash})=>({
    label,ledger,closedAt:createdAt?new Date(createdAt*1000).toISOString():null,feeStroops,hash,
  }));
  check(steps.reduce((total,row)=>total+BigInt(row.feeStroops),0n)===BigInt(p.fees));
  const [a,b]=p.timeline.filter(s=>s.replay.transferred===150);
  const recovery=p.timeline.find(s=>s.label==='Recovery started');
  const activation=p.timeline.find(s=>s.label==='Replacement activated');
  function between(start,end){
    check(start.ledger<end.ledger);
    const seconds=start.createdAt&&end.createdAt?end.createdAt-start.createdAt:null;
    check(seconds===null||Number.isSafeInteger(seconds)&&seconds>=0);
    return {ledgers:end.ledger-start.ledger,seconds};
  }
  return {name,count,totalFeeStroops:p.fees,proof:p.proof,
    spareVsCurrentLimit:limit?limit.instructions-p.proof.instructions:null,
    creationToFirstInvoice:between(p.timeline[0],a),recoveryToLastInvoice:between(recovery,b),
    lastInvoiceToActivation:between(b,activation),recoveryToActivation:between(recovery,activation),
    firstToLastRecord:between(p.timeline[0],p.timeline.at(-1)),steps};
}

async function measuredLimit(){
  const {server}=transport(sdk);
  check((await server.getNetwork()).passphrase===network);
  let ledger;
  const instructions=await instructionLimit(sdk,{async getLedgerEntries(...keys){
    const result=await server.getLedgerEntries(...keys);
    ledger=result.latestLedger;
    return result;
  }});
  check(Number.isSafeInteger(ledger)&&ledger>0);
  return {ledger,instructions};
}

async function benchmark(offline){
  const local=await localGrants();
  let client=sdk;
  if(offline){
    // Only the operator trace and race have public Horizon fixtures in this repository.
    const fixtures=['payroll','race'].flatMap(name=>read('./fixtures/'+name+'-horizon.json'));
    class Server {
      async getNetwork(){return {passphrase:network};}
      async getTransaction(){return {status:'NOT_FOUND'};}
    }
    client={...sdk,rpc:{Server}};
    globalThis.fetch=async url=>{
      const tx=fixtures.find(t=>url==='https://horizon-testnet.stellar.org/transactions/'+t.hash);
      check(tx,'Missing offline fixture.');
      return Response.json(tx);
    };
  }
  const currentLimit=offline?null:await measuredLimit();
  const traces=[await payrollTrace('payroll',client,currentLimit)];
  if(!offline)traces.push(await payrollTrace('independent',client,currentLimit));
  const race=await verifyRecordedRace(client,receipt('race'));
  return {source:offline?'Saved Horizon fixtures. No independent trace, chain limits or close times.':
    'Stellar Testnet RPC and Horizon. Intervals use ledger close times.',currentLimit,local,traces,
    race:race.map(({ledger,hash,paid,fee})=>({ledger,hash,paid,feeStroops:String(fee)}))};
}

if(process.argv.length!==3||!['--offline','--testnet'].includes(process.argv[2])){
  console.error('Usage: node drill/benchmarks.mjs --offline | --testnet');
  process.exitCode=1;
}else{
  const originalFetch=globalThis.fetch;
  try{
    const report=await benchmark(process.argv[2]==='--offline');
    console.log(JSON.stringify(report,null,2));
  }catch(error){
    console.error('Benchmark incomplete. No estimates substituted.',error.name,error.reason??'');
    process.exitCode=1;
  }finally{
    globalThis.fetch=originalFetch;
  }
}
