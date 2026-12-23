// One public pairing request and one account-bound proof. Neither private key crosses devices.
import {dailyKey,generatePair,check,hex,unit,network,digests} from './account-keys.mjs';
import {accountTransport} from './account-transport.mjs';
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
async function slot(op,value){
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
      const query=keys.get(network);
      query.onsuccess=()=>{
        if(op==='add')keys.add(value,network);
        if(op==='delete'){
          if(query.result?.id!==value)tx.abort();
          else keys.delete(network);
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
