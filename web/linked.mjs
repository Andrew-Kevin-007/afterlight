import {check,dailyKey,digests,hex,network,random32,unit} from './account-keys.mjs';
import {accountHash,verifier} from './account-deployment.mjs';
import {accountTransport,outcomeOf} from './account-transport.mjs';
import {transport} from './lifeboat-transport.mjs';
import {registryTerms,registryWasm,imports} from './verify-commitments.mjs';
import {submitContract} from './account-fees.mjs';
import {browserProof} from './account-proof.mjs';

// Allow only public identifiers. No imported addresses, URLs or operations are used as signing requests.
export function reference(sdk,obj){
  const {owner,controller,registry,opens,recipient,terms}=obj;
  check(obj.format==='afterlight-linked-v1'&&obj.network===network&&
    [owner,recipient].every(a=>sdk.StrKey.isValidEd25519PublicKey(a))&&owner!==recipient&&
    [controller,registry].every(a=>sdk.StrKey.isValidContract(a))&&controller!==registry&&
    Number.isSafeInteger(opens)&&opens>0&&opens<=0xffffffff-5000);
  return {format:obj.format,network,owner,controller,registry,opens,recipient,terms:registryTerms(terms)};
}
function layout(sdk,r){
  return imports(sdk,{format:'afterlight-commitments-v2',recipient:r.recipient,terms:r.terms,
    opens:r.opens,expires:r.opens+5000});
}

// A network retry can repeat a read. It must never repeat a submission.
export async function inspectLinked(sdk,input){
  for(let attempt=0;;attempt++){
    try{return await readOnce(sdk,input);}
    catch(error){
      if(attempt>=1||error.message!=='Read crossed ledgers. Refresh.')throw error;
      await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
    }
  }
}
async function readOnce(sdk,input){
  const r=reference(sdk,input);
  const {server,build}=transport(sdk,true);
  check((await server.getNetwork()).passphrase===network);
  const registry=new sdk.Contract(r.registry),controller=new sdk.Contract(r.controller);
  const asset=sdk.Asset.native().contractId(network);
  const reader=sdk.Keypair.random();
  const {key,value}=layout(sdk,r);
  await Promise.all([[r.registry,registryWasm],[r.controller,accountHash]].map(async([id,hash])=>
    check(hex(sdk.hash(await server.getContractWasmByContractId(id)))===hash)));
  const requests=[registry.call('config'),controller.call('state'),
    controller.call('exposure',new sdk.Address(asset).toScVal()),
    ...r.terms.ids.map(id=>registry.call('lookup',sdk.nativeToScVal(key(id))))];
  for(let i=0;i<6;i++){
    const reads=await Promise.all(requests.map(async op=>{
      const result=await server.simulateTransaction(build(reader,0,[op]));
      check(sdk.rpc.Api.isSimulationSuccess(result)&&!sdk.rpc.Api.isSimulationRestore(result)&&result.result);
      return [result.latestLedger,sdk.scValToNative(result.result.retval)];
    }));
    const ledger=reads[0][0];
    if(!reads.every(([l])=>l===ledger))continue;
    const [config,state,exposure,...records]=reads.map(([,v])=>v);
    check(config[0]===r.owner&&config[1]===asset&&state.account.owner===r.owner&&
      state.account.verifier===verifier&&state.account.assets.length===1&&state.account.assets[0]===asset&&
      state.at.ledger===ledger&&exposure.at.ledger===ledger&&state.at.revision===exposure.at.revision);
    const recovery=state.account.recovery[0];
    check(recovery!=='Pending'||exposure.now===0n);
    const rows=records.map((record,j)=>{
      const {recipient,amount,opens,expires}=record.terms;
      check(recipient===r.recipient&&amount===value&&opens===r.opens&&expires===opens+5000);
      const status=record.status[0];
      check(['Paid','Funded','Refunded'].includes(status));
      return {id:r.terms.ids[j],status};
    });
    return {ledger,epoch:state.at.epoch,recovery,flexibleStroops:String(exposure.now),rows};
  }
  throw Error('Read crossed ledgers. Refresh.');
}

export function linkedRun(sdk,{record=()=>{},progress=()=>{}}={}){
  const chain=accountTransport(sdk,record,undefined,true);
  let ref,replacement,ready,payer;
  const {call,bytes}=chain;
  const relay=transport(sdk,true);
  return {
    async open(input){
      check(!ref);
      const daily=await dailyKey();
      const id=await chain.open(daily.key,sdk.hash(random32()),60,false,false,null,null,registryTerms(input));
      await chain.freeze();
      const state=await chain.snapshot();
      check(state.managed===100n*unit&&state.epoch===0&&state.balance===1000n*unit);
      ref=reference(sdk,{format:'afterlight-linked-v1',network,owner:id.owner,controller:id.contract,
        registry:id.escrow.contract,terms:id.escrow.terms,recipient:id.to,opens:id.escrow.opens});
      return structuredClone(ref);
    },
    async recover(){
      check(ref&&!replacement);
      const initial=await chain.snapshot();
      check(initial.epoch===0&&!initial.pending);
      replacement=await dailyKey();
      const context=digests(sdk,ref.controller,ref.owner,initial.account.label).context(replacement.key);
      check(hex(await chain.inspect(call('context',bytes(replacement.key))))===hex(context));
      progress('Generating the owner proof on this device…');
      const proof=await browserProof(chain.proofInput(),context);
      await chain.transaction('Recover with one proof',call('recover',bytes(proof),bytes(replacement.key),
        bytes(await replacement.sign('RECOVER',context))));
      const frozen=await chain.snapshot();
      check(frozen.pending&&frozen.epoch===1&&frozen.managed===0n);
      ready=frozen.account.recovery[1];
    },
    async finish(){
      check(ready);
      await chain.waitFor(ready.ready_time,ready.ready_ledger,n=>progress('Activation wait · '+n+' seconds'));
      await chain.transaction('Activate replacement',call('finish'));
      const state=await chain.snapshot();
      check(!state.pending&&state.epoch===1&&hex(state.account.key)===hex(replacement.key)&&state.managed===100n*unit);
      ready=null;
    },
    async settle(input,id){
      const r=reference(sdk,input);
      check(r.terms.ids.includes(id));
      const {key,value}=layout(sdk,r);
      const before=await inspectLinked(sdk,r);
      check(before.ledger<r.opens+5000);
      if(!payer){
        const fresh=sdk.Keypair.random();
        await relay.fund(fresh);
        payer=fresh;
      }
      const op=new sdk.Contract(r.registry).call('settle',sdk.nativeToScVal(key(id)));
      const tx=await submitContract(sdk,relay,payer,payer,op,{limit:5n*unit});
      const result=outcomeOf(sdk,tx);
      const paid=sdk.scValToNative(tx.returnValue);
      const transfers=result.events.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
      check(typeof paid==='boolean'&&transfers.length===Number(paid));
      if(paid){
        const {topics,data}=transfers[0].body.value;
        check(sdk.StrKey.encodeContract(transfers[0].contractId.value)===sdk.Asset.native().contractId(network)&&
          sdk.scValToNative(topics[1])===r.registry&&sdk.scValToNative(topics[2])===r.recipient&&
          sdk.scValToNative(data)===value);
      }
      record((paid?'Paid ':'Skipped ')+id,{result:'success',ledger:tx.ledger,hash:tx.txHash,
        outcome:result.toXdr('base64'),feeStroops:String(tx.resultXdr.feeCharged)});
      return paid;
    },
  };
}

// The file supplies references only. Recover the original transfers from RPC even when
// they were delivered in another profile. Never treat the file's event log as evidence.
export async function reconcileLinked(sdk,input){
  const r=reference(sdk,input);
  const snapshot=await inspectLinked(sdk,r);
  const {server}=transport(sdk,true);
  const {key,value}=layout(sdk,r);
  const decode=sdk.scValToNative;
  const transfers=[];
  for(const {id,status} of snapshot.rows){
    if(status==='Funded')continue;
    const topics=[[sdk.xdr.ScVal.scvSymbol('closed'),sdk.nativeToScVal(key(id))].map(v=>v.toXdr('base64'))];
    const {events}=await server.getEvents({startLedger:r.opens,limit:10,
      filters:[{type:'contract',contractIds:[r.registry],topics}]});
    const matches=events.filter(e=>e.inSuccessfulContractCall!==false&&e.contractId?.contractId()===r.registry&&
      e.ledger>=r.opens&&e.ledger<=snapshot.ledger&&decode(e.topic[0])==='closed'&&
      hex(decode(e.topic[1]))===hex(key(id))&&decode(e.value).status[0]===status);
    check(matches.length===1);
    const [{txHash:hash,ledger}]=matches;
    check(/^[0-9a-f]{64}$/.test(hash));
    const tx=await server.getTransaction(hash);
    check(tx.status==='SUCCESS'&&tx.txHash===hash&&tx.ledger===ledger);
    const envelope=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr,network);
    check(hex(envelope.hash())===hash);
    const inner=envelope.innerTransaction??envelope;
    const method=status==='Paid'?'settle':'refund';
    const to=status==='Paid'?r.recipient:r.owner;
    const op=inner.operations[0];
    check(inner.operations.length===1&&op.type==='invokeHostFunction'&&
      sdk.Address.fromScAddress(op.func.value.contractAddress).toString()===r.registry&&
      op.func.value.functionName.toString()===method&&op.func.value.args.length===1&&
      hex(decode(op.func.value.args[0]))===hex(key(id)));
    const outcome=outcomeOf(sdk,tx);
    const emitted=(address,name)=>outcome.events.filter(e=>e.contractId&&
      sdk.StrKey.encodeContract(e.contractId.value)===address&&decode(e.body.value.topics[0])===name)
      .map(e=>e.body.value);
    const paid=emitted(sdk.Asset.native().contractId(network),'transfer');
    const closed=emitted(r.registry,'closed');
    check(decode(outcome.returnValue)===true&&paid.length===1&&closed.length===1&&
      decode(paid[0].topics[1])===r.registry&&decode(paid[0].topics[2])===to&&decode(paid[0].data)===value&&
      hex(decode(closed[0].topics[1]))===hex(key(id))&&decode(closed[0].data).status[0]===status);
    transfers.push({id,method,ledger,hash,to,amountStroops:String(value),feeStroops:String(tx.resultXdr.feeCharged),
      feeSource:envelope.feeSource??inner.source});
  }
  return {snapshot,transfers};
}
