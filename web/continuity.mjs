// One public pairing request and one account-bound proof. Neither private key crosses devices.
import {dailyKey,generatePair,check,hex,unit,network,digests} from './account-keys.mjs';
import {accountTransport,decimal,exitTransaction} from './account-transport.mjs';
import {transport} from './lifeboat-transport.mjs';
import {submitContract} from './account-fees.mjs';
import {payrollHash,verifier,verifierHash} from './account-deployment.mjs';

const format='afterlight-payroll-pair-v1';
export function readKey(request){
  check(request?.format===format && request.network===network &&
    typeof request.key==='string' && /^[a-f0-9]{3904}$/.test(request.key));
  return Uint8Array.from(request.key.match(/../g),n=>parseInt(n,16));
}
export const fingerprint=(sdk,request)=>hex(sdk.hash(readKey(request))).slice(0,24);

// One slot per browser profile. add() prevents competing tabs overwriting a saved key.
async function slot(op,value,index=network){
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('afterlight-testnet-receiver',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('keys');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>resolve(open.result);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys',op==='get'?'readonly':'readwrite');
      const keys=tx.objectStore('keys');
      const query=keys.get(index);
      query.onsuccess=()=>{
        if(op==='add')keys.add(value,index);
        if(op==='delete'){
          if(query.result?.id!==value)tx.abort();
          else keys.delete(index);
        }
      };
      tx.oncomplete=()=>resolve(query.result);
      tx.onabort=()=>reject(tx.error??Error('Saved request changed.'));
    });
  }finally{db.close();}
}

export const savedRequest=async()=> (await slot('get'))?.id;
export const forgetRequest=id=>slot('delete',id);

export async function receiver(sdk,mode='temporary'){
  check(['temporary','save','resume'].includes(mode));
  if(mode==='save'){
    const pair=await generatePair();
    await slot('add',{id:hex((await dailyKey(pair)).key),pair});
  }
  const saved=mode==='temporary'?null:await slot('get');
  check(mode==='temporary'||saved?.pair);
  const replacement=await dailyKey(saved?.pair);
  const request={format,network,key:hex(replacement.key)};
  if(saved){
    check(request.key===saved.id);
    // Exercise the cloned key before handing out its public request.
    await replacement.sign('PAIR',crypto.getRandomValues(new Uint8Array(32)));
  }
  const chain=transport(sdk),{server,bytes,u32}=chain;
  const payer=sdk.Keypair.random();
  let bound,funded=false,paymentAttempted=false;
  async function resume(packet,record,progress){
    check(!paymentAttempted);
    const {contract,owner,proof}=packet;
    check(packet.network===network && packet.format===format && packet.key===request.key &&
      sdk.StrKey.isValidContract(contract)&&sdk.StrKey.isValidEd25519PublicKey(owner)&&
      typeof proof==='string'&&/^[a-f0-9]+$/.test(proof)&&proof.length%2===0&&proof.length<=260000);
    const envelope=Uint8Array.from(proof.match(/../g),n=>parseInt(n,16));
    check(hex(envelope.subarray(72,104))===hex(sdk.StrKey.decodeEd25519PublicKey(owner)));
    check(!bound||bound===contract);
    const pinned=async(id,hash)=>check(hex(sdk.hash(await server.getContractWasmByContractId(id)))===hash);
    check((await server.getNetwork()).passphrase===network);
    await Promise.all([pinned(contract,payrollHash),pinned(verifier,verifierHash)]);
    bound=contract;
    if(!funded){await chain.fund(payer);funded=true;}
    const instance=new sdk.Contract(contract);
    async function read(name){
      const {values:[source]}=await chain.entries([payer]);
      const res=await server.simulateTransaction(chain.build(payer,source.seqNum,[instance.call(name)]));
      check(sdk.rpc.Api.isSimulationSuccess(res)&&!!res.result);
      return sdk.scValToNative(res.result.retval);
    }
    async function send(label,op){
      const tx=await submitContract(sdk,chain,payer,payer,op,{limit:8500n*unit});
      const value=tx.returnValue&&sdk.scValToNative(tx.returnValue);
      record({step:label+(typeof value==='boolean'?(value?' paid':' skipped'):''),
        result:'success',hash:tx.txHash,ledger:tx.ledger});
      return value;
    }
    const {account:a}=await read('state');
    const batch=await read('payroll');
    check(a.owner===owner&&a.verifier===verifier&&a.assets.length===1&&
      a.assets[0]===sdk.Asset.native().contractId(network)&&batch.lines.length===2&&
      batch.lines.every(([,amount])=>amount===150n*unit));
    if(a.epoch===0){
      const context=digests(sdk,contract,owner,a.label).context(replacement.key);
      await send('Recovered on second device',instance.call('recover',bytes(envelope),bytes(replacement.key),
        bytes(await replacement.sign('RECOVER',context))));
    }
    const {account:pending}=await read('state');
    check(pending.epoch===1);
    if(pending.recovery[0]==='Pending'){
      const p=pending.recovery[1];
      check(hex(p.key)===request.key);
      for(const i of [0,1])await send(i?'Invoice B':'Invoice A',instance.call('settle',u32(i)));
      await accountTransport(sdk).waitFor(p.ready_time,p.ready_ledger,seconds=>progress('Activation in '+seconds+' seconds.'));
      await send('Activated replacement',instance.call('finish'));
    }
    const {account:b,at}=await read('state');
    check(b.recovery[0]==='On'&&b.epoch===1&&hex(b.key)===request.key&&(await read('payroll')).paid===3);
    // A fixed test transfer to the receiver's disposable fee account, never a file-provided address.
    // The initial 10 XLM payment consumes nonce zero. Grants have their own
    // counters. Never advance to a fresh nonce on reload or in a competing tab.
    if(b.nonce!==1n)throw Error('Check replacement history');
    const amount=unit,to=payer.publicKey(),asset=b.assets[0];
    const order={amount,to,asset,epoch:b.epoch,nonce:b.nonce,valid_until:at.time+1800n};
    const digest=digests(sdk,contract,owner,b.label).order(order);
    const sig=await replacement.sign('PAY',digest);
    paymentAttempted=true;
    check(await send('Replacement paid 1 XLM',instance.call('pay',accountTransport(sdk).struct(order),bytes(sig)))==null);
    return owner;
  }
  return {request,resume};
}

// Standby exit is separate from proof recovery. Its classic signer becomes usable only after expiry.
const standbySlot=network+'/standby-v1';
export const removeStandby=id=>slot('delete',id,standbySlot);

export async function standbyKey(sdk){
  let saved=await slot('get',null,standbySlot);
  if(!saved){
    const pair=await crypto.subtle.generateKey('Ed25519',false,['sign','verify']);
    const id=sdk.StrKey.encodeEd25519PublicKey(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)));
    await slot('add',{id,pair},standbySlot);
    saved=await slot('get',null,standbySlot);
  }
  const {id,pair}=saved;
  check(!pair.privateKey.extractable&&pair.privateKey.algorithm.name==='Ed25519');
  async function sign(bytes){
    const sig=new Uint8Array(await crypto.subtle.sign('Ed25519',pair.privateKey,bytes));
    check(sdk.Keypair.fromPublicKey(id).verify(bytes,sig));
    return sig;
  }
  await sign(crypto.getRandomValues(new Uint8Array(32)));
  return {id,sign};
}

export async function prepareExit(sdk,address,record){
  check(sdk.StrKey.isValidEd25519PublicKey(address));
  const session=accountTransport(sdk,(step,event)=>record({step,...event}));
  const daily=await dailyKey();
  const info=await session.open(daily.key,sdk.hash(crypto.getRandomValues(new Uint8Array(32))),60,false,false,address);
  await session.freeze();
  return [info.owner,info.expires,info.sequence].join('.');
}

export function parseExit(sdk,code){
  const fields=code.split('.');
  const [owner,expiry,seq]=fields;
  check(fields.length===3&&sdk.StrKey.isValidEd25519PublicKey(owner)&&
    /^[1-9][0-9]{0,9}$/.test(expiry)&&Number(expiry)<4294967295&&
    /^[1-9][0-9]{0,18}$/.test(seq)&&BigInt(seq)<9223372036854775805n);
  return {owner,expiry:Number(expiry),seq:BigInt(seq)};
}

// One step past the exit the account has not paid yet. Any further and it already has,
// perhaps in an attempt whose reply was lost.
function unspent(account,seq){
  if(account.seqNum>seq+1n)throw Object.assign(Error('Already used.'),{used:true});
  check(account.seqNum===seq+1n);
}

// Anyone holding the public coordinates can submit this exact signer change.
// No private key, payment operation or externally supplied envelope is accepted.
export async function activateExit(sdk,id,code,record,progress){
  check(sdk.StrKey.isValidEd25519PublicKey(id));
  const key={id};
  const {owner,expiry,seq}=parseExit(sdk,code);
  const {TransactionBuilder,Keypair}=sdk;
  const chain=transport(sdk),account=Keypair.fromPublicKey(owner);
  const {submit}=chain.client(account,(step,event)=>record({step,...event}));
  const exit=exitTransaction(sdk,owner,seq,key.id,expiry);
  check((await chain.server.getNetwork()).passphrase===network);
  let current=await chain.entries([account]);
  if(current.values[0].seqNum===seq){
    const a=current.values[0],s=a.signers[0];
    check(hex(a.thresholds.value)==='00010101'&&a.signers.length===1&&s.weight===1&&
      s.key.type==='signerKeyTypePreAuthTx'&&hex(s.key.preAuthTx.value)===hex(exit.hash()));
    if(expiry-current.ledger>30)throw Object.assign(Error('Too early.'),{early:expiry+1-current.ledger});
    for(let n=0;current.ledger<=expiry;n++){
      check(n<90);
      progress('Waiting for allowance expiry. Ledger '+current.ledger+' of '+(expiry+1)+'.');
      await new Promise(r=>setTimeout(r,3000));
      current=await chain.entries([account]);
    }
    const ledger=await submit('Activated standby signer',exit);
    current=await chain.entries([account],ledger);
  }else{
    // On resume, require the exact exit in history. A pasted sequence alone
    // must never turn the standby key into a general payment signer.
    unspent(current.values[0],seq);
    const hash=hex(exit.hash());
    const result=await chain.server.getTransaction(hash);
    check(result.status==='SUCCESS'&&result.txHash===hash&&result.ledger>expiry&&
      hex(TransactionBuilder.fromXDR(result.envelopeXdr.toXdr('base64'),network).hash())===hash);
  }
  const a=current.values[0],s=a.signers[0];
  check(current.ledger>expiry&&a.seqNum===seq+1n&&hex(a.thresholds.value)==='00010101'&&
    a.signers.length===1&&s.weight===1&&s.key.type==='signerKeyTypeEd25519'&&
    hex(s.key.ed25519.value)===hex(sdk.StrKey.decodeEd25519PublicKey(key.id)));
  return {owner,ledger:current.ledger};
}

// Everything the recovered account may spend. The network keeps the reserve, and
// open offers keep what they promised.
export function spendable(account,fee=1000n){
  const v1=account.ext.value,v2=v1?.ext.value;
  const entries=2+account.numSubEntries+(v2?.numSponsoring??0)-(v2?.numSponsored??0);
  const free=account.balance-BigInt(entries)*unit/2n-(v1?.liabilities.selling??0n)-fee;
  return free>0n?free:0n;
}

// Build the payment that empties a recovered account into its backup wallet. The fixed
// sequence means a repeated attempt can never pay twice.
export async function prepareReturn(sdk,id,code){
  const {owner,seq}=parseExit(sdk,code);
  check(sdk.StrKey.isValidEd25519PublicKey(id)&&id!==owner);
  const chain=transport(sdk),account=sdk.Keypair.fromPublicKey(owner);
  const {values:[a]}=await chain.entries([account]);
  unspent(a,seq);
  const amount=spendable(a);
  if(!amount)return {amount};
  const {Operation,Asset}=sdk;
  return {amount,tx:chain.build(account,a.seqNum,
    [Operation.payment({destination:id,asset:Asset.native(),amount:decimal(amount)})])};
}

export async function sendReturn(sdk,tx,record){
  const chain=transport(sdk);
  return chain.client(sdk.Keypair.fromPublicKey(tx.source),(step,event)=>record({step,...event}))
    .submit('Returned test XLM to the backup wallet',tx);
}

export async function finishExit(sdk,key,code,record,progress){
  const {owner,ledger:at}=await activateExit(sdk,key.id,code,record,progress);
  const {seq}=parseExit(sdk,code);
  const {Operation,Keypair}=sdk;
  const account=Keypair.fromPublicKey(owner),recipient=Keypair.random();
  const chain=transport(sdk);
  const {submit}=chain.client(recipient,(step,event)=>record({step,...event}));
  const {values:[a]}=await chain.entries([account],at);
  check(a.seqNum===seq+1n);
  // The only signed transfer creates a fresh disposable account. A retry cannot advance the sequence.
  const tx=chain.build(account,a.seqNum,[Operation.createAccount({destination:recipient.publicKey(),startingBalance:'2'})]);
  const sig=await key.sign(tx.hash());
  tx.addSignature(key.id,btoa(String.fromCharCode(...sig)));
  const ledger=await submit('Sent 2 test XLM from the original address',tx);
  const {values:[after,dest]}=await chain.entries([account,recipient],ledger);
  check(after.seqNum===seq+2n&&dest.balance===2n*unit);
  return owner;
}
