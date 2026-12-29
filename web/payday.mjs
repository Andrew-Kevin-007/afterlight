// A payday with the visitor's own rows, and the reading that lets a payee check it.
// Links carry public values only. Nothing here accepts a secret or a network.
import {check,dailyKey,hex,network,random32,unit} from './account-keys.mjs';
import {accountTransport,contractFootprint,exitTransaction,inspectStorage,unfundedAddresses} from './account-transport.mjs';
import {transport} from './lifeboat-transport.mjs';
import {submitContract} from './account-fees.mjs';
import {payrollHash} from './account-deployment.mjs';

export const maxPeople=32, maxTotal=5000n*unit;
// About five days. New contract storage lasts seven.
const openFor=86400;
// The contract requires a flexible budget. One stroop is the least it accepts.
const flexible=1n;

function stroops(text){
  const match=/^(\d{1,9})(?:\.(\d{1,7}))?$/.exec(text);
  return match?BigInt(match[1])*unit+BigInt((match[2]??'').padEnd(7,'0')):0n;
}

// One person per line: name, address, amount. The name is optional and may contain commas.
export function parsePeople(text,{StrKey}){
  const lines=[],errors=[],seen=new Map();
  let total=0n;
  for(const [i,raw] of text.split(/\r?\n/).entries()){
    if(!raw.trim())continue;
    const line=i+1,fields=raw.split(/[,;\t]/).map(s=>s.trim());
    const [to='',value='']=fields.slice(-2);
    const amount=stroops(value);
    const fail=reason=>errors.push({line,reason});
    if(!StrKey.isValidEd25519PublicKey(to)){fail('Use name, Stellar address, amount. The address starts with G.');continue;}
    if(!amount){fail('Enter an amount above zero with at most seven decimals and no thousands separator.');continue;}
    const key=to+' '+amount;
    if(seen.has(key)){fail('Same address and amount as line '+seen.get(key)+'. Combine them if both are owed.');continue;}
    seen.set(key,line);
    total+=amount;
    lines.push({name:fields.slice(0,-2).join(', ').slice(0,60),to,amount});
  }
  if(lines.length>maxPeople)errors.push({reason:'One payday holds up to '+maxPeople+' payments.'});
  if(total>maxTotal)errors.push({reason:'One Testnet payday holds up to 5,000 test XLM.'});
  return {lines,errors,total};
}

export const formatLink=({contract,exit,row})=>'#'+[contract,exit,...(row===undefined?[]:[row+1])].join('.');
export function parseLink(fragment,{StrKey}){
  const fields=fragment.replace(/^#/,'').split('.'),[contract,exit,number]=fields;
  const valid=(fields.length===2||fields.length===3&&/^([1-9]|[12]\d|3[0-2])$/.test(number))&&
    StrKey.isValidContract(contract)&&StrKey.isValidEd25519PublicKey(exit);
  if(!valid)return null;
  return {contract,exit,...(number?{row:Number(number)-1}:{})};
}

// Fund a fresh account, fix every row in the contract, then switch the account's own key off.
export async function openPayday(sdk,{lines,exit,record,progress,onReference}){
  const {StrKey}=sdk;
  const total=lines.reduce((sum,l)=>sum+l.amount,0n);
  check(lines.length>0&&lines.length<=maxPeople&&total<=maxTotal&&lines.every(l=>l.amount>0n&&
    StrKey.isValidEd25519PublicKey(l.to))&&StrKey.isValidEd25519PublicKey(exit)&&
    new Set(lines.map(l=>l.to+' '+l.amount)).size===lines.length);
  progress('Looking up the people you are paying…');
  const people=[...new Set(lines.map(l=>l.to))];
  const fresh=await unfundedAddresses(sdk,transport(sdk).server,people);
  const session=accountTransport(sdk,record);
  progress('Fixing every address and amount on Stellar…');
  const daily=await dailyKey();
  const {contract}=await session.open(daily.key,sdk.hash(random32()),60,false,true,exit,{
    lines,fresh,limit:flexible,window:openFor,balance:total+5n*unit,
    // Save only the public lookup coordinates before the constructor can reach a ledger.
    onContract:contract=>onReference?.({contract,exit}),
  });
  progress('Switching off the account’s own key, then trying it…');
  await session.freeze();
  return {contract,exit};
}

// Pure. Every condition is reported separately, and an unmet one is never softened.
export function assess(sdk,{exit,account,batch,exposure,until,recovery}){
  const {lines,paid,reserved,expires}=batch,{ledger,epoch}=exposure.at;
  check(lines.length>0&&lines.length<=maxPeople&&Number.isInteger(paid)&&paid>=0&&paid<2**lines.length);
  check(['On','Off','Pending'].includes(recovery)&&exposure.now>=0n&&
    (recovery!=='Pending'||exposure.now===0n));
  const rows=lines.map(([to,amount],i)=>({to,amount,paid:(paid&1<<i)!==0}));
  const owed=rows.reduce((sum,r)=>r.paid?sum:sum+r.amount,0n);
  check(owed===reserved);
  const [signer]=account.signers;
  const locked=hex(account.thresholds.value)==='00010101'&&account.signers.length===1&&
    signer.weight===1&&signer.key.type==='signerKeyTypePreAuthTx'&&hex(signer.key.preAuthTx.value)===
      hex(exitTransaction(sdk,exposure.owner,account.seqNum,exit,expires).hash());
  // The exit signer must be the only entry the account owns. An open offer could sell the balance to anyone.
  const v1=account.ext.value,v2=v1?.ext.value;
  const plain=account.numSubEntries===1&&(v1?.liabilities.selling??0n)===0n&&(v2?.numSponsoring??0)===0;
  const minimum=3n*unit/2n;
  const funded=plain&&exposure.allowance>=owed&&account.balance-minimum>=owed;
  // Both the contract instance and the executable must outlive this payday.
  check(until.length===2&&until.every(Number.isSafeInteger));
  const stored=Math.min(...until)>=expires;
  // The observed ledger has already closed. The next one must still allow a transfer.
  const open=ledger<expires;
  return {rows,owed,expires,ledger,locked,funded,open,stored,confirmed:locked&&funded&&open&&stored,owner:exposure.owner,
    until,epoch,recovery,flexible:exposure.now,
    closeCode:[exposure.owner,expires,account.seqNum].join('.')};
}

export function timeLeft({expires,ledger}){
  const remaining=expires-ledger;
  if(remaining<=0)return 'Closed at ledger '+expires;
  if(remaining<=12)return 'Closing soon · '+remaining+(remaining===1?' ledger left':' ledgers left');
  const minutes=remaining/12;
  if(minutes<60)return 'About '+Math.ceil(minutes)+' minutes left';
  const hours=Math.round(minutes/60);
  if(hours<48)return 'About '+hours+(hours===1?' hour left':' hours left');
  return 'About '+Math.round(hours/24)+' days left';
}

// Public state at a named ledger. A status export is distinct from the guided run's transaction proof.
export function statusReport({contract,exit},view){
  return {
    format:'afterlight-payday-status-v1',network,contract,exit,owner:view.owner,ledger:view.ledger,
    expires:view.expires,epoch:view.epoch,recovery:view.recovery,flexibleStroops:String(view.flexible),
    rows:view.rows.map(({to,amount,paid},index)=>({
      row:index+1,to,amountStroops:String(amount),status:paid?'paid':view.open?'unpaid':'expired',
    })),
  };
}

export async function readPayday(sdk,{contract,exit},minLedger=0){
  const {Contract,Keypair,Address,Asset,rpc,scValToNative}=sdk;
  const chain=transport(sdk),{server}=chain;
  check((await server.getNetwork()).passphrase===network);
  check(hex(sdk.hash(await server.getContractWasmByContractId(contract)))===payrollHash,
    'This link does not point to an Afterlight payday.');
  const instance=new Contract(contract),reader=Keypair.random();
  const asset=Asset.native().contractId(network);
  const read=async(method,...args)=>{
    const result=await server.simulateTransaction(chain.build(reader,0,[instance.call(method,...args)]));
    check(rpc.Api.isSimulationSuccess(result)&&!rpc.Api.isSimulationRestore(result)&&!!result.result,
      'Stellar could not read this payday. Try again.');
    return {value:scValToNative(result.result.retval),ledger:result.latestLedger};
  };
  const {until,ledger:storageLedger}=await inspectStorage(sdk,server,contractFootprint(sdk,[[contract,payrollHash]]));
  for(let attempt=0;attempt<5;attempt++){
    const [state,payroll,limits]=await Promise.all([
      read('state'),read('payroll'),read('exposure',new Address(asset).toScVal()),
    ]);
    // payroll() does not carry a revision. Never combine results from different ledgers.
    if(state.ledger!==payroll.ledger||state.ledger!==limits.ledger||state.ledger<minLedger)continue;
    const {account:rules,at}=state.value,batch=payroll.value,exposure=limits.value;
    check(rules.assets.length===1&&rules.assets[0]===asset);
    check(batch,'This contract holds no payday.');
    const {values:[account],ledger}=await chain.entries([Keypair.fromPublicKey(rules.owner)]);
    if(exposure.at.revision!==at.revision||exposure.balance!==account.balance||ledger!==state.ledger)continue;
    const view=assess(sdk,{exit,account,batch,until,recovery:rules.recovery[0],exposure:{...exposure,owner:rules.owner}});
    return {...view,storageLedger,verifier:rules.verifier,balance:account.balance,allowance:exposure.allowance};
  }
  throw Error('The ledger changed during the read. Try again.');
}

// Anyone may ask Stellar to make an approved payment. The caller pays the fee and chooses nothing.
export function relay(sdk){
  const chain=transport(sdk),payer=sdk.Keypair.random();
  let funded=false;
  return async(contract,row)=>{
    check(Number.isInteger(row)&&row>=0&&row<maxPeople);
    if(!funded){await chain.fund(payer);funded=true;}
    const done=await submitContract(sdk,chain,payer,payer,
      new sdk.Contract(contract).call('settle',chain.u32(row)),{limit:5n*unit});
    return {paid:sdk.scValToNative(done.returnValue),hash:done.txHash,ledger:done.ledger};
  };
}

// One click, two disposable senders. Neither has access to the payroll keys.
export async function racePayday(sdk,{progress,record,onReference,onAttempt}){
  const {verifyRace}=await import('./verify-account.mjs');
  const chain=transport(sdk);
  const receiver=sdk.Keypair.random().publicKey();
  const amount=150n*unit;
  const ref=await openPayday(sdk,{lines:[{to:receiver,amount}],exit:sdk.Keypair.random().publicKey(),
    progress,record,onReference});
  progress('Funding two separate Testnet fee accounts…');
  const payers=[sdk.Keypair.random(),sdk.Keypair.random()];
  for(const payer of payers)await chain.fund(payer);
  const before=await readPayday(sdk,ref);
  const row=before.rows[0];
  check(before.confirmed&&before.rows.length===1&&!row.paid&&row.to===receiver&&row.amount===amount);
  const balance=async ledger=>(await chain.entries([sdk.Keypair.fromPublicKey(receiver)],ledger)).values[0].balance;
  const start=await balance(before.ledger);
  progress('Sending two requests for the same invoice…');
  const request=new sdk.Contract(ref.contract).call('settle',chain.u32(0));
  const attempts=await Promise.allSettled(payers.map(async(payer,i)=>{
    const tx=await submitContract(sdk,chain,payer,payer,request,{limit:5n*unit});
    onAttempt(i,tx.txHash,tx.ledger);
    return tx;
  }));
  check(attempts.every(a=>a.status==='fulfilled'),'Could not confirm both relay attempts.');
  progress('Matching settlement events, transfers and the recipient balance…');
  const results=verifyRace(sdk,{...ref,owner:before.owner,asset:sdk.Asset.native().contractId(network),
    staff:[receiver]},attempts.map(a=>a.value));
  const last=Math.max(...results.map(r=>r.ledger));
  const after=await readPayday(sdk,ref,last);
  const end=await balance(after.ledger);
  check(after.rows[0].paid&&after.owed===0n&&end-start===amount);
  return {receiver,start,end,results};
}
