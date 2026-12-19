import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inspectArchive } from './evidence.mjs';
import { pathToFileURL } from 'node:url';
import { Keypair, Networks, StrKey } from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';
import { hex, raw, sha, uint, native } from './native.mjs';

function checkPQ(key, signature, message, domain) {
  assert.equal(key.length, 1952 * 2);
  assert.equal(signature.length, 3309 * 2);
  // SubjectPublicKeyInfo for id-ml-dsa-65, followed by the 1952-byte public key.
  const der = Buffer.concat([raw('308207b2300b0609608648016503040312038207a100'),raw(key)]);
  const publicKey = createPublicKey({key:der,type:'spki',format:'der'});
  assert.equal(publicKey.asymmetricKeyType,'ml-dsa-65');
  assert.ok(verify(null,message,{key:publicKey,context:Buffer.from(domain)},raw(signature)),'ML-DSA signature mismatch');
}

export function verifyReport(r) {
  assert.equal(r.network, Networks.TESTNET);
  assert.ok(['complete','enrolled successor confirmed'].includes(r.status));
  const tx = label => {
    const events = r.transactions.filter(t=>t.step===label);
    assert.equal(events.length,1);
    return events[0];
  };
  const required = ['Create disposable accounts','Authorize trustlines and issue LFUND','Upload registry',
    'Deploy registry','Enroll post-quantum successor','Install both gated freezes',
    'Ordinary loss and early removal of second freeze','Publish verified trigger',
    'Freeze protected account','Prove successor key control'];
  if (r.status === 'complete') {
    required.push('Record ML-DSA quorum receipt');
    assert.ok(r.claim.expiry >= tx('Record ML-DSA quorum receipt').ledger);
    assert.equal(r.committee.length,3);
    assert.equal(r.signatures.length,2);
  } else {
    assert.ok(!r.claim && !r.signatures && !r.reference && r.limitation);
    assert.ok(!r.transactions.some(t=>t.step==='Record ML-DSA quorum receipt'));
  }
  const refused = new Map([['Substituted key refused',7],['Replayed confirmation refused',4]]);
  if (r.status === 'complete') {
    refused.set('Duplicate member refused',1);
    refused.set('Second claim refused',4);
  }
  for (const [name,code] of refused) {
    const item = tx(name);
    assert.equal(item.code,code);
    assert.equal(item.result,'refused in simulation');
    assert.ok(!('hash' in item) && !('ledger' in item));
  }
  for (const name of ['Stranger without trigger','Old key attempts payment']) {
    const item=tx(name);
    assert.equal(item.code,'tx_bad_auth');
    assert.equal(item.result,'rejected at submission');
    assert.match(item.attemptedHash,/^[0-9a-f]{64}$/);
    assert.ok(!('hash' in item) && !('ledger' in item));
  }
  assert.equal(r.transactions.length,required.length + refused.size + 2);
  let previous = 0;
  for (const step of required) {
    const item = tx(step);
    assert.equal(item.result, 'success');
    assert.match(item.hash, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(item.ledger) && item.ledger >= previous);
    previous = item.ledger;
  }
  assert.equal(new Set(required.map(s=>tx(s).hash)).size, required.length);
  assert.equal(tx('Ordinary loss and early removal of second freeze').ledger,r.firstBreak);
  assert.equal(r.before.length,3);
  assert.equal(new Set(r.before.map(a=>a.address)).size,3);
  assert.equal(r.removed.account,hex(StrKey.decodeEd25519PublicKey(r.before[2].address)));
  assert.equal(r.removed.registry,r.checkpoint.registry);
  assert.equal(r.removed.canary,r.inspection.canary);
  const network = sha(r.network);
  const contract = StrKey.decodeContract(r.contract);
  const owner = Keypair.fromPublicKey(r.before[1].address);
  const keyHash = sha(raw(r.successorKey));
  assert.equal(hex(keyHash),r.enrolledControl);
  const binding = [network,contract,owner.rawPublicKey(),keyHash];
  assert.ok(owner.verify(sha('AFTERLIGHT/ENROLL/v1',...binding),raw(r.enrollment)));
  const trigger = raw(r.triggerSignature);
  assert.ok(Keypair.fromPublicKey(r.canary).verify(sha('LIFEBOAT/FREEZE-TRIGGER/v1',network,contract),trigger));
  checkPQ(r.successorKey,r.confirmation,sha('AFTERLIGHT/CONFIRM/v1',...binding,trigger),'AFTERLIGHT/RECOVERY/v1');
  const pin = r.checkpoint;
  assert.equal(pin.account,hex(owner.rawPublicKey()));
  assert.equal(pin.registry,hex(contract));
  assert.equal(pin.checkpoint,hex(sha('AFTERLIGHT/CHECKPOINT/v1',network,uint(pin.ledger),raw(pin.entry))));
  assert.ok(Number.isSafeInteger(pin.ledger) && pin.ledger >= tx('Install both gated freezes').ledger && pin.ledger<=r.firstBreak);
  assert.equal(pin.entry,r.inspection.protectedEntry);
  assert.equal(r.after[1].weight,0);
  assert.equal(r.before[1].authorized,true);
  assert.equal(r.inspection.registry,pin.registry);
  assert.equal(r.inspection.account,pin.account);
  assert.equal(r.inspection.canary,hex(StrKey.decodeEd25519PublicKey(r.canary)));
  const freeze = native('inspect',r.inspection).hash;
  assert.equal(freeze,tx('Freeze protected account').hash);
  assert.equal(freeze,tx('Stranger without trigger').attemptedHash);
  assert.throws(()=>native('inspect',r.removed),/MissingAuthorization/);
  assert.deepEqual(r.before.map(a=>a.LFUND),Array(3).fill('1000.0000000'));
  assert.deepEqual(r.after.map(a=>a.LFUND),['0.0000000','1000.0000000','0.0000000']);
  assert.deepEqual(r.after.map(a=>a.address),r.before.map(a=>a.address));
  assert.equal(r.after[1].XLM,r.before[1].XLM);
  assert.equal(r.after[1].active,0);
  assert.equal(r.after[1].authorized,true);
  if (r.status==='complete') {
    for (const [key,value] of Object.entries(pin)) assert.equal(r.claim[key],value);
    assert.equal(r.claim.successor,r.enrolledControl);
    assert.equal(r.claim.firstBreak,r.firstBreak);
    const result = native('recover',{...r.claim,holdings:r.after[1]});
    assert.deepEqual(result.reference,r.reference);
    assert.equal(new Set(r.committee).size,3);
    for (const i of [0,1]) checkPQ(r.committee[i],r.signatures[i],raw(result.verdict),'LIFEBOAT/COMMITTEE/v1');
  }
}

// Optional network corroboration checks ledger inclusion separately from local evidence.
export async function verifyLedger(r) {
  for (const item of r.transactions.filter(t=>t.result==='success')) {
    assert.match(item.hash,/^[a-f0-9]{64}$/);
    const resp = await fetch('https://horizon-testnet.stellar.org/transactions/'+item.hash,{signal:AbortSignal.timeout(20000)});
    assert.ok(resp.ok,'Transaction unavailable, HTTP '+resp.status);
    const tx = await resp.json();
    assert.ok(tx.successful);
    assert.equal(tx.ledger,item.ledger);
    assert.equal(tx.hash,item.hash);
    console.log('Confirmed',item.step,item.ledger);
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2] ?? 'out/example/report.json';
  const data = JSON.parse(readFileSync(path));
  const bundle = join(dirname(path),'transactions.json');
  if (existsSync(bundle)) {
    inspectArchive(data,JSON.parse(readFileSync(bundle)));
    console.log('Archived operations and transaction hashes match.');
  }
  verifyReport(data);
  console.log('Offline checks passed.',data.status);
  if (process.argv.includes('--ledger')) await verifyLedger(data);
}
