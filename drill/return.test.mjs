import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {passphrases,walletError} from '../web/wallet.mjs';
import {signReturn} from '../web/wallet-return.mjs';
import {spendable} from '../web/continuity.mjs';

const sdk=createRequire(import.meta.url)('@stellar/stellar-sdk');
const {Account,Asset,Keypair,Memo,Operation,TransactionBuilder}=sdk;
const owner=Keypair.random(),backup=Keypair.random(),other=Keypair.random();
const address=backup.publicKey();
const pay=(over={})=>Operation.payment({destination:address,asset:Asset.native(),amount:'5',...over});
function build({source=owner.publicKey(),ops=[pay()],fee='1000',network=passphrases.test,memo,limit}={}){
  const b=new TransactionBuilder(new Account(source,'7'),{fee,networkPassphrase:network});
  for(const op of ops)b.addOperation(op);
  if(memo)b.addMemo(memo);
  if(limit)b[limit[0]](limit[1],limit[2]);
  return b.setTimeout(180).build();
}
const signed=(xdr,...keys)=>{
  const tx=TransactionBuilder.fromXDR(xdr,passphrases.test);
  tx.sign(...keys);
  return tx.toXDR();
};
async function withWallet(over,run){
  const listeners=new Set(),seen=[],origin='https://afterlight.test';
  const window={isSecureContext:true,freighter:true,addEventListener:(t,f)=>listeners.add(f),removeEventListener:(t,f)=>listeners.delete(f),
    postMessage(request){
      seen.push(request);
      const reply={REQUEST_ACCESS:()=>({publicKey:over.address??address}),
        REQUEST_NETWORK_DETAILS:()=>({networkDetails:{networkPassphrase:over.network??passphrases.test}}),
        SUBMIT_TRANSACTION:()=>over.sign?.(request)??{signedTransaction:signed(request.transactionXdr,backup)}}[request.type]();
      queueMicrotask(()=>{for(const f of [...listeners])f({source:window,origin,data:{source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:request.messageId,...reply}});});
    }};
  window.top=window;
  Object.assign(globalThis,{window,location:{origin}});
  try{return await run(seen);}finally{delete globalThis.window;delete globalThis.location;}
}
const run=(tx,signal=new AbortController().signal)=>signReturn(tx,address,signal,sdk);

test('the wallet signs one Testnet XLM payment back to itself',()=>withWallet({},async seen=>{
  const tx=build(),result=await run(tx);
  assert.equal(result.hash().toString('hex'),tx.hash().toString('hex'));
  assert.ok(backup.verify(tx.hash(),result.signatures[0].signature));
  const [request]=seen.filter(r=>r.type==='SUBMIT_TRANSACTION');
  assert.equal(request.accountToSign,address);
  assert.equal(request.networkPassphrase,passphrases.test);
}));

test('no other transaction reaches the wallet',async()=>{
  const presigned=build();
  presigned.sign(other);
  const usd=new Asset('USD',other.publicKey());
  const cases={
    'another recipient':build({ops:[pay({destination:other.publicKey()})]}),
    'another asset':build({ops:[pay({asset:usd})]}),
    'a second operation':build({ops:[pay(),pay()]}),
    'a merge':build({ops:[Operation.accountMerge({destination:address})]}),
    'a signer change':build({ops:[Operation.setOptions({signer:{ed25519PublicKey:other.publicKey(),weight:1}})]}),
    'a different paying account':build({ops:[pay({source:other.publicKey()})]}),
    'the wallet paying itself':build({source:address}),
    'Mainnet':build({network:passphrases.public}),
    'a large fee':build({fee:'100000'}),
    'a memo':build({memo:Memo.text('x')}),
    'a ledger window':build({limit:['setLedgerbounds',9,0]}),
    'an extra signer':build({limit:['setExtraSigners',[other.publicKey()]]}),
    'an earlier signature':presigned,
  };
  for(const [name,tx] of Object.entries(cases))await withWallet({},async seen=>{
    await assert.rejects(run(tx),e=>/does not return test XLM/.test(walletError(e)),name);
    assert.equal(seen.length,0,name);
  });
});

test('a wrong account, network, refusal or altered reply sends nothing',async()=>{
  const replies={
    'wrong account':[{address:other.publicKey()},/Select the backup account/],
    'Mainnet wallet':[{network:passphrases.public},/This page uses Testnet/],
    'refusal':[{sign:()=>({apiError:{message:'declined'}})},/cancelled/],
    'empty reply':[{sign:()=>({})},/did not sign/],
    'another payment':[{sign:()=>({signedTransaction:signed(build({ops:[pay({amount:'6'})]}).toXDR(),backup)})},/different payment/],
    'another key':[{sign:r=>({signedTransaction:signed(r.transactionXdr,other)})},/different payment/],
    'an extra signature':[{sign:r=>({signedTransaction:signed(r.transactionXdr,backup,other)})},/different payment/],
    'no signature':[{sign:r=>({signedTransaction:r.transactionXdr})},/different payment/],
  };
  for(const [name,[over,expected]] of Object.entries(replies))
    await withWallet(over,()=>assert.rejects(run(build()),e=>expected.test(walletError(e)),name));
});

test('the balance offered leaves the reserve, promised trades and the fee',()=>{
  const account=(balance,numSubEntries=1,selling=0n,numSponsoring=0,numSponsored=0)=>({balance,numSubEntries,
    ext:{value:{liabilities:{selling},ext:{value:{numSponsoring,numSponsored}}}}});
  assert.equal(spendable(account(50000000n)),34999000n);
  assert.equal(spendable(account(50000000n,1,10000000n)),24999000n);
  assert.equal(spendable(account(50000000n,1,0n,2)),24999000n);
  assert.equal(spendable(account(50000000n,1,0n,0,1)),39999000n);
  assert.equal(spendable(account(15001000n)),0n);
  assert.equal(spendable(account(15001001n)),1n);
  assert.equal(spendable({balance:50000000n,numSubEntries:1,ext:{value:undefined}}),34999000n);
});
