import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {mountTierD} from '../web/tierd.mjs';
import {empty} from '../web/org.mjs';
import {storageKey as checklistKey} from '../web/checklist.mjs';
import {storageKey as trainingKey} from '../web/training.mjs';

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ''; this.value = ''; this.hidden = false; this.ownerDocument = globalThis.document; }
  append(...i) { this.children.push(...i); }
  replaceChildren(...i) { this.children = i; }
  set textContent(v) { this.children = [String(v)]; }
  get textContent() { return this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); }
  setAttribute() {}
}
globalThis.document = {createElement: t => new Node(t)};

let store = new Map(), blocked = false;
const memory = () => ({getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)});
Object.defineProperty(globalThis, 'localStorage', {configurable: true, get() { if (blocked) throw Error('SecurityError denied'); return memory(); }});

const keys = Array.from({length: 3}, (_, i) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, i + 1)).publicKey());
const snapshot = {address: keys[0], network: 'test', ledger: 1, observed: '2026-12-20T00:00:00.000Z', other: 0, limits: {low_threshold: 1, med_threshold: 2, high_threshold: 2},
  keys: keys.map(key => ({key, type: 'ed25519_public_key', weight: 1})),
  holdings: {special: [], balances: [], flags: {auth_required: false, auth_revocable: false, auth_immutable: false, auth_clawback_enabled: false}, homeDomain: null, sponsoring: 0, sponsored: 0}};
const org = {...empty(keys[0], 'test'), people: ['a', 'b', 'c'].map(id => ({id, label: 'P' + id, role: '', status: 'active'})),
  holdings: keys.map((key, i) => ({key, person: 'abc'[i], device: 'D' + i, location: 'L' + i}))};

function mount() {
  store = new Map();
  blocked = false;
  const nodes = {}, $ = id => nodes[id] ??= new Node('x');
  mountTierD($, () => ({snapshot, org}));
  return $;
}
const find = (n, f, a = []) => { if (typeof n === 'string') return a; if (f(n)) a.push(n); n.children.forEach(c => find(c, f, a)); return a; };
const boxes = $ => find($('ceremonyOut'), n => n.tag === 'input');
const saved = () => JSON.parse(store.get(checklistKey) ?? 'null');

test('forgetting clears the open panels, so a later tick cannot write the old list back', () => {
  const $ = mount();
  $('ceremonyRun').onclick();
  boxes($)[0].onchange();
  assert.equal(saved()[0].done.length, 1);
  $('forgetPractice').onclick();
  assert.equal(store.has(checklistKey), false);
  assert.equal(boxes($).length, 0, 'the ceremony panel is cleared');
  assert.equal($('runbookOut').children.length + $('trainingOut').children.length, 0);
  assert.equal(store.has(checklistKey), false);
});

test('a runbook panel is cleared by forgetting too', () => {
  const $ = mount();
  $('incidentKind').value = 'lost-key';
  $('incidentWho').value = keys[0];
  $('runbookRun').onclick();
  const box = find($('runbookOut'), n => n.tag === 'input')[0];
  assert.ok(box);
  $('forgetPractice').onclick();
  assert.equal($('runbookOut').children.length, 0);
});

test('training still starts when storage is blocked, and says so', () => {
  const $ = mount();
  blocked = true;
  $('trainingRun').onclick();
  const text = $('trainingOut').textContent;
  assert.doesNotMatch(text, /SecurityError/);
  assert.match(text, /right first move/);
  assert.match(text, /kept in this tab only/);
});

test('training starts fresh from a corrupt saved record and says so', () => {
  const $ = mount();
  store.set(trainingKey, '{"format":"afterlight-training","version":1,"attempts":[{"drill":"x","chosen":"nope","correct":true,"at":"2026-01-01T00:00:00.000Z"}]}');
  $('trainingRun').onclick();
  const text = $('trainingOut').textContent;
  assert.match(text, /saved training record is invalid/i);
  assert.match(text, /starts fresh/);
});

test('a poisoned checklist store is said to be replaced by the next tick', () => {
  const $ = mount();
  store.set(checklistKey, '{"x":1}');
  $('ceremonyRun').onclick();
  assert.match($('ceremonyOut').textContent, /invalid[\s\S]*next tick replaces/i);
  assert.ok(boxes($).length > 0);
});
