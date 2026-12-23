import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {checkRenewals,parseReport} from './renewals-check.mjs';

const receipt=parseReport(readFileSync(new URL('./renewals.receipt.json',import.meta.url)));
const {network}=receipt;
const altered=change=>{const r=structuredClone(receipt);change(r,r.transactions);return ()=>checkRenewals(r);};
// Re-encode a changed envelope and restate its hash, so only the deeper checks can object.
function rewrite(row,change) {
  const tx=sdk.TransactionBuilder.fromXDR(row.envelope,network),envelope=tx.toEnvelope();
  change(envelope.value);
  row.envelope=envelope.toXdr('base64');
  row.hash=Buffer.from(sdk.TransactionBuilder.fromXDR(row.envelope,network).hash()).toString('hex');
}

test('nineteen renewals and the exit are exactly the notes installed by the lock',()=>{
  const result=checkRenewals(receipt);
  assert.equal(result.renewals,19);
  assert.equal(result.included,25);
  assert.notEqual(result.exitKey,receipt.holder);
});

test('renewal evidence rejects missing, repeated, reordered and failed transactions',()=>{
  assert.throws(altered((r,t)=>t.splice(8,1)),/Incomplete/);
  assert.throws(altered((r,t)=>{t[9]=t[8];}),/Duplicate/);
  assert.throws(altered((r,t)=>{[t[8].envelope,t[9].envelope]=[t[9].envelope,t[8].envelope];}),/does not match/);
  assert.throws(altered((r,t)=>{
    for(const k of ['envelope','hash'])[t[8][k],t[9][k]]=[t[9][k],t[8][k]];}),/not installed/);
  assert.throws(altered((r,t)=>{t[8].result='failed on ledger';}),/out of order/);
});

test('renewal evidence rejects wrong schedules and late or early inclusion',()=>{
  assert.throws(altered(r=>{r.expiry[5]=r.expiry[4];}),/increase/);
  assert.throws(altered(r=>{r.expiry[5]++;}),/previous allowance|something else/);
  // Row 8 is the fifth renewal, valid after expiry 4 and through expiry 5.
  assert.throws(altered((r,t)=>{t[8].ledger=r.expiry[4];}),/previous allowance/);
  assert.throws(altered((r,t)=>{t[8].ledger=r.expiry[5]+1;}),/own window/);
});

test('renewal evidence rejects unsigned sources, other accounts and other contracts',()=>{
  assert.throws(altered((r,t)=>rewrite(t[8],v=>{v.signatures=[];})),/source signature/);
  assert.throws(altered((r,t)=>rewrite(t.at(-1),v=>{v.signatures=v.signatures.slice(0,1);})),/exit key/);
  const other=sdk.Keypair.random().publicKey();
  assert.throws(altered(r=>{r.holder=other;}));
  assert.throws(altered(r=>{r.spender=sdk.StrKey.encodeContract(Buffer.alloc(32));}),/contract differs/);
  assert.throws(altered(r=>{r.network=sdk.Networks.PUBLIC;}),/Incomplete/);
});

test('reports redirected by PowerShell parse the same as UTF-8',()=>{
  const text=JSON.stringify({a:'b'});
  assert.deepEqual(parseReport(Buffer.from('\uFEFF'+text,'utf16le')),{a:'b'});
  assert.deepEqual(parseReport(Buffer.from('\uFEFF'+text)),{a:'b'});
});
