import {check, hex, network, random32, unit} from './account-keys.mjs';
import {transport} from './lifeboat-transport.mjs';
import {exposureAt} from './exposure.mjs';
import {submitContract} from './account-fees.mjs';
import {instructionLimit,verifyProof} from './proof-check.mjs';
import {accountHash as standardHash, payrollHash, verifier, verifierHash, proofDependencies} from './account-deployment.mjs';

const unhex = s => Uint8Array.from(s.match(/../g), v => parseInt(v,16));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const threshold = {masterWeight:0, lowThreshold:1, medThreshold:1, highThreshold:1};

export const decimal = n => n / unit + '.' + String(n % unit).padStart(7,'0');

// The one change a locked account still permits: add this signer, after the allowance has expired.
export function exitTransaction({Account,TransactionBuilder,Operation},owner,sequence,signer,expires){
  return new TransactionBuilder(new Account(owner,String(sequence)),{fee:'10000',networkPassphrase:network})
    .addOperation(Operation.setOptions({signer:{ed25519PublicKey:signer,weight:1}}))
    .setLedgerbounds(expires+1,0).setTimeout(0).build();
}

// Reject a lock if the account or verifier could be archived before the
// exit window. Ledger TTL and asset allowance are independent clocks.
export function storageFootprint(sdk,contract,hash){
  check([standardHash,payrollHash].includes(hash));
  return contractFootprint(sdk,[[contract,hash],[verifier,verifierHash],...proofDependencies]);
}
// Each pair names a contract and its code. A pair without a contract pins uploaded code alone.
export function contractFootprint(sdk,pairs){
  const {Contract,xdr}=sdk;
  const hashes=[],keys=[];
  for(const [id,hash] of pairs){
    if(id)keys.push(new Contract(id).getFootprint());
    keys.push(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:unhex(hash)})));
    while(hashes.length<keys.length)hashes.push(hash);
  }
  return {keys,hashes};
}
export async function inspectStorage(sdk,server,{keys,hashes}){
  const {entries,latestLedger}=await server.getLedgerEntries(...keys);
  check(Number.isSafeInteger(latestLedger)&&latestLedger>0&&entries.length===keys.length,
    'The contract or verifier is unavailable. Check storage before locking.');
  const rows=keys.map((key,i)=>{
    const row=entries.find(e=>e.key.toXdr('hex')===key.toXdr('hex'));
    check(row&&Number.isSafeInteger(row.liveUntilLedgerSeq)&&row.liveUntilLedgerSeq>=0);
    if(key.type==='contractCode')check(hex(sdk.hash(row.val.value.code))===hashes[i]);
    else{
      const executable=row.val.value.val.value.executable;
      check(executable.type==='contractExecutableWasm'&&hex(executable.value.value)===hashes[i]);
    }
    return row;
  });
  const until=rows.map(row=>row.liveUntilLedgerSeq);
  return {ledger:latestLedger,until,rows,archived:keys.filter((_,i)=>until[i]<latestLedger)};
}
export async function checkLifetime(sdk,server,contract,hash,expires){
  check(Number.isSafeInteger(expires)&&expires>0);
  const {ledger,until,archived}=await inspectStorage(sdk,server,storageFootprint(sdk,contract,hash));
  check(!archived.length,'Storage is archived. Restore it before locking.');
  return {ledger,expiry:expires,account:until[0],accountCode:until[1],
    verifier:until[2],verifierCode:until[3],periodic:until[4],periodicCode:until[5],
    constraints:until[6],constraintsCode:until[7],margin:Math.min(...until)-expires};
}

// The address, endpoint, asset and recipients are generated here. The short exit exercise accepts only a public backup address.
export function accountTransport(sdk, record) {
  const chain = transport(sdk);
  const {server, entries, id, client, bytes, u32, build} = chain;
  const {Address, Asset, Contract, Keypair, Operation, TransactionBuilder, Account, rpc,
    scValToNative, nativeToScVal, xdr} = sdk;
  const [payer, owner, recipient, exitKey, trial, unused] = Array.from({length:6}, () => Keypair.random());
  const ownerId = id(owner), to = id(recipient);
  const asset = Asset.native().contractId(network);
  const address = value => new Address(value).toScVal();
  const amount = value => nativeToScVal(value, {type:'i128'});
  const vec = values => xdr.ScVal.scvVec(values);
  const {classic, submit} = client(payer, record);
  let daily = 100n * unit;
  let contract, expires, lock, exit, last = 0;
  const call = (method, ...args) => contract.call(method, ...args);
  const struct = obj => {
    const types = {epoch:'u32',nonce:'u64',valid_until:'u64',expires:'u64',serial:'u64',amount:'i128',cap:'i128'};
    const values = {}, type = {};
    for (const [key,value] of Object.entries(obj)) {
      values[key] = key === 'to' || key === 'asset' ? new Address(value) : value;
      type[key] = types[key] ? ['symbol',types[key]] : ['symbol'];
    }
    return nativeToScVal(values, {type});
  };
  async function invoke(name, op, source = payer) {
    const res = await submitContract(sdk, chain, source, payer, op, {limit:8500n * unit});
    last = res.ledger;
    const metering = {feeStroops:String(res.resultXdr.feeCharged),
      outcome:outcomeOf(sdk,res).toXdr('base64')};
    if (name === 'Recover with one proof') {
      const envelope = TransactionBuilder.fromXDR(res.envelopeXdr.toXdr('base64'),network);
      const tx = envelope.innerTransaction ?? envelope;
      const {footprint,instructions} = tx.toEnvelope().value.tx.ext.value.resources;
      metering.proofBytes = scValToNative(tx.operations[0].func.value.args[0]).length;
      metering.writable = footprint.readWrite.length;
      metering.instructions = instructions;
    }
    record(name,{result:'success',hash:res.txHash,ledger:last,...metering});
    return res;
  }
  async function transaction(name, op) {
    const res = await invoke(name, op);
    return res.returnValue && scValToNative(res.returnValue);
  }
  // Only read methods and diagnostics use RPC preflight. Record a payment only after inclusion.
  async function read(op, source) {
    const result = await server.simulateTransaction(build(payer, source.seqNum, [op]));
    check(rpc.Api.isSimulationSuccess(result) && !rpc.Api.isSimulationRestore(result) &&
      result.latestLedger >= last, 'The account read could not be confirmed. Refresh the ledger.');
    return scValToNative(result.result.retval);
  }
  async function inspect(op) {
    const {values:[source]} = await entries([payer], last);
    return read(op,source);
  }
  async function open(key, stop, wait, autoDisconnect=false,payroll=false,backup=null,own=null) {
    if(own)check(payroll&&backup!==null&&own.lines.length>0&&own.lines.length<=32);
    if(backup!==null)check(payroll===Boolean(own)&&!autoDisconnect&&sdk.StrKey.isValidEd25519PublicKey(backup)&&backup!==ownerId);
    const accountHash=payroll?payrollHash:standardHash;
    const lines=own?.lines??(payroll?[0,1].map(()=>({to:id(Keypair.random()),amount:150n*unit})):[]);
    if(own)daily=own.limit;
    // A supplied payday funds only the account it guards and any address that is new to Testnet.
    const accounts=own?[{to:ownerId,amount:own.balance},...own.fresh.map(to=>({to,amount:unit}))]:
      [ownerId,to,id(trial),id(unused),...lines.map(l=>l.to)].map(to=>({to,amount:(to===ownerId?1000n:10n)*unit}));
    check((await server.getNetwork()).passphrase === network && chain.network === network);
    const [wasm, checker] = await Promise.all([server.getContractWasmByHash(unhex(accountHash)),
      server.getContractWasmByContractId(verifier)]);
    check(hex(sdk.hash(wasm)) === accountHash && hex(sdk.hash(checker)) === verifierHash,
      'The Testnet contracts have changed. The account was not locked.');
    await chain.fund(payer);
    last = await classic('Create disposable accounts', accounts.map(a =>
      Operation.createAccount({destination:a.to, startingBalance:decimal(a.amount)})));
    expires = last + (own ? own.window : backup ? 30 : 10000);
    // The owner is the transaction source, including the constructor's nested SAC approval.
    const result = await invoke('Set the shared limit', Operation.createCustomContract({
      address:new Address(ownerId), wasmHash:unhex(accountHash), salt:random32(),
      constructorArgs:[address(ownerId),bytes(key),bytes(stop),vec([vec([address(asset),amount(daily)])]),
        u32(expires),u32(wait),address(verifier),nativeToScVal(autoDisconnect),
        ...(payroll?[vec(lines.map(l=>vec([address(l.to),amount(l.amount)])))]:[])],
    }),owner);
    last = result.ledger;
    contract = new Contract(Address.fromScVal(result.returnValue).toString());
    const {values:[a]} = await entries([owner], last);
    check(a.signers.length === 0 && a.thresholds.value[0] === 1);
    const state = (await inspect(call('state'))).account;
    check(state.owner === ownerId && state.verifier === verifier && hex(state.key) === hex(key) &&
      hex(state.stop) === hex(stop) && state.wait === wait && state.epoch === 0 &&
      state.assets.length === 1 && state.assets[0] === asset);
    const e = await inspect(call('exposure',address(asset)));
    check(e.now === daily && e.daily === daily && e.waiting === 0n && e.ready === 0n && e.allowance >= e.balance);
    // Only this exact independent exit can add the fresh local signer after expiry.
    exit = exitTransaction(sdk,ownerId,a.seqNum,backup??id(exitKey),expires);
    lock = {accountHash,seq:a.seqNum, hash:exit.hash()};
    return {owner:ownerId, to, contract:contract.contractId(), asset, expires, exitHash:hex(lock.hash),
      ...(backup?{sequence:String(lock.seq)}:{}),
      ...(payroll?{staff:lines.map(l=>l.to)}:{})};
  }
  function locked(a) {
    const [signer] = a.signers;
    check(hex(a.thresholds.value) === '00010101' && a.seqNum === lock.seq && a.signers.length === 1 &&
      signer.weight === 1 && signer.key.type === 'signerKeyTypePreAuthTx' &&
      hex(signer.key.preAuthTx.value) === hex(lock.hash), 'The signer state has changed.');
  }
  async function freeze() {
    const life=await checkLifetime(sdk,server,contract.contractId(),lock.accountHash,expires);
    check(life.ledger>=last&&life.ledger+3<expires&&life.margin>=100,
      'The allowance or storage window is too short. The original key remains active.');
    last = await classic('Disable the original key', [Operation.setOptions({source:ownerId,...threshold,
      signer:{preAuthTx:lock.hash,weight:1}})], [owner]);
    const {values:[a]} = await entries([owner],last);
    locked(a);
    const tx = build(owner,a.seqNum,[Operation.payment({destination:to,asset:Asset.native(),amount:'1'})]);
    tx.sign(owner);
    await submit('Try the disabled original key', tx, true);
  }
  async function snapshot() {
    for (let retry = 0; retry < 8; retry++) {
      const {values:[source,original],ledger} = await entries([payer,owner],last);
      locked(original);
      const [state,e] = await Promise.all([read(call('state'),source),read(call('exposure',address(asset)),source)]);
      check(state.account.owner === ownerId && state.account.verifier === verifier && e.daily === daily);
      if (e.at.ledger !== state.at.ledger || e.at.ledger < ledger) continue;
      const pages = [];
      check(e.next - e.first <= 10000, 'Queue too large to check in this browser.');
      for (let n = e.first; n < e.next; n += 100) {
        pages.push(await read(call('queue',address(asset),u32(n),u32(100)),source));
      }
      if (pages.some(p => p.at.ledger !== e.at.ledger || p.at.revision !== e.at.revision)) continue;
      // Scope the figure to the contract. No general claim about pre-existing approvals.
      const exposure = exposureAt({state,exposure:e,pages});
      if (e.balance !== original.balance) continue;
      return {...exposure, account:state.account};
    }
    throw Error('The ledger changed during the read. Check again.');
  }
  // Prepare a valid request on its own fee account before recovery. Submit it unchanged afterwards.
  async function reserve(op,second = false) {
    const source = second ? unused : trial;
    const {values:[entry]} = await entries([source],last);
    const tx = await server.prepareTransaction(new TransactionBuilder(
      new Account(id(source),String(entry.seqNum)), {networkPassphrase:network,fee:'1000'})
      .addOperation(op).setTimeout(1800).build());
    check(tx.source === id(source) && tx.networkPassphrase === network && tx.operations.length === 1 &&
      tx.operations[0].func.toXdr('hex') === op.body.value.hostFunction.toXdr('hex'));
    tx.sign(source);
    return async name => {
      const result = await server.sendTransaction(tx);
      check(result.status === 'PENDING' && result.hash === hex(tx.hash()),
        'The retry did not reach a ledger. No refusal has been recorded.');
      const done = await server.pollTransaction(result.hash,{attempts:30});
      check(done.status === 'FAILED' && done.txHash === result.hash && done.ledger > last &&
        done.resultXdr?.result?.type === 'txFailed' && wasRevoked(done),
        'The retry did not confirm that the old permission was revoked.');
      last = done.ledger;
      record(name,{result:'failed on ledger',code:'Dead',hash:done.txHash,ledger:done.ledger});
    };
  }
  async function waitFor(time, ledger, progress) {
    for (let i=0;i<90;i++) {
      const tip = await server.getLatestLedger();
      const left = Math.max(0, Number(time) - Number(tip.closeTime));
      progress?.(left,tip.sequence);
      if (left === 0 && tip.sequence >= ledger) return;
      await pause(2100);
    }
    throw Error('The ledger has not reached the release time. Check again.');
  }
  return {open,freeze,snapshot,reserve,transaction,inspect,waitFor,call,struct,bytes,
    settle:i=>call('settle',u32(i)),
    verify:(...proof)=>verifyProof(sdk,server,...proof),limit:()=>instructionLimit(sdk,server),
    ownerId,to,asset,proofInput:()=>Uint8Array.from(owner.rawSecretKey()),
    release:id=>call('release',address(asset),u32(id))};
}

// The result of a successful call is the SHA-256 of these bytes, so a copy outlives RPC history.
export function outcomeOf({xdr},{returnValue,resultMetaXdr}) {
  return new xdr.InvokeHostFunctionSuccessPreImage({returnValue,
    events:resultMetaXdr.value.operations[0].events});
}

// Require the contract's Dead error. A fee, timeout or resource failure proves nothing about access.
export function wasRevoked(result) {
  return result.diagnosticEventsXdr?.some(d => d.event.body.value.topics.some(t =>
    t.type === 'scvError' && t.value.type === 'sceContract' && t.value.contractCode === 5)) === true;
}
