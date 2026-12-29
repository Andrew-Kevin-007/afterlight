// A small second application using only public references and one-use fee accounts.
import {readFileSync,statSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {continuity} from '../portable/continuity.mjs';

const [action,input,to,amount,...rest]=process.argv.slice(2);
const client=continuity(sdk);
const print=data=>console.log(JSON.stringify(data,(_,v)=>typeof v==='bigint'?v.toString():v,2));
try{
  if(action==='read-ids'||action==='trace-ids'||action==='--settle-id-testnet'){
    const {reference,inspectLinked,linkedRun,reconcileLinked}=await import('../web/linked.mjs');
    if(!input||statSync(input).size>131072)throw Error();
    const ref=reference(sdk,JSON.parse(readFileSync(input,'utf8')));
    if(action==='trace-ids'){
      if(to!==undefined)throw Error();
      print(await reconcileLinked(sdk,ref));
    }else if(action==='read-ids'){
      if(to!==undefined)throw Error();
      print({...ref,...await inspectLinked(sdk,ref)});
    }else{
      // Require the expected registry, business ID, recipient and amount separately.
      const [expectedRecipient,expectedXlm]=rest;
      if(rest.length!==2||to!==ref.registry||!ref.terms.ids.includes(amount)||
        expectedRecipient!==ref.recipient||expectedXlm!==ref.terms.amount)throw Error();
      const run=linkedRun(sdk,{record:(step,event)=>print({step,...event})});
      await run.settle(ref,amount);
    }
  }else if(action==='verify'&&input&&to===undefined){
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
    'Use read LINK, verify FILE, --collect-testnet ROW_LINK RECIPIENT STROOPS, read-ids FILE, trace-ids FILE or --settle-id-testnet FILE REGISTRY ID RECIPIENT WHOLE_XLM.');
  process.exitCode=1;
}
