import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StrKey} from '@stellar/stellar-sdk';
import {renderSoroban, renderRecovery, renderKeys} from '../web/models-ui.mjs';
import {simulate as soroban} from '../web/soroban.mjs';
import {simulate as recovery} from '../web/recovery30.mjs';
import {findings} from '../web/assurance-keys.mjs';

// Just enough DOM: elements, text nodes, textContent, dataset.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.className = ''; this.ownerDocument = {createElement: t => new Node(t)}; }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; }
  set textContent(value) { this.children = [String(value)]; }
}
const text = node => typeof node === 'string' ? node : node.children.map(text).join('');
const find = (node, tag) => typeof node === 'string' ? [] : [...(node.tag === tag ? [node] : []), ...node.children.flatMap(c => find(c, tag))];
const key = n => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));

const policy = {format: 'afterlight-smart-policy', version: 1,
  signers: ['a', 'b', 'c'].map((id, device) => ({id, scheme: 'ed25519', weight: 1, device})),
  rules: [{id: 'pay', context: 'payment', signers: ['a', 'b', 'c'], threshold: 2, limit: {asset: 'native', amount: '5.0000000', periodHours: 24}},
    {id: 'adm', context: 'admin', signers: ['a', 'b', 'c'], threshold: 2}]};
const account = {address: key(1), network: 'sample', other: 0, limits: {low_threshold: 1, med_threshold: 2, high_threshold: 2},
  keys: [1, 2, 3].map(n => ({key: key(n), type: 'ed25519_public_key', weight: 1}))};

test('the smart account panel shows its label and assumptions before the result', () => {
  const sim = soroban(policy), box = new Node('div');
  renderSoroban(box, sim);
  const [head, ...rest] = box.children;
  assert.equal(head.dataset.model, 'soroban');
  assert.equal(head.children[0].children[0], '[SIMULATED CAPABILITY]');
  const shown = text(head);
  for (const a of sim.assumptions) assert.ok(shown.includes(a));
  assert.match(text(box), /Rules can be lifted by a thief: yes/);
  assert.match(text(rest[0]), /Payments: a thief needs 2 devices/);
  assert.equal(find(rest[1], 'li').length, sim.findings.length);
  assert.throws(() => renderSoroban(box, {}), /smart account/);
});

test('the recovery panel lists every scenario with its sentences', () => {
  const sim = recovery(account, [{key: key(2), name: '<b>Server</b>', identities: []}, {key: key(3), name: 'Two', identities: []}], Date.now());
  const box = new Node('div');
  renderRecovery(box, sim);
  assert.equal(box.children[0].children[0].children[0], '[SIMULATED CAPABILITY]');
  const shown = text(box);
  for (const s of ['Device lost', 'A server is down', 'Identity gone stale', 'One server turns malicious', 'Servers collude', 'Device stolen']) assert.ok(shown.includes(s));
  for (const line of [...sim.can, ...sim.cannot, ...sim.assumptions]) assert.ok(shown.includes(line));
  assert.throws(() => renderRecovery(box, null), /recovery server/);
});

test('hostile labels stay text and the keys panel says self-reported', () => {
  const hostile = '<img src=x onerror=alert(1)>';
  const found = findings([{signer: key(1), kind: 'unknown', binding: 'unknown', device: hostile, platformAccount: null, backup: null, confirmed: null}], Date.now());
  const box = new Node('div');
  renderKeys(box, found);
  assert.equal(box.children[0].dataset.model, 'keys');
  assert.match(text(box), /Self-reported key custody/);
  assert.match(text(box), /Nothing here is observed/);
  assert.equal(find(box, 'img').length, 0);
  const clean = new Node('div');
  renderKeys(clean, []);
  assert.match(text(clean), /Nothing to flag/);
  assert.equal(clean.children.length, 1);
  assert.throws(() => renderKeys(clean, [{source: 'observed'}]), /key custody/);
  assert.throws(() => renderKeys(clean, 'x'), /key custody/);
});

test('each finding names its subject, so two passkeys can be told apart', () => {
  const passkey = n => ({signer: key(n), kind: 'passkey', binding: 'device-bound', device: 'phone', platformAccount: null, backup: null, confirmed: null});
  const box = new Node('div');
  renderKeys(box, findings([passkey(1), passkey(2)], Date.now()));
  const lines = find(box, 'li').map(text).filter(t => t.includes('no backup'));
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes(key(1)) !== lines[1].includes(key(1)));
  assert.ok(lines.some(t => t.includes(key(2))));
});
