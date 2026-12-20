import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderDrift} from '../web/drift-ui.mjs';
import {parse, diff} from '../web/drift.mjs';
import {customPolicy} from '../web/policy.mjs';

// Just enough DOM for renderDrift: elements, text nodes, textContent, dataset.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ''; this.ownerDocument = {createElement: t => new Node(t)}; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(value) { this.children = [String(value)]; }
}
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');
const find = (node, tag) => typeof node === 'string' ? [] : [...(node.tag === tag ? [node] : []), ...node.children.flatMap(c => find(c, tag))];

const s = customPolicy([1, 1, 1], 1, 2, 2);
const base = parse({format: 'afterlight-baseline', version: 2, address: s.address, network: 'test', ledger: 100, observed: '2026-12-20T00:00:00.000Z',
  keys: s.keys, other: 0, limits: s.limits, special: [], flags: {auth_required: false, auth_revocable: false, auth_immutable: false, auth_clawback_enabled: false},
  homeDomain: null, sponsoring: 0, sponsored: 0, assets: []});

test('a clean report shows the all-clear and no list', () => {
  const container = new Node('div');
  renderDrift(container, diff(base, base));
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].dataset.severity, 'none');
  assert.match(container.children[0].className, /\bboth\b/);
  assert.match(text(container), /No drift from the saved baseline\./);
  assert.match(text(container), /Nothing is signed or sent/);
});

test('alerts appear worst first as plain text with collapsed evidence', () => {
  const container = new Node('div');
  const hostile = '<img src=x onerror=alert(1)>';
  const report = diff(base, {...base, ledger: 101, homeDomain: hostile.slice(0, 32), keys: base.keys.filter((_, i) => i < 2)});
  renderDrift(container, report);
  const [box, list] = container.children;
  assert.match(box.className, /at-risk/);
  assert.equal(box.dataset.severity, report.severity);
  const items = find(list, 'li');
  assert.equal(items.length, report.alerts.length);
  assert.deepEqual(items.map(i => i.dataset.severity), report.alerts.map(a => a.severity));
  assert.ok(text(list).includes(hostile.slice(0, 32)));
  assert.equal(find(list, 'details').length, items.length);
  assert.ok(items.every(i => find(i, 'details')[0].children[0].tag === 'summary'));
  assert.match(text(box), /Worst: High\./);
});

test('a medium-only report is not shown as at risk', () => {
  const container = new Node('div');
  renderDrift(container, diff(base, {...base, homeDomain: 'new.example'}));
  const [box, list] = container.children;
  assert.equal(box.dataset.severity, 'medium');
  assert.ok(!/at-risk|both/.test(box.className));
  assert.equal(find(list, 'li')[0].className, '');
  assert.match(text(box), /1 change since the baseline\. Worst: Medium\./);
});

test('the headline counts account changes, not structure alerts or the v1 note', () => {
  const headline = report => { const c = new Node('div'); renderDrift(c, report); return text(c.children[0].children[0]); };
  const {format, version, special, flags, homeDomain, sponsoring, sponsored, assets, ...v1} = base;
  const old = diff(v1, base);
  assert.deepEqual(old.alerts.map(a => a.code), ['baseline-v1']);
  assert.equal(headline(old), 'No changes since the baseline. Worst: Note.');
  const heavier = diff(base, {...base, keys: base.keys.map((k, i) => i === 1 ? {...k, weight: 2} : k)}, [0, 1, 2]);
  assert.ok(heavier.alerts.length > 2 && heavier.alerts.filter(a => a.code.startsWith('structure:')).length > 1);
  assert.match(headline(heavier), /^1 change since the baseline\./);
  const twice = diff(base, {...base, homeDomain: 'a.example', sponsoring: 1});
  assert.match(headline(twice), /^2 changes since the baseline\./);
});

test('only a drift report is rendered and no markup API is used', () => {
  assert.throws(() => renderDrift(new Node('div'), {format: 'other', alerts: []}), /Not a drift report/);
  assert.throws(() => renderDrift(new Node('div'), null), /Not a drift report/);
  const source = readFileSync(new URL('../web/drift-ui.mjs', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|fetch\(/.test(source));
});
