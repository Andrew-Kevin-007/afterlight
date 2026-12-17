import {test} from 'node:test';
import assert from 'node:assert/strict';
import {review,inspect,corroborate} from '../web/network.mjs';
const account={thresholds:{low_threshold:0,med_threshold:3,high_threshold:5},signers:
  [1,2,1,0].map(weight=>({weight,type:'ed25519_public_key'})).concat({weight:7,type:'preauth_tx'})};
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
  globalThis.StellarSdk={StrKey:{isValidEd25519PublicKey:()=>false}};
  t.after(()=>delete globalThis.StellarSdk);
  await assert.rejects(inspect('S'+'X'.repeat(55),'public'),/valid public/);
  assert.equal(fetch.mock.callCount(),0);
  await assert.rejects(corroborate({transactions:[{result:'success',hash:'a'.repeat(64)}]}),/horizon-testnet/);
});
