import {milestones} from '../web/timeline.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import './node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js';
import {corroborate,drill} from '../web/network.mjs';

const {Networks,StrKey,TransactionBuilder}=globalThis.StellarSdk;
const horizon='https://horizon-testnet.stellar.org';
const receipt={result:'success',hash:'a'.repeat(64),ledger:1};
const example={network:Networks.TESTNET,transactions:[receipt]};

test('reject invalid testnet receipts before starting any network lookup',async t=>{
  const requests=t.mock.method(globalThis,'fetch',async()=>assert.fail('Unexpected network request'));
  await assert.rejects(corroborate({...example,network:Networks.PUBLIC}),/testnet/);
  await assert.rejects(corroborate({...example,transactions:[receipt,receipt]}),/Invalid receipt/);
  for(const fields of [
    {hash:'A'.repeat(64)}, {hash:[]}, {hash:[receipt.hash]}, {hash:'ab'}, {ledger:0},
    {ledger:1.5}, {ledger:'1'}, {ledger:2**32}, {ledger:Number.MAX_SAFE_INTEGER+1},
  ]){
    const second={...receipt,hash:'b'.repeat(64),...fields};
    await assert.rejects(corroborate({...example,transactions:[receipt,second]}),/Invalid receipt/);
  }
  assert.equal(requests.mock.callCount(),0);
});

test('only matching successful Horizon receipts count',async t=>{
  let result={hash:receipt.hash,ledger:receipt.ledger,successful:true};
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,horizon+'/transactions/'+receipt.hash);
    return Response.json(result);
  });
  assert.equal(await corroborate(example),1);
  for(const fields of [{successful:'true'},{successful:1},{ledger:'1'},{hash:'c'.repeat(64)}]){
    result={...receipt,successful:true,...fields};
    await assert.rejects(corroborate(example),/Receipt mismatch/);
  }
});

// Run the deployed SDK against an entirely in-memory testnet. Derive account
// addresses and preauthorizations from the actual, newly signed XDR.
function mockNetwork(t,mutate=()=>{}){
  const state={funding:0,posts:0,reads:0,signers:new Map(),receipts:new Map()};
  const answer=(type,body,status=200)=>{
    const reply={body,status};
    mutate(type,reply,state);
    return Response.json(reply.body,{status:reply.status});
  };
  t.mock.method(globalThis,'setTimeout',callback=>queueMicrotask(callback));
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url.startsWith('https://friendbot.stellar.org/?addr=')){
      state.funding++;
      state.payer=new URL(url).searchParams.get('addr');
      return answer('funding',{hash:'f'.repeat(64)});
    }
    if(url===horizon+'/transactions'){
      assert.equal(options.method,'POST');
      const tx=TransactionBuilder.fromXDR(options.body.get('tx'),Networks.TESTNET);
      const hash=Buffer.from(tx.hash()).toString('hex');
      assert.ok(!state.receipts.has(hash));
      state.posts++;
      if(state.posts===1){
        const [issuer,...accounts]=tx.operations.map(o=>o.destination);
        state.issuer=issuer;
        state.owners=accounts.slice(0,3);
      }else if(state.posts===3){
        for(const o of tx.operations)state.signers.set(o.source,StrKey.encodePreAuthTx(o.signer.preAuthTx));
      }else if(state.posts===5){
        assert.equal(state.signers.get(state.owners[1]),StrKey.encodePreAuthTx(tx.hash()));
      }else if(state.posts===6){
        assert.equal(tx.source,state.owners[1]);
        const {xdr}=globalThis.StellarSdk;
        const refusal=new xdr.TransactionResult({
          feeCharged:xdr.Int64.fromString('100'),result:xdr.TransactionResultResult.txBadAuth(),
          ext:xdr.TransactionResultExt.v0(),
        });
        return answer('reject',{status:400,extras:{result_codes:{transaction:'tx_bad_auth'},
          envelope_xdr:tx.toXDR(),result_xdr:refusal.toXDR('base64')}},400);
      }
      const result={hash,ledger:100+state.posts,successful:true};
      state.receipts.set(hash,result);
      return answer('submit',result);
    }
    if(url.startsWith(horizon+'/transactions/')){
      return answer('receipt',state.receipts.get(url.split('/').at(-1)));
    }
    assert.ok(url.startsWith(horizon+'/accounts/'));
    state.reads++;
    const key=url.split('/').at(-1);
    const owner=state.owners?.indexOf(key);
    const frozen=owner===1&&state.posts>=5;
    const signers=[{key,weight:frozen?0:1,type:'ed25519_public_key'}];
    if(owner>0&&state.posts===3)signers.push({key:state.signers.get(key),weight:1,type:'preauth_tx'});
    const balance=owner!==1&&state.posts>=4?'0.0000000':'1000.0000000';
    const line={asset_code:'LFUND',asset_issuer:state.issuer,balance,is_authorized:true};
    return answer('account',{account_id:key,last_modified_ledger:100+state.posts,
      sequence:String(300+state.posts),signers,balances:[line]});
  });
  return state;
}

test('bounded indexing delays do not cause duplicate funding or transaction submissions',async t=>{
  let delayed=false;
  const state=mockNetwork(t,(type,reply,s)=>{
    if(type==='account'&&s.reads===1) reply.status=404;
    if(type==='account'&&s.posts===2&&!delayed){
      delayed=true;
      reply.body.last_modified_ledger=99;
    }
  });
  const report=await drill(()=>{});
  assert.equal(delayed,true);
  assert.equal(state.funding,1);
  assert.equal(state.posts,6);
  assert.equal(report.status,'freeze confirmed');
  assert.deepEqual(milestones(report).map(s=>s.title),['Funding','Preparation','Transfers','Freeze','Payment attempt']);
  assert.equal(await corroborate(report),5);
  assert.deepEqual(report.before.map(a=>a.active),[1,2,2]);
  assert.deepEqual(report.after.map(a=>a.active),[1,0,1]);
  assert.deepEqual(report.after.map(a=>a.LFUND),['0.0000000','1000.0000000','0.0000000']);
});

for(const [cause,type,posts,change] of [
  ['empty funding result','funding',0,r=>{r.body={};}],
  ['unsuccessful funding','funding',0,r=>{r.body.successful=false;}],
  ['rate limit','account',0,r=>{r.status=429;}],
  ['index timeout','account',0,r=>{r.status=404;}],
  ['unexpected account','account',0,r=>{r.body.account_id='another';}],
  ['unconfirmed POST','submit',1,r=>{r.body.successful='true';}],
  ['error response posing as success','submit',1,r=>{r.status=400;}],
  ['invalid ledger','submit',1,r=>{r.body.ledger=0;}],
  ['duplicate trustline','account',3,r=>{r.body.balances.push(r.body.balances[0]);}],
  ['unauthorized balance','account',3,r=>{r.body.balances[0].is_authorized='false';}],
  ['numeric balance','account',3,r=>{r.body.balances[0].balance=1000;}],
  ['wrong preauthorization','account',3,r=>{if(r.body.signers[1])r.body.signers[1].key='wrong';}],
  ['false rejection on HTTP success','reject',6,r=>{r.status=200;}],
  ['wrong rejected transaction','reject',6,r=>{r.body.extras.envelope_xdr='other';}],
  ['invalid rejection XDR','reject',6,r=>{r.body.extras.result_xdr='other';}],
  ['included rejection','reject',6,r=>{r.body.ledger=105;}],
  ['unexpected authorization result','reject',6,r=>{r.body.extras.result_codes.transaction='tx_bad_seq';}],
  ['null closing balance','account',6,r=>{r.body.balances[0].balance=null;}],
  ['coerced signer weight','account',6,r=>{r.body.signers[0].weight='0';}],
  ['missing master entry','account',6,r=>{r.body.signers=[];}],
  ['unfrozen master','account',6,r=>{r.body.signers[0].weight=1;}],
]){
  test('stop the browser exercise on '+cause,async t=>{
    const state=mockNetwork(t,(event,reply,s)=>{if(event===type&&s.posts===posts)change(reply);});
    let status;
    await assert.rejects(drill(r=>{status=r.status;}));
    assert.equal(status,'interrupted');
    assert.equal(state.funding,1);
    assert.equal(state.posts,posts);
    if(type==='account'&&posts===0)assert.equal(state.reads,cause==='index timeout'?8:1);
  });
}
