import assert from 'node:assert/strict';
import {test} from 'node:test';
import {StrKey} from '@stellar/stellar-sdk';
import {assess, compare} from '../web/scenarios.mjs';

// Public StrKey fixtures only. No signatures or secret keys are needed.
const keys = Array.from({length: 22}, (_, i) => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, i + 1)));
const [master, second, third] = keys;
const signer = (key, weight) => ({type: 'ed25519_public_key', key, weight});
function snapshot(weights = [3, 2, 1], low = 1, med = 3, high = 5) {
  return {
    network: 'sample', address: master, other: 0,
    keys: weights.map((weight, i) => signer(keys[i], weight)),
    limits: {low_threshold: low, med_threshold: med, high_threshold: high},
  };
}

test('solo exposure and essential signers can differ for the same account', () => {
  const result = assess(snapshot());
  assert.deepEqual(result.payments.solo, [master]);
  assert.deepEqual(result.payments.critical, []);
  assert.deepEqual(result.changes.critical, [master, second]);
  assert.deepEqual(result.changes.minimumKeys, [master, second]);
  assert.deepEqual(result.signers[0].alone, {low: true, payments: true, changes: false});
  assert.deepEqual(result.signers[0].essential, {low: false, payments: false, changes: true});
});

test('lost keys remain potential compromises but cannot contribute to the available set', () => {
  const result = assess(snapshot(), [master]);
  assert.equal(result.totalWeight, 6);
  assert.equal(result.availableWeight, 3);
  assert.equal(result.lostWeight, 3);
  assert.equal(result.payments.margin, 0);
  assert.deepEqual(result.payments.minimumKeys, [second, third]);
  assert.deepEqual(result.payments.critical, [second, third]);
  assert.equal(result.changes.minimum, null);
  assert.equal(result.changes.margin, -2);
  assert.deepEqual(result.changes.critical, []);
  assert.ok(result.signers[0].lost && result.signers[0].alone.payments);
  const two = assess(snapshot(), [master, third]);
  assert.equal(two.low.minimum, 1);
  assert.equal(two.payments.canAuthorize, false);
  assert.equal(two.availableWeight, 2);
});

test('disabled master, preauthorization and zero thresholds grant no Ed25519 access', () => {
  const account = snapshot([0], 0, 0, 0);
  account.other = 1;
  const result = assess(account);
  assert.equal(result.masterActive, false);
  assert.equal(result.other, 1);
  assert.equal(result.low.threshold, 0);
  assert.equal(result.low.required, 1);
  assert.equal(result.low.minimum, null);
  assert.deepEqual(result.low.minimumKeys, []);
  account.keys.push(signer(second, 1));
  assert.equal(assess(account).changes.minimum, 1);
  assert.equal(assess(account, [second]).changes.minimum, null);
});

test('non-monotone thresholds stay distinct and do not depend on key order', () => {
  const account = snapshot([1, 1, 1], 4, 1, 2);
  const copy = structuredClone(account);
  const result = assess(account);
  assert.equal(result.low.minimum, null);
  assert.equal(result.payments.minimum, 1);
  assert.equal(result.changes.minimum, 2);
  assert.deepEqual(account, copy);
  copy.keys.reverse();
  assert.deepEqual(assess(copy), result);
  assert.equal(compare(account, copy).changed, false);
});

test('the envelope signature limit bounds usable weight even for a 21-key account', () => {
  const account = snapshot(Array(21).fill(1), 1, 20, 21);
  const result = assess(account);
  assert.equal(result.availableWeight, 21);
  assert.equal(result.usableWeight, 20);
  assert.equal(result.payments.minimum, 20);
  assert.deepEqual(result.payments.critical, []);
  assert.equal(result.changes.margin, -1);
  assert.equal(result.changes.minimum, null);
  assert.equal(assess(account, [master]).payments.critical.length, 20);
});

test('compare reports exact added, removed and reweighted keys and threshold changes', () => {
  const before = snapshot([3, 2], 0, 2, 3);
  const after = snapshot([1], 1, 2, 9);
  after.keys.push(signer(third, 3));
  after.other = 1;
  const delta = compare(before, after);
  assert.ok(delta.changed);
  assert.deepEqual(delta.thresholds, [
    {action: 'low', before: 0, after: 1},
    {action: 'changes', before: 3, after: 9},
  ]);
  assert.deepEqual(delta.other, {before: 0, after: 1});
  assert.deepEqual(new Set(delta.signers), new Set([
    {key: master, before: 3, after: 1},
    {key: second, before: 2, after: null},
    {key: third, before: null, after: 3},
  ]));
});

test('reject mismatched snapshots, malformed inputs and double counting', () => {
  const base = snapshot();
  for (const network of ['public', 'sample', 'test', undefined]) {
    assert.doesNotThrow(() => assess({...base, network}));
  }
  assert.throws(() => compare(base, {...base, network: 'public'}));
  assert.throws(() => compare(base, {...base, address: second}));
  const badChecksum = master.slice(0, -1) + (master.endsWith('A') ? 'B' : 'A');
  for (const patch of [
    {network: 'invalid'}, {address: badChecksum}, {address: null}, {other: 21}, {other: -1},
    {keys: [signer(master, 1), signer(master, 2)]}, {keys: [signer(badChecksum, 1)]},
    {keys: [signer(second, -1)]}, {keys: [signer(second, 256)]}, {keys: [signer(second, 1.2)]},
    {keys: [{type: 'preauth_tx', key: master, weight: 1}]}, {keys: [null]}, {keys: null},
    {limits: {...base.limits, med_threshold: '3'}}, {limits: null},
  ]) assert.throws(() => assess({...base, ...patch}));
  for (const missing of [null, [master, master], [keys[4]], [null]]) {
    assert.throws(() => assess(base, missing));
  }
});

test('minimum counts and critical keys match exhaustive quorum enumeration', () => {
  const weights = [5, 3, 3, 2, 1];
  const subsets = Array.from({length: 2 ** weights.length}, (_, mask) =>
    keys.slice(0, weights.length).filter((_, i) => mask & (1 << i)));
  for (const lost of subsets) {
    const available = subsets.filter(set => set.every(key => !lost.includes(key)));
    for (let required = 1; required <= 15; required++) {
      const valid = available.filter(set => set.reduce((n, key) => n + weights[keys.indexOf(key)], 0) >= required);
      const {payments} = assess(snapshot(weights, 0, required), lost);
      assert.equal(payments.minimum, valid.length ? Math.min(...valid.map(set => set.length)) : null);
      assert.deepEqual(new Set(payments.critical), new Set(
        valid.length ? valid[0].filter(key => valid.every(set => set.includes(key))) : []));
    }
  }
});
