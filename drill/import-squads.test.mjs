import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importSquads} from '../web/import-squads.mjs';
import {parse} from '../web/soroban.mjs';
import {compile} from '../web/compiler.mjs';
import {customPolicy} from '../web/policy.mjs';
import {maxImportChars} from '../web/shapes.mjs';
import {renderImport} from '../web/import-ui.mjs';

const fixture = name => readFileSync(new URL(`./fixtures/import/${name}.json`, import.meta.url), 'utf8');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz123456789';
const key = n => alphabet[n % alphabet.length].repeat(40) + alphabet[(n >> 5) % alphabet.length].repeat(2) + 'z';
const member = (n, mask = 7) => ({key: key(n), permissions: {mask}});
const squads = (members, threshold, extra = {}) => JSON.stringify({members, threshold, ...extra});
const crowd = (n, mask = 7) => Array.from({length: n}, (_, i) => member(i, mask));
const lost = (r, feature) => r.lost.find(l => l.feature === feature);
const admin = r => r.sim.ops.find(o => o.op === 'admin');
const autonomous = '1'.repeat(32);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

test('a minimal Squads multisig has no classic layout and lists what it cannot carry', () => {
  const r = importSquads(fixture('squads-minimal'));
  assert.equal(r.source, 'squads');
  assert.equal(r.label, '[SIMULATED CAPABILITY]');
  assert.equal(r.classic, null);
  assert.deepEqual(r.policy.rules, [{id: 'default', context: 'default', signers: ['m1', 'm2', 'm3'], threshold: 2}]);
  assert.deepEqual(r.ids.map(x => x.id), ['m1', 'm2', 'm3']);
  assert.deepEqual(parse(r.policy), r.policy);
  assert.equal(lost(r, 'spending-limits').severity, 'medium');
  assert.equal(lost(r, 'initiate-execute-roles').severity, 'info');
  for (const f of ['rent-collector', 'indices', 'classic']) assert.equal(lost(r, f).severity, 'info');
  assert.equal(lost(r, 'time-lock-rounding'), undefined);
  assert.ok(r.assumptions.some(a => /not equivalent/.test(a)) && r.assumptions.some(a => /facts section 10/.test(a)));
});

test('only voting members become signers, and the threshold counts voters', () => {
  const r = importSquads(squads([member(1, 2), member(2, 3), member(3, 5), member(4, 4)], 2));
  assert.deepEqual(r.ids.map(x => x.foreign), [key(1), key(2)]);
  assert.equal(r.policy.rules[0].threshold, 2);
  assert.match(lost(r, 'initiate-execute-roles').text, /2 of 4 members vote, 2 can initiate and 2 can execute/);
  assert.throws(() => importSquads(squads([member(1, 2), member(2, 5)], 2)), /threshold/);
  assert.throws(() => importSquads(squads([member(1, 5)], 1)), /No member can vote/);
});

test('the full fixture carries a delay and a config authority', () => {
  const r = importSquads(fixture('squads-full'));
  assert.equal(r.policy.rules[0].delayHours, 2);
  assert.equal(r.policy.signers.at(-1).id, 'authority');
  assert.equal(lost(r, 'config-authority').severity, 'critical');
  assert.equal(r.lost[0].feature, 'config-authority');
  assert.equal(r.ids.at(-1).foreign, JSON.parse(fixture('squads-full')).configAuthority);
});

test('the time lock is floored to whole hours, never rounded up', () => {
  const hours = (timeLock, extra) => importSquads(squads(crowd(3), 2, {timeLock, ...extra})).policy.rules[0].delayHours;
  assert.equal(hours(3599), undefined);
  assert.equal(hours(3600), 1);
  assert.equal(hours(5399), 1);
  assert.equal(hours(5400), 1);
  assert.equal(hours(7199), 1);
  assert.equal(hours(7200), 2);
  assert.equal(hours(0), undefined);
  const rand = rng(5);
  for (let i = 0; i < 300; i++) {
    const t = Math.floor(rand() * 7776001), r = importSquads(squads(crowd(3), 2, {timeLock: t}));
    assert.equal(r.policy.rules[0].delayHours ?? 0, Math.floor(t / 3600));
    assert.ok((r.policy.rules[0].delayHours ?? 0) * 3600 <= t, 'never claims more protection than the lock gives');
    assert.equal(Boolean(lost(r, 'time-lock-rounding')), t % 3600 > 0);
  }
  assert.equal(lost(importSquads(squads(crowd(3), 2, {timeLock: 1800})), 'time-lock-rounding').severity, 'medium');
  assert.equal(lost(importSquads(squads(crowd(3), 2, {timeLock: 5400})), 'time-lock-rounding').severity, 'info');
  const cancel = lost(importSquads(squads(crowd(3), 2, {timeLock: 7200})), 'time-lock-cancel');
  assert.match(cancel.text, /may let members reject.*not confirmed from source/);
  assert.doesNotMatch(cancel.text, /members can reject/);
  assert.equal(importSquads(squads(crowd(3), 2, {timeLock: 7776000})).policy.rules[0].delayHours, 2160);
  assert.throws(() => importSquads(squads(crowd(3), 2, {timeLock: 7776001})), /timeLock/);
});

test('a config authority is always a single admin attack point; null or the default key is not', () => {
  const rand = rng(8);
  for (let i = 0; i < 100; i++) {
    const n = 1 + Math.floor(rand() * 11), k = 1 + Math.floor(rand() * n);
    const r = importSquads(squads(crowd(n), k, {configAuthority: key(40 + i % 10)}));
    const device = r.policy.signers.find(s => s.id === 'authority').device;
    assert.ok(admin(r).singlePoints.attack.includes(device), `${k}-of-${n}`);
    assert.deepEqual(admin(r).attacks, [[device]], `members never govern admin in a controlled multisig, ${k}-of-${n}`);
    assert.equal(r.policy.rules[0].context, 'payment');
    assert.ok(r.sim.findings.some(f => f.code === 'single-attack' && f.severity === 'critical' && f.subject === `admin:${device}`));
    assert.equal(new Set(r.policy.signers.map(s => s.device)).size, Math.min(n, 11) + 1, 'the authority never shares a voter device');
  }
  for (const configAuthority of [null, autonomous]) {
    const r = importSquads(squads(crowd(3), 2, {configAuthority}));
    assert.equal(lost(r, 'config-authority'), undefined);
    assert.equal(r.policy.signers.length, 3);
    assert.deepEqual(admin(r).singlePoints.attack, []);
    assert.equal(r.policy.rules[0].context, 'default');
  }
});

test('executors: none or one is high, two or more is a note', () => {
  const sev = members => lost(importSquads(squads(members, 1)), 'initiate-execute-roles').severity;
  assert.equal(sev([member(1, 3)]), 'high');
  assert.equal(sev([member(1, 7)]), 'high');
  assert.equal(sev([member(1, 7), member(2, 4)]), 'info');
  assert.match(lost(importSquads(squads([member(1, 3)], 1)), 'initiate-execute-roles').text, /No member can execute/);
});

test('hostile inputs are refused with a plain Error and fixed sentence', () => {
  const m = crowd(3);
  const cases = [
    [fixture('squads-hostile-proto'), /Unknown field "__proto__"/],
    [fixture('squads-hostile-mask'), /mask from 0 to 7/],
    [squads(m, 2, {extra: 1}), /Unknown field "extra"/],
    [squads([member(1, 8)], 1), /mask/], [squads([member(1, -1)], 1), /mask/],
    [squads([{key: key(1), permissions: {mask: '7'}}], 1), /mask/], [squads([{key: key(1), permissions: {mask: null}}], 1), /mask/],
    [squads([{key: key(1), permissions: {mask: 7, extra: 1}}], 1), /mask/], [squads([{key: key(1), permissions: {}}], 1), /mask/],
    [squads([{key: key(1), permissions: {mask: 7}, extra: 1}], 1), /mask/], [squads([{key: key(1)}], 1), /mask/],
    [squads([{key: '0'.repeat(40), permissions: {mask: 7}}], 1), /mask/], [squads([{key: 'short', permissions: {mask: 7}}], 1), /mask/],
    [squads([{key: 'l'.repeat(40), permissions: {mask: 7}}], 1), /mask/],
    [squads([member(1), member(1)], 1), /appears twice/],
    [squads(m, 0), /threshold/], [squads(m, 4), /threshold/], [squads(m, 1.5), /threshold/], [squads(m, '2'), /threshold/],
    [squads([], 1), /at least one member/], [squads(crowd(22), 1), /more than 21/],
    [squads(m, 2, {timeLock: -1}), /timeLock/], [squads(m, 2, {timeLock: 1.5}), /timeLock/], [squads(m, 2, {timeLock: '60'}), /timeLock/],
    [squads(m, 2, {configAuthority: 'bad'}), /configAuthority/], [squads(m, 2, {configAuthority: 5}), /configAuthority/],
    [squads(m, 2, {createKey: 'bad'}), /createKey/], [squads(m, 2, {rentCollector: 'bad'}), /rentCollector/],
    [squads(m, 2, {transactionIndex: -1}), /transactionIndex/], [squads(m, 2, {bump: 1.5}), /bump/],
    [JSON.stringify({threshold: 1}), /Missing field "members"/], [JSON.stringify({members: m}), /Missing field "threshold"/],
    ['[]', /one JSON object/], ['{', /Not valid JSON/],
    [`{"members":${'['.repeat(20000)}${']'.repeat(20000)},"threshold":1}`, /at least one member|mask/],
  ];
  for (const [text, message] of cases) {
    assert.throws(() => importSquads(text), e => e.constructor === Error && message.test(e.message), text.slice(0, 70));
  }
  assert.throws(() => importSquads(null), /as text/);
});

test('the size is checked before parsing, at exactly maxImportChars', () => {
  assert.throws(() => importSquads('x'.repeat(maxImportChars + 1)), /Too large/);
  const body = squads(crowd(3), 2);
  assert.equal(importSquads(body + ' '.repeat(maxImportChars - body.length)).source, 'squads');
  assert.throws(() => importSquads(body + ' '.repeat(maxImportChars - body.length + 1)), /Too large/);
});

test('21 members are read on shared devices and still simulate', () => {
  const r = importSquads(squads(crowd(21), 11));
  assert.equal(r.policy.signers.length, 21);
  assert.equal(new Set(r.policy.signers.map(s => s.device)).size, 12);
  assert.ok(lost(r, 'devices'));
  assert.throws(() => importSquads(squads(crowd(21), 11, {configAuthority: key(50)})), /at most 20 voting members/);
  assert.equal(importSquads(squads([...crowd(20), member(30, 5)], 11, {configAuthority: key(50)})).policy.signers.length, 21);
  const controlled = importSquads(squads(crowd(20), 11, {configAuthority: key(50)}));
  assert.equal(new Set(controlled.policy.signers.map(s => s.device)).size, 12);
  assert.equal(controlled.policy.signers.at(-1).device, 11);
  assert.ok(lost(controlled, 'devices'));
});

test('with no delay or authority, the simulation agrees with compile() of the same k-of-n', () => {
  const rand = rng(21);
  for (let i = 0; i < 200; i++) {
    const n = 1 + Math.floor(rand() * 8), k = 1 + Math.floor(rand() * n);
    const r = importSquads(squads(crowd(n), k)), classic = compile(customPolicy(Array(n).fill(1), k, k, k));
    const op = name => r.sim.ops.find(o => o.op === name);
    assert.deepEqual(op('payment').attacks, classic.payments.minimalAttacks, `${k}-of-${n}`);
    assert.deepEqual(op('admin').lockouts, classic.changes.minimalLockouts, `${k}-of-${n}`);
  }
});

test('2,000 random values only ever throw a plain Error and every result lists what was lost', () => {
  const rand = rng(1234), pick = list => list[Math.floor(rand() * list.length)];
  const junk = () => pick([null, true, 0, -1, 1.5, 8, 22, 2 ** 53, 'x', '', key(1), '__proto__', [], {}, [[]], {a: {b: []}},
    crowd(3), [member(1, 8)], [{key: 5}], {mask: 7}, {permissions: {mask: 7}}, autonomous]);
  const keys = ['members', 'threshold', 'timeLock', 'configAuthority', 'createKey', 'transactionIndex', 'staleTransactionIndex', 'rentCollector', 'bump', '__proto__', 'constructor', 'extra'];
  let accepted = 0;
  for (let i = 0; i < 2000; i++) {
    let text;
    const mode = i % 4;
    if (mode === 0) text = JSON.stringify(junk());
    else if (mode === 1) text = '{' + Array.from({length: 1 + Math.floor(rand() * 5)}, () => `${JSON.stringify(pick(keys))}:${JSON.stringify(junk())}`).join(',') + '}';
    else if (mode === 2) text = JSON.stringify({members: pick([crowd(2), crowd(5, 3), crowd(4, 2), junk()]), threshold: pick([1, 2, 3, junk()]),
      ...(rand() < 0.5 ? {[pick(keys)]: junk()} : {})});
    else text = String.fromCharCode(...Array.from({length: 1 + Math.floor(rand() * 40)}, () => Math.floor(rand() * 0x300)));
    try {
      const r = importSquads(text);
      accepted++;
      assert.ok(Array.isArray(r.lost) && r.lost.length > 0);
    } catch (e) {
      assert.equal(e.constructor, Error, `${text.slice(0, 80)} threw ${e.constructor.name}`);
    }
  }
  assert.ok(accepted > 20, `only ${accepted} accepted: the fuzz must reach the success path`);
});

// A minimal DOM: elements, text nodes, textContent, dataset.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ''; this.ownerDocument = {createElement: t => new Node(t)}; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(value) { this.children = [String(value)]; }
}
const text = node => typeof node === 'string' ? node : node.children.map(t => text(t)).join('');

test('the Squads panel shows label, assumptions and losses, most severe first', () => {
  const r = importSquads(fixture('squads-full')), box = new Node('div');
  renderImport(box, r);
  assert.equal(box.children[0].children[0].children[0], '[SIMULATED CAPABILITY]');
  for (const a of r.assumptions) assert.ok(text(box.children[0]).includes(a));
  assert.match(text(box.children[0]), /Squads account imported for reading only\. Not equivalent to the original\./);
  const order = box.children[2].children.map(li => li.dataset.severity);
  assert.equal(order[0], 'critical');
  for (let i = 1; i < order.length; i++) assert.ok(['info', 'medium', 'high', 'critical'].indexOf(order[i - 1]) >= ['info', 'medium', 'high', 'critical'].indexOf(order[i]));
  assert.match(text(box), /No classic Stellar layout/);
});

test('an omitted config authority is unknown, not absent; an explicit none is not flagged', () => {
  const omitted = importSquads(squads(crowd(3), 2));
  assert.equal(lost(omitted, 'config-authority-unknown').severity, 'medium');
  assert.match(lost(omitted, 'config-authority-unknown').text, /unknown, not absent/);
  for (const configAuthority of [null, autonomous, key(50)]) {
    assert.equal(lost(importSquads(squads(crowd(3), 2, {configAuthority})), 'config-authority-unknown'), undefined);
  }
});
