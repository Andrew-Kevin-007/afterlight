// A separate, accelerated test. No wallets, key files, external XDR or mainnet endpoint.
import * as sdk from '@stellar/stellar-sdk';
import {transport} from '../web/lifeboat-transport.mjs';
import {submitContract} from '../web/account-fees.mjs';
import {accountHash, verifier} from '../web/account-deployment.mjs';
import {check, dailyKey, digests, hex, network, random32, unit} from '../web/account-keys.mjs';

const full=process.argv[3]==='--full';
const missed = process.argv[3]==='--miss-first';
if (process.argv.length !== (missed||full?4:3) || process.argv[2] !== '--testnet') {
  throw Error('Usage: node drill/renewals.mjs --testnet [--miss-first | --full]');
}
globalThis.StellarSdk = sdk;
const {Account,Address,Asset,Contract,Keypair,Operation,TransactionBuilder,rpc,xdr,
  nativeToScVal,scValToNative} = sdk;
const chain = transport(sdk);
const {server,id,build,entries,client,bytes,u32} = chain;
const [sponsor,owner,recipient,exitKey] = Array.from({length:4},()=>Keypair.random());
const address = value=>new Address(value).toScVal();
const amount = value=>nativeToScVal(value,{type:'i128'});
const vec = values=>xdr.ScVal.scvVec(values);
const holder = id(owner), asset = Asset.native().contractId(network), token = new Contract(asset);
const transactions = [];
const record = (step,{ledger,hash})=>{
  console.error(step,ledger,hash);
  transactions.push({step,ledger,hash});
};
const {classic,invoke} = client(sponsor,record);
async function read(op) {
  const {values:[source]} = await entries([sponsor],transactions.at(-1).ledger);
  const sim = await server.simulateTransaction(build(sponsor,source.seqNum,[op]));
  check(rpc.Api.isSimulationSuccess(sim) && !rpc.Api.isSimulationRestore(sim));
  return scValToNative(sim.result.retval);
}
async function past(expiry) {
  for (let i=0;i<100;i++) {
    if ((await server.getLatestLedger()).sequence > expiry) return;
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  throw Error('Testnet did not advance.');
}
function note(seq,first,operation) {
  return new TransactionBuilder(new Account(holder,String(seq)), {fee:'1000',networkPassphrase:network})
    .addOperation(operation).setLedgerbounds(first,0).setTimeout(0).build();
}
async function approve(seq,spender,expiry,until,limit) {
  const op = token.call('approve',address(holder),address(spender),amount(limit),u32(until));
  const draft = note(seq,expiry+1,op);
  const sim = await server.simulateTransaction(draft);
  check(rpc.Api.isSimulationSuccess(sim) && !rpc.Api.isSimulationRestore(sim),'Cannot prepare renewal.');
  // A temporary entry that exists at setup may need to be created again at execution.
  const {resources:r,resourceFee} = sim.transactionData.build();
  check(resourceFee > 0n && resourceFee < 100n*unit);
  sim.transactionData.setResources(r.instructions+250000,r.diskReadBytes+1024,r.writeBytes+512)
    .setResourceFee(resourceFee+5n*unit);
  const tx = rpc.assembleTransaction(draft,sim).build();
  check(tx.source===holder && tx.sequence===draft.sequence && tx.operations.length===1 &&
    tx.operations[0].func.toXdr('hex')===op.body.value.hostFunction.toXdr('hex') &&
    tx.operations[0].auth.every(a=>a.credentials.type==='sorobanCredentialsSourceAccount') &&
    tx.toEnvelope().value.tx.cond.value.ledgerBounds.minLedger===expiry+1);
  return tx;
}
async function send(step,tx,refusal,expectFailure=false) {
  check(tx.signatures.length===0);
  // A fresh outer hash on replay tests the consumed sequence, independent of RPC deduplication.
  const outer = TransactionBuilder.buildFeeBumpTransaction(id(sponsor),refusal?'12000':'10000',tx,network);
  check(BigInt(outer.fee)<110n*unit);
  outer.sign(sponsor);
  const sent = await server.sendTransaction(outer);
  if (sent.status==='ERROR') {
    const result = sent.errorResult?.result;
    const code = result?.value?.result?.result?.type ?? result?.type;
    console.error(step,code);
    check(refusal && code===refusal);
    return;
  }
  if (refusal && sent.status==='DUPLICATE' && refusal==='txBadSeq') {
    console.error(step,'duplicate');
    return;
  }
  check(!refusal && sent.status==='PENDING' && sent.hash===hex(outer.hash()),'Unexpected submit status '+sent.status);
  const done = await server.pollTransaction(sent.hash,{attempts:35});
  check(done.txHash===sent.hash);
  record(step,{ledger:done.ledger,hash:sent.hash});
  check(done.status===(expectFailure?'FAILED':'SUCCESS'),'Unexpected ledger result.');
  if (expectFailure) {
    check(done.resultXdr.result.type==='txFeeBumpInnerFailed');
    transactions.at(-1).result='failed on ledger';
  }
}
async function run() {
  check((await server.getNetwork()).passphrase===network);
  const daily = await dailyKey();
  await chain.fund(sponsor);
  const start = await classic('Create accounts',[Operation.createAccount({destination:holder,startingBalance:'500'}),
    Operation.createAccount({destination:id(recipient),startingBalance:'10'})]);
  const expiry = full?[start+16,start+28,...Array.from({length:18},(_,i)=>start+35+i*6)]:
    [start+13,start+25,start+36];
  const setup = await submitContract(sdk,chain,owner,sponsor,Operation.createCustomContract({
    address:new Address(holder),wasmHash:Buffer.from(accountHash,'hex'),salt:random32(),
    constructorArgs:[address(holder),bytes(daily.key),bytes(sdk.hash(random32())),
      vec([vec([address(asset),amount(100n*unit)])]),u32(expiry[0]),u32(60),address(verifier),nativeToScVal(false)],
  }),{limit:8000n*unit});
  record('Set the shared limit',{ledger:setup.ledger,hash:setup.txHash});
  const spender = Address.fromScVal(setup.returnValue).toString(), guard = new Contract(spender);
  const exposure = ()=>read(guard.call('exposure',address(asset)));
  const {values:[a]} = await entries([owner],setup.ledger);
  check(a.signers.length===0 && a.thresholds.value[0]===1);
  // One XLM first to exercise allowance exhaustion. The second note must not reset the budget.
  const notes=[];
  for(let i=0;i<expiry.length-1;i++){
    notes.push(await approve(a.seqNum+BigInt(i),spender,expiry[i],expiry[i+1],i===0?unit:500n*unit));
  }
  notes.push(note(a.seqNum+BigInt(notes.length),expiry.at(-1)+1,
    Operation.setOptions({signer:{ed25519PublicKey:id(exitKey),weight:1}})));
  check(notes.length<=20&&new Set(notes.map(tx=>hex(tx.hash()))).size===notes.length);
  const lock = await classic('Install exact notes and lock',notes.map((tx,i)=>Operation.setOptions({
    source:holder,signer:{preAuthTx:tx.hash(),weight:1},
    ...(i===notes.length-1?{masterWeight:0,lowThreshold:1,medThreshold:1,highThreshold:1}:{}),
  })),[owner]);
  async function remaining(n,ledger) {
    const {values:[entry]} = await entries([owner],ledger);
    check(entry.seqNum===a.seqNum+BigInt(n) && hex(entry.thresholds.value)==='00010101' &&
      entry.signers.length===notes.length-n && notes.slice(n).every(tx=>entry.signers.some(s=>
        s.weight===1 && hex(s.key.preAuthTx.value)===hex(tx.hash()))));
  }
  await remaining(0,lock);
  await send('Early renewal',notes[0],'txTooEarly');
  await past(expiry[missed?1:0]);
  check((await exposure()).now===0n);
  await send(missed?'Expired first renewal':'First renewal',notes[0],undefined,missed);
  await remaining(1,transactions.at(-1).ledger);
  await send('Consumed note',notes[0],'txBadSeq');
  if (missed) {
    check((await exposure()).allowance===0n);
  } else {
    await exhaust(guard,spender,daily,exposure);
    await past(expiry[1]);
  }
  await send('Second renewal',notes[1]);
  await remaining(2,transactions.at(-1).ledger);
  const renewed = await exposure();
  check(renewed.allowance===500n*unit && renewed.now===(missed?100n:99n)*unit &&
    renewed.balance===(missed?500n:499n)*unit);
  for(let i=2;i<notes.length-1;i++){
    await past(expiry[i]);
    await send('Renewal '+(i+1),notes[i]);
    await remaining(i+1,transactions.at(-1).ledger);
    const active=await exposure();
    check(active.now===renewed.now&&active.balance===renewed.balance&&active.allowance===renewed.allowance);
  }
  await past(expiry.at(-1));
  check((await exposure()).now===0n);
  await send('Independent exit',notes.at(-1));
  const {values:[unlocked]} = await entries([owner],transactions.at(-1).ledger);
  check(unlocked.signers.length===1 && unlocked.signers[0].weight===1 &&
    unlocked.signers[0].key.type==='signerKeyTypeEd25519' && unlocked.thresholds.value[0]===0);
  await classic('Pay after exit',[Operation.payment({source:holder,destination:id(recipient),
    amount:'1',asset:Asset.native()})],[exitKey]);
  check((await exposure()).balance===renewed.balance-unit);
  console.log(JSON.stringify({network,holder,spender,expiry,transactions},null,2));
}
async function exhaust(guard,spender,daily,exposure) {
  const e = await exposure();
  check(e.now===unit && e.allowance===unit);
  const order = {epoch:0,asset,to:id(recipient),amount:unit,nonce:0n,valid_until:e.at.time+300n};
  const digest = digests(sdk,spender,holder,new Uint8Array(32)).order(order);
  const data = nativeToScVal({...order,asset:new Address(asset),to:new Address(id(recipient))},
    {type:{epoch:['symbol','u32'],asset:['symbol'],to:['symbol'],amount:['symbol','i128'],
      nonce:['symbol','u64'],valid_until:['symbol','u64']}});
  await invoke('Use entire allowance',guard.call('pay',data,bytes(await daily.sign('PAY',digest))));
  const empty = await exposure();
  check(empty.now===0n && empty.allowance===0n && empty.left===99n*unit);
}
run().catch(error=>{
  const msg=error.message?.split('\n')[0];
  console.error(error.name, error.cause?.code, /[{}]|\w{36}/.test(msg)?'Check Testnet.':msg?.slice(0,140),
    error.stack?.match(/renewals.mjs:\d+:\d+/)?.[0]);
  process.exitCode=1;
});
