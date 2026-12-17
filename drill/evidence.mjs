import { Address, Keypair, Networks, StrKey, TransactionBuilder, scValToNative, xdr } from '@stellar/stellar-sdk';
import { hex, sha } from './native.mjs';
import assert from 'node:assert/strict';

// Archived result bytes are evidence, not independently authenticated ledger headers.
export function inspectArchive(r, archive) {
  const steps = new Map();
  for (const event of r.transactions.filter(t=>t.result==='success')) {
    const saved = archive[event.hash];
    assert.ok(saved && event.ledger === saved.ledger,'missing transaction or mismatched ledger');
    const tx = TransactionBuilder.fromXDR(saved.envelope,Networks.TESTNET);
    assert.equal(hex(tx.hash()),event.hash);
    // The transaction ID excludes decorated signatures. Verify each ordinary
    // transaction source and operation source in this particular drill.
    if (event.step !== 'Freeze protected account') {
      const signers = new Set([tx.source,...tx.operations.map(o=>o.source ?? tx.source)]);
      assert.equal(tx.signatures.length,signers.size);
      for (const address of signers) {
        const pair = Keypair.fromPublicKey(address);
        assert.ok(tx.signatures.some(s=>hex(s.hint.value)===hex(pair.signatureHint()) &&
          pair.verify(tx.hash(),s.signature.value)), 'unverified transaction signature');
      }
    }
    assert.equal(xdr.TransactionResult.fromXdr(saved.result,'base64').result.type,'txSuccess');
    steps.set(event.step,tx);
  }
  assert.equal(steps.size,Object.keys(archive).length);
  const invoke = (step,method) => {
    const ops = steps.get(step).operations;
    assert.equal(ops.length,1);
    const call = ops[0].func.value;
    assert.equal(Address.fromScAddress(call.contractAddress).toString(),r.contract);
    assert.equal(call.functionName.toString(),method);
    return call.args.map(a=>scValToNative(a));
  };
  const upload = steps.get('Upload registry').operations[0].func.value;
  assert.equal(hex(sha(upload)),'58383a4f7f5047441f5ba25502c3590b5250f1078edb243adb5d9fd51fe1bedf');
  const deployment = steps.get('Deploy registry').operations[0].func.value;
  assert.equal(deployment.executable.type,'contractExecutableWasm');
  assert.equal(hex(deployment.executable.value.value),hex(sha(upload)));
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId:sha(Networks.TESTNET),contractIdPreimage:deployment.contractIdPreimage,
  }));
  assert.equal(StrKey.encodeContract(sha(preimage.toXdr())),r.contract);
  const params = deployment.constructorArgs.map(a=>scValToNative(a));
  assert.equal(hex(params[0]),r.checkpoint.account);
  assert.equal(hex(params[1]),r.inspection.canary);
  assert.deepEqual(params[2].map(hex),r.committee);
  assert.deepEqual(invoke('Enroll post-quantum successor','enroll').map(hex),[r.enrolledControl,r.enrollment]);
  assert.deepEqual(invoke('Publish verified trigger','trigger').map(hex),[r.triggerSignature]);
  assert.deepEqual(invoke('Prove successor key control','confirm').map(hex),[r.successorKey,r.confirmation]);
  const issue = steps.get('Authorize trustlines and issue LFUND').operations.filter(o=>o.type==='payment');
  const transfer = (op,source,destination) => {
    assert.equal(op.source,source);
    assert.equal(op.destination,destination);
    assert.equal(op.asset.issuer,r.issuer);
    assert.equal(op.asset.code,'LFUND');
    assert.equal(op.amount,'1000.0000000');
  };
  r.before.forEach((a,i)=>transfer(issue[i],r.issuer,a.address));
  const [first,remove,last] = steps.get('Ordinary loss and early removal of second freeze').operations;
  transfer(first,r.before[0].address,r.issuer);
  transfer(last,r.before[2].address,r.issuer);
  assert.equal(remove.source,r.before[2].address);
  assert.equal(remove.signer.weight,0);
  const installed = steps.get('Install both gated freezes').operations;
  assert.equal(hex(remove.signer.preAuthTx),hex(installed[3].signer.preAuthTx));
  const freeze = steps.get('Freeze protected account');
  assert.equal(hex(freeze.hash()),hex(installed[1].signer.preAuthTx));
  assert.equal(freeze.signatures.length,1);
  assert.equal(hex(freeze.signatures[0].signature.value),r.triggerSignature);
  const payload = sha('LIFEBOAT/FREEZE-TRIGGER/v1',sha(Networks.TESTNET),StrKey.decodeContract(r.contract));
  const canary = Keypair.fromPublicKey(r.canary);
  assert.ok(canary.verify(payload,freeze.signatures[0].signature.value));
  const hint = canary.signatureHint().map((b,i)=>b^payload[28+i]);
  assert.equal(hex(freeze.signatures[0].hint.value),hex(hint));
  if (r.status==='complete') {
    const [proof,pin,next,expiry,indices,signatures] = invoke('Record ML-DSA quorum receipt','attest');
    assert.deepEqual([hex(proof),hex(pin),hex(next),expiry],[r.claim.proof,r.checkpoint.checkpoint,r.enrolledControl,r.claim.expiry]);
    assert.deepEqual(indices,[0,1]);
    assert.deepEqual(signatures.map(hex),r.signatures);
  }
}
