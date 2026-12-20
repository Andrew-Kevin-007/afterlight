import {assess, publicAddress} from './scenarios.mjs';
import {labels, units, rank} from './shapes.mjs';

// A policy simulator in the shape of OpenZeppelin smart accounts: context rules
// over weighted signers (docs/research/facts-and-sources.md §2, design 6.2). It
// models that shape and never runs a contract. Classic Stellar layouts are
// decided by compile(); fromClassic() maps one onto this model so a property
// test can hold the two to the same answers.
export const maxSigners = 21, maxRules = 16, maxDevices = 12;
const schemes = ['ed25519', 'webauthn-p256', 'ml-dsa-65', 'ml-dsa-87', 'delegated'];
const contexts = ['default', 'payment', 'admin', 'recovery'];
const ops = ['payment', 'admin', 'recovery'];
const idPattern = /^[A-Za-z0-9_-]{1,32}$/;
const bySize = (a, b) => a.length - b.length || a.reduce((d, v, i) => d || v - b[i], 0);

export const assumptions = Object.freeze([
  'Policies enforce exactly as modelled. This was not checked against any deployed contract.',
  'OpenZeppelin ships the threshold, weighted-threshold and spending-limit policies and the Ed25519 and WebAuthn verifiers (facts section 2). Allowlist, delay and recovery rules are modelled as custom policies.',
  'The caller chooses the context rule, so an attack uses the weakest rule that matches the operation: its own context or a default rule.',
  'Changing a rule needs a rule that matches an admin operation.',
  'A delayed change is cancellable only if the team notices inside the delay.',
  'A delegated signer is opaque: it counts as the device you assigned it.',
]);

const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const exact = (o, required, optional = []) => plain(o) && required.every(k => Object.hasOwn(o, k)) &&
  Object.keys(o).every(k => required.includes(k) || optional.includes(k));
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const need = (ok, text) => { if (!ok) throw Error(text); };
const amount = v => { try { return units(v) > 0n; } catch { return false; } };
const asset = v => v === 'native' || (typeof v === 'string' && /^[A-Za-z0-9]{1,12}:G/.test(v) && publicAddress(v.slice(v.indexOf(':') + 1)));
const unique = list => new Set(list).size === list.length;

function checkDevices(devices, n) {
  need(Array.isArray(devices) && devices.length === n && devices.every(d => int(d, 0, n - 1)) &&
    new Set(devices).size <= maxDevices, `Give each signer a device from 0 to ${n - 1}, at most ${maxDevices} devices.`);
}

/**
 * Exact shapes only. Returns a copy.
 * @returns {import('./shapes.mjs').SmartPolicy}
 */
export function parse(value) {
  need(exact(value, ['format', 'version', 'signers', 'rules']) && value.format === 'afterlight-smart-policy' &&
    value.version === 1, 'Not a smart policy.');
  const {signers, rules} = value;
  need(Array.isArray(signers) && signers.length >= 1 && signers.length <= maxSigners, `Use 1 to ${maxSigners} signers.`);
  need(Array.isArray(rules) && rules.length >= 1 && rules.length <= maxRules, `Use 1 to ${maxRules} rules.`);
  need(signers.every(s => exact(s, ['id', 'scheme', 'weight', 'device']) && idPattern.test(s.id) &&
    schemes.includes(s.scheme) && int(s.weight, 1, 255)) && unique(signers.map(s => s.id)), 'A signer is invalid.');
  checkDevices(signers.map(s => s?.device), signers.length);
  const known = new Set(signers.map(s => s.id));
  need(rules.every(r => exact(r, ['id', 'context', 'signers', 'threshold'], ['limit', 'allowlist', 'delayHours']) &&
    idPattern.test(r.id) && contexts.includes(r.context) && int(r.threshold, 1, 255) &&
    Array.isArray(r.signers) && r.signers.length >= 1 && unique(r.signers) && r.signers.every(id => known.has(id)) &&
    (!Object.hasOwn(r, 'limit') || (exact(r.limit, ['asset', 'amount', 'periodHours']) && asset(r.limit.asset) &&
      amount(r.limit.amount) && int(r.limit.periodHours, 1, 8760))) &&
    (!Object.hasOwn(r, 'allowlist') || (Array.isArray(r.allowlist) && r.allowlist.length >= 1 &&
      r.allowlist.length <= 20 && unique(r.allowlist) && r.allowlist.every(publicAddress))) &&
    (!Object.hasOwn(r, 'delayHours') || int(r.delayHours, 1, 8760))) && unique(rules.map(r => r.id)),
  'A rule is invalid: check its signers, threshold, limit, allowlist and delay.');
  return structuredClone(value);
}

/**
 * Searches device subsets like compile(): a lockout is a set whose loss leaves
 * no matching rule reachable; an attack is a set that satisfies one.
 * @param {import('./shapes.mjs').SmartPolicy} policy
 * @param {number[]} [devices] Overrides each signer's device, in signer order.
 * @returns {import('./shapes.mjs').SmartSim}
 */
export function simulate(policy, devices) {
  const p = parse(policy), owner = devices ?? p.signers.map(s => s.device);
  checkDevices(owner, p.signers.length);
  const ids = [...new Set(owner)].sort((a, b) => a - b), size = 1 << ids.length, full = size - 1;
  const slot = new Map(ids.map((d, b) => [d, b]));
  const rules = p.rules.map(r => {
    const weight = Array(ids.length).fill(0);
    p.signers.forEach((s, i) => { if (r.signers.includes(s.id)) weight[slot.get(owner[i])] += s.weight; });
    return {...r, weight, capped: Object.hasOwn(r, 'limit') || Object.hasOwn(r, 'allowlist'), delayed: r.delayHours > 0};
  });
  const met = (r, m) => r.weight.reduce((t, w, b) => t + (m >> b & 1 ? w : 0), 0) >= r.threshold;
  const set = m => ids.filter((_, b) => m >> b & 1);
  const minimal = bad => {
    const found = [];
    for (let m = 0; m < size; m++) if (bad(m) && ids.every((_, b) => !(m >> b & 1) || !bad(m ^ (1 << b)))) found.push(m);
    return found.sort((a, b) => bySize(set(a), set(b)));
  };
  const single = sets => sets.filter(s => s.length === 1).map(s => s[0]);
  const undelayedAdmin = rules.filter(r => ['admin', 'default'].includes(r.context) && !r.delayed);

  const readings = ops.flatMap(op => {
    const match = rules.filter(r => r.context === op || r.context === 'default');
    if (!match.length) return [];
    const open = m => match.some(r => met(r, m));
    const attackMasks = minimal(open), lockoutMasks = minimal(m => !open(full ^ m));
    const via = m => match.filter(r => met(r, m));
    // A delay only protects against sets that can act through delayed rules alone.
    const slow = attackMasks.filter(m => via(m).every(r => r.delayed));
    const [lockouts, attacks] = [lockoutMasks, attackMasks].map(masks => masks.map(set));
    return [{
      op, lockouts, attacks, singlePoints: {lockout: single(lockouts), attack: single(attacks)},
      bounded: attackMasks.length > 0 && attackMasks.every(m => via(m).every(r => r.capped)),
      cancellable: slow.length ? slow.every(m => undelayedAdmin.some(r => met(r, full ^ m))) : null,
    }];
  });
  const reading = op => readings.find(r => r.op === op);
  const pay = reading('payment'), admin = reading('admin');
  const route = rules.filter(r => r.context !== 'payment');
  const recoverable = ids.every((_, b) => route.some(r => met(r, full ^ (1 << b))));
  // A capped payment attacker who holds a whole admin attacker set can lift the cap.
  const capBypass = Boolean(pay?.bounded && admin && pay.attacks.some(p => admin.attacks.some(a => a.every(d => p.includes(d)))));

  const findings = [];
  const add = (code, severity, text, subject) => findings.push({code, severity, text, ...(subject && {subject})});
  for (const op of ['payment', 'admin']) if (!reading(op)) add('no-rule', 'medium', `No rule governs ${op}, so it is modelled as unreachable.`, op);
  for (const r of readings) {
    // No set of devices, even all of them present, meets a matching rule: lockouts then contains the empty set.
    if (r.op !== 'recovery' && r.lockouts.some(l => !l.length)) {
      add('unreachable', r.op === 'admin' ? 'critical' : 'high', `No set of devices can authorise ${r.op}: every matching rule needs more weight than exists.`, r.op);
    }
    for (const d of r.singlePoints.attack) {
      add('single-attack', r.op === 'payment' ? 'high' : 'critical', `One device (${d}) can authorise ${r.op} alone.`, `${r.op}:${d}`);
    }
    for (const d of r.singlePoints.lockout) {
      add('single-lockout', r.op === 'admin' ? 'high' : 'medium', `Losing one device (${d}) leaves ${r.op} unreachable.`, `${r.op}:${d}`);
    }
    if (r.cancellable === false) add('delay-not-cancellable', 'high', `A delayed ${r.op} cannot be cancelled by the remaining devices.`, r.op);
    if (r.op === 'payment' && r.attacks.length && !r.bounded) add('unbounded-payment', 'info', 'A thief reaching a payment rule is not held to a cap or an allowlist.', r.op);
  }
  if (capBypass) add('cap-bypass', 'high', 'Whoever can make a capped payment can also reach an admin rule, so the cap can be lifted.', 'payment');
  if (!recoverable) add('not-recoverable', 'high', 'Losing one device can leave no admin or recovery rule reachable.');
  findings.sort((a, b) => rank(b.severity) - rank(a.severity));
  return {format: 'afterlight-smart-sim', version: 1, ops: readings, recoverable, capBypass, findings,
    assumptions: [...assumptions], label: labels.simulated};
}

/**
 * Maps a classic layout to one payment rule and one admin rule over its active
 * keys: the bridge view, since classic weights cannot express caps, allowlists
 * or delays (master document, Upgrade 5).
 * @param {import('./scenarios.mjs').Snapshot} snapshot
 * @param {number[]} [devices] Device of each key, ordered like assess().signers.
 *   Default: one device per key, with keys beyond maxDevices sharing devices
 *   round-robin (compile() reports tooLarge there), so a result on more than
 *   12 keys does not separate every key.
 */
export function fromClassic(snapshot, devices) {
  const keys = assess(snapshot).signers;
  need(devices === undefined || (Array.isArray(devices) && devices.length === keys.length), 'Assign every key to one device.');
  const everyone = keys.map((_, i) => `k${i}`);
  return parse({format: 'afterlight-smart-policy', version: 1,
    signers: keys.map((k, i) => ({id: everyone[i], scheme: 'ed25519', weight: k.weight, device: devices?.[i] ?? i % maxDevices})),
    rules: [{id: 'payment', context: 'payment', signers: everyone, threshold: Math.max(1, snapshot.limits.med_threshold)},
      {id: 'admin', context: 'admin', signers: everyone, threshold: Math.max(1, snapshot.limits.high_threshold)}]});
}
