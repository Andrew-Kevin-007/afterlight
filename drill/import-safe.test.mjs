import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {importSafe} from '../web/import-safe.mjs';
import {parse} from '../web/soroban.mjs';
import {compile} from '../web/compiler.mjs';
import {maxImportChars} from '../web/shapes.mjs';
import {renderImport} from '../web/import-ui.mjs';

const fixture = name => readFileSync(new URL(`./fixtures/import/${name}.json`, import.meta.url), 'utf8');
const sentinel = '0x' + '0'.repeat(39) + '1';
const addr = c => '0x' + String(c).repeat(40);
const owners = n => Array.from({length: n}, (_, i) => '0x' + (i + 16).toString(16).padStart(40, '0'));
const safe = (n, threshold, extra = {}) => JSON.stringify({owners: owners(n), threshold, ...extra});
const lost = (r, feature) => r.lost.find(l => l.feature === feature);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

test('a minimal Safe becomes delegated signers under one default rule', () => {
  const r = importSafe(fixture('safe-minimal'));
  assert.equal(r.format, 'afterlight-import');
  assert.equal(r.source, 'safe');
  assert.equal(r.label, '[SIMULATED CAPABILITY]');
  assert.deepEqual(r.policy.signers, ['o1', 'o2', 'o3'].map((id, device) => ({id, scheme: 'delegated', weight: 1, device})));
  assert.deepEqual(r.policy.rules, [{id: 'default', context: 'default', signers: ['o1', 'o2', 'o3'], threshold: 2}]);
  assert.deepEqual(r.ids.map(x => x.foreign), JSON.parse(fixture('safe-minimal')).owners);
  assert.deepEqual(parse(r.policy), r.policy);
  assert.equal(r.sim.label, '[SIMULATED CAPABILITY]');
  assert.deepEqual(r.classic.limits, {low_threshold: 2, med_threshold: 2, high_threshold: 2});
  assert.equal(r.classic.keys.length, 3);
  assert.ok(r.assumptions.some(a => /not equivalent/.test(a)));
  assert.ok(r.assumptions.some(a => /facts section 10/.test(a)));
  assert.equal(lost(r, 'modules').severity, 'medium', 'an absent module list is not proof of none');
  assert.deepEqual(r.lost.map(l => l.severity), [...r.lost.map(l => l.severity)].sort((a, b) => ['info', 'medium', 'high', 'critical'].indexOf(b) - ['info', 'medium', 'high', 'critical'].indexOf(a)));
});

test('a full Safe lists modules, guard and fallback handler as lost', () => {
  const r = importSafe(fixture('safe-full'));
  assert.equal(lost(r, 'modules').severity, 'critical');
  assert.equal(r.lost[0].feature, 'modules');
  assert.equal(lost(r, 'guard').severity, 'medium');
  assert.equal(lost(r, 'fallback-handler').severity, 'medium');
  assert.ok(lost(r, 'nonce-version') && lost(r, 'chain') && lost(r, 'owner-scheme'));
});

test('zero-address guard and fallback handler mean none, and an empty module list is clean', () => {
  const r = importSafe(safe(2, 1, {guard: addr(0), fallbackHandler: addr(0), modules: []}));
  for (const f of ['guard', 'fallback-handler']) assert.equal(lost(r, f), undefined);
  assert.equal(lost(r, 'modules'), undefined);
});

test('hostile inputs are refused with a plain Error and fixed sentence', () => {
  const cases = [
    [fixture('safe-hostile-proto'), /Unknown field "__proto__"/],
    [fixture('safe-hostile-unknown'), /Unknown field "payload"/],
    [fixture('safe-hostile-duplicate'), /appears twice/],
    [fixture('safe-hostile-threshold'), /threshold/],
    [safe(3, 4), /threshold/], [safe(3, 1.5), /threshold/], [JSON.stringify({owners: owners(3), threshold: '2'}), /threshold/],
    [safe(0, 1), /at least one owner/], [safe(22, 1), /more than 21/],
    [JSON.stringify({owners: [addr('g')], threshold: 1}), /0x address/], [JSON.stringify({owners: ['0x12'], threshold: 1}), /0x address/],
    [JSON.stringify({threshold: 1}), /Missing field "owners"/], [JSON.stringify({owners: owners(1)}), /Missing field "threshold"/],
    [safe(2, 1, {nonce: -1}), /nonce/], [safe(2, 1, {nonce: 1.5}), /nonce/], [safe(2, 1, {version: '1.4'}), /version/],
    [safe(2, 1, {address: 'nope'}), /address/], [safe(2, 1, {guard: null}), /guard/],
    [JSON.stringify({owners: [addr(0), addr('a')], threshold: 1}), /cannot be a Safe owner/],
    [JSON.stringify({owners: [sentinel, addr('a')], threshold: 1}), /cannot be a Safe owner/],
    [safe(2, 1, {modules: [sentinel]}), /Modules/],
    [safe(2, 1, {modules: [addr(0)]}), /Modules/], [safe(2, 1, {modules: 'x'}), /Modules/],
    [safe(2, 1, {modules: Array(101).fill(addr(1))}), /Modules/],
    ['[]', /one JSON object/], ['null', /one JSON object/], ['7', /one JSON object/], ['{', /Not valid JSON/], ['', /Not valid JSON/],
    [`{"owners":${'['.repeat(30000)}`, /Not valid JSON/],
    [`{"owners":${'['.repeat(20000)}${']'.repeat(20000)},"threshold":1}`, /0x address/],
    [safe(2, 1, {['x'.repeat(100)]: 1}), /Unknown field "x{32}"\./],
  ];
  for (const [text, message] of cases) {
    assert.throws(() => importSafe(text), e => e.constructor === Error && message.test(e.message), text.slice(0, 60));
  }
  assert.throws(() => importSafe(undefined), /as text/);
  assert.throws(() => importSafe({owners: owners(1), threshold: 1}), /as text/);
});

test('the size is checked before parsing, at exactly maxImportChars', () => {
  assert.throws(() => importSafe('x'.repeat(maxImportChars + 1)), /Too large/, 'not reported as bad JSON');
  const body = safe(2, 1);
  assert.equal(importSafe(body + ' '.repeat(maxImportChars - body.length)).source, 'safe');
  assert.throws(() => importSafe(body + ' '.repeat(maxImportChars - body.length + 1)), /Too large/);
});

test('21 owners are read on 12 shared devices; 22 are refused, never truncated', () => {
  const r = importSafe(safe(21, 11));
  assert.equal(r.policy.signers.length, 21);
  assert.equal(new Set(r.policy.signers.map(s => s.device)).size, 12);
  assert.equal(r.classic, null);
  assert.ok(lost(r, 'devices') && lost(r, 'classic'));
  assert.throws(() => importSafe(safe(22, 11)), /more than 21/);
});

test('with at most 8 owners the simulation agrees with compile() of the classic layout', () => {
  const rand = rng(11);
  for (let i = 0; i < 300; i++) {
    const n = 1 + Math.floor(rand() * 8), k = 1 + Math.floor(rand() * n);
    const r = importSafe(safe(n, k));
    const classic = compile(r.classic);
    const op = name => r.sim.ops.find(o => o.op === name);
    for (const [name, side] of [['payment', classic.payments], ['admin', classic.changes]]) {
      assert.deepEqual(op(name).attacks, side.minimalAttacks, `${k}-of-${n} ${name} attacks`);
      assert.deepEqual(op(name).lockouts, side.minimalLockouts, `${k}-of-${n} ${name} lockouts`);
      assert.deepEqual(op(name).singlePoints, side.singlePoints, `${k}-of-${n} ${name} single points`);
    }
  }
});

test('any non-empty module list is critical and sorts first', () => {
  const rand = rng(3);
  for (let i = 0; i < 100; i++) {
    const modules = Array.from({length: 1 + Math.floor(rand() * 5)}, (_, j) => addr(j + 1));
    const r = importSafe(safe(1 + Math.floor(rand() * 5), 1, {modules}));
    assert.equal(lost(r, 'modules').severity, 'critical');
    assert.equal(r.lost[0].feature, 'modules');
    assert.match(lost(r, 'modules').text, new RegExp(`${modules.length} enabled module`));
  }
});

test('2,000 random values only ever throw a plain Error and every result lists what was lost', () => {
  const rand = rng(99), pick = list => list[Math.floor(rand() * list.length)];
  const junk = () => pick([null, true, 0, -1, 1.5, 22, 2 ** 53, 'x', '', '0x', addr(1), '__proto__', [], {}, [[]], {a: {b: []}}, [addr(1), addr(2)], owners(3), [addr(1), 7]]);
  const keys = ['owners', 'threshold', 'address', 'nonce', 'version', 'masterCopy', 'modules', 'fallbackHandler', 'guard', '__proto__', 'constructor', 'extra'];
  let accepted = 0;
  for (let i = 0; i < 2000; i++) {
    let text;
    const mode = i % 4;
    if (mode === 0) text = JSON.stringify(junk());
    else if (mode === 1) text = Array.from({length: 1 + Math.floor(rand() * 5)}, () => `${JSON.stringify(pick(keys))}:${JSON.stringify(junk())}`).join(',').replace(/^/, '{').concat('}');
    else if (mode === 2) text = JSON.stringify({owners: pick([owners(2), owners(5), junk()]), threshold: pick([1, 2, 3, junk()]), ...(rand() < 0.5 ? {[pick(keys)]: junk()} : {})});
    else text = String.fromCharCode(...Array.from({length: 1 + Math.floor(rand() * 40)}, () => Math.floor(rand() * 0x300)));
    try {
      const r = importSafe(text);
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
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');
const all = (node, tag) => typeof node === 'string' ? [] : [...(node.tag === tag ? [node] : []), ...node.children.flatMap(c => all(c, tag))];

test('the import panel shows label and assumptions first, then the losses, as text only', () => {
  const r = importSafe(fixture('safe-full'));
  const box = new Node('div');
  renderImport(box, r);
  const [head, intro, losses] = box.children;
  assert.equal(head.dataset.model, 'import');
  assert.equal(head.children[0].children[0], '[SIMULATED CAPABILITY]');
  for (const a of r.assumptions) assert.ok(text(head).includes(a));
  assert.match(text(head), /imported for reading only\. Not equivalent to the original/);
  assert.match(text(intro), /Not carried over/);
  assert.deepEqual(all(losses, 'li').map(li => li.dataset.severity), r.lost.map(l => l.severity));
  assert.equal(all(box, 'li').filter(li => li.dataset.severity === 'critical').length >= 1, true);
  assert.match(text(box), /Rules can be lifted by a thief/, 'the smart account reading is included');
  assert.ok(text(box).includes(`o1 = ${r.ids[0].foreign}`));
});

test('a hostile foreign value stays text and a foreign result is refused', () => {
  const r = importSafe(fixture('safe-minimal'));
  r.ids[0].foreign = '<img src=x onerror=alert(1)>';
  r.lost[0].text = '<script>x</script>';
  const box = new Node('div');
  renderImport(box, r);
  const kinds = new Set(all(box, 'div').concat(all(box, 'li'), all(box, 'ul')).map(n => n.tag));
  assert.ok(!kinds.has('img') && !kinds.has('script'));
  assert.ok(text(box).includes('<script>x</script>') && text(box).includes('<img src=x onerror=alert(1)>'));
  for (const bad of [null, {}, {...r, source: 'evm'}, {...r, lost: null}, {...r, sim: null}, {...r, lost: [{...r.lost[0], severity: 'urgent'}]}, {...r, ids: [{id: 1, foreign: 'x'}]}]) assert.throws(() => renderImport(box, bad), /Not an imported account/);
});

test('an omitted guard or fallback handler is unknown, not absent', () => {
  const none = importSafe(safe(2, 1, {modules: []}));
  assert.match(lost(none, 'guard-fallback-unknown').text, /No guard or fallback handler was given/);
  const guardOnly = importSafe(safe(2, 1, {modules: [], guard: addr(0)}));
  assert.match(lost(guardOnly, 'guard-fallback-unknown').text, /No fallback handler was given, so it is unknown/);
  assert.doesNotMatch(lost(guardOnly, 'guard-fallback-unknown').text, /No guard/);
  assert.equal(lost(importSafe(safe(2, 1, {modules: [], guard: addr(0), fallbackHandler: addr(0)})), 'guard-fallback-unknown'), undefined);
});
