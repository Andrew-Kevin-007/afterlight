import {assess} from './scenarios.mjs';
import {customPolicy} from './policy.mjs';
import {isoTime} from './assurance-keys.mjs';
import {actions, generate, kinds} from './runbook.mjs';
import {labels} from './shapes.mjs';

// Practice incidents on fictional accounts. The right answer is whatever the runbook
// generator returns for the drill, so training and the runbook cannot disagree. A drill
// only ever uses customPolicy() layouts (network "sample"): a real account is refused.
export const storageKey = 'afterlight.training.v1';
export const maxAttempts = 500, maxDrills = 20;
// Departed signers need an organisation, which a practice account does not have.
const practised = kinds.filter(k => k !== 'departed-signer');
const phrase = {'lost-key': 'A key is lost', 'stolen-device': 'A device holding a key was stolen', 'compromised-signer': 'A key is thought to be compromised'};
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).sort().join() === keys;
const short = k => k.slice(0, 4) + '…' + k.slice(-4);

function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** The runbook's reading of a drill: the right action and the reason (devices are ordered like assess().signers). Throws unless it is a genuine practice drill. */
function reading(drill) {
  const weights = drill?.snapshot?.keys?.map?.(k => k.weight), limits = drill?.snapshot?.limits;
  const n = weights?.length;
  let rebuilt;
  try { rebuilt = customPolicy(weights, limits.low_threshold, limits.med_threshold, limits.high_threshold); } catch { rebuilt = null; }
  const keys = rebuilt?.keys.map(k => k.key) ?? [];
  const inc = drill?.incident;
  if (!exact(drill, 'choices,devices,expected,id,incident,label,prompt,seed,snapshot,why') || JSON.stringify(rebuilt) !== JSON.stringify(drill.snapshot) ||
      !Array.isArray(drill.devices) || drill.devices.length !== n || !drill.devices.every(d => Number.isInteger(d) && d >= 0 && d < n) ||
      !exact(inc, 'keys,kind') || !practised.includes(inc.kind) || !Array.isArray(inc.keys) || !inc.keys.length ||
      new Set(inc.keys).size !== inc.keys.length || !inc.keys.every(k => keys.includes(k)) ||
      !Array.isArray(drill.choices) || [...drill.choices].sort().join() !== [...actions].sort().join() || drill.label !== labels.simulated) {
    throw Error('This is not a practice drill. Training only uses fictional accounts.');
  }
  const run = generate({snapshot: rebuilt, devices: drill.devices,
    availableKeys: keys.filter(k => !inc.keys.includes(k)), incident: inc});
  return {expected: run.action, why: run.steps[0].text};
}

function build(seed, want) {
  const rand = rng(seed), below = n => Math.floor(rand() * n);
  let drill;
  for (let tries = 0; tries < 60 && drill?.expected !== want; tries++) {
    const n = 2 + below(4), weights = Array.from({length: n}, () => 1 + below(3)), total = weights.reduce((a, b) => a + b);
    const level = () => 1 + below(total + 1);
    const snapshot = customPolicy(weights, level(), level(), level());
    const keys = snapshot.keys.map(k => k.key), gone = keys.filter(() => rand() < .4);
    if (!gone.length) gone.push(keys[below(n)]);
    const kind = practised[below(practised.length)];
    const choices = [...actions];
    for (let i = choices.length - 1; i > 0; i--) { const j = below(i + 1); [choices[i], choices[j]] = [choices[j], choices[i]]; }
    drill = {id: 't-' + seed, seed, prompt: '', snapshot, devices: assess(snapshot).signers.map(() => below(n)),
      incident: {kind, keys: gone}, choices, expected: '', why: '', label: labels.simulated};
    drill.prompt = `Practice account with fictional keys. ${phrase[kind]}: ${gone.map(short).join(', ')}. What is the right first move?`;
    Object.assign(drill, reading(drill));
  }
  return drill;
}

/**
 * Practice drills, identical for the same seed. Each aims at a different action in turn.
 * @param {number} seed A whole number from 0 to 2^32 - 1.
 * @returns {import('./shapes.mjs').TrainingDrill[]}
 */
export function drills(seed, count = 5) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Number.isInteger(count) || count < 1 || count > maxDrills) {
    throw Error(`Give a whole-number seed and between 1 and ${maxDrills} drills.`);
  }
  return Array.from({length: count}, (_, i) => build((seed + Math.imul(i, 0x9E3779B1)) >>> 0, actions[i % actions.length]));
}

/** @returns {{correct:boolean, why:string}} why is the runbook's own reason, recomputed. */
export function score(drill, chosen) {
  const {expected, why} = reading(drill);
  if (!drill.choices.includes(chosen)) throw Error('Choose one of the listed actions.');
  if (expected !== drill.expected || why !== drill.why) throw Error('This is not a practice drill. Training only uses fictional accounts.');
  return {correct: chosen === expected, why};
}

export const fresh = () => ({format: 'afterlight-training', version: 1, attempts: []});

/** Exact shape only. Returns a copy. */
export function parse(progress) {
  if (!exact(progress, 'attempts,format,version') || progress.format !== 'afterlight-training' || progress.version !== 1 ||
      !Array.isArray(progress.attempts) || progress.attempts.length > maxAttempts ||
      !progress.attempts.every(a => exact(a, 'at,chosen,correct,drill') && /^t-\d{1,10}$/.test(a.drill) && actions.includes(a.chosen) &&
        typeof a.correct === 'boolean' && typeof a.at === 'string' && Number.isFinite(isoTime(a.at)) && new Date(isoTime(a.at)).toISOString() === a.at)) {
    throw Error('The training record is invalid.');
  }
  return structuredClone(progress);
}

/** Adds one scored attempt; past 500 the oldest go. @param {number} now Milliseconds since the epoch. */
export function record(progress, drill, chosen, now) {
  if (!Number.isFinite(now) || Math.abs(now) > 8.64e15) throw Error('Give the current time.');
  const {correct} = score(drill, chosen), p = parse(progress);
  return {...p, attempts: [...p.attempts, {drill: drill.id, chosen, correct, at: new Date(now).toISOString()}].slice(-maxAttempts)};
}

/** The saved record, or a fresh one. A corrupt entry throws; it is never half-read. */
export function load(storage = globalThis.localStorage) {
  const saved = storage.getItem(storageKey);
  if (saved === null) return fresh();
  try { return parse(JSON.parse(saved)); } catch { throw Error('The saved training record is invalid. Clear it to start again.'); }
}

export function save(progress, storage = globalThis.localStorage) {
  storage.setItem(storageKey, JSON.stringify(parse(progress)));
}
