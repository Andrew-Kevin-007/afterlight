import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {sample} from '../web/policy.mjs';
import {load, maxLists, parse, put, save, stamp, start, storageKey, sync, toggle} from '../web/checklist.mjs';

const account = sample().address;
const storage = () => ({data: new Map(), getItem(k) { return this.data.get(k) ?? null; }, setItem(k, v) { this.data.set(k, v); }});
function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

test('a checklist starts empty from step objects or ids', () => {
  const a = start('ceremony', account, [{id: 'a'}, {id: 'b', text: 'never stored'}]);
  assert.deepEqual(a, {format: 'afterlight-checklist', version: 1, kind: 'ceremony', account, steps: ['a', 'b'], done: []});
  assert.deepEqual(start('runbook', account, ['a', 'b']).steps, ['a', 'b']);
});

test('start refuses a bad kind, account, id, duplicate or oversize list', () => {
  for (const [kind, acc, steps] of [['x', account, ['a']], ['ceremony', 'GAAA', ['a']], ['ceremony', account, ['a b']],
    ['ceremony', account, ['a', 'a']], ['ceremony', account, 'a'], ['ceremony', account, [{}]], ['ceremony', account, [1]],
    ['ceremony', account, Array.from({length: 201}, (_, i) => 's' + i)], ['ceremony', account, ['x'.repeat(81)]]]) {
    assert.throws(() => start(kind, acc, steps), /checklist is invalid/);
  }
  assert.equal(start('ceremony', account, Array.from({length: 200}, (_, i) => 's' + i)).steps.length, 200);
});

test('toggle ticks, unticks and refuses an unknown id', () => {
  const a = start('runbook', account, ['a', 'b', 'c']);
  const t = toggle(toggle(a, 'c'), 'a');
  assert.deepEqual(t.done, ['a', 'c']);
  assert.deepEqual(toggle(t, 'a').done, ['c']);
  assert.deepEqual(a.done, []);
  assert.throws(() => toggle(a, 'z'), /not in this checklist/);
  assert.throws(() => toggle(a, '__proto__'), /not in this checklist/);
});

test('sync keeps done a subset of steps (property)', () => {
  const rand = rng(11), pool = Array.from({length: 12}, (_, i) => 's' + i);
  const pick = () => pool.filter(() => rand() < .5);
  for (let n = 0; n < 300; n++) {
    let list = start('ceremony', account, pick());
    for (const id of list.steps) if (rand() < .5) list = toggle(list, id);
    const next = pick(), synced = sync(list, next);
    assert.deepEqual(synced.steps, next);
    assert.ok(synced.done.every(id => next.includes(id) && list.done.includes(id)));
    assert.deepEqual(synced.done, list.done.filter(id => next.includes(id)));
  }
  assert.throws(() => sync(start('ceremony', account, ['a']), 'a'), /invalid/);
});

test('parse refuses extra keys, ticks outside steps and wrong formats', () => {
  const good = start('succession', account, ['a', 'b']);
  assert.deepEqual(parse({...good, done: ['b']}).done, ['b']);
  for (const bad of [{...good, extra: 1}, {...good, done: ['z']}, {...good, done: ['a', 'a']}, {...good, format: 'x'},
    {...good, version: 2}, null, [], 'x']) assert.throws(() => parse(bad), /checklist is invalid/);
});

test('storage round-trips, stores only ids, and throws on corrupt data', () => {
  const s = storage();
  assert.deepEqual(load(s), []);
  const lists = [toggle(start('ceremony', account, ['a', 'b']), 'b'), start('runbook', account, ['x'])];
  save(lists, s);
  assert.deepEqual(load(s), lists);
  assert.doesNotMatch(s.data.get(storageKey), /text|label/);
  for (const bad of ['not json', '{}', '[{"format":"afterlight-checklist"}]', JSON.stringify(Array(21).fill(lists[0]))]) {
    s.setItem(storageKey, bad);
    assert.throws(() => load(s), /saved checklists are invalid/);
  }
  assert.throws(() => save(Array(maxLists + 1).fill(lists[0]), s), /at most 20/);
  assert.throws(() => save([{...lists[0], done: ['zz']}], s), /invalid/);
});

test('put replaces the same kind and account and drops the oldest past 20', () => {
  const a = start('ceremony', account, ['a']), b = start('runbook', account, ['b']);
  const lists = put(put([], a), b);
  assert.deepEqual(put(lists, toggle(a, 'a')).map(l => l.kind), ['runbook', 'ceremony']);
  let many = [];
  for (let i = 0; i < 25; i++) many = put(many, start('ceremony', Keypair.fromRawEd25519Seed(Buffer.alloc(32, i + 1)).publicKey(), ['s' + i]));
  assert.equal(many.length, maxLists);
  assert.deepEqual(many[0].steps, ['s5']);
  const other = ['runbook', 'succession'];
  let lots = [];
  for (let i = 0; i < 30; i++) lots = put(lots, start(other[i % 2], account, ['i' + i]));
  assert.equal(lots.length, 2);
});

test('stamp ties an id to its content, so a changed task drops the tick on sync', () => {
  const a = stamp('contain', 'k1', 'text'), b = stamp('contain', 'k1', 'other');
  assert.match(a, /^contain\.[0-9a-z]+$/);
  assert.equal(stamp('contain', 'k1', 'text'), a);
  assert.notEqual(a, b);
  const ticked = toggle(start('runbook', account, [a, 'x']), a);
  assert.deepEqual(sync(ticked, [b, 'x']).done, []);
  assert.deepEqual(sync(ticked, [a, 'x']).done, [a]);
});
