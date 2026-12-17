import { canProve } from './native.mjs';
import { readFileSync } from 'node:fs';
import { Keypair, Networks, xdr } from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';
import { hex, native, raw, sha, uint, member } from './native.mjs';

// Independent of network access. Adapt the public checkpoint shape to a new
// throwaway account. Never read a user key or persist the proof or seed.
if (!canProve()) {
  console.error('[LIMITATION] Insufficient available memory for native proving.');
  process.exitCode = 2;
} else {
  const owner = Keypair.random();
  const data = JSON.parse(readFileSync(new URL('../out/example/report.json',import.meta.url)));
  const entry = xdr.AccountEntry.fromXdr(data.checkpoint.entry,'hex');
  entry.accountId = owner.xdrPublicKey();
  const checkpoint = sha('AFTERLIGHT/CHECKPOINT/v1',sha(Networks.TESTNET),uint(50),entry.toXdr());
  const claim = {account:hex(owner.rawPublicKey()),registry:hex(sha('test registry')),
    ledger:50,firstBreak:51,expiry:200,entry:entry.toXdr('hex'),checkpoint:hex(checkpoint),
    successor:hex(sha(member().key))};
  const { proof } = native('prove', claim, Buffer.from(owner.rawSecretKey()));
  const request = {...claim,proof,holdings:{LFUND:'0.0000000',authorized:true}};
  const { reference } = native('recover',request);
  assert.equal(reference.delegated,claim.successor);
  assert.deepEqual(reference.holdings,request.holdings);
  assert.equal(reference.replayRejected,true);
  for (const name of ['account','registry','successor','checkpoint']) {
    assert.throws(()=>native('verify',{...request,[name]:'00'.repeat(32)}),/refused/);
  }
  const changed=raw(proof);
  changed[changed.length-1]^=1;
  assert.throws(()=>native('verify',{...request,proof:hex(changed)}),/refused/);
  console.log('[DRILL KEY] Native proof, recovery, replay and mutation checks passed.');
}
