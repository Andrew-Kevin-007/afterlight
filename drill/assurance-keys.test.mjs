import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {assess} from '../web/scenarios.mjs';
import {windowFor} from '../web/policy.mjs';
import {compile} from '../web/compiler.mjs';
import {parse, domains, findings, assumptions, isoTime, label} from '../web/assurance-keys.mjs';

const key = n => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const NOW = Date.parse('2026-12-21T00:00:00.000Z');
const DAY = 864e5;
const ago = days => new Date(NOW - days * DAY).toISOString();
const entry = (signer, extra = {}) => ({signer, kind: 'hardware', binding: 'device-bound', device: 'Device ' + signer,
  platformAccount: null, backup: null, confirmed: null, ...extra});
const account = (weights, [low, med, high]) => {
  const keys = weights.map((weight, i) => ({key: key(i + 1), type: 'ed25519_public_key', weight}));
  return {address: keys[0].key, network: 'sample', other: 0, limits: {low_threshold: low, med_threshold: med, high_threshold: high}, keys};
};
const ids = snapshot => assess(snapshot).signers.map(s => s.key);
const codes = list => list.map(f => f.code);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

test('parse accepts exact entries and refuses everything else', () => {
  const good = [entry(key(1), {kind: 'passkey', binding: 'synced', platformAccount: 'iCloud A', backup: 'Safe', confirmed: ago(3)}), entry('s2')];
  assert.deepEqual(parse(good), good);
  assert.notEqual(parse(good), good);
  const bad = (mutate, list = [entry('a'), entry('b')]) => { mutate(list); assert.throws(() => parse(list), /custody/); };
  bad(l => { l[0].extra = 1; });
  bad(l => { delete l[0].backup; });
  bad(l => { l[0].kind = 'tpm'; });
  bad(l => { l[0].binding = 'cloud'; });
  bad(l => { l[0].signer = 'has space'; });
  bad(l => { l[0].signer = 'x'.repeat(33); });
  bad(l => { l[1].signer = 'a'; });
  bad(l => { l[0].device = ''; });
  bad(l => { l[0].device = '   '; });
  bad(l => { l[0].device = 'x'.repeat(65); });
  bad(l => { l[0].device = 'tab\there'; });
  bad(l => { l[0].device = 'line\u2028break'; });
  bad(l => { l[0].platformAccount = ''; });
  bad(l => { l[0].backup = 'bell\u0007'; });
  bad(l => { l[0].confirmed = 'yesterday'; });
  bad(l => { l[0].confirmed = '2026-02-31'; });
  bad(l => { l[0].signer = key(1).slice(0, 55) + 'A'; });
  bad(l => { l.push(...Array.from({length: 20}, (_, i) => entry('n' + i))); });
  for (const v of [null, {}, 'x', [null], [[]]]) assert.throws(() => parse(v), /custody/);
  assert.equal(parse(Array.from({length: 21}, (_, i) => entry('n' + i))).length, 21);
  assert.equal(label('x'.repeat(64)), true);
  assert.equal(label('x'.repeat(65)), false);
  assert.ok(Number.isNaN(isoTime('2026-12-32')));
  assert.equal(isoTime('2026-12-21'), NOW);
  assert.ok(assumptions.some(a => /CAP-43/.test(a)));
});

test('loss merges one device and one synced platform account, never a device-bound one', () => {
  const s = ['a', 'b', 'c', 'd'];
  const same = domains(s, [entry('a', {device: 'Laptop'}), entry('b', {device: ' laptop '}), entry('c'), entry('d')]);
  assert.deepEqual(same.loss, [0, 0, 1, 2]);
  const synced = [entry('a', {kind: 'passkey', binding: 'synced', platformAccount: 'Apple ID'}),
    entry('b', {kind: 'passkey', binding: 'synced', platformAccount: 'apple id'}), entry('c'), entry('d')];
  assert.deepEqual(domains(s, synced).loss, [0, 0, 1, 2]);
  const bound = synced.map(e => e.signer < 'c' ? {...e, binding: 'device-bound'} : e);
  assert.deepEqual(domains(s, bound).loss, [0, 1, 2, 3]);
  // Unknown sync state is treated as synced.
  assert.deepEqual(domains(s, synced.map(e => e.signer < 'c' ? {...e, binding: 'unknown'} : e)).loss, [0, 0, 1, 2]);
  // A key with no platform account never merges on that field.
  assert.deepEqual(domains(s, [entry('a', {binding: 'synced'}), entry('b', {binding: 'synced'})]).loss, [0, 1, 2, 3]);
  assert.deepEqual(domains(s, []).loss, [0, 1, 2, 3]);
});

test('theft also merges backups, including a backup that sits on another key device', () => {
  const s = ['a', 'b', 'c'];
  const shared = domains(s, [entry('a', {backup: 'Office safe'}), entry('b', {backup: 'office safe'}), entry('c')]);
  assert.deepEqual(shared.loss, [0, 1, 2]);
  assert.deepEqual(shared.theft, [0, 0, 1]);
  const onDevice = domains(s, [entry('a', {backup: 'Device c'}), entry('b'), entry('c')]);
  assert.deepEqual(onDevice.loss, [0, 1, 2]);
  assert.deepEqual(onDevice.theft, [0, 1, 0]);
});

test('domains work for classic keys, smart ids, and refuse a stranger', () => {
  const snapshot = account([1, 1, 1], [1, 2, 2]), k = ids(snapshot);
  const d = domains(k, [entry(k[0], {device: 'Laptop'}), entry(k[1], {device: 'Laptop'})]);
  assert.deepEqual(d.loss, [0, 0, 1]);
  for (const part of [d.loss, d.theft]) assert.doesNotThrow(() => windowFor(snapshot, part));
  assert.deepEqual(compile(snapshot, d.loss).devices, [0, 1]);
  assert.throws(() => domains(k, [entry('stranger')]), /not in this account/);
  assert.throws(() => domains(['a', 'a'], []), /once/);
  assert.throws(() => domains('a', []), /once/);
  assert.throws(() => domains([1], []), /once/);
});

test('property: both partitions are valid for windowFor() and theft coarsens loss', () => {
  const rand = rng(41), pick = n => Math.floor(rand() * n);
  for (let i = 0; i < 200; i++) {
    const count = 1 + pick(8), snapshot = account(Array.from({length: count}, () => 1 + pick(3)), [1, 1, 1]), k = ids(snapshot);
    const names = ['Laptop', 'Phone', 'Safe', 'Cloud', null];
    const custody = k.filter(() => rand() < .8).map(s => entry(s, {device: ['Laptop', 'Phone', 'Desk', 'Vault'][pick(4)],
      binding: ['device-bound', 'synced', 'unknown'][pick(3)], platformAccount: names[pick(5)], backup: names[pick(5)]}));
    const {loss, theft} = domains(k, custody);
    for (const part of [loss, theft]) assert.doesNotThrow(() => windowFor(snapshot, part), `layout ${i}`);
    for (let a = 0; a < k.length; a++) for (let b = 0; b < k.length; b++) {
      if (loss[a] === loss[b]) assert.equal(theft[a], theft[b], `layout ${i}`);
    }
    assert.equal(new Set(loss).size, Math.max(...loss) + 1);
  }
});

test('passkey-no-backup is high only when no other key can still change the signers', () => {
  const locked = account([1, 1, 1], [1, 2, 3]), k = ids(locked);
  const custody = [entry(k[0], {kind: 'passkey', binding: 'synced', platformAccount: 'A'}), entry(k[1]), entry(k[2])];
  const f = findings(custody, NOW, {snapshot: locked});
  assert.deepEqual(f.filter(x => x.code === 'passkey-no-backup').map(x => [x.severity, x.subject]), [['high', k[0]]]);
  // Another key can change signers when the threshold is lower.
  assert.deepEqual(codes(findings(custody, NOW, {snapshot: account([1, 1, 1], [1, 2, 2])})), []);
  // A backup clears it.
  assert.deepEqual(codes(findings([{...custody[0], backup: 'Safe'}, custody[1], custody[2]], NOW, {snapshot: locked})), []);
  // Another key on the same device is lost together with it.
  const sharing = [entry(k[0], {kind: 'passkey', device: 'Laptop'}), entry(k[1], {device: 'Laptop'}), entry(k[2])];
  assert.equal(findings(sharing, NOW, {snapshot: account([1, 1, 1], [1, 1, 2])}).some(x => x.code === 'passkey-no-backup'), true);
  // Without a snapshot the threshold is not checked, and the text says so.
  const open = findings(custody, NOW);
  assert.equal(open[0].severity, 'medium');
  assert.match(open[0].text, /not checked/);
  // Only passkeys are flagged.
  assert.deepEqual(codes(findings([entry(k[0]), entry(k[1]), entry(k[2])], NOW, {snapshot: locked})), []);
});

test('synced-shared-account is decided by assess() on classic keys', () => {
  const pair = key => [entry(key[0], {kind: 'passkey', binding: 'synced', platformAccount: 'Apple ID', backup: 'Safe'}),
    entry(key[1], {kind: 'passkey', binding: 'synced', platformAccount: ' apple id ', backup: 'Safe 2'}), entry(key[2])];
  const find = (weights, limits, custody) => findings(custody, NOW, {snapshot: account(weights, limits)});
  const k = ids(account([1, 1, 1], [1, 2, 2]));
  const change = find([1, 1, 1], [1, 2, 2], pair(k));
  assert.deepEqual(change.map(f => [f.code, f.severity, f.subject]), [['synced-shared-account', 'high', 'Apple ID']]);
  assert.match(change[0].text, /change the signers/);
  assert.match(find([1, 1, 1], [1, 2, 3], pair(k))[0].text, /make payments/);
  assert.deepEqual(codes(find([1, 1, 1], [1, 3, 3], pair(k))), []);
  // Device-bound keys never share an account.
  assert.deepEqual(codes(find([1, 1, 1], [1, 2, 2], pair(k).map(e => ({...e, binding: 'device-bound'})))), []);
  // A single key on an account is not a shared account.
  assert.deepEqual(codes(find([1, 1, 1], [1, 2, 2], [pair(k)[0], entry(k[1]), entry(k[2])])), []);
  // Without a snapshot it is raised at medium and says the threshold was not checked.
  const open = findings(pair(k), NOW);
  assert.deepEqual(open.map(f => [f.code, f.severity]), [['synced-shared-account', 'medium']]);
  assert.match(open[0].text, /not checked/);
});

test('unknown, stale and software findings; every finding reads self-reported', () => {
  const sim = account([1, 1, 1, 1], [1, 2, 2]), k = ids(sim);
  const custody = [entry(k[0], {kind: 'unknown'}), entry(k[1], {binding: 'unknown'}),
    entry(k[2], {kind: 'software'}), entry(k[3], {confirmed: ago(89)})];
  const f = findings(custody, NOW, {snapshot: sim});
  assert.deepEqual(f.map(x => [x.code, x.severity]).sort(), [['software-key', 'info'], ['unknown-custody', 'medium'], ['unknown-custody', 'medium']]);
  assert.ok(f.every(x => x.source === 'self-reported'));
  assert.deepEqual(f.map(x => x.severity), ['medium', 'medium', 'info']);
});

test('confirmation is stale from exactly 90 days, and the limit is a parameter', () => {
  const stale = (days, options) => findings([entry('a', {confirmed: ago(days)})], NOW, options).some(f => f.code === 'confirmation-stale');
  assert.equal(stale(89), false);
  assert.equal(stale(90 - 1e-6), false);
  assert.equal(stale(90), true);
  assert.equal(stale(120), true);
  assert.equal(stale(29, {staleDays: 30}), false);
  assert.equal(stale(30, {staleDays: 30}), true);
  assert.equal(findings([entry('a')], NOW).some(f => f.code === 'confirmation-stale'), false);
  assert.throws(() => findings([entry('a')], NaN), /current time/);
  assert.throws(() => findings([entry('a')], NOW, {staleDays: 0}), /stale days/);
  assert.throws(() => findings([entry('stranger')], NOW, {snapshot: account([1], [1, 1, 1])}), /not in this account/);
});

test('parse refuses a signer that is not a string', () => {
  for (const signer of [null, 5, ['a'], {toString: () => 'a'}]) assert.throws(() => parse([entry(signer)]), /custody details are invalid/);
});

test('a confirmation dated in the future is flagged, not read as fresh; null options mean none', () => {
  const codesFor = confirmed => codes(findings([entry('a', {confirmed})], NOW));
  assert.deepEqual(codesFor('2999-01-01'), ['confirmation-in-future']);
  assert.deepEqual(codesFor(new Date(NOW + 1).toISOString()), ['confirmation-in-future']);
  assert.deepEqual(codesFor(new Date(NOW).toISOString()), [], 'now itself is not the future');
  assert.deepEqual(codesFor(ago(1)), []);
  assert.equal(findings([entry('a', {confirmed: '2999-01-01'})], NOW)[0].severity, 'medium');
  assert.deepEqual(findings([], NOW, null), []);
  assert.deepEqual(codes(findings([entry('a', {confirmed: ago(120)})], NOW, null)), ['confirmation-stale']);
});
