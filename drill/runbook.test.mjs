import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {customPolicy} from '../web/policy.mjs';
import {check} from '../web/firewall.mjs';
import {empty} from '../web/org.mjs';
import {actions, generate, kinds} from '../web/runbook.mjs';
import {labels} from '../web/shapes.mjs';

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const phases = ['assess', 'contain', 'repair', 'verify', 'record'];
const layout = (w, l, m, h) => { const s = customPolicy(w, l, m, h); return {s, k: s.keys.map(x => x.key)}; };

function randomCase(rand) {
  const n = 2 + Math.floor(rand() * 5), weights = Array.from({length: n}, () => 1 + Math.floor(rand() * 3));
  const total = weights.reduce((a, b) => a + b), th = () => 1 + Math.floor(rand() * (total + 1));
  const {s, k} = layout(weights, th(), th(), th());
  const sorted = assess(s).signers.map(x => x.key);
  const gone = sorted.filter(() => rand() < .4);
  if (!gone.length) gone.push(sorted[Math.floor(rand() * n)]);
  // Keys in the incident may still be listed as available; they must not count.
  const availableKeys = sorted.filter(x => (gone.includes(x) ? rand() < .3 : rand() < .8));
  const kind = kinds.filter(x => x !== 'departed-signer')[Math.floor(rand() * 3)];
  const devices = rand() < .5 ? undefined : sorted.map(() => Math.floor(rand() * Math.min(n, 3)));
  return {snapshot: s, devices, availableKeys, incident: {kind, keys: gone}, k};
}
const expectedAction = (s, kind, gone) => {
  const all = assess(s).signers.map(x => x.key);
  const team = assess(s, gone), thief = assess(s, all.filter(k => !gone.includes(k)));
  if (!team.payments.canAuthorize && !team.changes.canAuthorize) return 'locked-out';
  if (!team.changes.canAuthorize) return 'move-funds';
  return ['stolen-device', 'compromised-signer'].includes(kind) && thief.changes.canAuthorize ? 'race-remove' : 'remove-key';
};

test('a lost key on a 2-of-3 account is a removal the firewall judges', () => {
  const {s, k} = layout([1, 1, 1, 1], 1, 2, 3);
  const r = generate({snapshot: s, availableKeys: k.slice(1), incident: {kind: 'lost-key', keys: [k[0]]}});
  assert.equal(r.format, 'afterlight-runbook');
  assert.equal(r.label, labels.simulated);
  assert.equal(r.action, 'remove-key');
  assert.deepEqual(r.steps.map(x => x.phase), phases);
  assert.equal(r.steps[1].source, 'firewall');
  assert.match(r.steps[1].text, /one transaction/);
  assert.deepEqual(r.incident, {kind: 'lost-key', keys: [k[0]]});
  assert.ok(r.doNot.length >= 4 && r.doNot.every(d => typeof d === 'string'));
  assert.ok(r.assumptions.length >= 2);
});

test('each action is reachable and states what it means', () => {
  const lock = layout([1, 1, 1], 1, 2, 2), race = layout([3, 1, 1, 1], 1, 2, 3), pay = layout([1, 1, 1, 1], 1, 1, 4);
  const run = ({s, k}, kind, gone, avail) => generate({snapshot: s, availableKeys: avail.map(i => k[i]), incident: {kind, keys: gone.map(i => k[i])}});
  const locked = run(lock, 'lost-key', [0, 1], [2]);
  assert.equal(locked.action, 'locked-out');
  assert.deepEqual(locked.steps.map(x => x.phase), ['assess', 'contain', 'record']);
  assert.ok(locked.steps.every(x => x.verdict === undefined && x.source !== 'firewall' && x.source !== 'fixes'));
  assert.match(locked.steps[1].text, /Nothing remaining can sign/);
  assert.equal(locked.findings[0].severity, 'critical');
  const moved = run(pay, 'lost-key', [0], [1, 2, 3]);
  assert.equal(moved.action, 'move-funds');
  assert.deepEqual(moved.steps.map(x => x.phase), phases);
  assert.ok(moved.steps.every(x => x.verdict === undefined));
  const raced = run(race, 'stolen-device', [0], [1, 2, 3]);
  assert.equal(raced.action, 'race-remove');
  assert.match(raced.steps[0].text, /Whoever holds only those keys can: pay yes, change signers yes/);
  assert.ok(raced.findings.some(f => f.code === 'race'));
  assert.equal(run(race, 'lost-key', [0], [1, 2, 3]).action, 'remove-key');
  assert.equal(run(layout([3, 1, 1], 1, 2, 3), 'lost-key', [0], [1, 2]).action, 'move-funds');
});

test('action and contain follow assess() and the firewall (300 random layouts)', () => {
  const rand = rng(1234), seen = new Map();
  for (let n = 0; n < 300; n++) {
    const c = randomCase(rand), {snapshot, devices, availableKeys, incident} = c;
    const r = generate({snapshot, devices, availableKeys, incident});
    const want = expectedAction(snapshot, incident.kind, incident.keys);
    assert.equal(r.action, want);
    seen.set(want, (seen.get(want) ?? 0) + 1);
    assert.deepEqual(r.steps.map(x => phases.indexOf(x.phase)), r.steps.map(x => phases.indexOf(x.phase)).sort());
    assert.equal(new Set(r.steps.map(x => x.id)).size, r.steps.length);
    if (want === 'locked-out') assert.deepEqual(r.steps.map(x => x.phase), ['assess', 'contain', 'record']);
    if (want === 'remove-key' || want === 'race-remove') {
      const after = {...snapshot, keys: snapshot.keys.filter(x => !incident.keys.includes(x.key))};
      const direct = check(snapshot, after, devices, availableKeys.filter(x => !incident.keys.includes(x)));
      assert.ok(!r.steps[0].who.some(w => incident.keys.some(k => w === k.slice(0, 4) + '…' + k.slice(-4))));
      const contain = r.steps.find(x => x.phase === 'contain');
      assert.equal(contain.verdict, direct.verdict);
      for (const reason of direct.reasons) assert.ok(contain.text.includes(reason.text));
      if (direct.verdict === 'block') assert.match(contain.text, /Do not sign this removal/);
    }
    assert.ok(r.steps.every(x => x.source !== 'firewall' || x.verdict !== undefined));
  }
  for (const a of actions) assert.ok(seen.get(a) >= 5, a + ' ' + JSON.stringify([...seen]));
});

test('a person selects their active keys, and departed-signer needs one', () => {
  const {s, k} = layout([1, 1, 1, 1], 1, 2, 3);
  const keys = Array.from({length: 4}, (_, i) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, i + 1)).publicKey());
  const snap = {address: keys[0], network: 'test', other: 0, limits: s.limits, keys: keys.map(key => ({key, type: 'ed25519_public_key', weight: 1}))};
  const sorted = assess(snap).signers.map(x => x.key);
  const o = {...empty(keys[0], 'test'), people: [{id: 'al', label: 'Al <b>', role: '', status: 'departed'}, {id: 'bo', label: 'Bo', role: '', status: 'active'}],
    holdings: [{key: sorted[0], person: 'al', device: 'D1', location: 'L1'}, {key: sorted[1], person: 'bo', device: 'D2', location: 'L2'},
      {key: sorted[2], person: 'bo', device: 'D3', location: 'L3'}, {key: sorted[3], person: 'bo', device: 'D4', location: 'L4'}]};
  const r = generate({snapshot: snap, org: o, availableKeys: sorted.slice(1), incident: {kind: 'departed-signer', person: 'al'}});
  assert.deepEqual(r.incident.keys, [sorted[0]]);
  assert.deepEqual(r.steps[0].who, ['Bo']);
  assert.match(r.steps[0].text, /Al <b>/);
  assert.throws(() => generate({snapshot: snap, org: o, availableKeys: [], incident: {kind: 'departed-signer', keys: [sorted[0]]}}), /needs a person/);
  assert.throws(() => generate({snapshot: snap, availableKeys: [], incident: {kind: 'lost-key', person: 'al'}}), /Give the organisation/);
  assert.throws(() => generate({snapshot: snap, org: o, availableKeys: [], incident: {kind: 'lost-key', person: 'nobody'}}), /at least one distinct/);
  assert.throws(() => generate({snapshot: snap, org: {...o, network: 'public'}, availableKeys: [], incident: {kind: 'lost-key', person: 'al'}}), /different account or network/);
  // Without devices, the organisation's loss domains stand in for them.
  const lone = generate({snapshot: snap, org: {...o, holdings: o.holdings.map(h => ({...h, device: 'Same'}))}, availableKeys: sorted.slice(1),
    incident: {kind: 'lost-key', keys: [sorted[0]]}});
  assert.ok(lone.steps.length >= 4);
  assert.equal(k.length, 4);
});

test('bad input is refused with a plain error', () => {
  const {s, k} = layout([1, 1, 1], 1, 2, 2), ok = {snapshot: s, availableKeys: [k[1]], incident: {kind: 'lost-key', keys: [k[0]]}};
  for (const patch of [{incident: null}, {incident: {kind: 'x', keys: [k[0]]}}, {incident: {kind: 'lost-key'}}, {incident: {kind: 'lost-key', keys: []}},
    {incident: {kind: 'lost-key', keys: [k[0], k[0]]}}, {incident: {kind: 'lost-key', keys: ['GAAA']}}, {incident: {kind: 'lost-key', keys: [k[0]], person: 'a'}},
    {availableKeys: ['GAAA']}, {availableKeys: 'x'}, {snapshot: {}}]) {
    assert.throws(() => generate({...ok, ...patch}), Error);
  }
  assert.doesNotThrow(() => generate(ok));
});

test('the doNot list is fixed text with one sentence per kind', () => {
  const {s, k} = layout([1, 1, 1, 1], 1, 2, 3), one = kind => generate({snapshot: s, availableKeys: k.slice(1), incident: {kind, keys: [k[0]]}}).doNot;
  const lists = ['lost-key', 'stolen-device', 'compromised-signer'].map(one);
  assert.ok(lists.every(l => l.length === 4 && l.slice(0, 3).join() === lists[0].slice(0, 3).join()));
  assert.equal(new Set(lists.map(l => l[3])).size, 3);
  assert.match(lists[1][3], /backup onto a new device/);
  assert.match(lists[0][0], /Never paste a secret key/);
  assert.match(lists[0][2], /never signs or submits/);
});

test('steps run in phase order and never carry a key that is not public (property)', () => {
  const rand = rng(99);
  for (let n = 0; n < 100; n++) {
    const {snapshot, devices, availableKeys, incident} = randomCase(rand), r = generate({snapshot, devices, availableKeys, incident});
    assert.doesNotMatch(JSON.stringify(r), /\bS[A-Z2-7]{55}\b/);
    assert.deepEqual(generate({snapshot, devices, availableKeys, incident}), r);
  }
});

test('a theft where the remaining team cannot change signers is move-funds, and still notes the race', () => {
  const {s, k} = layout([1, 1, 3], 2, 2, 3);
  const r = generate({snapshot: s, availableKeys: [k[0], k[1]], incident: {kind: 'stolen-device', keys: [k[2]]}});
  assert.equal(r.action, 'move-funds');
  assert.ok(r.findings.some(f => f.code === 'race') && r.findings.some(f => f.code === 'signers-fixed'));
  assert.ok(!r.steps.some(x => /race: do it first/.test(x.text)));
});

test('step ids change with the incident, so ticks never carry over to a different one', () => {
  const {s, k} = layout([1, 1, 1], 2, 2, 3);
  const ids = gone => generate({snapshot: s, availableKeys: k.filter(x => x !== gone), incident: {kind: 'lost-key', keys: [gone]}}).steps.map(x => x.id);
  const a = ids(k[0]), b = ids(k[1]);
  assert.ok(a.every((id, i) => id !== b[i] && id.split('.')[0] === b[i].split('.')[0]));
  assert.deepEqual(ids(k[0]), a);
  const kindIds = kind => generate({snapshot: s, availableKeys: [k[1], k[2]], incident: {kind, keys: [k[0]]}}).steps.find(x => x.phase === 'record').id;
  assert.notEqual(kindIds('lost-key'), kindIds('stolen-device'));
});

test('a departed or lost key that alone controls the account is flagged as a race and never called unable to change signers', () => {
  const {s, k} = layout([3, 1, 1, 1], 1, 2, 3);
  for (const kind of ['lost-key', 'departed-signer']) {
    const incident = kind === 'lost-key' ? {kind, keys: [k[0]]} : {kind, person: 'p0'};
    const org = kind === 'lost-key' ? undefined : {...empty(s.address, 'test'), people: [{id: 'p0', label: 'Pat', role: '', status: 'departed'}], holdings: [{key: k[0], person: 'p0', device: 'D', location: 'L'}]};
    const r = generate({snapshot: {...s, network: 'test'}, org, availableKeys: k.slice(1), incident});
    assert.equal(r.action, 'remove-key');
    assert.ok(r.findings.some(f => f.code === 'race'), kind);
    assert.match(r.steps[0].text, /affected keys on their own/);
    assert.doesNotMatch(r.steps[0].text, /affected keys cannot/);
  }
  const quiet = layout([1, 1, 1, 1], 1, 2, 3), plain = generate({snapshot: quiet.s, availableKeys: quiet.k.slice(1), incident: {kind: 'lost-key', keys: [quiet.k[0]]}});
  assert.ok(!plain.findings.some(f => f.code === 'race'));
  assert.match(plain.steps[0].text, /affected keys cannot/);
});

test('a locked-out theft says the affected keys can still act', () => {
  const {s, k} = layout([1, 1, 1], 1, 2, 2);
  const r = generate({snapshot: s, availableKeys: [k[2]], incident: {kind: 'compromised-signer', keys: [k[0], k[1]]}});
  assert.equal(r.action, 'locked-out');
  assert.ok(r.findings.some(f => f.code === 'affected-keys-still-act' && f.severity === 'high'));
  assert.match(r.steps.find(x => x.phase === 'contain').text, /affected keys can still act/);
  const dead = layout([1, 1, 1], 1, 3, 3), calm = generate({snapshot: dead.s, availableKeys: dead.k.slice(1), incident: {kind: 'lost-key', keys: [dead.k[0]]}});
  assert.equal(calm.action, 'locked-out');
  assert.ok(!calm.findings.some(f => f.code === 'affected-keys-still-act'));
  assert.doesNotMatch(calm.steps.find(x => x.phase === 'contain').text, /can still act/);
});
