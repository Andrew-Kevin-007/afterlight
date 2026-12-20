import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {compile} from '../web/compiler.mjs';
import {parse, simulate, fromClassic, assumptions} from '../web/soroban.mjs';

const key = n => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const S = (id, device, weight = 1, scheme = 'ed25519') => ({id, scheme, weight, device});
const R = (id, context, signers, threshold, extra = {}) => ({id, context, signers, threshold, ...extra});
const policy = (signers, rules) => ({format: 'afterlight-smart-policy', version: 1, signers, rules});
const three = [S('a', 0), S('b', 1), S('c', 2)];
const all = ['a', 'b', 'c'];
const op = (sim, name) => sim.ops.find(o => o.op === name);
const limit = {asset: 'native', amount: '10.0000000', periodHours: 24};

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// Up to 20 keys on at most 9 devices, thresholds 0..255, occasional zero weights.
function layout(rand) {
  const pick = n => Math.floor(rand() * n);
  const count = 1 + pick(20);
  const keys = Array.from({length: count}, (_, i) => ({key: key(i + 1), type: 'ed25519_public_key',
    weight: [0, 1, 1, 1, 2, 2, 3, 5, 127, 128, 255][pick(11)]}));
  if (!keys.some(k => k.weight)) keys[0].weight = 1;
  const top = Math.min(255, keys.reduce((n, k) => n + k.weight, 0) + 2);
  const snapshot = {address: keys[0].key, network: 'sample', other: 0, keys,
    limits: {low_threshold: pick(top + 1), med_threshold: pick(top + 1), high_threshold: pick(top + 1)}};
  const active = assess(snapshot).signers.length, groups = 1 + pick(Math.min(active, 9));
  return {snapshot, devices: Array.from({length: active}, () => pick(groups))};
}

test('2-of-3 with a capped payment rule matches the classic reading and is bounded', () => {
  const sim = simulate(policy(three, [R('pay', 'payment', all, 2, {limit}), R('adm', 'admin', all, 3)]));
  assert.deepEqual(op(sim, 'payment').attacks, [[0, 1], [0, 2], [1, 2]]);
  assert.deepEqual(op(sim, 'payment').lockouts, [[0, 1], [0, 2], [1, 2]]);
  assert.deepEqual(op(sim, 'admin').attacks, [[0, 1, 2]]);
  assert.deepEqual(op(sim, 'admin').singlePoints, {lockout: [0, 1, 2], attack: []});
  assert.equal(op(sim, 'payment').bounded, true);
  assert.equal(op(sim, 'admin').bounded, false);
  assert.equal(sim.label, '[SIMULATED CAPABILITY]');
  assert.deepEqual(sim.assumptions, assumptions);
  assert.equal(op(sim, 'recovery'), undefined);
});

test('the caller picks the weakest matching rule: a default rule can undercut a payment rule', () => {
  const strict = policy(three, [R('pay', 'payment', all, 3), R('adm', 'admin', all, 3)]);
  assert.deepEqual(op(simulate(strict), 'payment').attacks, [[0, 1, 2]]);
  const withDefault = policy(three, [R('pay', 'payment', all, 3), R('adm', 'admin', all, 3), R('any', 'default', all, 1)]);
  const sim = simulate(withDefault);
  assert.deepEqual(op(sim, 'payment').attacks, [[0], [1], [2]]);
  assert.deepEqual(op(sim, 'admin').attacks, [[0], [1], [2]]);
  assert.deepEqual(op(sim, 'recovery').attacks, [[0], [1], [2]]);
  assert.ok(sim.findings.some(f => f.code === 'single-attack' && f.severity === 'critical' && f.subject === 'admin:0'));
  // A rule of another context never matches.
  const other = policy(three, [R('pay', 'payment', all, 3), R('rec', 'recovery', all, 1)]);
  assert.deepEqual(op(simulate(other), 'payment').attacks, [[0, 1, 2]]);
});

test('capBypass: admin as cheap as a capped payment lifts the cap', () => {
  const rules = admin => [R('pay', 'payment', all, 2, {limit}), R('adm', 'admin', all, admin)];
  assert.equal(simulate(policy(three, rules(2))).capBypass, true);
  assert.ok(simulate(policy(three, rules(2))).findings.some(f => f.code === 'cap-bypass'));
  assert.equal(simulate(policy(three, rules(1))).capBypass, true);
  assert.equal(simulate(policy(three, rules(3))).capBypass, false);
  assert.ok(!simulate(policy(three, rules(3))).findings.some(f => f.code === 'cap-bypass'));
  // An uncapped payment rule has no cap to lift.
  assert.equal(simulate(policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 2)])).capBypass, false);
  // An allowlist counts as a bound too.
  const listed = policy(three, [R('pay', 'payment', all, 2, {allowlist: [key(9)]}), R('adm', 'admin', all, 2)]);
  assert.equal(simulate(listed).capBypass, true);
});

test('capBypass needs the same devices to reach both rules', () => {
  const apart = policy(three, [R('pay', 'payment', ['a'], 1, {limit}), R('adm', 'admin', ['b', 'c'], 1)]);
  assert.equal(simulate(apart).capBypass, false);
  assert.ok(!simulate(apart).findings.some(f => f.code === 'cap-bypass'));
  // A larger payment attacker set that contains the admin attacker still lifts the cap.
  const nested = policy(three, [R('pay', 'payment', all, 2, {limit}), R('adm', 'admin', ['a'], 1)]);
  assert.equal(simulate(nested).capBypass, true);
  const wide = policy(three, [R('pay', 'payment', ['a', 'b'], 2, {limit}), R('adm', 'admin', ['a'], 1)]);
  assert.equal(simulate(wide).capBypass, true);
});

test('bounded needs every rule the thief can use to be capped', () => {
  const mixed = policy(three, [R('pay', 'payment', all, 2, {limit}), R('open', 'payment', all, 2)]);
  assert.equal(op(simulate(mixed), 'payment').bounded, false);
  assert.ok(simulate(mixed).findings.some(f => f.code === 'unbounded-payment'));
});

test('a delay is cancellable only when the rest still reach an undelayed admin rule', () => {
  const slow = R('pay', 'payment', ['a'], 1, {delayHours: 24});
  const cancel = policy(three, [slow, R('adm', 'admin', ['b', 'c'], 2)]);
  assert.equal(op(simulate(cancel), 'payment').cancellable, true);
  const stuck = policy(three, [slow, R('adm', 'admin', ['a', 'b'], 2)]);
  const sim = simulate(stuck);
  assert.equal(op(sim, 'payment').cancellable, false);
  assert.ok(sim.findings.some(f => f.code === 'delay-not-cancellable' && f.severity === 'high'));
  // Every slow attack must be cancellable, not just one of them.
  const split = policy(three, [slow, R('pay2', 'payment', ['c'], 1, {delayHours: 24}), R('adm', 'admin', ['b', 'c'], 2)]);
  assert.equal(op(simulate(split), 'payment').cancellable, false);
  // A delayed admin rule cannot cancel.
  const alsoDelayed = policy(three, [slow, R('adm', 'admin', ['b', 'c'], 2, {delayHours: 1})]);
  assert.equal(op(simulate(alsoDelayed), 'payment').cancellable, false);
  // No delay in reach: not applicable. A set that also meets an undelayed rule is not slow.
  assert.equal(op(simulate(policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3)])), 'payment').cancellable, null);
  const fast = policy(three, [slow, R('quick', 'payment', ['a'], 1), R('adm', 'admin', ['b', 'c'], 2)]);
  assert.equal(op(simulate(fast), 'payment').cancellable, null);
});

test('recoverable asks whether one lost device still leaves an admin or recovery rule', () => {
  assert.equal(simulate(policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 2)])).recoverable, true);
  const sim = simulate(policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3)]));
  assert.equal(sim.recoverable, false);
  assert.ok(sim.findings.some(f => f.code === 'not-recoverable'));
  const rescue = policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3), R('rec', 'recovery', ['b', 'c'], 2)]);
  assert.equal(simulate(rescue).recoverable, false);
  assert.equal(simulate(policy(three, [R('pay', 'payment', all, 1), R('rec', 'recovery', all, 1)])).recoverable, true);
  // A payment rule never counts as a way back in.
  assert.equal(simulate(policy(three, [R('pay', 'payment', all, 1)])).recoverable, false);
});

test('a missing payment or admin rule is reported, not guessed', () => {
  const sim = simulate(policy(three, [R('pay', 'payment', all, 2)]));
  assert.deepEqual(sim.ops.map(o => o.op), ['payment']);
  assert.ok(sim.findings.some(f => f.code === 'no-rule' && f.subject === 'admin'));
});

test('findings run most severe first and name the device', () => {
  const sim = simulate(policy([S('a', 0), S('b', 0), S('c', 1)], [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3)]));
  const ranks = sim.findings.map(f => ['info', 'medium', 'high', 'critical'].indexOf(f.severity));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => y - x));
  assert.ok(sim.findings.some(f => f.code === 'single-attack' && f.subject === 'payment:0' && /device \(0\)/.test(f.text)));
});

test('a device override replaces each signer device and two keys on one device share fate', () => {
  const p = policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3)]);
  const sim = simulate(p, [0, 0, 1]);
  assert.deepEqual(op(sim, 'payment').attacks, [[0], [1]].filter(s => s[0] === 0));
  assert.deepEqual(op(sim, 'payment').singlePoints.lockout, [0]);
  assert.throws(() => simulate(p, [0, 1]), /device/);
  assert.throws(() => simulate(p, [0, 1, 3]), /device/);
  assert.throws(() => simulate(p, [0, 1, 1.5]), /device/);
});

test('parse refuses malformed policies', () => {
  const ok = () => structuredClone(policy(three, [R('pay', 'payment', all, 2, {limit, allowlist: [key(1)], delayHours: 2})]));
  assert.deepEqual(parse(ok()), ok());
  const bad = mutate => { const p = ok(); mutate(p); assert.throws(() => parse(p), /./); };
  bad(p => { p.version = 2; });
  bad(p => { p.extra = 1; });
  bad(p => { p.signers = []; });
  bad(p => { p.signers = Array.from({length: 21}, (_, i) => S('s' + i, 0)); });
  bad(p => { p.rules = []; });
  bad(p => { p.rules = Array.from({length: 17}, (_, i) => R('r' + i, 'default', all, 1)); });
  bad(p => { p.signers[0].weight = 0; });
  bad(p => { p.signers[0].weight = 256; });
  bad(p => { p.signers[0].scheme = 'rsa'; });
  bad(p => { p.signers[0].id = 'b'; });
  bad(p => { p.signers[0].id = 'x'.repeat(33); });
  bad(p => { p.signers[2].device = 3; });
  bad(p => { p.signers[0].extra = 1; });
  bad(p => { p.rules[0].threshold = 0; });
  bad(p => { p.rules[0].threshold = 1.5; });
  bad(p => { p.rules[0].context = 'other'; });
  bad(p => { p.rules[0].signers = ['a', 'zzz']; });
  bad(p => { p.rules[0].signers = ['a', 'a']; });
  bad(p => { p.rules[0].signers = []; });
  bad(p => { p.rules[0].limit.amount = '10'; });
  bad(p => { p.rules[0].limit.amount = '0.0000000'; });
  bad(p => { p.rules[0].limit.amount = '999999999999.9999999'; });
  bad(p => { p.rules[0].limit.asset = 'USDC'; });
  bad(p => { p.rules[0].limit.asset = 'USDC:GNOTANADDRESS'; });
  bad(p => { p.rules[0].limit.periodHours = 0; });
  bad(p => { p.rules[0].allowlist = []; });
  bad(p => { p.rules[0].allowlist = ['GABC']; });
  bad(p => { p.rules[0].delayHours = 0; });
  bad(p => { p.rules.push({...p.rules[0]}); });
  const twelve = policy(Array.from({length: 13}, (_, i) => S('s' + i, i)), [R('r', 'default', ['s0'], 1)]);
  assert.throws(() => parse(twelve), /device/);
  for (const v of [null, [], 'x', 3]) assert.throws(() => parse(v), /smart policy/);
  assert.equal(parse({...ok(), rules: [{...ok().rules[0], limit: {asset: `USDC:${key(2)}`, amount: '1.0000000', periodHours: 1}}]}).rules[0].limit.asset.slice(0, 5), 'USDC:');
});

test('simulate does not mutate its input', () => {
  const p = policy(three, [R('pay', 'payment', all, 2)]);
  const before = structuredClone(p);
  simulate(p);
  assert.deepEqual(p, before);
});

test('property: on 300 classic layouts the model matches compile()', () => {
  const rand = rng(21);
  for (let i = 0; i < 300; i++) {
    const {snapshot, devices} = layout(rand), c = compile(snapshot, devices);
    const sim = simulate(fromClassic(snapshot, devices));
    for (const [name, field] of [['payment', 'payments'], ['admin', 'changes']]) {
      const got = op(sim, name), want = c[field];
      const ctx = `layout ${i} ${name}`;
      assert.deepEqual(got.lockouts, want.minimalLockouts, ctx);
      assert.deepEqual(got.attacks, want.minimalAttacks, ctx);
      assert.deepEqual(got.singlePoints, want.singlePoints, ctx);
      assert.equal(got.lockouts[0].length ? got.lockouts[0].length - 1 : null, want.survives, ctx);
      assert.equal(got.attacks[0]?.length ?? null, want.attackers, ctx);
    }
  }
});

test('property: a limit, allowlist or delay never changes the lockout or attack sets', () => {
  const rand = rng(22);
  for (let i = 0; i < 100; i++) {
    const {snapshot, devices} = layout(rand), plain = fromClassic(snapshot, devices);
    const dressed = structuredClone(plain);
    dressed.rules[0] = {...dressed.rules[0], limit, allowlist: [key(200)], delayHours: 12};
    dressed.rules[1] = {...dressed.rules[1], delayHours: 6};
    const [a, b] = [simulate(plain), simulate(dressed)];
    const sets = s => s.ops.map(({lockouts, attacks, singlePoints}) => ({lockouts, attacks, singlePoints}));
    assert.deepEqual(sets(b), sets(a), `layout ${i}`);
    assert.equal(b.recoverable, a.recoverable);
  }
});

test('property: raising a threshold never lowers the attacker count', () => {
  const rand = rng(23);
  const attackers = sim => sim.ops.map(o => o.attacks[0]?.length ?? Infinity);
  for (let i = 0; i < 100; i++) {
    const {snapshot, devices} = layout(rand), p = fromClassic(snapshot, devices);
    const raised = structuredClone(p);
    for (const r of raised.rules) r.threshold = Math.min(255, r.threshold + 1);
    const [a, b] = [attackers(simulate(p)), attackers(simulate(raised))];
    a.forEach((n, k) => assert.ok(b[k] >= n, `layout ${i}`));
  }
});

test('fromClassic keeps zero-weight keys out and rejects a wrong device list', () => {
  const snapshot = {address: key(1), network: 'sample', other: 0, limits: {low_threshold: 0, med_threshold: 0, high_threshold: 2},
    keys: [{key: key(1), type: 'ed25519_public_key', weight: 1}, {key: key(2), type: 'ed25519_public_key', weight: 0},
      {key: key(3), type: 'ed25519_public_key', weight: 1}]};
  const p = fromClassic(snapshot);
  assert.equal(p.signers.length, 2);
  assert.deepEqual(p.rules.map(r => r.threshold), [1, 2]);
  assert.throws(() => fromClassic(snapshot, [0, 1, 2]), /device/);
  assert.throws(() => fromClassic(snapshot, 'x'), /device/);
  const keys = Array.from({length: 13}, (_, i) => ({key: key(i + 1), type: 'ed25519_public_key', weight: 1}));
  assert.throws(() => fromClassic({...snapshot, keys, address: keys[0].key}, keys.map((_, i) => i)), /device/);
});

test('fromClassic accepts the largest classic account and groups keys beyond 12 devices', () => {
  const keys = Array.from({length: 21}, (_, i) => ({key: key(i + 1), type: 'ed25519_public_key', weight: 1}));
  const snapshot = {address: keys[0].key, network: 'sample', other: 0, keys, limits: {low_threshold: 0, med_threshold: 5, high_threshold: 8}};
  const p = fromClassic(snapshot);
  assert.equal(p.signers.length, 21);
  assert.ok(new Set(p.signers.map(s => s.device)).size <= 12);
  assert.equal(op(simulate(p), 'admin').attacks[0].length, 4);
  assert.equal(fromClassic({...snapshot, keys: keys.slice(0, 12)}).signers.at(-1).device, 11);
  assert.ok(new Set(fromClassic({...snapshot, keys: keys.slice(0, 13)}).signers.map(s => s.device)).size <= 12);
});

test('a rule that needs more weight than exists is reported unreachable, not clean', () => {
  const sim = simulate(policy(three, [R('pay', 'payment', all, 9), R('adm', 'admin', all, 2)]));
  const found = sim.findings.filter(f => f.code === 'unreachable');
  assert.deepEqual(found.map(f => [f.subject, f.severity]), [['payment', 'high']]);
  const both = simulate(policy(three, [R('pay', 'payment', all, 9), R('adm', 'admin', all, 9)]));
  assert.deepEqual(both.findings.filter(f => f.code === 'unreachable').map(f => [f.subject, f.severity]).sort(), [['admin', 'critical'], ['payment', 'high']]);
  // A reachable policy, and a missing rule, raise no unreachable finding.
  assert.equal(simulate(policy(three, [R('pay', 'payment', all, 2), R('adm', 'admin', all, 3)])).findings.some(f => f.code === 'unreachable'), false);
  assert.equal(simulate(policy(three, [R('adm', 'admin', all, 2)])).findings.some(f => f.code === 'unreachable'), false);
  // A default rule that can never be met makes both operations unreachable.
  assert.deepEqual(simulate(policy(three, [R('d', 'default', all, 9)])).findings.filter(f => f.code === 'unreachable').map(f => f.subject).sort(), ['admin', 'payment']);
});
