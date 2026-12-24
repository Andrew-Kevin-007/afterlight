// A payday with the visitor's own rows, and the reading that lets a payee check it.
// Links carry public values only. Nothing here accepts a secret or a network.
import {check,dailyKey,hex,network,random32,unit} from './account-keys.mjs';
import {accountTransport,contractFootprint,exitTransaction,inspectStorage} from './account-transport.mjs';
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
export async function openPayday(sdk,{lines,exit,record,progress}){
  const {StrKey,Keypair,xdr}=sdk;
  const total=lines.reduce((sum,l)=>sum+l.amount,0n);
  check(lines.length>0&&lines.length<=maxPeople&&total<=maxTotal&&lines.every(l=>l.amount>0n&&
    StrKey.isValidEd25519PublicKey(l.to))&&StrKey.isValidEd25519PublicKey(exit));
  progress('Looking up the people you are paying…');
  const people=[...new Set(lines.map(l=>l.to))];
  const {entries}=await transport(sdk).server.getLedgerEntries(...people.map(to=>
    xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:Keypair.fromPublicKey(to).xdrPublicKey()}))));
  const known=new Set(entries.map(e=>StrKey.encodeEd25519PublicKey(e.val.value.accountId.value.value)));
  const session=accountTransport(sdk,record);
  progress('Fixing every address and amount on Stellar…');
  const daily=await dailyKey();
  const {contract}=await session.open(daily.key,sdk.hash(random32()),60,false,true,exit,
    {lines,fresh:people.filter(to=>!known.has(to)),limit:flexible,window:openFor,balance:total+5n*unit});
  progress('Switching off the account’s own key, then trying it…');
  await session.freeze();
  return {contract,exit};
}

// Pure. Every condition is reported separately, and an unmet one is never softened.
export function assess(sdk,{exit,account,batch,exposure,storedUntil}){
  const {lines,paid,reserved,expires}=batch,{ledger}=exposure.at;
  const rows=lines.map(([to,amount],i)=>({to,amount,paid:(paid&1<<i)!==0}));
  const owed=rows.reduce((sum,r)=>r.paid?sum:sum+r.amount,0n);
  check(owed===reserved&&paid>>>0<2**lines.length);
  const [signer]=account.signers;
  const locked=hex(account.thresholds.value)==='00010101'&&account.signers.length===1&&
    signer.key.type==='signerKeyTypePreAuthTx'&&hex(signer.key.preAuthTx.value)===
      hex(exitTransaction(sdk,exposure.owner,account.seqNum,exit,expires).hash());
  // The exit signer must be the only entry the account owns. An open offer could sell the balance to anyone.
  const v1=account.ext.value,v2=v1?.ext.value;
  const plain=account.numSubEntries===1&&(v1?.liabilities.selling??0n)===0n&&(v2?.numSponsoring??0)===0;
  const minimum=3n*unit/2n;
  const funded=plain&&exposure.allowance>=owed&&account.balance-minimum>=owed;
  const stored=storedUntil>=expires;
  const open=ledger<=expires;
  return {rows,owed,expires,ledger,locked,funded,open,stored,guaranteed:locked&&funded&&open&&stored,owner:exposure.owner,
    closeCode:[exposure.owner,expires,account.seqNum].join('.')};
}

export async function readPayday(sdk,{contract,exit}){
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
    return scValToNative(result.result.retval);
  };
  const {until:[storedUntil]}=await inspectStorage(sdk,server,contractFootprint(sdk,[[contract,payrollHash]]));
  for(let attempt=0;attempt<5;attempt++){
    const {account:rules,at}=await read('state');
    check(rules.assets.length===1&&rules.assets[0]===asset);
    const {values:[account],ledger}=await chain.entries([Keypair.fromPublicKey(rules.owner)]);
    const batch=await read('payroll');
    check(batch,'This contract holds no payday.');
    const exposure=await read('exposure',new Address(asset).toScVal());
    // A payment between these reads moves the revision or the balance. Read again.
    if(exposure.at.revision!==at.revision||exposure.balance!==account.balance||exposure.at.ledger<ledger)continue;
    return assess(sdk,{exit,account,batch,storedUntil,exposure:{...exposure,owner:rules.owner}});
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
