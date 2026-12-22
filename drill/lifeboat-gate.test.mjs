import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import * as sdk from '@stellar/stellar-sdk';
import * as chain from './chain.mjs';
import receipt from './lifeboat-gate.receipt.json' with { type: 'json' };
import { hex, sha } from './native.mjs';
import { argumentsForGate } from './lifeboat-gate.mjs';
import { checkArmed, freezePlan, messages, recoverySigner, runLifeboat, WASM_HASH } from '../web/lifeboat.mjs';

const { Asset, Keypair, Networks, StrKey, xdr } = sdk;

test('requires explicit testnet, digest, and separate explicit permission for upload', () => {
  const hash = WASM_HASH;
  for (const args of [[], ['--testnet'], ['--mainnet', hash], ['--testnet', hash.slice(1)], ['--testnet', '00'.repeat(32)],
    ['--testnet', hash.toUpperCase()], ['--testnet', hash, 'abc'], ['--testnet', hash, '--upload-built', 'x']]) {
    assert.throws(() => argumentsForGate(args), /Usage/);
  }
  assert.equal(argumentsForGate(['--testnet', hash]).upload, false);
  const upload = argumentsForGate(['--testnet', hash, '--upload-built']);
  assert.ok(upload.upload);
  assert.equal(upload.hash, hash);
});

test('wrong network or unpinned code stops the browser journey before any funding', async () => {
  const stages = [], events = [];
  let funded = false;
  const local = {
    ...chain, fund: () => { funded = true; },
    server: {
      getNetwork: async () => ({ passphrase: Networks.TESTNET }),
      getContractWasmByHash: async hash => {
        assert.equal(hex(hash), WASM_HASH);
        return new Uint8Array([0, 1]);
      },
    },
  };
  const run = transport => runLifeboat({
    sdk, chain: transport, onStage: stage => stages.push(stage), onEvent: event => events.push(event),
  });
  await assert.rejects(run({ ...local, network: Networks.PUBLIC }), /testnet/);
  assert.deepEqual(stages, []);
  await assert.rejects(run(local), /Unexpected Lifeboat module/);
  assert.deepEqual(stages, ['start']);
  assert.deepEqual(events, []);
  assert.equal(funded, false);
});

test('awaits the stage callback before contacting testnet', async () => {
  let accessed = false;
  await assert.rejects(runLifeboat({
    sdk,
    chain: { ...chain, server: { getNetwork() { accessed = true; } } },
    async onStage(name, report) {
      assert.equal(name, 'start');
      assert.equal(report.wasm, WASM_HASH);
      assert.deepEqual(Object.keys(report).sort(),
        ['asset', 'label', 'limitStroops', 'network', 'paymentStroops', 'wasm']);
      await Promise.resolve();
      throw Error('visitor stopped');
    },
  }), /visitor stopped/);
  assert.equal(accessed, false);
});

test('gate4 addresses include typed ScVal tags and claim nonce uses eight big-endian bytes', () => {
  const contract = StrKey.encodeContract(Buffer.alloc(32, 1));
  const owner = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));
  const destination = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3));
  const { pull, claim } = messages(sdk, contract, owner, destination, 0x0102030405060708n);
  const contractPrefix = Buffer.from('0000001200000001', 'hex');
  const accountPrefix = Buffer.from('000000120000000000000000', 'hex');
  const fields = [
    sha('Test SDF Network ; September 2015'),
    contractPrefix, Buffer.alloc(32, 1), accountPrefix, Buffer.alloc(32, 2),
  ];
  assert.deepEqual(Buffer.from(pull), sha('AFTERLIGHT/PULL/v1', ...fields));
  assert.deepEqual(Buffer.from(claim), sha('AFTERLIGHT/CLAIM/v1', ...fields,
    contractPrefix, Buffer.from('d7928b72c2703ccfeaf7eb9ff4ef4d504a55a8b979fc9b450ea2c842b4d1ce61', 'hex'),
    accountPrefix, Buffer.alloc(32, 3), Buffer.from('0102030405060708', 'hex')));
  assert.throws(() => messages(sdk, contract, owner, destination, -1n));
});

test('ML-DSA key bytes verify only the signed message and gate4 context', async () => {
  const { key, authorize } = await recoverySigner();
  const publicKey = createPublicKey({ type: 'spki', format: 'der',
    key: Buffer.concat([Buffer.from('308207b2300b0609608648016503040312038207a100', 'hex'), key]) });
  const message = sha('offline check');
  const signature = await authorize(message);
  const options = { key: publicKey, context: Buffer.from('AFTERLIGHT/LIFEBOAT/v1') };
  assert.equal(signature.length, 3309);
  assert.ok(verify(null, message, options, signature));
  assert.ok(!verify(null, sha('other'), options, signature));
  assert.ok(!verify(null, message, publicKey, signature));
});

test('exact freeze hash binds two preauthorizations and only the disposable trigger sequence', () => {
  const owner = Keypair.random();
  const trigger = Keypair.random();
  const cord = Buffer.alloc(32, 0x17);
  const { freeze, arm } = freezePlan(sdk, chain, owner, trigger, 10n, sha(cord));
  const hash = hex(freeze.hash());
  assert.equal(freeze.source, trigger.publicKey());
  assert.equal(freeze.operations.length, 1);
  const [op] = freeze.operations;
  assert.equal(op.type, 'setOptions');
  assert.equal(op.source, owner.publicKey());
  assert.deepEqual([op.masterWeight, op.lowThreshold, op.medThreshold, op.highThreshold], [0, 1, 1, 1]);
  assert.equal(freeze.extraSigners.length, 1);
  assert.equal(hex(freeze.extraSigners[0].hashX.value), hex(sha(cord)));
  for (const op of arm) assert.equal(hex(op.body.value.signer.key.preAuthTx.value), hash);
  const signers = [new xdr.Signer({ key: xdr.SignerKey.signerKeyTypePreAuthTx(freeze.hash()), weight: 1 })];
  const o = { thresholds: { value: [1, 0, 0, 0] }, signers, seqNum: 123n };
  const t = { thresholds: { value: [0, 1, 1, 1] }, signers, seqNum: 10n };
  checkArmed(o, t, freeze);
  assert.throws(() => checkArmed(o, { ...t, seqNum: 11n }, freeze));
  assert.throws(() => checkArmed({ ...o, signers: [] }, t, freeze));
  assert.throws(() => checkArmed({ ...o, signers: signers.concat(signers) }, t, freeze));
  const other = freezePlan(sdk, chain, owner, trigger, 10n, sha('wrong'));
  assert.throws(() => checkArmed(o, t, other.freeze));
  freeze.signHashX(cord);
  assert.equal(hex(freeze.hash()), hash);
  assert.equal(hex(freeze.signatures[0].hint.value), hex(sha(cord).subarray(-4)));
  assert.equal(hex(freeze.signatures[0].signature.value), hex(cord));
});

test('archived receipt separates included transactions, submission refusals and a simulated replay', () => {
  assert.equal(receipt.network, Networks.TESTNET);
  assert.equal(receipt.wasm, WASM_HASH);
  assert.equal(receipt.asset, Asset.native().contractId(Networks.TESTNET));
  assert.ok(StrKey.isValidContract(receipt.contract));
  const keys = [receipt.owner, receipt.trigger, receipt.destination, receipt.recipient];
  assert.ok(keys.every(key => StrKey.isValidEd25519PublicKey(key)));
  assert.equal(new Set(keys).size, keys.length);
  const included = receipt.transactions.filter(t => t.result === 'success');
  assert.deepEqual(included.map(t => t.step), [
    'Upload gate4', 'Create accounts', 'Create Lifeboat instance', 'Approve 10 XLM', 'Arm freeze',
    'Old key payment', 'Freeze', 'ML-DSA pull', 'Sweep approved XLM', 'ML-DSA claim', 'Destination payment',
  ]);
  assert.equal(new Set(included.map(t => t.hash)).size, included.length);
  for (const [index, row] of included.entries()) {
    assert.match(row.hash, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(row.ledger) && row.ledger > (included[index - 1]?.ledger ?? 0));
  }
  const [missing, old, replay] = receipt.transactions.filter(t => t.result !== 'success');
  for (const rejected of [missing, old]) {
    assert.equal(rejected.result, 'rejected at submission');
    assert.equal(rejected.code, 'tx_bad_auth');
    assert.ok(!('hash' in rejected) && !('ledger' in rejected));
  }
  // Adding the HashX signature changes the signed envelope, not the transaction hash.
  assert.equal(missing.attemptedHash, included.find(t => t.step === 'Freeze').hash);
  assert.ok(!included.some(t => t.hash === old.attemptedHash));
  assert.deepEqual(replay, { step: 'Replay claim', result: 'refused in simulation', code: 4 });
  assert.equal(receipt.transactions.length, included.length + 3);
  const amount = BigInt(receipt.limitStroops);
  assert.equal(amount, 100_000_000n);
  assert.equal(BigInt(receipt.frozenStroops) - BigInt(receipt.remainingStroops), amount);
  assert.equal(BigInt(receipt.destinationClaimedStroops) - BigInt(receipt.destinationBeforeStroops), amount);
  assert.ok(BigInt(receipt.destinationBeforeStroops) < BigInt(receipt.paymentStroops));
  assert.doesNotMatch(JSON.stringify(receipt), /S[A-Z2-7]{55}|privateKey|\bseed\b/);
});
