// Read-only by default. Writes only through a fresh disposable Testnet sponsor.
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {checkLifetime,storageFootprint} from '../web/account-transport.mjs';
import {validateAccountReceipt} from '../web/verify-account.mjs';
import {accountHash,payrollHash} from '../web/account-deployment.mjs';
import {check,network,hex,unit} from '../web/account-keys.mjs';
import {transport} from '../web/lifeboat-transport.mjs';

const [file,mode,...extra]=process.argv.slice(2);
if(!file||extra.length||![undefined,'--extend-testnet','--restore-testnet'].includes(mode))
  throw Error('Usage: node drill/lifetime.mjs receipt.json [--extend-testnet | --restore-testnet]');
const report=JSON.parse(readFileSync(file,'utf8'));
validateAccountReceipt(report);
const chain=transport(sdk),{server}=chain;
check((await server.getNetwork()).passphrase===network);
const hash=report.staff?payrollHash:accountHash;
const read=()=>checkLifetime(sdk,server,report.contract,hash,report.expires);
const target=130000;
async function maintain(){
  const restore=mode==='--restore-testnet';
  const {keys}=storageFootprint(sdk,report.contract,hash);
  const encode=k=>k.toXdr('hex');
  const {entries}=await server.getLedgerEntries(...keys);
  const missing=keys.filter(key=>!entries.some(e=>encode(key)===encode(e.key)));
  if(restore&&!missing.length){console.log('No missing entries. No transaction submitted.');return;}
  if(!restore){
    const before=await read();
    if(before.margin+report.expires-before.ledger>=target-100){
      console.log('Storage already extended. No transaction submitted.');
      return;
    }
  }
  const selected=restore?missing:keys;
  const data=new sdk.SorobanDataBuilder();
  if(restore)data.setReadWrite(selected);
  else data.setReadOnly(selected);
  const op=restore?sdk.Operation.restoreFootprint({}):sdk.Operation.extendFootprintTtl({extendTo:target});
  const payer=sdk.Keypair.random();
  await chain.fund(payer);
  const {values:[source]}=await chain.entries([payer]);
  const draft=new sdk.TransactionBuilder(new sdk.Account(payer.publicKey(),String(source.seqNum)),
    {fee:'1000',networkPassphrase:network}).addOperation(op).setSorobanData(data.build()).setTimeout(180).build();
  const sim=await server.simulateTransaction(draft);
  check(sdk.rpc.Api.isSimulationSuccess(sim)&&!sdk.rpc.Api.isSimulationRestore(sim),'Storage preflight failed.');
  const tx=sdk.rpc.assembleTransaction(draft,sim).build();
  const body=tx.toEnvelope().value.tx;
  check(tx.source===payer.publicKey()&&tx.sequence===draft.sequence&&body.operations.length===1&&
    encode(body.operations[0])===encode(op)&&BigInt(tx.fee)>0n&&BigInt(tx.fee)<=100n*unit,'Unexpected operation or fee.');
  const fp=body.ext.value.resources.footprint;
  const actual=restore?fp.readWrite:fp.readOnly;
  check((restore?fp.readOnly:fp.readWrite).length===0&&
    actual.map(encode).sort().join()===selected.map(encode).sort().join(),'Unexpected storage footprint.');
  tx.sign(payer);
  const id=hex(tx.hash());
  const sent=await server.sendTransaction(tx);
  check(sent.status==='PENDING'&&sent.hash===id,'Storage submission refused.');
  const result=await server.pollTransaction(id,{attempts:40});
  check(result.status==='SUCCESS'&&result.txHash===id,'Storage transaction unconfirmed.');
  console.log(mode,result.ledger,id);
  const after=await read();
  check(after.ledger>=result.ledger&&(restore||after.margin+report.expires>=result.ledger+target-1));
}
if(mode)await maintain();
const status=await read();
const remaining=report.expires-status.ledger;
console.log(JSON.stringify({...status,remaining,expirySource:'supplied receipt'},null,2));
if(status.margin<100||remaining<=100)process.exitCode=2;
