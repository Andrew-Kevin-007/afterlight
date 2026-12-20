import {test} from 'node:test';
import assert from 'node:assert/strict';
import {steps,last,idle,move,progress,keyAction} from '../web/guide-path.mjs';

test('the tour has the six agreed steps, each with a caption and targets', () => {
  assert.deepEqual(steps.map(s => s.id), ['keys', 'lost', 'exposed', 'paths', 'fix', 'firewall']);
  assert.equal(last, 5);
  for (const s of steps) {
    assert.ok(s.title && s.caption && s.targets.length, s.id);
    assert.ok(s.caption.length <= 200, s.id + ' caption is not short');
  }
  assert.ok(Object.isFrozen(steps));
});

test('start opens at the first step and next walks to the end, then closes', () => {
  let state = move(idle, 'start');
  assert.deepEqual(state, {open: true, index: 0});
  for (let i = 1; i <= last; i++) {
    state = move(state, 'next');
    assert.deepEqual(state, {open: true, index: i});
  }
  assert.deepEqual(move(state, 'next'), idle);
});

test('back stops at the first step and never opens a closed tour', () => {
  assert.deepEqual(move({open: true, index: 0}, 'back'), {open: true, index: 0});
  assert.deepEqual(move({open: true, index: 3}, 'back'), {open: true, index: 2});
  assert.deepEqual(move(idle, 'back'), idle);
  assert.deepEqual(move(idle, 'next'), idle);
});

test('skip closes from any step and unknown actions change nothing', () => {
  for (let i = 0; i <= last; i++) assert.deepEqual(move({open: true, index: i}, 'skip'), idle);
  const state = {open: true, index: 2};
  assert.equal(move(state, 'jump'), state);
});

test('progress reads for a screen reader', () => {
  assert.equal(progress({open: true, index: 0}), 'Step 1 of 6');
  assert.equal(progress({open: true, index: last}), 'Step 6 of 6');
});

test('Escape always skips, arrows only count inside the panel', () => {
  assert.equal(keyAction('Escape', false), 'skip');
  assert.equal(keyAction('ArrowRight', true), 'next');
  assert.equal(keyAction('ArrowLeft', true), 'back');
  assert.equal(keyAction('ArrowRight', false), null);
  assert.equal(keyAction('ArrowLeft', false), null);
  assert.equal(keyAction('Enter', true), null);
});

test('the change the firewall step fills in is one the firewall blocks', async () => {
  const {sample} = await import('../web/policy.mjs');
  const {check} = await import('../web/firewall.mjs');
  const before = sample();
  const after = {...before, limits: {...before.limits, high_threshold: 4}};
  assert.match(steps.at(-1).caption, /rises to 4/);
  const keys = before.keys.map(k => k.key);
  assert.equal(check(before, after, [0, 1, 2], keys).verdict, 'block');
});
