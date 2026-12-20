import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {simulate, assumptions} from '../web/recovery30.mjs';

const key = n => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const NOW = Date.parse('2026-12-21T00:00:00.000Z');
const DAY = 864e5;
const ago = days => new Date(NOW - days * DAY).toISOString();
const server = (n, name, verified) => ({key: key(n), name,
  identities: verified === undefined ? [] : [{method: 'email', verified}]});
const account = (weights, [low, med, high]) => {
  const keys = weights.map((weight, i) => ({key: key(i + 1), type: 'ed25519_public_key', weight}));
  return {address: keys[0].key, network: 'sample', other: 0, limits: {low_threshold: low, med_threshold: med, high_threshold: high}, keys};
};
const byId = (sim, id) => sim.scenarios.find(s => s.id === id);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// d (device) + s1 + s2, every key weight 1, payments and changes both need 2.
const trio = account([1, 1, 1], [1, 2, 2]);
const servers = [server(2, 'Server One'), server(3, 'Server Two')];

test('a device and two servers: every scenario read by hand', () => {
  const sim = simulate(trio, servers, NOW);
  assert.equal(sim.label, '[SIMULATED CAPABILITY]');
  assert.deepEqual(sim.assumptions, assumptions);
  assert.deepEqual(sim.scenarios.map(s => s.id),
    ['device-lost', 'server-down', 'identity-stale', 'server-malicious', 'servers-collude', 'device-stolen']);
  assert.equal(byId(sim, 'device-lost').rescued, true);
  assert.equal(byId(sim, 'server-down').rescued, false);
  assert.equal(byId(sim, 'identity-stale').rescued, null);
  assert.deepEqual(byId(sim, 'server-malicious').attacker, {payments: false, changes: false});
  assert.equal(byId(sim, 'server-malicious').rescued, true);
  assert.deepEqual(byId(sim, 'servers-collude').attacker, {payments: true, changes: true});
  assert.deepEqual(byId(sim, 'device-stolen').attacker, {payments: false, changes: false});
  assert.equal(byId(sim, 'device-stolen').rescued, true);
  assert.deepEqual(sim.findings.map(f => f.code).sort(), ['no-identity-dates', 'server-down-fragile', 'servers-collude']);
  assert.ok(sim.can.includes('Recovery can add a new device key when the servers reach the high threshold.'));
  assert.ok(sim.cannot.includes('Recovery cannot return funds already moved.'));
  assert.ok(sim.cannot.includes('Recovery cannot stop a thief who holds the device key from racing the recovery.'));
});

test('a server that can act alone is critical, and the worst server is named', () => {
  const heavy = account([1, 2, 1], [1, 2, 2]);
  const sim = simulate(heavy, [server(2, 'Heavy'), server(3, 'Light')], NOW);
  assert.deepEqual(byId(sim, 'server-malicious').attacker, {payments: true, changes: true});
  assert.match(byId(sim, 'server-malicious').why, /Heavy/);
  assert.ok(sim.findings.some(f => f.code === 'server-alone-acts' && f.severity === 'critical' && f.subject === 'Heavy'));
  assert.ok(sim.cannot.includes('Recovery cannot protect against a single server that can change signers alone.'));
  assert.equal(sim.findings[0].severity, 'critical');
});

test('a device key that acts alone is critical', () => {
  const sim = simulate(account([2, 1, 1], [1, 2, 2]), servers, NOW);
  assert.deepEqual(byId(sim, 'device-stolen').attacker, {payments: true, changes: true});
  assert.ok(sim.findings.some(f => f.code === 'device-alone-acts' && f.severity === 'critical'));
  const payOnly = simulate(account([2, 1, 1], [1, 2, 3]), servers, NOW);
  assert.ok(payOnly.findings.some(f => f.code === 'device-alone-acts' && f.severity === 'high'));
});

test('a stale server counts as unavailable for recovery; the 90 day boundary is stale', () => {
  const at = days => simulate(trio, [server(2, 'Old', ago(days)), server(3, 'Fresh', ago(1))], NOW);
  for (const [days, stale] of [[89, false], [90 - 1e-6, false], [90, true], [91, true]]) {
    const sim = at(days);
    assert.equal(byId(sim, 'device-lost').rescued, !stale, `${days} days`);
    assert.equal(sim.findings.some(f => f.code === 'identity-stale'), stale, `${days} days`);
  }
  const sim = at(90);
  assert.equal(byId(sim, 'identity-stale').rescued, true);
  assert.match(byId(sim, 'identity-stale').why, /Old/);
  assert.ok(sim.findings.some(f => f.code === 'recovery-impossible'));
  assert.ok(sim.cannot.includes('Recovery cannot add a new device key after a device loss: the servers do not reach the high threshold.'));
  // The limit is a parameter.
  assert.equal(simulate(trio, [server(2, 'Old', ago(31)), server(3, 'Fresh', ago(1))], NOW, 30).findings.some(f => f.code === 'identity-stale'), true);
  assert.equal(simulate(trio, [server(2, 'Old', ago(29)), server(3, 'Fresh', ago(1))], NOW, 30).findings.some(f => f.code === 'identity-stale'), false);
  // The newest identity decides, not the oldest.
  const mixed = {key: key(2), name: 'Mixed', identities: [{method: 'email', verified: ago(200)}, {method: 'phone_number', verified: ago(2)}]};
  assert.equal(simulate(trio, [mixed, server(3, 'Fresh', ago(1))], NOW).findings.some(f => f.code === 'identity-stale'), false);
});

test('identity-stale is null with no dates and a plain date works', () => {
  assert.equal(byId(simulate(trio, servers, NOW), 'identity-stale').rescued, null);
  const dated = simulate(trio, [server(2, 'A', '2026-12-01'), server(3, 'B', '2026-12-02')], NOW);
  assert.equal(byId(dated, 'identity-stale').rescued, true);
  assert.equal(dated.findings.some(f => f.code === 'no-identity-dates'), false);
});

test('servers must be active signers and every field is checked', () => {
  const bad = (list, now = NOW, days) => assert.throws(() => simulate(trio, list, now, days), /./);
  bad([server(9, 'Stranger')]);
  bad([]);
  bad('x');
  bad([server(2, 'A'), server(2, 'A again')]);
  bad(Array.from({length: 11}, (_, i) => server(2, 'n' + i)));
  bad([server(2, '')]);
  bad([server(2, '   ')]);
  bad([server(2, 'x'.repeat(65))]);
  bad([server(2, 'bad\nname')]);
  bad([{...server(2, 'A'), extra: 1}]);
  bad([{key: key(2), name: 'A', identities: [{method: 'fax', verified: ago(1)}]}]);
  bad([{key: key(2), name: 'A', identities: [{method: 'email', verified: 'last week'}]}]);
  bad([{key: key(2), name: 'A', identities: [{method: 'email', verified: '2026-02-31'}]}]);
  bad([server(2, 'A', new Date(NOW + DAY).toISOString())]);
  bad([{key: key(2), name: 'A', identities: Array(6).fill({method: 'email', verified: ago(1)})}]);
  bad([server(2, 'A')], NaN);
  bad([server(2, 'A')], NOW, 0);
  bad([server(2, 'A')], NOW, 1.5);
  // A zero-weight key is not an active signer.
  const zero = account([1, 0, 1], [1, 2, 2]);
  assert.throws(() => simulate(zero, [server(2, 'Zero')], NOW), /active signer/);
});

test('property: every scenario equals the direct assess() call on 300 layouts', () => {
  const rand = rng(31), pick = n => Math.floor(rand() * n);
  for (let i = 0; i < 300; i++) {
    const weights = Array.from({length: 1 + pick(20)}, () => [1, 1, 1, 2, 3, 5, 127, 255][pick(8)]);
    const top = Math.min(255, weights.reduce((n, w) => n + w, 0) + 2);
    const snap = account(weights, [pick(top + 1), pick(top + 1), pick(top + 1)]);
    const all = assess(snap).signers.map(s => s.key);
    const chosen = all.filter(() => rand() < .5).slice(0, 10);
    if (!chosen.length) chosen.push(all[pick(all.length)]);
    const staleSet = new Set(chosen.filter(() => rand() < .3));
    const list = chosen.map(k => ({key: k, name: 'S-' + k.slice(-4), identities:
      [{method: 'email', verified: ago(staleSet.has(k) ? 90 + pick(40) : pick(89))}]}));
    const sim = simulate(snap, list, NOW);
    const ok = (gone, action = 'changes') => assess(snap, [...new Set(gone)])[action].canAuthorize;
    const device = all.filter(k => !chosen.includes(k)), stale = [...staleSet];
    const ctx = `layout ${i}`;
    assert.equal(byId(sim, 'device-lost').rescued, ok([...device, ...stale]), ctx);
    assert.equal(byId(sim, 'server-down').rescued, chosen.every(k => ok([...device, ...stale, k])), ctx);
    assert.equal(byId(sim, 'identity-stale').rescued, ok(stale), ctx);
    assert.deepEqual(byId(sim, 'servers-collude').attacker, {payments: ok(device, 'payments'), changes: ok(device)}, ctx);
    assert.deepEqual(byId(sim, 'device-stolen').attacker, {payments: ok(chosen, 'payments'), changes: ok(chosen)}, ctx);
    assert.equal(byId(sim, 'device-stolen').rescued, ok(device), ctx);
    const alone = k => all.filter(o => o !== k);
    const mal = byId(sim, 'server-malicious');
    assert.equal(mal.attacker.changes, chosen.some(k => ok(alone(k))), ctx);
    assert.equal(mal.attacker.payments, chosen.some(k => ok(alone(k), 'payments')), ctx);
  }
});

test('server-down names no server when recovery already fails, and names every essential server otherwise', () => {
  const already = simulate(account([1, 1, 1], [1, 3, 3]), [server(2, 'Alpha')], NOW);
  assert.equal(byId(already, 'device-lost').rescued, false);
  assert.equal(byId(already, 'server-down').rescued, false);
  assert.doesNotMatch(byId(already, 'server-down').why, /Alpha/);
  assert.match(byId(already, 'server-down').why, /already fails/);
  assert.ok(already.findings.some(f => f.code === 'recovery-impossible'));
  assert.ok(!already.findings.some(f => f.code === 'server-down-fragile'));
  assert.ok(already.cannot.every(t => !/if one server is down/.test(t)));

  const heavy = account([2, 1, 1, 1], [1, 3, 3]);
  const all = simulate(heavy, [server(2, 'A'), server(3, 'B'), server(4, 'C')], NOW);
  assert.match(byId(all, 'server-down').why, /any of A, B, C is also unavailable/);
  assert.equal(all.findings.find(f => f.code === 'server-down-fragile').subject, 'A, B, C');
  // Only one server is essential: only it is named.
  const one = simulate(account([1, 1, 1, 1], [1, 2, 2]), [server(2, 'A'), server(3, 'B'), server(4, 'C')], NOW);
  assert.equal(byId(one, 'server-down').rescued, true);
  const solo = simulate(account([1, 2], [1, 2, 2]), [server(2, 'Only')], NOW);
  assert.equal(byId(solo, 'server-down').rescued, false);
  assert.match(byId(solo, 'server-down').why, /fails if Only is also unavailable/);
});

test('the worst servers are every server tied at the top, never the first in the list', () => {
  const twin = account([1, 1, 1], [1, 1, 1]);
  const both = simulate(twin, [server(2, 'X'), server(3, 'Y')], NOW);
  assert.match(byId(both, 'server-malicious').why, /^X, Y each alone can change signers\.$/);
  assert.equal(both.findings.find(f => f.code === 'server-alone-acts').subject, 'X, Y');
  // Reversed order gives the same names for the same set.
  const reversed = simulate(twin, [server(3, 'Y'), server(2, 'X')], NOW);
  assert.match(byId(reversed, 'server-malicious').why, /^Y, X each alone/);
  // No server can act alone: nobody is "the worst" when every score is equal, and a real difference is named.
  const safe = simulate(trio, servers, NOW);
  assert.equal(byId(safe, 'server-malicious').why, 'No single server can act alone.');
  const mixed = simulate(account([1, 1, 1, 1], [1, 2, 3]), [server(2, 'P'), server(3, 'Q')], NOW);
  assert.match(byId(mixed, 'server-malicious').why, /^No single server can act alone\./);
});
