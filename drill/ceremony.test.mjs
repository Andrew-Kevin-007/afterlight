import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {compile} from '../web/compiler.mjs';
import {domains, empty} from '../web/org.mjs';
import {plan} from '../web/ceremony.mjs';
import {labels} from '../web/shapes.mjs';

const keys = Array.from({length: 8}, (_, i) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, i + 1)).publicKey());
const snap = (weights, limits, network = 'test') => ({address: keys[0], network, other: 0,
  limits: {low_threshold: limits[0], med_threshold: limits[1], high_threshold: limits[2]},
  keys: weights.map((weight, i) => ({key: keys[i], type: 'ed25519_public_key', weight}))});
const person = (id, status = 'active') => ({id, label: 'Person ' + id, role: '', status});
const hold = (i, p, device, location, backup) => ({key: keys[i], person: p, device, location, ...backup === undefined ? {} : {backup}});
const org = (people, holdings, network = 'test') => ({...empty(keys[0], network), people, holdings});
function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const three = () => ({
  snapshot: snap([1, 1, 1], [1, 2, 2]),
  org: org([person('a'), person('b'), person('c'), person('d')],
    [hold(0, 'a', 'Laptop A', 'Home A'), hold(1, 'b', 'Phone B', 'Office B'), hold(2, 'c', 'Tablet C', 'Cabin C')]),
});
const count = (p, phase) => p.steps.filter(s => s.phase === phase).length;
const order = ['prepare', 'generate', 'backup', 'enrol', 'verify'];

test('a three-person plan has roles, ordered steps and a clean layout', () => {
  const p = plan(three());
  assert.equal(p.format, 'afterlight-ceremony');
  assert.equal(p.label, labels.simulated);
  assert.equal(p.network, 'test');
  assert.deepEqual(p.roles.filter(r => r.role === 'holder').map(r => r.person), ['Person a', 'Person b', 'Person c']);
  assert.equal(p.roles.find(r => r.role === 'coordinator').person, 'Person d');
  assert.deepEqual([count(p, 'prepare'), count(p, 'generate'), count(p, 'backup'), count(p, 'enrol'), count(p, 'verify')], [3, 3, 0, 1, 4]);
  assert.deepEqual(p.steps.map(s => order.indexOf(s.phase)), p.steps.map(s => order.indexOf(s.phase)).sort());
  assert.equal(new Set(p.steps.map(s => s.id)).size, p.steps.length);
  assert.equal(p.findings.length, 0);
  assert.match(p.assumptions[0], /cannot see a device, a person or a backup/);
  assert.match(p.steps.at(-1).check, /no single point/);
  assert.equal(p.roles.find(r => r.role === 'witness' && r.person === 'Person b').keys[0], keys[0]);
});

test('a backup that merges two keys is flagged, and only that backup', () => {
  const input = three();
  input.org = org(input.org.people, [hold(0, 'a', 'Laptop A', 'Home A', 'Safe'), hold(1, 'b', 'Phone B', 'Office B', ' safe '),
    hold(2, 'c', 'Tablet C', 'Cabin C', 'Bank')]);
  const p = plan(input);
  const backups = p.steps.filter(s => s.phase === 'backup');
  assert.deepEqual(backups.map(s => [s.source, /Safe|safe/.test(s.text)]), [['compiler', true], ['guidance', false]]);
  assert.ok(p.findings.some(f => f.code === 'backup-merges-keys' && f.severity === 'high' && /make payments/.test(f.text)));
  assert.deepEqual(p.roles.filter(r => r.role === 'backup-custodian').map(r => r.keys), [[keys[0], keys[1]], [keys[2]]]);
  assert.match(p.steps.at(-1).check, /single points/);
});

test('people on one device have no independent witness', () => {
  const input = three();
  input.org = org(input.org.people, [hold(0, 'a', 'Shared', 'Home A'), hold(1, 'b', 'Shared', 'Office B'), hold(2, 'c', 'Tablet C', 'Cabin C')]);
  const p = plan(input);
  assert.equal(p.roles.find(r => r.role === 'witness' && r.keys[0] === keys[0]).person, 'Person c');
  const two = {snapshot: snap([1, 1], [1, 2, 2]), org: org([person('a'), person('b')], [hold(0, 'a', 'Shared', 'X'), hold(1, 'b', 'Shared', 'Y')])};
  const q = plan(two);
  assert.ok(q.findings.some(f => f.code === 'no-independent-witness'));
  assert.ok(q.findings.some(f => f.code === 'no-neutral-coordinator'));
  assert.equal(q.roles.find(r => r.role === 'witness').person, null);
  assert.match(q.steps[0].text, /No independent witness/);
});

test('departed and unmapped holders get no steps and a finding', () => {
  const input = three();
  input.org = org([person('a'), person('b', 'departed'), person('c', 'leave')], [hold(0, 'a', 'L', 'H'), hold(1, 'b', 'P', 'O'), hold(2, 'c', 'T', 'C')]);
  const p = plan(input);
  assert.equal(count(p, 'prepare'), 1);
  assert.deepEqual(p.findings.filter(f => /holder/.test(f.code)).map(f => f.code).sort(), ['departed-holder', 'holder-on-leave']);
  const lone = plan({snapshot: three().snapshot, org: org([person('a')], [hold(0, 'a', 'L', 'H')])});
  assert.equal(lone.findings.filter(f => f.code === 'unmapped-key').length, 2);
});

test('single points are findings and the layout step says so', () => {
  const p = plan({snapshot: snap([2, 1, 1], [1, 2, 2]), org: three().org});
  assert.ok(p.findings.some(f => f.code === 'single-attack-point' && f.subject === 'Person a'));
  const q = plan({snapshot: snap([1, 1, 1], [1, 3, 3]), org: three().org});
  assert.equal(q.findings.filter(f => f.code === 'single-lockout-point').length, 6);
  assert.equal(q.findings.filter(f => f.code === 'single-attack-point').length, 0);
  assert.deepEqual(p.findings.map(f => f.severity), [...p.findings.map(f => f.severity)].sort((a, b) =>
    ['info', 'medium', 'high', 'critical'].indexOf(b) - ['info', 'medium', 'high', 'critical'].indexOf(a)));
  assert.match(p.steps.at(-1).check, /Findings list the single points/);
});

test('custody sets the hygiene sentence and adds its findings', () => {
  const c = (i, kind) => ({signer: keys[i], kind, binding: 'device-bound', device: 'D' + i, platformAccount: null, backup: null, confirmed: null});
  const p = plan({...three(), custody: [c(0, 'hardware'), c(1, 'software'), c(2, 'passkey')], now: Date.UTC(2026, 11, 22)});
  const text = i => p.steps.find(s => s.id.startsWith('prepare') && s.id.endsWith(keys[i].slice(-8))).text;
  assert.match(text(0), /hardware wallet up yourself/);
  assert.match(text(1), /exposed to anything/);
  assert.match(text(2), /passkey in the device/);
  assert.ok(p.findings.some(f => f.code === 'software-key'));
  assert.ok(p.assumptions.some(a => /Nothing here is observed/.test(a)));
  assert.match(plan(three()).steps[0].text, /Record what kind of key/);
  assert.throws(() => plan({...three(), custody: [{signer: keys[5]}]}), /custody/i);
});

test('unmodelled signers are named in the assumptions', () => {
  const input = three();
  input.snapshot = {...input.snapshot, other: 1};
  assert.ok(plan(input).assumptions.some(a => /not modelled/.test(a)));
});

test('inputs that do not match are refused', () => {
  const input = three();
  assert.throws(() => plan({...input, org: org(input.org.people, input.org.holdings, 'public')}), /different account or network/);
  assert.throws(() => plan({...input, org: {...input.org, extra: 1}}), /organisation details are invalid/);
  assert.throws(() => plan({...input, devices: [0, 1]}), /Assign every key/);
  assert.throws(() => plan({...input, org: undefined}), /organisation details are invalid/);
  assert.throws(() => plan({snapshot: {...input.snapshot, address: 'x'}, org: input.org}), /./);
  assert.doesNotThrow(() => plan({...input, devices: [0, 1, 2]}));
});

test('hostile labels stay inert text and no secret appears', () => {
  const input = three();
  input.org = org([{...person('a'), label: '<img src=x onerror=1>'}, person('b'), person('c')],
    [hold(0, 'a', '"><script>', 'Home'), hold(1, 'b', 'P', 'O'), hold(2, 'c', 'T', 'C')]);
  const p = plan(input);
  assert.ok(p.steps[0].text.includes('<img src=x onerror=1>'));
  assert.doesNotMatch(JSON.stringify(p), /S[A-Z2-7]{55}/);
  assert.deepEqual(plan(input), plan(input));
});

function randomCase(rand) {
  const n = 2 + Math.floor(rand() * 5), pick = a => a[Math.floor(rand() * a.length)];
  const weights = Array.from({length: n}, () => 1 + Math.floor(rand() * 3)), total = weights.reduce((a, b) => a + b);
  const th = () => 1 + Math.floor(rand() * total);
  const people = ['a', 'b', 'c', 'd'].map(id => person(id));
  const holdings = weights.map((_, i) => hold(i, pick(['a', 'b', 'c', 'd']), pick(['d1', 'd2', 'd3', 'd4']), pick(['l1', 'l2', 'l3', 'l4']),
    rand() < .6 ? pick(['b1', 'b2', 'l1', 'l2']) : undefined));
  return {snapshot: snap(weights, [th(), th(), th()]), org: org(people, holdings)};
}

test('witnesses never share a loss domain with their holder (300 random orgs)', () => {
  const rand = rng(31);
  let witnessed = 0;
  for (let n = 0; n < 300; n++) {
    const input = randomCase(rand), p = plan(input), {loss} = domains(input.org, input.snapshot);
    const sorted = input.snapshot.keys.map(k => k.key).sort((a, b) => input.snapshot.keys.find(x => x.key === b).weight - input.snapshot.keys.find(x => x.key === a).weight || (a < b ? -1 : 1));
    const ids = person => new Set(sorted.flatMap((k, i) => input.org.holdings.find(h => h.key === k)?.person === person ? [loss[i]] : []));
    // Completeness: the witness is the first other holder whose loss domains are disjoint, and none means none.
    const holders = input.org.people.filter(q => input.org.holdings.some(h => h.person === q.id));
    for (const r of p.roles.filter(r => r.role === 'witness')) {
      const holder = input.org.holdings.find(h => h.key === r.keys[0]).person;
      const first = holders.find(q => q.id !== holder && [...ids(q.id)].every(d => !ids(holder).has(d)));
      assert.equal(r.person, first ? first.label : null);
    }
    for (const r of p.roles.filter(r => r.role === 'witness' && r.person)) {
      witnessed++;
      const holder = input.org.holdings.find(h => h.key === r.keys[0]).person, witness = 'Person ' + r.person.slice(7);
      const wid = input.org.people.find(q => q.label === r.person).id;
      assert.notEqual(wid, holder);
      assert.deepEqual([...ids(wid)].filter(d => ids(holder).has(d)), [], witness);
    }
  }
  assert.ok(witnessed > 100);
});

test('backup steps are flagged exactly when theft domains add an attack point (1500 random orgs)', () => {
  const rand = rng(77);
  let flagged = 0, quiet = 0;
  for (let n = 0; n < 1500; n++) {
    const input = randomCase(rand), p = plan(input), d = domains(input.org, input.snapshot);
    const ks = input.snapshot.keys.map(k => k.key);
    const sig = [...ks].sort((a, b) => input.snapshot.keys.find(x => x.key === b).weight - input.snapshot.keys.find(x => x.key === a).weight || (a < b ? -1 : 1));
    const L = compile(input.snapshot, d.loss), T = compile(input.snapshot, d.theft);
    if (L.tooLarge || T.tooLarge) continue;
    const sets = (c, devs) => ['payments', 'changes'].flatMap(a => c[a].singlePoints.attack.map(x => sig.filter((_, i) => devs[i] === x)));
    const lossSets = sets(L, d.loss);
    const added = sets(T, d.theft).some(s => !lossSets.some(l => l.every(k => s.includes(k))));
    const any = p.steps.some(s => s.phase === 'backup' && s.source === 'compiler');
    assert.equal(any, added && p.steps.some(s => s.phase === 'backup'), JSON.stringify(input.org.holdings));
    assert.equal(p.findings.some(f => f.code === 'backup-merges-keys'), added);
    added ? flagged++ : quiet++;
  }
  assert.ok(flagged >= 10 && quiet > 10, `${flagged}/${quiet}`);
});

test('one prepare, generate and verify step per mapped active key (300 random orgs)', () => {
  const rand = rng(5);
  for (let n = 0; n < 300; n++) {
    const input = randomCase(rand), p = plan(input), mapped = input.org.holdings.length;
    assert.equal(count(p, 'prepare'), mapped);
    assert.equal(count(p, 'generate'), mapped);
    assert.equal(count(p, 'verify'), mapped + 1);
    assert.deepEqual(p.steps.map(s => order.indexOf(s.phase)), p.steps.map(s => order.indexOf(s.phase)).sort());
  }
});
