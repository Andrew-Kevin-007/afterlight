// Gate 2 additional measurement: does F need a trigger? Testnet only; changes no design.
// Candidate gate: CAP-21 extraSigners = [CAP-40 signed payload (P, H(domain, network, registry))].
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  Address, Contract, Keypair, Operation, SignerKey, StrKey, TransactionBuilder, hash,
  nativeToScVal, rpc, xdr,
} from '@stellar/stellar-sdk';
import {
  PASSPHRASE, account, arm, armedState, expect, expectFrozen, fund, hex, lookupTx,
  mustBeRejected, mustFailInLedger, mustSucceed, preAuthSigners, record, saveEvidence, sign,
  snapshot, soroban, submitXdr, weightedSigners,
} from './lib.mjs';

const DOMAIN = 'LIFEBOAT/FREEZE-TRIGGER/v1';
const WASM = new URL('./contract/target/wasm32v1-none/release/trigger_verify.wasm', import.meta.url);

/** A fresh, unsigned-or-as-signed copy, so attaching a signature never mutates the armed F. */
const clone = (tx) => TransactionBuilder.fromXDR(tx.toXDR(), PASSPHRASE);

function withSignature(tx, signature) {
  const copy = clone(tx);
  copy.addDecoratedSignature(signature);
  return copy;
}

async function sorobanSend(step, signer, operation, extra = {}) {
  const source = await soroban.getAccount(signer.publicKey());
  const built = new TransactionBuilder(source, { fee: '1000', networkPassphrase: PASSPHRASE })
    .addOperation(operation).setTimeout(120).build();
  const tx = sign(await soroban.prepareTransaction(built), signer);
  const sent = await soroban.sendTransaction(tx);
  if (sent.status !== 'PENDING') throw new Error(`${step}: send status ${sent.status}`);
  const done = await soroban.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== 'SUCCESS') throw new Error(`${step}: ${done.status} (${sent.hash})`);
  record(step, { hash: sent.hash, ledger: done.ledger, result: 'success', ...extra });
  return { hash: sent.hash, returnValue: done.returnValue };
}

/** Deploy the verify contract; it stands in for the run's status registry. */
async function deployRegistry(deployer) {
  const wasm = readFileSync(WASM);
  const wasmHash = hash(wasm);
  await sorobanSend('setup upload wasm', deployer, Operation.uploadContractWasm({ wasm }), {
    wasmSha256: hex(wasmHash), wasmBytes: wasm.length,
  });
  const { returnValue } = await sorobanSend('setup deploy contract', deployer,
    Operation.createCustomContract({
      address: new Address(deployer.publicKey()), wasmHash, salt: randomBytes(32),
    }));
  return Address.fromScVal(returnValue).toString();
}

function drillTrigger(contractId) {
  const canary = Keypair.random();
  const networkId = hash(Buffer.from(PASSPHRASE));
  const payloadFor = (id) => hash(Buffer.concat([
    Buffer.from(DOMAIN), networkId, StrKey.decodeContract(id),
  ]));
  const payload = payloadFor(contractId);
  const signerKey = SignerKey.encodeSignerKey(xdr.SignerKey.signerKeyTypeEd25519SignedPayload(
    new xdr.SignerKeyEd25519SignedPayload({ ed25519: canary.rawPublicKey(), payload }),
  ));
  const signature = canary.signPayloadDecorated(payload);
  record('setup trigger', {
    contractId, canaryP: canary.publicKey(), networkId: hex(networkId), payload: hex(payload),
    extraSigner: signerKey,
  });
  return { canary, payload, payloadFor, signerKey, signature };
}

/** (0) F exactly as design 6.4 specifies it, submitted by someone holding only its envelope. */
async function strangerFreezesHealthyAccount() {
  const g = Keypair.random();
  await fund(g);
  record('0 accounts', { G: g.publicKey() });
  const lifeboat = await arm('0', g);
  record('0 armed state', await armedState('0', g, lifeboat));
  const before = await snapshot(g.publicKey());

  const published = lifeboat.freeze.toXDR(); // what lb-succession would publish
  expect('0 F carries no signature', lifeboat.freeze.signatures.length, 0);
  const result = await submitXdr(published);
  expect('0 stranger submission', result.successful, true);
  record('0 stranger submits F; no alarm, no key', {
    hash: result.hash, ledger: result.ledger, result: 'success', signatures: 0,
  });
  await expectFrozen('0', g, lifeboat, before);
}

/** The lifeboat must be exactly as armed: nothing burned, nothing spent. */
async function expectUntouched(label, g, lifeboat, state) {
  const now = await armedState(label, g, lifeboat);
  expect(`${label} G`, now.G, state.G);
  expect(`${label} T`, now.T, state.T);
  expect(`${label} T sequence`, now.T.sequence, lifeboat.tSequence);
  record(`${label} state unchanged`, now);
}

async function armGated(label, trigger) {
  const g = Keypair.random();
  await fund(g);
  record(`${label} accounts`, { G: g.publicKey() });
  const lifeboat = await arm(label, g, { extraSigners: [trigger.signerKey] });
  const state = await armedState(label, g, lifeboat);
  record(`${label} armed state`, state);
  return { g, lifeboat, state };
}

/** (a) and (b) on the same F. Returns the ledger hash of the successful freeze. */
async function directSubmission(trigger) {
  const { g, lifeboat, state } = await armGated('ab', trigger);
  const { freeze } = lifeboat;

  const codes = await mustBeRejected('a F without the trigger signature', freeze);
  expect('a code', codes.transaction, 'tx_bad_auth');
  await expectUntouched('a', g, lifeboat, state);

  // Both forgeries carry the right hint, so the signature itself has to be what fails.
  const { hint } = trigger.signature;
  const forgeries = {
    'wrong key': Keypair.random().sign(trigger.payload),
    'payload of another registry': trigger.canary.sign(
      trigger.payloadFor(StrKey.encodeContract(randomBytes(32))),
    ),
  };
  for (const [name, signature] of Object.entries(forgeries)) {
    const forged = await mustBeRejected(`a+ F with ${name}`,
      withSignature(freeze, new xdr.DecoratedSignature({ hint, signature })));
    expect(`a+ ${name} code`, forged.transaction, 'tx_bad_auth');
  }
  await expectUntouched('a+', g, lifeboat, state);

  const before = await snapshot(g.publicKey());
  const triggered = withSignature(freeze, trigger.signature);
  const freezeHash = await mustSucceed('b F with only the trigger signature', triggered);
  expect('b same hash as the rejected F', freezeHash, lifeboat.freezeHash);
  await expectFrozen('b', g, lifeboat, before);
  return freezeHash;
}

/** (c) the same inside a fee-bump paid by K. */
async function feeBumped(trigger) {
  const k = Keypair.random();
  await fund(k);
  record('c fee source', { K: k.publicKey() });
  const { g, lifeboat, state } = await armGated('c', trigger);
  const bumpOf = (inner) => sign(
    TransactionBuilder.buildFeeBumpTransaction(k, '2000', inner, PASSPHRASE), k,
  );
  const kBefore = (await snapshot(k.publicKey())).balances.XLM;

  const codes = await mustBeRejected('c fee-bumped F without the trigger signature',
    bumpOf(lifeboat.freeze), { innerHash: lifeboat.freezeHash });
  record('c rejection codes', codes);
  await expectUntouched('c', g, lifeboat, state);
  expect('c K not charged', (await snapshot(k.publicKey())).balances.XLM, kBefore);

  const before = await snapshot(g.publicKey());
  const hashBumped = await mustSucceed('c fee-bumped F with only the trigger signature',
    bumpOf(withSignature(lifeboat.freeze, trigger.signature)), { innerHash: lifeboat.freezeHash });
  const included = await lookupTx(hashBumped);
  expect('c fee paid by K', included.fee_account, k.publicKey());
  record('c fee', { feeAccount: included.fee_account, feeChargedStroops: included.fee_charged });
  await expectFrozen('c', g, lifeboat, before);
}

/** (d) Soroban accepts the very signature bytes stellar-core accepted on-ledger in (b). */
async function contractAgrees(deployer, contractId, trigger, freezeHash) {
  const included = await lookupTx(freezeHash);
  const [onLedger] = TransactionBuilder.fromXDR(included.envelope_xdr, PASSPHRASE).signatures;
  const signature = Buffer.from(onLedger.signature.toBytes());
  expect('d on-ledger signature is the trigger signature',
    hex(signature), hex(trigger.signature.signature.toBytes()));
  const call = (bytes) => new Contract(contractId).call('verify',
    nativeToScVal(Buffer.from(trigger.canary.rawPublicKey())),
    nativeToScVal(Buffer.from(trigger.payload)),
    nativeToScVal(bytes));

  const simulate = async (operation) => soroban.simulateTransaction(new TransactionBuilder(
    await soroban.getAccount(deployer.publicKey()), { fee: '1000', networkPassphrase: PASSPHRASE },
  ).addOperation(operation).setTimeout(120).build());

  const tampered = Buffer.from(signature);
  tampered[0] ^= 1;
  const refused = await simulate(call(tampered));
  expect('d tampered signature is refused', rpc.Api.isSimulationError(refused), true);
  record('d tampered signature', {
    result: 'simulation error', error: refused.error.split('\n')[0],
  });

  const ok = await simulate(call(signature));
  expect('d simulation succeeds', rpc.Api.isSimulationSuccess(ok), true);
  const { instructions } = ok.transactionData.build().resources;
  const { hash: invocation } = await sorobanSend('d contract ed25519_verify', deployer,
    call(signature), { declaredInstructions: instructions, signatureFromTx: freezeHash });
  record('d fee', { feeChargedStroops: (await lookupTx(invocation)).fee_charged });
}

/** (e) a validly triggered F that fails still burns the pre-auth signer (CAP-28). */
async function triggeredFailure(trigger) {
  const g = Keypair.random();
  await fund(g);
  record('e accounts', { G: g.publicKey() });
  const lifeboat = await arm('e', g, {
    extraSigners: [trigger.signerKey],
    extraOps: [Operation.manageData({ source: g.publicKey(), name: 'no-such-entry', value: null })],
  });
  record('e armed state', await armedState('e', g, lifeboat));
  const before = await snapshot(g.publicKey());

  const codes = await mustFailInLedger('e triggered F fails on purpose',
    withSignature(lifeboat.freeze, trigger.signature));
  expect('e transaction code', codes.transaction, 'tx_failed');

  const after = await snapshot(g.publicKey());
  const t = await snapshot(lifeboat.t.publicKey());
  expect('e G pre-auth burned', preAuthSigners(after), []);
  expect('e T pre-auth burned', preAuthSigners(t), []);
  expect('e G not frozen', weightedSigners(after),
    weightedSigners(before).filter((s) => s.type !== 'preauth_tx'));
  expect('e T has no usable signer left', weightedSigners(t), []);
  expect('e T sequence consumed', t.sequence, String(BigInt(lifeboat.tSequence) + 1n));
  record('e state after failure', { G: after, T: t });
}

try {
  const deployer = Keypair.random();
  await fund(deployer);
  record('setup deployer', { account: (await account(deployer.publicKey())).id });

  await strangerFreezesHealthyAccount();
  const contractId = await deployRegistry(deployer);
  const trigger = drillTrigger(contractId);
  const freezeHash = await directSubmission(trigger);
  await feeBumped(trigger);
  await contractAgrees(deployer, contractId, trigger, freezeHash);
  await triggeredFailure(trigger);
  record('gate2-trigger', { verdict: 'all expectations held' });
} finally {
  saveEvidence('./evidence-trigger.json');
}
