// Testnet-only. All accounts, assets, signing keys and contracts are fresh.
import { Asset, Keypair, Operation as op, SignerKey, StrKey, xdr } from '@stellar/stellar-sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { canProve } from './native.mjs';
import assert from 'node:assert/strict';
import { id, server, network, fund, entries, snapshot, build, client, vector, bytes, u32, scValToNative } from './chain.mjs';
import { hex, raw, sha, uint, member, native } from './native.mjs';

import { render } from './render.mjs';
const run = randomUUID();
const dir = new URL('../out/' + run + '/', import.meta.url);
mkdirSync(dir, { recursive: true });
const report = { run, network, started: new Date().toISOString(), transactions: [] };
process.send?.({run,started:report.started});
function record(step, result) {
  report.transactions.push({ step, ...result });
  process.send?.({event:{step,...result}});
  console.log('[TESTNET]', step, result.hash ?? result.result, result.code ?? '');
}
const act = (number, title, detail) => console.log(`\nAct ${number} of 3 · ${title}\n${detail}`);
const payer = Keypair.random();
const { submit, classic, invoke, deploy } = client(payer, record);
const [issuer, ordinary, protectedKey, struck, trigger, backup, canary] = Array.from({length:7}, () => Keypair.random());
const owners = [ordinary, protectedKey, struck];
const asset = new Asset('LFUND', id(issuer));
const members = [member(), member(), member()];
const payment = (from, to) => op.payment({source:id(from), destination:id(to), asset, amount:'1000'});
const rawKey = k => hex(k.rawPublicKey());
const networkId = sha(network);
const take = async ledger => Promise.all(owners.map(k => snapshot(k, issuer, ledger)));

async function configure() {
  await fund(payer);
  const accounts = [issuer, ...owners, trigger, backup];
  const created = await classic('Create disposable accounts', accounts.map(k =>
    op.createAccount({ destination:id(k), startingBalance:'20' })));
  await entries(accounts, created);
  const issue = [op.setOptions({source:id(issuer), setFlags:3})];
  for (const k of owners) {
    issue.push(op.changeTrust({source:id(k),asset}),
      op.setTrustLineFlags({source:id(issuer),trustor:id(k),asset,flags:{authorized:true}}),
      payment(issuer,k));
  }
  await classic('Authorize trustlines and issue LFUND', issue, [issuer,...owners]);
  const registry = await deploy(protectedKey,canary,members);
  report.contract = registry.contractId();
  report.issuer = id(issuer);
  report.canary = id(canary);
  report.committee = members.map(m => hex(m.key));
  return registry;
}

async function drill() {
  console.log('[DRILL KEY] Disposable testnet identities only. Run', run);
  act(1,'Prepare before the theft','Three accounts hold 1,000 LFUND each. One stays ordinary. Two approve a freeze in advance.');
  const registry = await configure();
  const contract = StrKey.decodeContract(report.contract);
  const successor = member();
  const successorHash = sha(successor.key);
  report.successorKey = hex(successor.key);
  const binding = [networkId,contract,protectedKey.rawPublicKey(),successorHash];
  const enrollment = protectedKey.sign(sha('AFTERLIGHT/ENROLL/v1', ...binding));
  report.enrollment = hex(enrollment);
  await invoke('Enroll post-quantum successor',registry.call('enroll', bytes(successorHash), bytes(enrollment)));
  const payload = sha('LIFEBOAT/FREEZE-TRIGGER/v1', networkId, contract);
  const extra = SignerKey.encodeSignerKey(xdr.SignerKey.signerKeyTypeEd25519SignedPayload(
    new xdr.SignerKeyEd25519SignedPayload({ed25519:canary.rawPublicKey(),payload})));
  const {values} = await entries([trigger,backup]);
  function arm(k,t,entry) {
    const tx = build(t,entry.seqNum,[op.setOptions({source:id(k),masterWeight:0})],extra);
    const signer = {preAuthTx:tx.hash(),weight:1};
    return {tx, ops:[
      op.setOptions({source:id(t),signer,masterWeight:0,lowThreshold:1,medThreshold:1,highThreshold:1}),
      op.setOptions({source:id(k),signer})]};
  }
  const primary = arm(protectedKey,trigger,values[0]);
  const secondary = arm(struck,backup,values[1]);
  const armed = await classic('Install both gated freezes',[...primary.ops,...secondary.ops],
    [protectedKey,trigger,struck,backup]);
  report.before = await take(0);
  const checkpoint = await entries([protectedKey],armed);
  const entry = checkpoint.values[0].toXdr();
  const pin = sha('AFTERLIGHT/CHECKPOINT/v1',networkId,uint(checkpoint.ledger),entry);
  report.checkpoint = {entry:hex(entry),ledger:checkpoint.ledger,checkpoint:hex(pin),
    account:rawKey(protectedKey),registry:hex(contract)};
  act(2,'The keys are stolen','The thief has every classic key. A published trigger freezes the account that kept its approval.');
  await submit('Stranger without trigger',primary.tx,true);
  console.log('[SIMULATED CAPABILITY] Drill keys sign the attacker transactions. No cryptography is broken.');
  const firstBreak = await classic('Ordinary loss and early removal of second freeze',[
    payment(ordinary,issuer),
    op.setOptions({source:id(struck),signer:{preAuthTx:secondary.tx.hash(),weight:0}}),
    payment(struck,issuer)
  ],[ordinary,struck]);
  const sig = canary.signPayloadDecorated(payload);
  assert.ok(canary.verify(payload,sig.signature.value));
  await invoke('Publish verified trigger',registry.call('trigger',bytes(sig.signature.value)));
  report.triggerSignature = hex(sig.signature.value);
  const current = await entries([protectedKey,trigger,struck,backup],firstBreak);
  const settings = (await server.getLatestLedger()).headerXdr;
  assert.ok(settings.baseFee <= 1000, 'fee bump needed');
  const check = (tx,k,t,i) => ({
    account:rawKey(k),trigger:rawKey(t),registry:hex(contract),canary:rawKey(canary),
    sequence:String(values[i/2].seqNum),envelope:tx.toEnvelope().toXdr('hex'),
    protectedEntry:current.values[i].toXdr('hex'),triggerEntry:current.values[i+1].toXdr('hex'),
    reserve:settings.baseReserve
  });
  report.inspection = check(primary.tx,protectedKey,trigger,0);
  assert.equal(native('inspect',report.inspection).hash,hex(primary.tx.hash()));
  report.removed = check(secondary.tx,struck,backup,2);
  assert.throws(() => native('inspect',report.removed),/MissingAuthorization/);
  console.log('[LIMITATION] Second freeze refused locally after its authorization was removed.');
  primary.tx.addDecoratedSignature(sig);
  const frozen = await submit('Freeze protected account',primary.tx);
  const post = await entries([protectedKey], frozen);
  const oldPayment = build(protectedKey, post.values[0].seqNum, [payment(protectedKey,issuer)]);
  oldPayment.sign(protectedKey);
  await submit('Old key attempts payment', oldPayment, true);
  report.after = await Promise.all(owners.map((k,i) => snapshot(k,issuer,i===1 ? frozen : firstBreak)));
  assert.deepEqual(report.after.map(a => a.LFUND), ['0.0000000','1000.0000000','0.0000000']);
  assert.equal(report.after[1].active,0);
  assert.equal(report.after[1].XLM,report.before[1].XLM);
  assert.equal(report.before[1].address,report.after[1].address);
  report.firstBreak=firstBreak;
  console.log('[TESTNET] LFUND remaining',report.after.map(a=>a.LFUND).join(' / '));
  act(3,'Prove who owns the frozen account','The owner proves control with a post-quantum key and a proof of the original secret.');
  const signature = successor.confirm(sha('AFTERLIGHT/CONFIRM/v1', ...binding, sig.signature.value));
  report.confirmation = hex(signature);
  const confirm = key => registry.call('confirm',bytes(key),bytes(signature));
  await invoke('Substituted key refused',confirm(members[0].key),7);
  const confirmed = await invoke('Prove successor key control',confirm(successor.key));
  assert.equal(hex(scValToNative(confirmed.returnValue)),hex(successorHash));
  await invoke('Replayed confirmation refused',confirm(successor.key),4);
  report.enrolledControl = hex(successorHash);
  if (!canProve()) {
    report.limitation = 'Proof skipped. Insufficient available proving memory.';
    console.log('[LIMITATION]',report.limitation);
    return;
  }

  const request = {...report.checkpoint,firstBreak,successor:hex(sha(successor.key)),expiry:frozen+600};
  const {proof,proofHash} = native('prove',request,Buffer.from(protectedKey.rawSecretKey()));
  request.proof = proof;
  report.claim = request;
  assert.throws(()=>native('verify',{...request,successor:'00'.repeat(32)}),/proof rejected/);
  const altered=raw(proof);
  altered[altered.length-1]^=1;
  assert.throws(()=>native('verify',{...request,proof:hex(altered)}),/proof rejected|malformed proof|invalid proof/);
  const signatures = members.slice(0,2).map(m=>m.attest(request));
  report.signatures=signatures.map(hex);
  console.log('[COMMITTEE] Two local drill members independently checked the native proof.');
  const attest = (indices) => registry.call('attest',bytes(raw(proof)),bytes(pin),bytes(raw(request.successor)),
    u32(request.expiry),vector(indices.map(u32)),vector(signatures.map(bytes)));
  await invoke('Duplicate member refused',attest([0,0]),1);
  const accepted = await invoke('Record ML-DSA quorum receipt',attest([0,1]));
  assert.equal(hex(scValToNative(accepted.returnValue)),proofHash);
  await invoke('Second claim refused',attest([0,1]),4);
  const {reference} = native('recover',{...request,holdings:report.after[1]});
  assert.equal(reference.delegated,request.successor);
  assert.deepEqual(reference.holdings,report.after[1]);
  report.reference=reference;
  console.log('[REFERENCE IMPLEMENTATION] Delegation modeled. No testnet funds unlocked.');
}
try {
  await drill();
  report.status = report.reference ? 'complete' : 'enrolled successor confirmed';
} catch (error) {
  report.status = 'interrupted';
  console.error('Stopped:',String(error.message).replace(/S[A-Z2-7]{55}/g,'[redacted]').slice(0,500));
  process.exitCode=1;
} finally {
  writeFileSync(new URL('report.json',dir),JSON.stringify(report,null,2),{flag:'wx'});
  if (report.status !== 'interrupted') {
    writeFileSync(new URL('index.html',dir),render(report),{flag:'wx'});
    const [ordinaryLeft,protectedLeft,struckLeft] = report.after.map(a => a.LFUND);
    console.log(`\nResult · ordinary account ${ordinaryLeft}, protected account ${protectedLeft}, account whose freeze was removed first ${struckLeft} LFUND`);
    console.log(report.reference ? 'All three acts finished.' : 'Acts 1 and 2 finished. Act 3 stopped before the ownership proof.');
    console.log('Open out/' + run + '/index.html');
  }
  console.log('Evidence saved to out/' + run + '/report.json');
}
