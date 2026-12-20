import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderCeremony, renderDrill, renderRunbook, renderSteps, actionNames} from '../web/steps-ui.mjs';
import {start} from '../web/checklist.mjs';
import {generate, actions} from '../web/runbook.mjs';
import {plan} from '../web/ceremony.mjs';
import {drills} from '../web/training.mjs';
import {customPolicy} from '../web/policy.mjs';
import {empty} from '../web/org.mjs';

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ''; this.ownerDocument = {createElement: t => new Node(t)}; }
  append(...i) { this.children.push(...i); }
  replaceChildren(...i) { this.children = i; }
  set textContent(v) { this.children = [String(v)]; }
  setAttribute() {}
}
const text = n => typeof n === 'string' ? n : n.children.map(text).join('');
const find = (n, tag) => typeof n === 'string' ? [] : [...n.tag === tag ? [n] : [], ...n.children.flatMap(c => find(c, tag))];
const hostile = '<img src=x onerror=alert(1)>';

test('a runbook shows its label and assumptions first, then findings, steps and the do-not list', () => {
  const s = customPolicy([1, 1, 1, 1], 1, 2, 3), k = s.keys.map(x => x.key);
  const r = generate({snapshot: s, availableKeys: k.slice(1), incident: {kind: 'stolen-device', keys: [k[0]]}});
  const c = new Node('div');
  renderRunbook(c, r);
  assert.equal(text(c.children[0]), '[SIMULATED CAPABILITY]');
  assert.equal(c.children[1].className, 'assumptions');
  assert.equal(find(c.children[1], 'li').length, r.assumptions.length);
  assert.match(text(c), /Remove the affected keys/);
  assert.equal(find(c, 'ol')[0].children.length, r.steps.length);
  assert.match(text(c), /Do not[\s\S]*Never paste a secret key/);
  assert.equal(find(c, 'input').length, 0);
});

test('tick boxes follow the checklist and report the step id', () => {
  const steps = [{id: 'a', phase: 'assess', who: [], text: 'one', check: null, source: 'compiler'},
    {id: 'b', phase: 'contain', who: ['Al'], text: 'two', check: 'look', source: 'firewall', verdict: 'warn'}];
  const list = {...start('runbook', customPolicy([1], 1, 1, 1).address, steps), done: ['b']}, c = new Node('div'), got = [];
  renderSteps(c, steps, list, id => got.push(id));
  const boxes = find(c, 'input');
  assert.deepEqual(boxes.map(b => [b.type, b.checked]), [['checkbox', false], ['checkbox', true]]);
  boxes[0].onchange();
  assert.deepEqual(got, ['a']);
  assert.match(text(c), /Contain \(warn\): two Who: Al\. Check: look \[firewall\]/);
  assert.equal(find(c, 'li')[1].className, 'verdict-warn');
  assert.doesNotThrow(() => boxes[1].onchange());
});

test('hostile labels and foreign text render as text only', () => {
  const c = new Node('div');
  renderSteps(c, [{id: 'x', phase: 'prepare', who: [hostile], text: hostile, check: hostile, source: 'guidance'}]);
  assert.ok(text(c).includes(hostile));
  assert.equal(find(c, 'img').length, 0);
  const walk = n => typeof n === 'string' || (n.children.every(walk) && n.tag !== 'img' && n.tag !== 'script');
  assert.ok(walk(c));
  const d = new Node('div');
  renderRunbook(d, {label: hostile, assumptions: [hostile], action: 'remove-key', findings: [{code: 'x', severity: 'weird', text: hostile}], steps: [], doNot: [hostile]});
  assert.equal(find(d, 'b').length, 1);
  assert.ok(text(d).split(hostile).length - 1 === 4);
});

test('a ceremony panel lists roles, findings and steps', () => {
  const s = customPolicy([1, 1, 1], 1, 2, 2), k = s.keys.map(x => x.key);
  const snap = {...s, network: 'test'};
  const o = {...empty(snap.address, 'test'), people: [{id: 'a', label: hostile, role: '', status: 'active'}, {id: 'b', label: 'Bo', role: '', status: 'active'}],
    holdings: [{key: k[0], person: 'a', device: 'D1', location: 'L1'}, {key: k[1], person: 'b', device: 'D2', location: 'L2'}]};
  const p = plan({snapshot: snap, org: o}), c = new Node('div');
  renderCeremony(c, p);
  assert.equal(text(c.children[0]), '[SIMULATED CAPABILITY]');
  assert.match(text(find(c, 'ul').find(u => u.className === 'roles')), /Holder: /);
  assert.equal(find(c, 'li').filter(li => li.dataset.step).length, p.steps.length);
  assert.ok(text(c).includes(hostile));
  assert.equal(find(c, 'img').length, 0);
});

test('a drill shows its prompt and one button per action, in order', () => {
  const [d] = drills(4, 1), c = new Node('div'), picked = [];
  renderDrill(c, d, a => picked.push(a));
  const b = find(c, 'button');
  assert.deepEqual(b.map(x => x.dataset.choice), d.choices);
  assert.deepEqual(b.map(x => text(x)), d.choices.map(a => actionNames[a]));
  b[2].onclick();
  assert.deepEqual(picked, [d.choices[2]]);
  assert.equal(text(c.children[0]), '[SIMULATED CAPABILITY]');
  assert.match(text(c), /fictional keys/);
  assert.ok(!text(c).includes(d.why) && !text(c).includes(d.expected));
  assert.deepEqual(Object.keys(actionNames).sort(), [...actions].sort());
});
