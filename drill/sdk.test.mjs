import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as stellar from '@stellar/stellar-sdk';
import * as sdk from './afterlight-sdk.mjs';
import {assess} from '../web/scenarios.mjs';
import {customPolicy} from '../web/policy.mjs';
import {compile} from '../web/compiler.mjs';
import {check as firewallCheck} from '../web/firewall.mjs';
import {exitCode} from '../web/drift.mjs';

const read = name => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8'));
const record = read('drift/account.json');
const drifted = read('drift/account-drifted.json');
const observed = '2026-12-20T00:00:00.000Z';
const baseline = sdk.fromHorizon(record, {network: 'test', observed});
const orgShared = read('sdk/org-shared.json');
const keysOf = s => assess(s).signers.map(k => k.key);
const on = (s, network = 'test') => ({...s, network});
const codeOf = fn => { try { fn(); } catch (e) { return e.code; } return null; };
const rejects = async promise => { try { await promise; } catch (e) { return e.code; } return null; };

// Nothing here may reach a network or sign: the spies count every attempt.
const attempts = [];
const saved = [];
before(() => {
  const spy = (object, name) => {
    if (typeof object?.[name] !== 'function') return;
    saved.push([object, name, object[name]]);
    object[name] = () => { attempts.push(name); throw Error('forbidden call in a test: ' + name); };
  };
  spy(globalThis, 'fetch');
  spy(stellar.Transaction.prototype, 'sign');
  spy(stellar.FeeBumpTransaction.prototype, 'sign');
  spy(stellar.Horizon?.Server?.prototype, 'submitTransaction');
  spy(stellar.rpc?.Server?.prototype, 'sendTransaction');
});
after(() => { for (const [object, name, original] of saved) object[name] = original; });

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function layout(rand) {
  const pick = n => Math.floor(rand() * n);
  const weights = Array.from({length: 1 + pick(8)}, () => [1, 1, 1, 2, 2, 3, 5][pick(7)]);
  const top = weights.reduce((n, w) => n + w, 0) + 2;
  const snapshot = on(customPolicy(weights, pick(top + 1), pick(top + 1), pick(top + 1)));
  if (rand() < .2) snapshot.other = 1;
  const keys = assess(snapshot).signers.length, groups = 1 + pick(Math.max(keys, 1));
  return {snapshot, devices: Array.from({length: keys}, () => pick(groups))};
}
// The fixed mapping from the spec, written out independently of the SDK.
function reference(r, other, snapshot) {
  let worst = 0;
  const bump = level => { worst = Math.max(worst, level); };
  const base = assess(snapshot);
  if (['low', 'payments', 'changes'].some(a => !base[a].canAuthorize)) bump(3);
  if (r.tooLarge) bump(1);
  else {
    for (const a of ['payments', 'changes']) {
      if (r[a].singlePoints.attack.length) bump(a === 'changes' ? 3 : 2);
      if (r[a].singlePoints.lockout.length) bump(a === 'changes' ? 2 : 1);
    }
  }
  if (other) bump(1);
  return ['info', 'medium', 'high', 'critical'][worst];
}

test('the export list is pinned and the version is 1', () => {
  assert.deepEqual(Object.keys(sdk).sort(), ['apiVersion', 'check', 'drift', 'evidence', 'exitCode', 'firewall', 'fix',
    'fromHorizon', 'guardSignerChange', 'prepare', 'simulate', 'verifyEvidence']);
  assert.equal(sdk.apiVersion, 1);
  assert.throws(() => { sdk.apiVersion = 2; }, TypeError);
});

test('the SDK imports only the allowed names from the allowed modules', () => {
  const source = readFileSync(new URL('./afterlight-sdk.mjs', import.meta.url), 'utf8');
  const found = [...source.matchAll(/^import \{([^}]*)\} from '([^']+)';$/gm)]
    .map(([, names, from]) => [from, names.split(',').map(n => n.trim().split(' ')[0]).sort()]);
  assert.equal(found.length, (source.match(/^import /gm) ?? []).length, 'every import is a named import');
  assert.deepEqual(found.sort(([a], [b]) => a < b ? -1 : 1), [
    ['../web/compiler.mjs', ['compile', 'fixes']],
    ['../web/drift.mjs', ['diff', 'exitCode', 'snapshot']],
    ['../web/evidence.mjs', ['build', 'verifyReport']],
    ['../web/firewall.mjs', ['check', 'decodeChange']],
    ['../web/horizon-read.mjs', ['holdings', 'review']],
    ['../web/org.mjs', ['domains']],
    ['../web/remedy.mjs', ['build', 'plan', 'replace']],
    ['../web/scenarios.mjs', ['assess', 'publicAddress']],
  ]);
});

test('the source never fetches, signs, sends or stores', () => {
  const source = readFileSync(new URL('./afterlight-sdk.mjs', import.meta.url), 'utf8');
  for (const word of ['fetch(', '.sign(', 'submit', 'localStorage', 'sessionStorage', 'XMLHttpRequest', 'WebSocket']) {
    assert.ok(!source.includes(word), word);
  }
});

test('no module the SDK loads, directly or not, can fetch, sign or send', () => {
  const seen = new Set(), queue = [new URL('./afterlight-sdk.mjs', import.meta.url)];
  while (queue.length) {
    const url = queue.pop();
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const [, from] of source.matchAll(/(?:^|[;\s])(?:import|export)\b[^'"`;]*?from\s*['"]([^'"]+)['"]/g)) {
      assert.ok(from.startsWith('.'), `${url.pathname} imports a package: ${from}`);
      queue.push(new URL(from, url));
    }
    for (const word of ['fetch(', '.sign(', 'submitTransaction', 'XMLHttpRequest', 'WebSocket']) {
      assert.ok(!source.includes(word), `${url.pathname} contains ${word}`);
    }
  }
  assert.ok(seen.size > 8, 'the walk found the import graph');
  assert.ok([...seen].some(h => h.endsWith('/web/horizon-read.mjs')) && ![...seen].some(h => h.endsWith('/web/network.mjs')));
});

test('fromHorizon builds the same baseline as the watcher and refuses bad input', () => {
  assert.equal(baseline.format, 'afterlight-baseline');
  assert.equal(baseline.network, 'test');
  assert.equal(baseline.ledger, record.last_modified_ledger);
  assert.equal(baseline.observed, observed);
  assert.equal(JSON.stringify(baseline).includes('1234567'), false, 'no balances');
  assert.equal(codeOf(() => sdk.fromHorizon(record, {network: 'main', observed})), 'invalid-input');
  assert.equal(codeOf(() => sdk.fromHorizon(record, {network: 'test', observed: 'yesterday'})), 'invalid-input');
  assert.equal(codeOf(() => sdk.fromHorizon(record, {network: 'test'})), 'invalid-input');
  assert.equal(codeOf(() => sdk.fromHorizon({...record, balances: []}, {network: 'test', observed})), 'invalid-input');
  assert.equal(codeOf(() => sdk.fromHorizon(null, {network: 'test', observed})), 'invalid-input');
  assert.equal(codeOf(() => sdk.fromHorizon(record)), 'invalid-input');
});

test('check reports assumed devices with an info finding and exit code 0', () => {
  const s = sdk.check(baseline);
  assert.equal(s.format, 'afterlight-assurance');
  assert.equal(s.devices, 'assumed-separate');
  assert.equal(s.account, baseline.address);
  assert.equal(s.network, 'test');
  assert.equal(s.ledger, baseline.ledger);
  assert.equal(s.severity, 'info');
  assert.deepEqual(s.findings.map(f => f.code), ['devices-assumed']);
  assert.deepEqual(s.labels, []);
  assert.deepEqual([s.survives, s.attackers.payments, s.attackers.changes], [1, 2, 3]);
  assert.equal(exitCode(s.severity), 0);
  assert.equal(sdk.check(on(customPolicy([1, 1, 1], 1, 2, 2), 'sample')).network, 'sample');
  assert.equal(sdk.check(customPolicy([1, 1, 1], 1, 2, 2)).ledger, null);
});

test('every severity maps to its exit code', () => {
  const cases = [
    ['info', customPolicy([1, 1, 1], 1, 2, 2), 0],
    ['medium', customPolicy([1, 1, 1, 1], 1, 4, 2), 2],
    ['medium', {...customPolicy([1, 1, 1], 1, 2, 2), other: 1}, 2],
    ['high', customPolicy([1, 1, 1, 1], 1, 1, 2), 3],
    ['high', customPolicy([1, 1, 1], 1, 3, 3), 3],
    ['critical', customPolicy([1, 1, 1], 1, 1, 1), 4],
    ['critical', customPolicy([1, 1], 1, 1, 5), 4],
  ];
  for (const [severity, account, code] of cases) {
    const s = sdk.check(account);
    assert.equal(s.severity, severity, JSON.stringify(account.limits));
    assert.equal(sdk.exitCode(s.severity), code);
  }
  assert.equal(sdk.check(customPolicy([1, 1], 1, 1, 5)).findings.find(f => f.code === 'unreachable').subject, 'changes');
});

test('check agrees with compile() and the severity mapping on 300 random layouts', () => {
  const rand = rng(30);
  for (let i = 0; i < 300; i++) {
    const {snapshot, devices} = layout(rand);
    const s = sdk.check(snapshot, {devices});
    const r = compile(snapshot, devices);
    assert.equal(s.severity, reference(r, snapshot.other, snapshot), JSON.stringify({snapshot, devices}));
    assert.equal(s.survives, r.survives);
    for (const a of ['payments', 'changes']) {
      assert.equal(s.attackers[a], r[a].attackers);
      assert.deepEqual(s.singlePoints[a], r[a].singlePoints);
    }
    assert.equal(s.unmodelled, snapshot.other);
    assert.equal(s.devices, 'given');
    assert.equal(s.labels.length, 1);
    assert.match(s.labels[0], /^\[SIMULATED CAPABILITY\]/);
  }
});

test('an organisation map splits loss and theft and reports unmapped keys', () => {
  const s = sdk.check(baseline, {org: orgShared});
  assert.equal(s.devices, 'organisation');
  assert.equal(s.severity, 'high');
  assert.deepEqual(s.singlePoints, {payments: {lockout: [], attack: [0]}, changes: {lockout: [0], attack: []}});
  assert.deepEqual(s.findings.map(f => f.code).sort(), ['single-attack', 'single-lockout']);
  assert.match(s.labels[0], /^\[SIMULATED CAPABILITY\] Organisation map/);
  const partial = {...orgShared, holdings: orgShared.holdings.slice(1)};
  assert.ok(sdk.check(baseline, {org: partial}).findings.some(f => f.code === 'org-unmapped' && /1 signer key has no recorded holder/.test(f.text)));
  assert.equal(codeOf(() => sdk.check(baseline, {org: {...orgShared, account: stellar.Keypair.random().publicKey()}})), 'invalid-input');
});

test('stolen backups merge domains for theft but not for loss', () => {
  const org = structuredClone(orgShared);
  org.holdings.forEach((h, i) => { h.device = 'Device ' + i; });
  org.holdings[0].backup = org.holdings[1].backup = 'Shared vault';
  const s = sdk.check(baseline, {org});
  assert.deepEqual(s.singlePoints.payments, {lockout: [], attack: [0]}, 'two keys in one vault can pay');
  assert.deepEqual(s.singlePoints.changes, {lockout: [], attack: []});
  assert.equal(s.severity, 'high');
  assert.equal(s.survives, 1, 'loss ignores the backup');
});

test('check refuses bad input', () => {
  const n = assess(baseline).signers.length;
  for (const bad of [[0, 1], [0, 1, 2, 3, 3], [0, 1, 2, n], [0, 1, 2, -1], [0, 1, 2, 1.5], 'abc', {0: 1}]) {
    assert.equal(codeOf(() => sdk.check(baseline, {devices: bad})), 'invalid-input', JSON.stringify(bad));
  }
  assert.equal(codeOf(() => sdk.check(baseline, {devices: [0, 1, 2, 3], org: orgShared})), 'invalid-input');
  assert.equal(codeOf(() => sdk.check({...baseline, limits: {...baseline.limits, high_threshold: 300}})), 'invalid-input');
  assert.equal(codeOf(() => sdk.check(null)), 'invalid-input');
  assert.equal(codeOf(() => sdk.check({...baseline, network: 'main'})), 'invalid-input');
});

test('more than 12 devices is reported, not guessed', () => {
  const big = {...on(customPolicy([1], 1, 1, 1)), address: real(100),
    keys: Array.from({length: 14}, (_, i) => ({key: real(100 + i), type: 'ed25519_public_key', weight: 1})),
    limits: {low_threshold: 1, med_threshold: 8, high_threshold: 10}};
  const s = sdk.check(big);
  assert.equal(s.severity, 'medium');
  assert.deepEqual(s.findings.map(f => f.code), ['devices-assumed', 'too-large']);
  assert.equal(s.survives, null);
  assert.deepEqual(s.attackers, {payments: null, changes: null});
});

test('too many devices still rates an unreachable action critical, and singlePoints is null', () => {
  const big = {...on(customPolicy([1], 1, 1, 1)), address: real(100),
    keys: Array.from({length: 14}, (_, i) => ({key: real(100 + i), type: 'ed25519_public_key', weight: 1})),
    limits: {low_threshold: 1, med_threshold: 8, high_threshold: 200}};
  const s = sdk.check(big);
  assert.equal(s.severity, 'critical');
  assert.deepEqual(s.findings.map(f => f.code), ['devices-assumed', 'unreachable', 'too-large']);
  assert.equal(s.singlePoints, null);
  assert.equal(exitCode(s.severity), 4);
});

test('an unreachable low threshold is critical and the report says so', () => {
  const s = sdk.check({...baseline, limits: {low_threshold: 200, med_threshold: 1, high_threshold: 2}});
  assert.equal(s.severity, 'critical');
  assert.ok(s.findings.some(f => f.code === 'unreachable' && f.subject === 'low' && /send any transaction/.test(f.text)));
});

test('the summary carries the observation time of the baseline', () => {
  assert.equal(sdk.check(baseline).observed, observed);
});

test('simulate returns compile() and the lost-key reading', () => {
  const [a, b] = keysOf(baseline);
  const r = sdk.simulate(baseline, [0, 0, 1, 2], [a]);
  assert.deepEqual(r.structure, compile(baseline, [0, 0, 1, 2]));
  assert.deepEqual(r.scenario, assess(baseline, [a]));
  assert.equal(sdk.simulate(baseline).scenario, null);
  assert.deepEqual(sdk.simulate(baseline).structure, compile(baseline));
  assert.equal(codeOf(() => sdk.simulate(baseline, undefined, [a, a])), 'invalid-input');
  assert.equal(codeOf(() => sdk.simulate(baseline, undefined, [stellar.Keypair.random().publicKey()])), 'invalid-input');
  assert.equal(codeOf(() => sdk.simulate(baseline, [0, 1])), 'invalid-input');
  assert.ok(b);
});

// Four equal keys, payments 1, changes 2: every fix is a repair of a single theft point.
const weak = on(customPolicy([1, 1, 1, 1], 1, 1, 2));
const real = i => stellar.Keypair.fromRawEd25519Seed(Buffer.alloc(32, i)).publicKey();

test('fix plans threshold-only repairs and asks for keys when a signer must be added', () => {
  const held = keysOf(weak);
  const found = sdk.fix(weak, undefined, held);
  assert.equal(found.length, 2);
  const [plain, added] = found;
  assert.deepEqual(plain.placeholders, []);
  assert.ok(plain.plan.operations.length);
  assert.equal(added.plan, null);
  assert.equal(added.placeholders.length, 1);
  const filled = sdk.fix(weak, undefined, held, [real(9)]);
  assert.deepEqual(filled[1].placeholders, []);
  assert.ok(filled[1].plan.operations.some(op => op.key === real(9)));
  assert.equal(codeOf(() => sdk.fix(weak, undefined, held, ['nope'])), 'invalid-input');
  assert.equal(codeOf(() => sdk.fix(weak, undefined, held, [real(9), 'nope'])), 'invalid-input', 'unused keys are checked too');
  assert.equal(codeOf(() => sdk.fix(weak, undefined, held, 'x')), 'invalid-input');
  assert.equal(codeOf(() => sdk.fix(weak, undefined, [real(1)])), 'invalid-input');
  assert.equal(codeOf(() => sdk.fix(weak, [0, 1], held)), 'invalid-input');
  assert.equal(codeOf(() => sdk.fix(weak, undefined, held, [held[0]])), 'invalid-input');
});

test('prepare returns an unsigned envelope and needs the SDK passed in', () => {
  const [plain] = sdk.fix(weak, undefined, keysOf(weak));
  const source = {address: weak.address, sequence: '4294967296', network: 'test'};
  const out = sdk.prepare(plain.plan, source, stellar);
  const tx = stellar.TransactionBuilder.fromXDR(out.xdr, stellar.Networks.TESTNET);
  assert.equal(tx.signatures.length, 0);
  assert.ok(out.uri.startsWith('web+stellar:tx?xdr='));
  assert.equal(out.preview.source, weak.address);
  // A global SDK must not stand in for the missing argument.
  globalThis.StellarSdk = stellar;
  try {
    assert.equal(codeOf(() => sdk.prepare(plain.plan, source)), 'invalid-input');
    assert.equal(codeOf(() => sdk.prepare(plain.plan, source, {})), 'invalid-input');
  } finally {
    delete globalThis.StellarSdk;
  }
  assert.equal(codeOf(() => sdk.prepare(plain.plan, {...source, address: real(3)}, stellar)), 'invalid-input');
  assert.equal(codeOf(() => sdk.prepare({}, source, stellar)), 'invalid-input');
});

test('firewall matches the firewall check and validates the device map', () => {
  const [a, b] = keysOf(baseline);
  const worse = {...baseline, keys: baseline.keys.filter(k => k.key !== b)};
  const r = sdk.firewall(baseline, worse, [0, 1, 2, 3], [a, b]);
  assert.deepEqual(r, firewallCheck(baseline, worse, [0, 1, 2, 3], [a, b]));
  assert.equal(sdk.firewall(baseline, structuredClone(baseline), undefined, [a]).verdict, 'allow');
  assert.equal(codeOf(() => sdk.firewall(baseline, worse, [0, 1], [a])), 'invalid-input');
  assert.equal(codeOf(() => sdk.firewall(baseline, worse, undefined, [real(200)])), 'invalid-input');
});

function envelope(account, operations, source = account.address) {
  const builder = new stellar.TransactionBuilder(new stellar.Account(source, '100'), {fee: '100', networkPassphrase: stellar.Networks.TESTNET});
  for (const op of operations) builder.addOperation(stellar.Operation.setOptions(op));
  return builder.setTimeout(60).build().toXDR();
}

test('guardSignerChange blocks, warns and allows, and unjudged operations never read as allow', () => {
  const held = keysOf(baseline), [, , , d] = held;
  const change = {account: baseline, network: 'test', availableKeys: held};
  const lowered = {...baseline, limits: {...baseline.limits, high_threshold: 9}};
  const blocked = sdk.guardSignerChange({...change, after: lowered});
  assert.equal(blocked.verdict, 'block');
  assert.equal(blocked.showPrompt, false);
  const same = sdk.guardSignerChange({...change, after: structuredClone(baseline)});
  assert.deepEqual([same.verdict, same.showPrompt, same.operations], ['allow', true, null]);

  globalThis.StellarSdk = stellar;
  try {
    const removal = sdk.guardSignerChange({...change, envelope: envelope(baseline, [{signer: {ed25519PublicKey: d, weight: 0}}])});
    assert.equal(removal.verdict, 'warn');
    assert.ok(removal.reasons.some(r => r.code === 'single-point' || r.code === 'attackers'));
    assert.equal(removal.operations.length, 1);
    const unjudged = sdk.guardSignerChange({...change, envelope: envelope(baseline, [{homeDomain: 'example.net'}])});
    assert.equal(unjudged.verdict, 'warn');
    assert.ok(unjudged.reasons.some(r => r.code === 'unjudged' && r.level === 'warn'));
    assert.equal(unjudged.showPrompt, true);
    const lockout = sdk.guardSignerChange({...change, envelope: envelope(baseline, [{highThreshold: 9}, {homeDomain: 'x.example'}])});
    assert.equal(lockout.verdict, 'block', 'a block is never lowered by an unjudged operation');
    const other = sdk.guardSignerChange({...change, envelope: envelope(baseline, [{homeDomain: 'a.example'}], real(77))});
    assert.equal(other.verdict, 'warn', 'an operation from another source is not judged');
    assert.equal(codeOf(() => sdk.guardSignerChange({...change, envelope: 'AAAA'})), 'invalid-input');
    const both = {...change, after: structuredClone(baseline), envelope: envelope(baseline, [{highThreshold: 2}])};
    assert.equal(codeOf(() => sdk.guardSignerChange(both)), 'invalid-input', 'a layout and an envelope together are ambiguous');
  } finally {
    delete globalThis.StellarSdk;
  }
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, envelope: envelope(baseline, [{highThreshold: 2}])})), 'invalid-input',
    'an envelope needs the Stellar library on globalThis');
});

test('guardSignerChange validates its arguments', () => {
  const change = {account: baseline, network: 'test', availableKeys: keysOf(baseline), after: structuredClone(baseline)};
  assert.equal(codeOf(() => sdk.guardSignerChange()), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, after: undefined})), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, envelope: 'x'})), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, network: 'public'})), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, network: undefined})), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, devices: [0]})), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, availableKeys: undefined})), 'invalid-input');
});

test('drift compares two baselines and checks the device map against the earlier one', () => {
  const now = sdk.fromHorizon(drifted, {network: 'test', observed: '2026-12-21T00:00:00.000Z'});
  const report = sdk.drift(baseline, now);
  assert.equal(report.format, 'afterlight-drift');
  assert.equal(report.severity, 'critical');
  assert.deepEqual(sdk.drift(baseline, baseline).alerts, []);
  assert.deepEqual(sdk.drift(baseline, now, [0, 1, 2, 3]), sdk.drift(baseline, now, [0, 1, 2, 3]));
  assert.equal(codeOf(() => sdk.drift(baseline, now, [0, 1])), 'invalid-input');
  assert.equal(codeOf(() => sdk.drift({}, now)), 'invalid-input');
  assert.equal(codeOf(() => sdk.drift(now, baseline)), 'invalid-input');
});

test('evidence builds a report that verifies, and any change breaks it', async () => {
  const report = await sdk.evidence({baseline, now: Date.UTC(2026, 11, 21)});
  assert.equal(report.format, 'afterlight-evidence');
  assert.equal(report.account, null, 'the account stays out unless asked for');
  assert.equal(await sdk.verifyEvidence(report), true);
  assert.equal(await sdk.verifyEvidence({...report, generated: '2026-12-22T00:00:00.000Z'}), false);
  assert.equal(await sdk.verifyEvidence({}), false);
  assert.equal(await rejects(sdk.evidence({})), 'invalid-input');
  assert.equal(await rejects(sdk.evidence({baseline, options: {account: 'yes'}})), 'invalid-input');
});

test('no export fetches, signs or sends', async () => {
  const held = keysOf(weak), [plain] = sdk.fix(weak, undefined, held);
  const source = {address: weak.address, sequence: '1', network: 'test'};
  const now = sdk.fromHorizon(drifted, {network: 'test', observed: '2026-12-21T00:00:00.000Z'});
  globalThis.StellarSdk = stellar;
  try {
    sdk.check(baseline, {org: orgShared});
    sdk.simulate(baseline, undefined, [keysOf(baseline)[0]]);
    sdk.prepare(plain.plan, source, stellar);
    sdk.firewall(baseline, structuredClone(baseline), undefined, keysOf(baseline));
    sdk.guardSignerChange({account: baseline, network: 'test', availableKeys: keysOf(baseline),
      envelope: envelope(baseline, [{highThreshold: 2}])});
    sdk.drift(baseline, now);
    await sdk.verifyEvidence(await sdk.evidence({baseline}));
  } finally {
    delete globalThis.StellarSdk;
  }
  assert.deepEqual(attempts, []);
});

test('the example runs offline and stops at a block', async () => {
  const {spawnSync} = await import('node:child_process');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../examples/check-before-signer-change.mjs', import.meta.url))], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Account check: info/);
  assert.match(r.stdout, /Verdict: block \| show a signing prompt: false/);
});

test('evidence and verifyEvidence return Promises, which are truthy for any input', async () => {
  const pending = sdk.verifyEvidence({format: 'x'});
  assert.ok(pending instanceof Promise, 'a caller must await it');
  assert.equal(await pending, false);
  const built = sdk.evidence({baseline, now: Date.UTC(2026, 11, 21)});
  assert.ok(built instanceof Promise);
  await built;
});

test('a defect is an internal-error, never an invalid-input, and null options are refused cleanly', () => {
  const [plain] = sdk.fix(weak, undefined, keysOf(weak));
  const source = {address: weak.address, sequence: '4294967296', network: 'test'};
  class Broken extends stellar.TransactionBuilder {
    constructor() { super(new stellar.Account(weak.address, '1'), {fee: '100', networkPassphrase: stellar.Networks.TESTNET}); throw RangeError('boom internal'); }
  }
  let error;
  try { sdk.prepare(plain.plan, source, {...stellar, TransactionBuilder: Broken}); } catch (e) { error = e; }
  assert.equal(error?.code, 'internal-error');
  assert.ok(error.cause instanceof RangeError);
  assert.match(error.message, /boom internal/);
  // A deliberate refusal keeps its code, also when it comes from a module.
  assert.equal(codeOf(() => sdk.prepare(plain.plan, {...source, sequence: 'x'}, stellar)), 'invalid-input');
  assert.equal(codeOf(() => sdk.check(baseline, null)), null, 'null options mean none');
  assert.equal(codeOf(() => sdk.fromHorizon(record, null)), 'invalid-input');
  assert.equal(codeOf(() => sdk.guardSignerChange(null)), 'invalid-input');
  assert.equal(codeOf(() => sdk.prepare(plain.plan, null, stellar)), 'invalid-input');
});

test('guardSignerChange takes the Stellar SDK as an argument, so a swapped global cannot change the verdict', () => {
  const held = keysOf(baseline);
  const lockout = envelope(baseline, [{highThreshold: 9}]);
  const change = {account: baseline, network: 'test', availableKeys: held, envelope: lockout};
  const benign = stellar.TransactionBuilder.fromXDR(envelope(baseline, [{homeDomain: 'a.example'}]), stellar.Networks.TESTNET);
  globalThis.StellarSdk = {...stellar, TransactionBuilder: {fromXDR: () => benign}};
  try {
    assert.equal(sdk.guardSignerChange({...change, sdk: stellar}).verdict, 'block', 'the passed SDK wins over the global');
    assert.equal(sdk.guardSignerChange(change).verdict, 'warn', 'only the fallback can be fooled');
  } finally {
    delete globalThis.StellarSdk;
  }
  assert.equal(sdk.guardSignerChange({...change, sdk: stellar}).verdict, 'block', 'no global is needed');
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, sdk: {}})), 'invalid-input');
});

test('guardSignerChange refuses an empty list of held keys, which would make the authority check vacuous', () => {
  const change = {account: baseline, network: 'test', after: structuredClone(baseline)};
  assert.equal(codeOf(() => sdk.guardSignerChange({...change, availableKeys: []})), 'invalid-input');
});

test('prepare does not trust the builder\'s own fromXDR to describe the envelope it built', () => {
  const [plain] = sdk.fix(weak, undefined, keysOf(weak));
  const source = {address: weak.address, sequence: '4294967296', network: 'test'};
  const honest = sdk.prepare(plain.plan, source, stellar);
  const evil = new stellar.TransactionBuilder(new stellar.Account(weak.address, '4294967296'), {fee: '100', networkPassphrase: stellar.Networks.TESTNET})
    .addOperation(stellar.Operation.setOptions({masterWeight: 0})).setTimeout(60).build().toXDR();
  class Lying extends stellar.TransactionBuilder {
    build() { return {toXDR: () => evil}; }
    static fromXDR() { return stellar.TransactionBuilder.fromXDR(honest.xdr, stellar.Networks.TESTNET); }
  }
  assert.equal(codeOf(() => sdk.prepare(plain.plan, source, {...stellar, TransactionBuilder: Lying})), 'invalid-input');
});
