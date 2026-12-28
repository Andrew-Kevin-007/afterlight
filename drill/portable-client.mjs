// A small second application using only public references and one-use fee accounts.
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {continuity} from '../portable/continuity.mjs';

const [action,input,to,amount,...rest]=process.argv.slice(2);
const client=continuity(sdk);
const print=data=>console.log(JSON.stringify(data,(_,v)=>typeof v==='bigint'?v.toString():v,2));
try{
  if(action==='verify'&&input&&to===undefined){
    print(await client.verify(JSON.parse(readFileSync(input,'utf8'))));
  }else if(action==='read'&&input&&to===undefined){
    const {contract,owner,confirmed,ledger,expires,rows}=await client.read(input);
    print({contract,owner,ledger,confirmed,expires,rows});
  }else if(action==='--collect-testnet'&&rest.length===0&&sdk.StrKey.isValidEd25519PublicKey(to)&&/^[1-9]\d{0,18}$/.test(amount)){
    const {status,receipt}=await client.collect(input,{to,amount:BigInt(amount)});
    print(receipt??{status});
  }else throw Error();
}catch{
  console.error('No confirmed result. Check the same row before any retry.\n'+
    'Use read LINK, verify FILE or --collect-testnet ROW_LINK RECIPIENT STROOPS.');
  process.exitCode=1;
}
