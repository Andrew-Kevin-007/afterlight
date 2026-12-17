// Public queries and disposable drills deliberately have separate entry points.
// No signing function takes an account, destination, network or key from the UI.
const test='https://horizon-testnet.stellar.org';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function json(url,options={}){
  const r=await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(55000),...options});
  if(r.status===404) throw Error('Account or receipt unavailable on this network.');
  if(r.status===429) throw Error('Network request limit reached. Wait a minute before retrying.');
  if(!r.ok&&r.status!==400) throw Error('Stellar service unavailable ('+r.status+'). Retry later.');
  return r.json();
}
export function review(a){
  const valid=v=>Number.isInteger(v)&&v>=0&&v<=255;
  const limits=a.thresholds;
  if(!a.signers?.length || !a.signers.every(s=>valid(s.weight)) ||
     ![limits?.low_threshold,limits?.med_threshold,limits?.high_threshold].every(valid))
    throw Error('Incomplete account response.');
  const keys=a.signers.filter(s=>s.type==='ed25519_public_key' && s.weight>0).sort((x,y)=>y.weight-x.weight);
  function minimum(limit){
    let sum=0;
    for(let i=0;i<keys.length;i++){
      sum+=keys[i].weight;
      if(sum>=Math.max(1,limit)) return i+1;
    }
    return null;
  }
  return {address:a.account_id,keys,other:a.signers.filter(s=>s.weight>0&&s.type!=='ed25519_public_key').length,
    payments:minimum(limits.med_threshold),changes:minimum(limits.high_threshold),limits};
}
export async function inspect(address,network){
  if(!globalThis.StellarSdk.StrKey.isValidEd25519PublicKey(address)) throw Error('Enter a valid public G address.');
  const base=network==='public'?'https://horizon.stellar.org':test;
  const data=await json(base+'/accounts/'+address);
  if(data.account_id!==address) throw Error('Account response mismatch.');
  return review(data);
}
export async function corroborate(report){
  const confirmed=report.transactions.filter(t=>t.result==='success');
  if(!confirmed.length) throw Error('No confirmed transactions to check.');
  for(const t of confirmed){
    if(!/^[a-f0-9]{64}$/.test(t.hash)) throw Error('Invalid receipt.');
    const data=await json(test+'/transactions/'+t.hash);
    if(data.hash!==t.hash||data.ledger!==t.ledger||!data.successful) throw Error('Receipt mismatch.');
  }
  return confirmed.length;
}
export async function drill(update){
  const {Keypair,Networks,TransactionBuilder,Operation:op,Account,Asset}=globalThis.StellarSdk;
  const [payer,issuer,ordinary,protectedKey,early,trigger,backup,gate]=Array.from({length:8},()=>Keypair.random());
  const id=k=>k.publicKey();
  const owners=[ordinary,protectedKey,early];
  const asset=new Asset('LFUND',id(issuer));
  const report={run:crypto.randomUUID(),started:new Date().toISOString(),network:Networks.TESTNET,
    issuer:id(issuer),status:'running',transactions:[],mode:'browser'};
  function record(step,outcome){
    report.transactions.push({step,...outcome});
    update(report);
  }
  async function account(k){
    const a=await json(test+'/accounts/'+id(k));
    if(a.account_id!==id(k))throw Error('Unexpected account.');
    return a;
  }
  async function build(k,ops,extra=false){
    const a=await account(k);
    const tx=new TransactionBuilder(new Account(id(k),a.sequence),{networkPassphrase:Networks.TESTNET,fee:'1000'});
    for(const operation of ops) tx.addOperation(operation);
    if(extra) tx.setExtraSigners([id(gate)]);
    return tx.setTimeout(180).build();
  }
  async function submit(step,tx,reject=false){
    const hash=hex(tx.hash());
    const result=await json(test+'/transactions',{method:'POST',body:new URLSearchParams({tx:tx.toXDR()})});
    if(reject&&result.extras?.result_codes?.transaction==='tx_bad_auth'){
      record(step,{result:'rejected at submission',attemptedHash:hash,code:'tx_bad_auth'});
      return;
    }
    if(reject||!result.successful||hash!==result.hash||!Number.isInteger(result.ledger))
      throw Error(step+' did not produce the expected ledger result.');
    record(step,{result:'success',hash,ledger:result.ledger});
  }
  async function pay(step,operations,signers=[]){
    const tx=await build(payer,operations);
    tx.sign(payer,...signers);
    await submit(step,tx);
  }
  const transfer=k=>op.payment({source:id(k),asset,destination:id(issuer),amount:'1000'});
  const snapshots=()=>Promise.all(owners.map(async k=>{
    const a=await account(k);
    const b=a.balances.find(b=>b.asset_code==='LFUND'&&b.asset_issuer===id(issuer));
    if(!b?.is_authorized)throw Error('Could not confirm trustline.');
    return {address:id(k),LFUND:b.balance,authorized:true,active:a.signers.filter(s=>s.weight>0).length};
  }));
  try{
    update(report);
    await json('https://friendbot.stellar.org/?addr='+id(payer));
    for(let i=0;i<10;i++){
      try{await account(payer);break;}catch{if(i===9)throw Error('Test funding not indexed.');await wait(1500);}
    }
    await pay('Create disposable accounts',[issuer,...owners,trigger,backup].map(k=>
      op.createAccount({destination:id(k),startingBalance:'20'})));
    const ops=[op.setOptions({source:id(issuer),setFlags:3})];
    for(const k of owners)ops.push(op.changeTrust({source:id(k),asset}),
      op.setTrustLineFlags({source:id(issuer),trustor:id(k),asset,flags:{authorized:true}}),
      op.payment({source:id(issuer),destination:id(k),asset,amount:'1000'}));
    await pay('Authorize trustlines and issue LFUND',ops,[issuer,...owners]);
    async function arm(k,t){
      const tx=await build(t,[op.setOptions({source:id(k),masterWeight:0})],true);
      const signer={preAuthTx:tx.hash(),weight:1};
      return {tx,ops:[op.setOptions({source:id(t),signer,masterWeight:0,lowThreshold:1,medThreshold:1,highThreshold:1}),
        op.setOptions({source:id(k),signer})]};
    }
    const first=await arm(protectedKey,trigger),second=await arm(early,backup);
    await pay('Install gated freezes',[...first.ops,...second.ops],[protectedKey,trigger,early,backup]);
    report.before=await snapshots();
    if(!report.before.every(a=>Number(a.LFUND)===1000))throw Error('Opening balances differ.');
    await pay('Simulated compromise and signer removal',[transfer(ordinary),
      op.setOptions({source:id(early),signer:{preAuthTx:second.tx.hash(),weight:0}}),transfer(early)],[ordinary,early]);
    first.tx.sign(gate);
    await submit('Freeze protected account',first.tx);
    const old=await build(protectedKey,[transfer(protectedKey)]);
    old.sign(protectedKey);
    await submit('Old key attempts payment',old,true);
    report.after=await snapshots();
    if(report.after.map(a=>Number(a.LFUND)).join()!=='0,1000,0'||report.after[1].active!==0)
      throw Error('Final state did not match the drill.');
    report.status='freeze confirmed';
    return report;
  }catch(error){
    report.status='interrupted';
    throw error;
  }finally{update(report);}
}
