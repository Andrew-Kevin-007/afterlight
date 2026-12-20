import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {sample, customPolicy} from '../web/policy.mjs';
import {assess} from '../web/scenarios.mjs';
import {actions, generate} from '../web/runbook.mjs';
import {drills, fresh, load, maxAttempts, parse, record, save, score, storageKey} from '../web/training.mjs';
import {labels} from '../web/shapes.mjs';

const storage = () => ({data: new Map(), getItem(k) { return this.data.get(k) ?? null; }, setItem(k, v) { this.data.set(k, v); }});
const fictional = new Set(customPolicy(Array(8).fill(1), 1, 1, 1).keys.map(k => k.key));
const runbook = d => generate({snapshot: d.snapshot, devices: d.devices,
  availableKeys: d.snapshot.keys.map(k => k.key).filter(k => !d.incident.keys.includes(k)), incident: d.incident});

test('the same seed gives the same drills, and a different seed does not', () => {
  assert.deepEqual(drills(7), drills(7));
  assert.notDeepEqual(drills(7), drills(8));
  assert.equal(drills(7).length, 5);
  assert.deepEqual(drills(7, 2), drills(7).slice(0, 2));
  assert.equal(new Set(drills(1, 20).map(d => d.id)).size, 20);
});

test('drills refuse a bad seed or count', () => {
  for (const [seed, count] of [[-1], [1.5], ['1'], [2 ** 32], [NaN], [1, 0], [1, 21], [1, 2.5]]) assert.throws(() => drills(seed, count), /whole-number seed/);
  assert.doesNotThrow(() => drills(2 ** 32 - 1, 1));
  assert.doesNotThrow(() => drills(0, 1));
});

test('every drill is a fictional sample account and carries its label', () => {
  for (const d of drills(99, 20)) {
    assert.equal(d.snapshot.network, 'sample');
    assert.equal(d.snapshot.custom, true);
    assert.ok(d.snapshot.keys.every(k => fictional.has(k.key)));
    assert.ok(d.snapshot.keys.length >= 2 && d.snapshot.keys.length <= 5);
    assert.equal(d.label, labels.simulated);
    assert.deepEqual([...d.choices].sort(), [...actions].sort());
    assert.equal(d.devices.length, d.snapshot.keys.length);
    assert.ok(d.incident.keys.every(k => fictional.has(k)));
    assert.match(d.prompt, /fictional keys/);
  }
});

test('expected and why equal the runbook generator for 500 seeds', () => {
  const seen = new Set();
  for (let seed = 0; seed < 500; seed++) {
    const [d] = drills(seed * 7919, 1), r = runbook(d);
    assert.equal(d.expected, r.action);
    assert.equal(d.why, r.steps[0].text);
    assert.deepEqual(score(d, d.expected), {correct: true, why: r.steps[0].text});
    seen.add(d.expected);
  }
  assert.ok(seen.has('remove-key'));
  const four = drills(3, 8).map(d => d.expected);
  assert.deepEqual(new Set(four), new Set(actions));
});

test('scoring marks a wrong choice, refuses an unlisted one, and never trusts the stored answer', () => {
  const [d] = drills(5, 1), wrong = actions.find(a => a !== d.expected);
  assert.equal(score(d, wrong).correct, false);
  assert.throws(() => score(d, 'shrug'), /listed actions/);
  assert.throws(() => score({...d, expected: wrong}, wrong), /not a practice drill/);
  assert.throws(() => score({...d, why: 'because'}, wrong), /not a practice drill/);
});

test('a real or tampered snapshot is refused', () => {
  const [d] = drills(5, 1), real = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
  const keys = d.snapshot.keys.map(k => ({...k}));
  const cases = [
    {...d, snapshot: {...d.snapshot, network: 'test'}}, {...d, snapshot: sample()},
    {...d, snapshot: {...d.snapshot, address: real}}, {...d, snapshot: {...d.snapshot, keys: [{...keys[0], key: real}, ...keys.slice(1)]}},
    {...d, snapshot: {...d.snapshot, custom: false}}, {...d, snapshot: {...d.snapshot, other: 1}},
    {...d, snapshot: {...d.snapshot, limits: {...d.snapshot.limits, high_threshold: 0}}},
    {...d, incident: {...d.incident, keys: [real]}}, {...d, incident: {kind: 'departed-signer', keys: d.incident.keys}},
    {...d, devices: [...d.devices, 0]}, {...d, devices: d.devices.map(() => 99)}, {...d, choices: ['remove-key']}, {...d, extra: 1}, {...d, label: 'x'},
    null, {}, 'drill'];
  for (const bad of cases) assert.throws(() => score(bad, d.expected), /not a practice drill/);
});

test('progress records attempts, keeps at most 500 and drops the oldest', () => {
  const [d] = drills(11, 1), wrong = actions.find(a => a !== d.expected);
  let p = fresh();
  for (let i = 0; i < maxAttempts + 5; i++) p = record(p, d, i % 2 ? d.expected : wrong, Date.UTC(2026, 11, 22) + i * 1000);
  assert.equal(p.attempts.length, maxAttempts);
  assert.equal(p.attempts[0].at, new Date(Date.UTC(2026, 11, 22) + 5000).toISOString());
  assert.equal(p.attempts.at(-1).correct, false);
  assert.equal(p.attempts.at(-2).correct, true);
  assert.equal(parse(p).attempts.length, maxAttempts);
  assert.equal(fresh().attempts.length, 0);
  assert.throws(() => record(fresh(), d, d.expected, NaN), /current time/);
  assert.throws(() => record(fresh(), d, d.expected, 9e15), /current time/);
  assert.throws(() => record({...fresh(), extra: 1}, d, d.expected, 0), /invalid/);
});

test('progress storage round-trips and corrupt data throws', () => {
  const s = storage(), [d] = drills(2, 1);
  assert.deepEqual(load(s), fresh());
  const p = record(fresh(), d, d.expected, Date.UTC(2026, 11, 22));
  save(p, s);
  assert.deepEqual(load(s), p);
  assert.doesNotMatch(s.data.get(storageKey), /snapshot|keys|G[A-Z2-7]{55}/);
  const a = p.attempts[0];
  for (const bad of ['{', '[]', JSON.stringify({...p, attempts: [{...a, chosen: 'x'}]}), JSON.stringify({...p, attempts: [{...a, at: '2026-02-31T00:00:00.000Z'}]}),
    JSON.stringify({...p, attempts: [{...a, drill: 'GABC'}]}), JSON.stringify({...p, attempts: [{...a, correct: 'yes'}]}),
    JSON.stringify({...p, attempts: [{...a, extra: 1}]}), JSON.stringify({...p, attempts: Array(501).fill(a)})]) {
    s.setItem(storageKey, bad);
    assert.throws(() => load(s), /saved training record is invalid/);
  }
  assert.throws(() => save({...p, version: 2}, s), /invalid/);
});

test('every drill agrees with assess() on whether the team is locked out', () => {
  for (const d of drills(31, 20)) {
    const team = assess(d.snapshot, d.incident.keys);
    assert.equal(d.expected === 'locked-out', !team.payments.canAuthorize && !team.changes.canAuthorize);
  }
});

test('a bad time or a non-array choices list is refused with the plain sentence', () => {
  const bad = (at) => ({...fresh(), attempts: [{drill: 't-1', chosen: 'remove-key', correct: true, at}]});
  for (const at of ['x', '2026-13-45T00:00:00.000Z']) assert.throws(() => parse(bad(at)), /The training record is invalid\./);
  const [d] = drills(1, 1);
  assert.throws(() => score({...d, choices: 5}, 'remove-key'), /not a practice drill/);
});
