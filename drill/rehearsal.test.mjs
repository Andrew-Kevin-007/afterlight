import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as sdk from '@stellar/stellar-sdk';
import {rehearse} from '../web/rehearsal.mjs';

const scenario = {weights: [1, 1, 1], available: [0, 1], medium: 2, high: 3};
const denialXdr = new sdk.xdr.TransactionResult({
  feeCharged: sdk.xdr.Int64.fromString('100'),
  result: sdk.xdr.TransactionResultResult.txFailed([sdk.xdr.OperationResult.opBadAuth()]),
  ext: sdk.xdr.TransactionResultExt.v0(),
}).toXDR('base64');
const denied = {status: 400, extras: {result_xdr: denialXdr, result_codes: {transaction: 'tx_failed', operations: ['op_bad_auth']}}};
const rejected = {status: 400, extras: {result_codes: {transaction: 'tx_bad_auth'}}};
const response = body => Response.json(body, {status: body.status ?? 200});

// Only the network is mocked. Decode actual signed envelopes to verify the
// operation type, signer selection, fixed testnet passphrase and destination.
function harness(t, {payment, change, corrupt, feeError} = {}) {
  globalThis.StellarSdk = sdk;
  t.after(() => { delete globalThis.StellarSdk; });
  const txs = [];
  let payer, account, signers, thresholds;
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    if (!payer) {
      assert.match(url, /^https:\/\/friendbot\.stellar\.org\/\?addr=G[A-Z2-7]{55}$/);
      payer = new URL(url).searchParams.get('addr');
      return response({});
    }
    const base = 'https://horizon-testnet.stellar.org';
    if (url === base + '/accounts/' + payer) {
      return response({account_id: payer, last_modified_ledger: 100 + txs.length, sequence: String(99 + txs.length)});
    }
    if (url === base + '/accounts/' + account) {
      const state = {account_id: account, last_modified_ledger: 102, sequence: '101', signers, thresholds};
      if (corrupt) corrupt(state);
      return response(state);
    }
    assert.equal(url, base + '/transactions');
    assert.equal(options.method, 'POST');
    const tx = sdk.TransactionBuilder.fromXDR(options.body.get('tx'), sdk.Networks.TESTNET);
    txs.push(tx);
    assert.equal(tx.source, payer);
    assert.ok(sdk.Keypair.fromPublicKey(payer).verify(tx.hash(), tx.signatures[0].signature.value));
    const ops = tx.operations;
    if (txs.length === 1) {
      assert.equal(ops[0].type, 'createAccount');
      account = ops[0].destination;
      assert.notEqual(account, payer);
      if (feeError) return response(feeError);
    }
    if (txs.length === 2) {
      assert.ok(ops.every(op => op.type === 'setOptions' && op.source === account));
      const last = ops.at(-1);
      signers = [{key: account, weight: last.masterWeight}, ...ops.slice(0, -1)
        .map(op => ({key: op.signer.ed25519PublicKey, weight: op.signer.weight}))]
        .map(s => ({...s, type: 'ed25519_public_key'}));
      thresholds = {low_threshold: last.lowThreshold, med_threshold: last.medThreshold, high_threshold: last.highThreshold};
    }
    const outcome = txs.length === 3 ? payment : txs.length === 4 ? change : null;
    if (outcome) return response(outcome.extras ? {
      ...outcome, extras: {envelope_xdr: tx.toXDR(), ...outcome.extras},
    } : outcome);
    return response({successful: true, ledger: 100 + txs.length, hash: Buffer.from(tx.hash()).toString('hex')});
  });
  return {txs, mock};
}

test('two available keys can pay one stroop but cannot change a three-key policy', async t => {
  const {txs} = harness(t, {change: denied});
  const messages = [];
  const r = await rehearse(scenario, text => messages.push(text));
  assert.equal(txs.length, 4);
  assert.equal(messages.length, 5);
  assert.deepEqual(txs.map(tx => tx.signatures.length), [1, 2, 3, 3]);
  assert.deepEqual(r.setup.map(t => t.ledger), [101, 102]);
  assert.deepEqual(r.tests[0], {action: 'payments', expected: true, authorized: true,
    hash: Buffer.from(txs[2].hash()).toString('hex'), ledger: 103});
  assert.deepEqual(r.tests[1], {action: 'changes', expected: false, authorized: false, code: 'op_bad_auth'});
  const payment = txs[2].operations[0], change = txs[3].operations[0];
  assert.equal(payment.source, r.account);
  assert.equal(payment.destination, txs[0].source);
  assert.ok(payment.asset.isNative());
  assert.equal(payment.amount, '0.0000001');
  assert.equal(change.source, r.account);
  assert.equal(change.masterWeight, 1);
  assert.doesNotMatch(JSON.stringify([r, messages]), /S[A-Z2-7]{55}/);
});

test('unequal weights choose minimum signatures and ignore subsequent input mutations', async t => {
  const {txs} = harness(t);
  const input = {weights: [1, 2, 4], available: [0, 1, 2], medium: 4, high: 5};
  const r = await rehearse(input, () => { input.weights.fill(0); input.available.length = 0; });
  assert.ok(r.tests.every(test => test.authorized && test.expected));
  assert.deepEqual(txs.map(tx => tx.signatures.length), [1, 2, 2, 3]);
  const heaviest = txs[1].operations[1].signer.ed25519PublicKey;
  assert.ok(sdk.Keypair.fromPublicKey(heaviest).verify(txs[2].hash(), txs[2].signatures[1].signature.value));
});

test('empty team cannot use zero thresholds even with a valid payer', async t => {
  const {txs} = harness(t, {payment: denied, change: denied});
  const r = await rehearse({weights: [1], available: [], medium: 0, high: 0});
  assert.deepEqual(r.tests.map(test => test.code), ['op_bad_auth', 'op_bad_auth']);
  assert.ok(r.tests.every(test => !test.authorized && !test.expected && !('ledger' in test)));
  assert.deepEqual(txs.map(tx => tx.signatures.length), [1, 2, 1, 1]);
});

test('reject non-numeric input, out-of-range weights, repeats and network overrides before funding', async t => {
  const {mock} = harness(t);
  for (const patch of [
    {weights: []}, {weights: Array(9).fill(1)}, {weights: [0, 1]}, {medium: -1}, {high: 256},
    {available: [3]}, {available: [0, 0]}, {available: ['1']}, {weights: [0.5, 1]},
    {network: 'public'}, {destination: 'untrusted'}, {weights: ['1', 1]}, {available: Array(1)},
  ]) await assert.rejects(rehearse({...scenario, ...patch}));
  globalThis.StellarSdk = {...sdk, Networks: {TESTNET: sdk.Networks.PUBLIC}};
  await assert.rejects(rehearse(scenario), /Testnet unavailable/);
  assert.equal(mock.mock.callCount(), 0);
});

for (const [name, options, error] of [
  ['payer authorization failure', {change: rejected}, /matching/],
  ['denial for another envelope', {change: {...denied, extras: {...denied.extras, envelope_xdr: 'other'}}}, /matching/],
  ['unreadable operation result', {change: {...denied, extras: {...denied.extras, result_xdr: 'bad'}}}, /matching/],
  ['unexpected authorization', {}, /differed/],
  ['unexpected denial', {payment: denied}, /differed/],
  ['wrong receipt', {payment: {successful: true, ledger: 103, hash: 'a'.repeat(64)}}, /matching/],
  ['fee failure', {feeError: {status: 400, extras: {result_codes: {transaction: 'tx_insufficient_fee'}}}}, /matching/],
  ['unrelated operation failure', {change: {status: 400, extras: {result_codes: {
    transaction: 'tx_failed', operations: ['op_underfunded']}}}}, /matching/],
  ['contradictory denial', {change: {...denied, successful: true}}, /matching/],
  ['different policy', {corrupt: a => a.thresholds.high_threshold = 1}, /configuration/],
  ['repeated signer', {corrupt: a => a.signers[1] = a.signers[0]}, /configuration/],
]) test('fail closed on ' + name, async t => {
  harness(t, options);
  await assert.rejects(rehearse(scenario), error);
});

test('network exceptions and callbacks cannot leak sensitive data', async t => {
  const {mock} = harness(t);
  function fail() { throw Error('private input marker'); }
  mock.mock.mockImplementation(fail);
  for (const callback of [undefined, fail]) {
    await assert.rejects(rehearse(scenario, callback), {message: 'Rehearsal interrupted. Check testnet availability and try again.'});
  }
});
