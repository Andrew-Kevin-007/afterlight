import {test} from 'node:test';
import assert from 'node:assert/strict';
import {review,inspect,corroborate} from '../web/network.mjs';
import {StrKey} from '@stellar/stellar-sdk';
const key=n=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,n));
const account={account_id:key(0),thresholds:{low_threshold:0,med_threshold:3,high_threshold:5},signers:
  [1,2,1,0].map((weight,n)=>({key:key(n),weight,type:'ed25519_public_key'})).concat({key:StrKey.encodePreAuthTx(Buffer.alloc(32)),weight:7,type:'preauth_tx'})};
test('payment and signer-change thresholds count active Ed25519 keys separately',()=>{
  const data=review(account);
  assert.equal(data.payments,2);
  assert.equal(data.changes,null);
  assert.equal(data.other,1);
  assert.equal(data.keys.length,3);
  assert.throws(()=>review({...account,signers:[{weight:-1}]}));
  assert.equal(review({...account,thresholds:{...account.thresholds,med_threshold:0}}).payments,1);
});
test('address validation precedes requests and receipts are checked only on testnet',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{throw Error(url)});
  await assert.rejects(inspect('S'+'X'.repeat(55),'public'),/valid public/);
  await assert.rejects(inspect(key(1).slice(0,-1)+'!', 'public'),/valid public/);
  assert.equal(fetch.mock.callCount(),0);
  await assert.rejects(corroborate({network:'Test SDF Network ; September 2015',transactions:[{result:'success',ledger:1,hash:'a'.repeat(64)}]}),/horizon-testnet/);
});
test('bad signer data cannot inflate available weight',()=>{
  for(const signers of [[...account.signers,account.signers[1]],account.signers.slice(1),
    [...account.signers,{type:'unknown',key:key(5),weight:2}],
    [...account.signers,{type:'ed25519_public_key',key:'G'+'A'.repeat(55),weight:5}]])
    assert.throws(()=>review({...account,signers}));
});
test('read-only inspections bind network and account, suppress cache and discard extra data',async t=>{
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://horizon.stellar.org/accounts/'+key(0));
    assert.equal(options.cache,'no-store');
    assert.equal(options.credentials,'omit');
    return Response.json({...account,last_modified_ledger:8192,data:{example:1},num_sponsoring:0,num_sponsored:0,
      balances:[{asset_type:'native',balance:'1.0000000'}],
      flags:{auth_required:false,auth_revocable:false,auth_immutable:false,auth_clawback_enabled:false}});
  });
  await assert.rejects(inspect(key(0),'unknown'));
  const info=await inspect(key(0),'public');
  assert.equal(info.ledger,8192);
  assert.equal(info.network,'public');
  assert.ok(!('data' in info));
  assert.equal(fetch.mock.callCount(),1);
});
