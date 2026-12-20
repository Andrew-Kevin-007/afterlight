import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {StrKey} from '@stellar/stellar-sdk';
import {assess, compare} from '../web/scenarios.mjs';
import {customPolicy} from '../web/policy.mjs';
import {check} from '../web/firewall.mjs';
import {review, holdings} from '../web/network.mjs';
import {snapshot, parse, diff, exitCode} from '../web/drift.mjs';
import {rank, severities} from '../web/shapes.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/drift/' + name, import.meta.url), 'utf8'));
const info = (account, network = 'test') => ({
  ...review(account), holdings: holdings(account), network, ledger: account.last_modified_ledger, observed: '2026-12-20T00:00:00.000Z',
});
const T0 = '2026-12-20T00:00:00.000Z';
const off = {auth_required: false, auth_revocable: false, auth_immutable: false, auth_clawback_enabled: false};
const pool = customPolicy(Array(8).fill(1), 1, 1, 1).keys.map(k => k.key);
const hash = StrKey.encodeSha256Hash(Buffer.alloc(32, 7));
const pre = StrKey.encodePreAuthTx(Buffer.alloc(32, 8));
const payload = 'P' + 'A'.repeat(100);
const pools = 'ab'.repeat(32);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// A valid v2 baseline: weights go to the fictional pool keys, the first is the account.
function make(weights, limits, over = {}) {
  const s = customPolicy(weights, ...limits);
  return parse({
    format: 'afterlight-baseline', version: 2, address: s.address, network: 'test', ledger: 100, observed: T0,
    keys: s.keys.filter(k => k.weight > 0), other: 0, limits: s.limits, special: [], flags: {...off}, homeDomain: null,
    sponsoring: 0, sponsored: 0, assets: [], ...over,
  });
}
const withKeys = (b, fn) => ({...b, keys: fn(b.keys.map(k => ({...k})))});
const codes = r => r.alerts.map(a => a.code);
const only = (r, code) => {
  const found = r.alerts.filter(a => a.code === code);
  assert.equal(found.length, 1, `expected one ${code}, got ${codes(r)}`);
  return found[0];
};
const credit = (code, issuer, over = {}) => ({kind: 'credit', code, issuer, pool: null, authorized: true, maintain: true, clawback: false, ...over});
const base = () => make([1, 1, 1], [1, 2, 2]);

test('snapshot keeps settings and trustline identities and drops every amount', () => {
  const account = fixture('account.json');
  const b = snapshot(info(account));
  assert.deepEqual(Object.keys(b).sort(), ['address', 'assets', 'flags', 'format', 'homeDomain', 'keys', 'ledger', 'limits',
    'network', 'observed', 'other', 'special', 'sponsored', 'sponsoring', 'version']);
  assert.equal(b.version, 2);
  assert.equal(b.homeDomain, 'example.org');
  assert.equal(b.assets.length, 1);
  assert.deepEqual(Object.keys(b.assets[0]).sort(), ['authorized', 'clawback', 'code', 'issuer', 'kind', 'maintain', 'pool']);
  const text = JSON.stringify(b);
  assert.ok(!/"balance"|"limit"|1234567|250000|"data"|sequence/.test(text));
  assert.deepEqual(parse(JSON.parse(text)), b);
  assert.deepEqual(b.keys.map(k => k.key), b.keys.map(k => k.key).sort());
  assert.throws(() => snapshot({...info(account), holdings: undefined}), /Incomplete/);
  assert.throws(() => snapshot(null), /Incomplete/);
});

test('snapshot records special signers and liquidity pool trustlines', () => {
  const account = fixture('account.json');
  account.signers.push({key: hash, weight: 1, type: 'sha256_hash'});
  account.balances.push({asset_type: 'liquidity_pool_shares', liquidity_pool_id: pools, balance: '0.0000001', limit: '1.0000000',
    is_authorized: true, is_authorized_to_maintain_liabilities: true, is_clawback_enabled: false});
  const b = snapshot(info(account));
  assert.deepEqual(b.special, [{type: 'sha256_hash', key: hash, weight: 1}]);
  assert.equal(b.other, 1);
  assert.deepEqual(b.assets.map(a => a.kind).sort(), ['credit', 'pool']);
});

test('parse accepts v2 and the v1 policy baseline and refuses anything else', () => {
  const b = base();
  assert.deepEqual(parse(structuredClone(b)), b);
  const v1 = {address: b.address, network: 'test', ledger: 100, observed: T0, other: 0, limits: b.limits, keys: b.keys};
  assert.deepEqual(parse(v1), v1);
  const bad = [
    null, [], 'x', {...b, extra: 1}, {...b, version: 3}, {...b, version: 1}, {...b, format: 'other'},
    {...b, network: 'sample'}, {...b, network: 'main'}, {...b, ledger: 0}, {...b, ledger: 1.5}, {...b, observed: '2026-12-20'},
    {...b, observed: 'nope'}, {...b, address: 'G' + 'A'.repeat(55)}, {...b, other: 1},
    {...b, limits: {...b.limits, extra: 1}}, {...b, limits: {low_threshold: 1}}, {...b, limits: {...b.limits, low_threshold: 256}},
    withKeys(b, k => [...k, {...k[0]}]), withKeys(b, k => [...k, {key: pool[5], weight: 1}]),
    withKeys(b, k => [{...k[0], type: 'sha256_hash'}]), withKeys(b, k => [{...k[0], weight: -1}]),
    {...b, special: [{type: 'sha256_hash', key: hash, weight: 1}]},
    {...b, other: 1, special: [{type: 'sha256_hash', key: hash, weight: 0}]},
    {...b, other: 1, special: [{type: 'unknown', key: hash, weight: 1}]},
    {...b, other: 1, special: [{type: 'sha256_hash', key: 'X1', weight: 1}]},
    {...b, other: 2, special: [{type: 'sha256_hash', key: hash, weight: 1}, {type: 'sha256_hash', key: hash, weight: 1}]},
    {...b, flags: {...off, auth_required: 1}}, {...b, flags: {auth_required: false}}, {...b, sponsoring: -1}, {...b, sponsored: 2 ** 32},
    {...b, homeDomain: ''}, {...b, homeDomain: 'a'.repeat(33)}, {...b, homeDomain: 'a\nb'}, {...b, homeDomain: 5},
    {...b, assets: [credit('USDC', pool[1]), credit('USDC', pool[1])]}, {...b, assets: [credit('', pool[1])]},
    {...b, assets: [credit('USDC', 'G' + 'B'.repeat(55))]}, {...b, assets: [{...credit('USDC', pool[1]), extra: 1}]},
    {...b, assets: [{...credit('USDC', pool[1]), authorized: 'yes'}]},
    {...b, assets: [{kind: 'pool', code: null, issuer: null, pool: 'XY', authorized: true, maintain: true, clawback: false}]},
    {...b, assets: [credit('USDC', pool[1], {pool: pools})]},
  ];
  for (const value of bad) assert.throws(() => parse(value), undefined, JSON.stringify(value)?.slice(0, 120));
  assert.throws(() => parse({...v1, extra: 1}));
  assert.throws(() => parse({...v1, network: 'sample'}));
});

test('an unchanged account has no alerts and exit code 0', () => {
  const b = base();
  const r = diff(b, structuredClone(b));
  assert.deepEqual(r, {format: 'afterlight-drift', version: 1, address: b.address, network: 'test',
    baseline: {ledger: 100, observed: T0, version: 2}, current: {ledger: 100, observed: T0}, severity: null, alerts: []});
  assert.equal(exitCode(r.severity), 0);
});

test('signer changes each give one alert decided by compare()', () => {
  const b = base();
  const cases = [
    ['signer-added', withKeys(b, k => [...k, {key: pool[4], type: 'ed25519_public_key', weight: 1}]), pool[4]],
    ['signer-removed', withKeys(b, k => k.filter(s => s.key !== pool[2])), pool[2]],
    ['signer-weight', withKeys(b, k => k.map(s => s.key === pool[2] ? {...s, weight: 2} : s)), pool[2]],
  ];
  for (const [code, current, key] of cases) {
    const r = diff(b, current);
    const a = only(r, code);
    assert.equal(a.severity, 'high');
    assert.equal(a.subject, key);
    assert.equal(compare(b, current).signers.length, 1);
    assert.equal(r.alerts.filter(x => /^signer-/.test(x.code)).length, 1);
  }
});

test('the account key changing weight is high, and critical when it alone can change keys', () => {
  const b = base();
  const heavy = withKeys(b, k => k.map(s => s.key === b.address ? {...s, weight: 2} : s));
  const a = only(diff(b, heavy), 'master-weight');
  assert.equal(a.severity, 'critical');
  assert.deepEqual([a.before, a.after], [1, 2]);
  const gone = withKeys(b, k => k.filter(s => s.key !== b.address));
  assert.equal(only(diff(b, gone), 'master-weight').severity, 'high');
  const light = make([2, 1, 1], [1, 3, 3]);
  assert.equal(only(diff(light, withKeys(light, k => k.map(s => s.key === light.address ? {...s, weight: 1} : s))), 'master-weight').severity, 'high');
  assert.ok(!codes(diff(b, heavy)).some(c => c === 'signer-weight'));
});

test('threshold changes are lowered, raised or without effect', () => {
  const b = make([1, 1, 1], [2, 2, 3]);
  const lim = over => ({...b, limits: {...b.limits, ...over}});
  const low = only(diff(b, lim({low_threshold: 1})), 'threshold-lowered');
  assert.deepEqual([low.subject, low.severity, low.before, low.after], ['low', 'high', 2, 1]);
  const pay = only(diff(b, lim({med_threshold: 1})), 'threshold-lowered');
  assert.deepEqual([pay.subject, pay.severity], ['payments', 'critical']);
  const change = only(diff(b, lim({high_threshold: 2})), 'threshold-lowered');
  assert.deepEqual([change.subject, change.severity], ['changes', 'critical']);
  // The same minimum signer count before and after: lowered, but not critical.
  const heavy = make([3, 1, 1], [1, 3, 3]);
  assert.equal(only(diff(heavy, {...heavy, limits: {...heavy.limits, high_threshold: 2}}), 'threshold-lowered').severity, 'high');
  const kept = make([5, 1, 1], [1, 4, 5]);
  assert.equal(only(diff(kept, {...kept, limits: {...kept.limits, med_threshold: 3}}), 'threshold-lowered').severity, 'high');
  const up = only(diff(b, lim({med_threshold: 3})), 'threshold-raised');
  assert.deepEqual([up.severity, up.subject], ['info', 'payments']);
  const zero = make([1, 1, 1], [1, 2, 2]);
  const none = only(diff(zero, {...zero, limits: {...zero.limits, low_threshold: 0}}), 'threshold-lowered');
  assert.equal(none.severity, 'info');
  assert.match(none.text, /no effect/);
});

test('special signers: hash and pre-authorized additions are critical, other changes high', () => {
  const b = base();
  const spec = (...list) => ({...b, other: list.length, special: list});
  const h = {type: 'sha256_hash', key: hash, weight: 1}, p = {type: 'preauth_tx', key: pre, weight: 2};
  const sp = {type: 'ed25519_signed_payload', key: payload, weight: 1};
  assert.equal(only(diff(b, spec(h)), 'special-added').severity, 'critical');
  assert.equal(only(diff(b, spec(p)), 'special-added').severity, 'critical');
  assert.equal(only(diff(b, spec(sp)), 'special-added').severity, 'high');
  assert.equal(only(diff(spec(h, sp), spec(sp)), 'special-removed').severity, 'high');
  const w = only(diff(spec(p), spec({...p, weight: 3})), 'special-weight');
  assert.deepEqual([w.severity, w.before, w.after], ['high', 2, 3]);
  assert.ok(codes(diff(b, spec(h))).includes('structure:unmodelled'));
  assert.deepEqual(codes(diff(spec(h), spec(h))), []);
});

test('flags, trustlines, home domain and sponsorship are compared field by field', () => {
  const b = {...base(), assets: [credit('USDC', pool[5]), credit('EURT', pool[6])]};
  const flag = only(diff(b, {...b, flags: {...off, auth_clawback_enabled: true}}), 'issuer-flag');
  assert.deepEqual([flag.severity, flag.subject, flag.before, flag.after], ['high', 'auth_clawback_enabled', false, true]);
  const added = only(diff(b, {...b, assets: [...b.assets, credit('JPYC', pool[7])]}), 'trustline-added');
  assert.deepEqual([added.severity, added.subject], ['medium', 'JPYC:' + pool[7]]);
  assert.equal(only(diff(b, {...b, assets: b.assets.slice(1)}), 'trustline-removed').severity, 'medium');
  const auth = only(diff(b, {...b, assets: [credit('USDC', pool[5], {authorized: false}), b.assets[1]]}), 'trustline-auth');
  assert.deepEqual([auth.severity, auth.before.authorized, auth.after.authorized], ['medium', true, false]);
  const lp = {kind: 'pool', code: null, issuer: null, pool: pools, authorized: true, maintain: true, clawback: false};
  assert.equal(only(diff(b, {...b, assets: [...b.assets, lp]}), 'trustline-added').subject, pools);
  const dom = only(diff(b, {...b, homeDomain: 'evil.example'}), 'home-domain');
  assert.deepEqual([dom.severity, dom.before, dom.after], ['medium', null, 'evil.example']);
  assert.equal(only(diff(b, {...b, sponsoring: 2}), 'sponsorship').subject, 'sponsoring');
  assert.equal(only(diff(b, {...b, sponsored: 1}), 'sponsorship').subject, 'sponsored');
  assert.deepEqual(codes(diff(b, {...b, assets: [...b.assets].reverse()})), []);
});

test('baseline signers losing control is a critical control-lost alert', () => {
  const b = make([1, 1, 1], [1, 2, 2]);
  // Replace every baseline signer: the old keys can do nothing, someone else holds the account.
  const taken = {...b, keys: [pool[5], pool[6], pool[7]].map(key => ({key, type: 'ed25519_public_key', weight: 1}))};
  const r = diff(b, taken);
  assert.equal(r.severity, 'critical');
  assert.ok(codes(r).includes('structure:control-lost'));
  assert.equal(r.alerts.filter(a => a.code === 'signer-added').length, 3);
  assert.equal(exitCode(r.severity), 4);
  const lost = diff(b, {...b, limits: {...b.limits, high_threshold: 4}});
  assert.ok(lost.alerts.some(a => a.code === 'structure:unreachable' && a.severity === 'critical'));
});

test('structure alerts follow the Tier A firewall for device layouts', () => {
  const b = make([1, 1, 1], [1, 2, 2]);
  const one = withKeys(b, k => k.map(s => s.key === pool[0] ? {...s, weight: 2} : s));
  const solo = diff(b, one, [0, 1, 2]);
  assert.ok(solo.alerts.some(a => a.code === 'structure:single-point' && a.severity === 'critical'));
  assert.ok(solo.alerts.some(a => a.code === 'structure:attackers' && a.severity === 'high'));
  const shared = diff(make([1, 1, 1, 1], [1, 2, 2]), make([1, 1, 1, 1], [1, 2, 2]), [0, 0, 1, 1]);
  assert.equal(shared.alerts.length, 0);
  assert.throws(() => diff(b, b, [0, 1]));
  const wide = make(Array(8).fill(1), [1, 2, 2]);
  const many = withKeys(wide, k => k.slice());
  assert.equal(diff(wide, many, wide.keys.map((_, i) => i % 2)).alerts.length, 0);
});

test('a v1 baseline compares signers and thresholds and adds one info note', () => {
  const b = base();
  const v1 = {address: b.address, network: 'test', ledger: 100, observed: T0, other: 0, limits: b.limits, keys: b.keys};
  const same = diff(v1, b);
  assert.deepEqual(codes(same), ['baseline-v1']);
  assert.equal(same.severity, 'info');
  assert.equal(same.baseline.version, 1);
  assert.equal(exitCode(same.severity), 0);
  const moved = diff(v1, {...withKeys(b, k => k.filter(s => s.key !== pool[2])), limits: {...b.limits, med_threshold: 3}});
  assert.ok(['signer-removed', 'threshold-raised', 'baseline-v1'].every(c => codes(moved).includes(c)));
  const added = diff(v1, {...b, other: 1, special: [{type: 'preauth_tx', key: pre, weight: 1}]});
  assert.equal(only(added, 'special-added').severity, 'critical');
  assert.equal(only(diff({...v1, other: 1}, {...b, other: 0}), 'special-removed').severity, 'high');
  assert.equal(only(diff(v1, {...b, other: 1, special: [{type: 'ed25519_signed_payload', key: payload, weight: 1}]}), 'special-added').severity, 'high');
  assert.throws(() => diff(b, v1), /full snapshot/);
});

test('diff refuses a different account or network and an older ledger', () => {
  const b = base();
  assert.throws(() => diff(b, {...b, network: 'public'}), /same account and network/);
  assert.throws(() => diff(b, make([1, 1, 1], [1, 2, 2], {address: pool[1]})), /same account and network/);
  assert.throws(() => diff(b, {...b, ledger: 99}), /older/);
  assert.doesNotThrow(() => diff(b, {...b, ledger: 100}));
  assert.doesNotThrow(() => diff(b, {...b, ledger: 101}));
  assert.throws(() => diff(b, {...b, extra: 1}));
  assert.throws(() => diff({...b, version: 9}, b));
});

test('exit codes rise with severity and reject unknown values', () => {
  assert.deepEqual([null, ...severities].map(exitCode), [0, 0, 2, 3, 4]);
  for (const a of severities) for (const b of severities) if (rank(a) < rank(b)) assert.ok(exitCode(a) <= exitCode(b));
  assert.throws(() => exitCode('bad'));
  assert.throws(() => exitCode(undefined));
});

function random(rand, from) {
  const pick = n => Math.floor(rand() * n);
  const weight = () => [1, 1, 2, 3, 5][pick(5)];
  const keys = (from?.keys.map(k => ({...k})) ?? pool.slice(0, 1 + pick(6)).map(key => ({key, type: 'ed25519_public_key', weight: weight()})))
    .map(k => from && rand() < .3 ? {...k, weight: pick(2) ? weight() : 0} : k).filter(k => k.weight > 0);
  if (from) for (const key of pool) if (rand() < .2 && !keys.some(k => k.key === key)) keys.push({key, type: 'ed25519_public_key', weight: weight()});
  if (!keys.length) keys.push({key: pool[0], type: 'ed25519_public_key', weight: 1});
  const top = keys.reduce((n, k) => n + k.weight, 0) + 1;
  const limits = from && rand() < .6 ? {...from.limits} : {low_threshold: pick(top), med_threshold: pick(top), high_threshold: pick(top)};
  if (from && rand() < .4) limits[['low_threshold', 'med_threshold', 'high_threshold'][pick(3)]] = pick(top);
  return {format: 'afterlight-baseline', version: 2, address: pool[0], network: 'test', ledger: 100, observed: T0, keys, other: 0, limits,
    special: [], flags: {...off}, homeDomain: null, sponsoring: 0, sponsored: 0, assets: []};
}
const expected = {unreachable: ['critical', 'unreachable'], authority: ['critical', 'control-lost'],
  attackers: ['high', 'attackers'], order: ['high', 'order'], unmodelled: ['high', 'unmodelled'], 'too-large': ['info', 'too-large']};

test('random layouts: severity is the maximum, alerts are sorted and structure matches the firewall', () => {
  const rand = rng(20261220);
  let structural = 0, signers = 0;
  for (let i = 0; i < 300; i++) {
    const a = parse(random(rand)), b = parse(random(rand, a));
    const n = assess(a).signers.length;
    const devices = Array.from({length: n}, () => Math.floor(rand() * Math.max(1, n - 1)));
    const r = diff(a, b, devices);
    assert.equal(r.severity, r.alerts.length ? r.alerts.reduce((m, x) => rank(x.severity) > rank(m) ? x.severity : m, 'info') : null);
    assert.deepEqual(r.alerts.map(x => rank(x.severity)), r.alerts.map(x => rank(x.severity)).sort((x, y) => y - x));
    const moved = compare(a, b);
    assert.equal(r.alerts.filter(x => /^(signer-|master-weight)/.test(x.code)).length, moved.signers.length);
    assert.equal(r.alerts.filter(x => /^threshold-/.test(x.code)).length, moved.thresholds.length);
    const reasons = check(a, b, devices, assess(a).signers.map(s => s.key)).reasons;
    const got = r.alerts.filter(x => x.code.startsWith('structure:'));
    assert.equal(got.length, reasons.length);
    const now = assess(b).signers.map(k => k.key);
    reasons.forEach(reason => {
      const [severity, name] = reason.code === 'single-point'
        ? [reason.kind === 'attack' ? 'critical' : 'high', 'single-point'] : expected[reason.code];
      const match = got.filter(x => x.code === 'structure:' + name && x.severity === severity &&
        (reason.code === 'single-point' ? x.after.device === reason.device && x.after.kind === reason.kind && x.after.action === reason.action
          : x.subject === reason.action && x.before === reason.from));
      assert.equal(match.length, 1, reason.code);
      if (reason.code === 'single-point') {
        const keys = match[0].subject.split(', ');
        assert.ok(keys.length > 0 && keys.every(k => now.includes(k) && match[0].text.includes(k.slice(0, 4) + '…' + k.slice(-4))));
        assert.ok(!match[0].text.includes('Device'));
      }
    });
    structural += got.length;
    signers += moved.signers.length;
    // Swapping the two reads swaps additions and removals.
    const back = diff(b, a, undefined);
    const names = (report, code) => report.alerts.filter(x => x.code === code && x.subject !== a.address).map(x => x.subject).sort();
    assert.deepEqual(names(back, 'signer-added'), names(r, 'signer-removed'));
    assert.deepEqual(names(back, 'signer-removed'), names(r, 'signer-added'));
    assert.equal(back.alerts.filter(x => x.code === 'threshold-lowered').length, r.alerts.filter(x => x.code === 'threshold-raised').length);
    assert.equal(diff(a, a).alerts.filter(x => !x.code.startsWith('baseline')).length, 0);
  }
  assert.ok(structural > 100 && signers > 100, `weak coverage ${structural} ${signers}`);
});

test('structure alerts name the keys, carry their evidence and read as drift', () => {
  const b = base(), tail = k => k.slice(0, 4) + '…' + k.slice(-4);
  // Without devices every key is its own device, as watch.mjs calls it.
  const one = diff(b, withKeys(b, k => k.map(s => s.key === pool[1] ? {...s, weight: 2} : s)));
  const solo = one.alerts.find(a => a.code === 'structure:single-point' && a.after.action === 'changes');
  assert.equal(solo.subject, pool[1]);
  assert.equal(solo.text, `Stealing signer ${tail(pool[1])} alone would now let an attacker change keys.`);
  assert.deepEqual([solo.before, solo.after.action, solo.after.kind, typeof solo.after.device], [undefined, 'changes', 'attack', 'number']);
  const fewer = one.alerts.find(a => a.code === 'structure:attackers' && a.subject === 'changes');
  assert.deepEqual([fewer.subject, fewer.before, fewer.after], ['changes', 2, 1]);
  assert.equal(fewer.text, 'An attacker now needs only 1 device to change keys, down from 2.');
  // Two keys on one device are named together; a newly added key lands on a fresh device.
  const shared = diff(make([1, 1, 1, 1], [1, 2, 2]), make([1, 1, 2, 1], [1, 2, 2]), [0, 0, 1, 2]);
  const together = shared.alerts.filter(a => a.code === 'structure:single-point');
  assert.ok(together.length > 0 && together.every(a => a.text.includes(tail(a.subject.split(', ')[0]))));
  const added = diff(b, make([1, 1, 1, 2], [1, 2, 2]), [0, 1, 2]);
  assert.ok(added.alerts.some(a => a.code === 'structure:single-point' && a.subject === pool[3]));
  const lost = diff(b, withKeys(b, () => [pool[5], pool[6], pool[7]].map(key => ({key, type: 'ed25519_public_key', weight: 1}))));
  const control = lost.alerts.find(a => a.code === 'structure:control-lost');
  assert.match(control.text, /^The baseline signers together can no longer /);
  for (const a of lost.alerts.filter(x => x.code.startsWith('structure:'))) assert.ok(!/after this change|The keys you hold/.test(a.text), a.text);
});

test('alert text never carries a balance or amount field', () => {
  const r = diff(snapshot(info(fixture('account.json'))), snapshot(info(fixture('account-drifted.json'))));
  assert.ok(r.alerts.length > 4);
  assert.ok(!/1234567|250000|balance/.test(JSON.stringify(r)));
});

test('the master key gaining weight is not critical when it could already change keys alone (B-1)', () => {
  // Default account: master weight 1, every threshold 0 (counts as 1), so the master was always sole.
  const b = make([1], [0, 0, 0]);
  const r = diff(b, withKeys(b, k => k.map(s => s.key === b.address ? {...s, weight: 2} : s)));
  const a = only(r, 'master-weight');
  assert.equal(a.severity, 'high');
  assert.match(a.text, /can still change keys alone/);
  assert.equal(r.severity, 'high');
  assert.equal(exitCode(r.severity), 3);
});

test('a v1 baseline rates a special signer addition critical only when a keyless one must be new (B-7)', () => {
  const b = base();
  const v1 = {address: b.address, network: 'test', ledger: 100, observed: T0, other: 1, limits: b.limits, keys: b.keys};
  // The preauth signer may have been there already; the new one is key-bound.
  const keyed = diff(v1, {...b, other: 2, special: [{type: 'preauth_tx', key: pre, weight: 1}, {type: 'ed25519_signed_payload', key: payload, weight: 1}]});
  assert.equal(only(keyed, 'special-added').severity, 'high');
  // Two keyless signers where at most one existed: at least one keyless signer was added.
  const keyless = diff(v1, {...b, other: 2, special: [{type: 'preauth_tx', key: pre, weight: 1}, {type: 'sha256_hash', key: hash, weight: 1}]});
  assert.equal(only(keyless, 'special-added').severity, 'critical');
});
