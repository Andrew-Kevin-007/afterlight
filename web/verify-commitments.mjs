import {check,hex,network,unit} from './account-keys.mjs';
import {included} from './verify-account.mjs';

// Equal recipients and amounts do not imply equal obligations.
export const registryWasm='c4823a05de5116f318be36295fb487e5620affbbf3aaab36126d4db1afc13a5a';
export const payment=150n*unit;

export function registryTerms(input){
  const {ids,amount}=input??{};
  check(Array.isArray(ids)&&ids.length===3&&new Set(ids).size===3&&
    [...ids].every(id=>typeof id==='string'&&/^[A-Z0-9_-]{1,32}$/.test(id)),
    'Use three different IDs of 1–32 uppercase letters, digits, underscores or hyphens.');
  check(typeof amount==='string'&&/^[1-9][0-9]{0,3}$/.test(amount)&&Number(amount)<=1500,
    'Use 1–1500 whole test XLM per invoice without leading zeros.');
  return {ids:[...ids],amount};
}

export function imports(sdk,r) {
  const {Address,nativeToScVal,xdr}=sdk;
  const legacy=r.format==='afterlight-commitments-v1';
  check(legacy?r.terms===undefined:r.format==='afterlight-commitments-v2');
  const {ids:[a,b,c],amount}=legacy?{ids:['A','B','C'],amount:'150'}:registryTerms(r.terms);
  const value=BigInt(amount)*unit;
  const vec=items=>xdr.ScVal.scvVec(items);
  const u32=n=>nativeToScVal(n,{type:'u32'});
  // V1 used repeated letter bytes. V2 IDs are ASCII right-padded with zeros.
  // NUL is excluded from the input alphabet, so distinct names cannot alias.
  const key=name=>{
    const bytes=new Uint8Array(32);
    if(legacy)bytes.fill(name.charCodeAt(0));
    else bytes.set(new TextEncoder().encode(name));
    return bytes;
  };
  const id=name=>nativeToScVal(key(name));
  const row=name=>vec([id(name),xdr.ScVal.scvMap([
    ['amount',nativeToScVal(value,{type:'i128'})],['expires',u32(r.expires)],
    ['opens',u32(r.opens)],['recipient',new Address(r.recipient).toScVal()]
  ].map(([field,val])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(field),val})))]);
  const batch=(...names)=>vec(names.map(row));
  return {
    key,value,
    steps:[
      ['Fund '+a+' and '+b,'fund',batch(a,b),2n*value,[a,b]],
      ['Pay '+a,'settle',id(a),true,[a]],
      ['Import '+b+', '+c+' and '+a,'fund',batch(b,c,a),value,[c]],
      ['Retry '+a,'settle',id(a),false,[]],
      ['Pay '+b,'settle',id(b),true,[b]],
      ['Pay '+c,'settle',id(c),true,[c]],
      ['Reimport '+c+', '+a+' and '+b,'fund',batch(c,a,b),0n,[]],
    ]
  };
}

// Authenticate all eight operations against Stellar, including the deployed code,
// fee sources and exact ordered import arguments. A UI label is never a verdict.
export async function verifyCommitments(sdk,r){
  const {Address,StrKey,TransactionBuilder,scValToNative}=sdk;
  check(r.network===network&&r.wasmHash===registryWasm);
  const people=[r.treasury,r.recipient,r.relay];
  check(new Set(people).size===3&&people.every(a=>StrKey.isValidEd25519PublicKey(a)));
  check(StrKey.isValidContract(r.contract)&&r.asset===sdk.Asset.native().contractId(network));
  check(Number.isSafeInteger(r.opens)&&r.opens>0&&r.expires===r.opens+5000&&r.expires<=0xffffffff);
  const {steps,key,value}=imports(sdk,r);
  const rows=r.transactions;
  check(Array.isArray(rows)&&rows.length===steps.length+1&&new Set(rows.map(t=>t.hash)).size===rows.length);
  for(const [i,t] of rows.entries()){
    check(t.step===(i?steps[i-1][0]:'Deploy registry')&&t.result==='success');
    check(typeof t.hash==='string'&&/^[0-9a-f]{64}$/.test(t.hash)&&Number.isSafeInteger(t.ledger)&&
      t.ledger>(i?rows[i-1].ledger:r.opens)&&t.ledger<=r.expires);
    check(typeof t.outcome==='string'&&t.outcome.length<=4096&&/^[A-Za-z0-9+/]+={0,2}$/.test(t.outcome));
  }
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  check((await server.getNetwork()).passphrase===network);
  const calls=[];
  for(let i=0;i<rows.length;i+=3){
    calls.push(...await Promise.all(rows.slice(i,i+3).map(t=>included(sdk,server,t))));
  }
  const results=[];
  let totalXlm=0;
  for(const [i,{tx,returnValue,logs}] of calls.entries()){
    const {hash,ledger,feeStroops,step}=rows[i];
    const envelope=TransactionBuilder.fromXDR(tx.envelopeXdr.toXdr('base64'),network);
    check(hex(envelope.hash())===hash&&!envelope.innerTransaction&&envelope.operations.length===1);
    check(feeStroops===String(tx.resultXdr.feeCharged));
    const op=envelope.operations[0];
    check(!op.source&&op.type==='invokeHostFunction');
    const call=op.func.value;
    if(i===0){
      check(envelope.source===r.treasury&&hex(call.executable.value.value)===registryWasm);
      const args=call.constructorArgs;
      check(args.length===2&&scValToNative(args[0])===r.treasury&&scValToNative(args[1])===r.asset);
      check(scValToNative(returnValue)===r.contract);
      continue;
    }
    const [,method,arg,expected,changed]=steps[i-1];
    const deposit=method==='fund';
    check(envelope.source===(deposit?r.treasury:r.relay)&&Address.fromScAddress(call.contractAddress).toString()===r.contract);
    check(call.functionName.toString()===method&&call.args.length===1&&hex(call.args[0].toXdr())===hex(arg.toXdr()));
    check(scValToNative(returnValue)===expected);
    const events=logs.filter(e=>e.contractId&&StrKey.encodeContract(e.contractId.value)===r.contract);
    check(events.length===changed.length);
    for(const [j,event] of events.entries()){
      const {topics,data}=event.body.value;
      check(topics.length===2&&scValToNative(topics[0])===(deposit?'funded':'closed'));
      check(hex(scValToNative(topics[1]))===hex(key(changed[j])));
      if(deposit){
        const {terms}=scValToNative(data);
        check(terms.amount===value&&terms.recipient===r.recipient&&terms.opens===r.opens&&terms.expires===r.expires);
      }else check(scValToNative(data).status[0]==='Paid');
    }
    const amount=deposit?expected:expected?value:0n;
    const transfers=logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
    check(transfers.length===Number(amount>0n));
    if(amount){
      const {contractId,body}=transfers[0];
      const {topics,data}=body.value;
      check(StrKey.encodeContract(contractId.value)===r.asset&&scValToNative(data)===amount);
      check(scValToNative(topics[1])===(deposit?r.treasury:r.contract));
      check(scValToNative(topics[2])===(deposit?r.contract:r.recipient));
    }
    const xlm=Number(amount/unit);
    if(!deposit)totalXlm+=xlm;
    const {instructions,footprint}=envelope.toEnvelope().value.tx.ext.value.resources;
    results.push({step,hash,ledger,feeStroops,method,xlm,instructions,writes:footprint.readWrite.length});
  }
  return {results,totalXlm};
}
