import {assess} from './scenarios.mjs';
import {customPolicy,windowFor} from './policy.mjs';

// Answers every lose/steal scenario for a signer layout. Every verdict is an
// assess() call (the 20-signature cap, threshold 0 as 1 and zero weights live
// there); this file only searches and compares. Stolen devices are also lost
// to the team, matching evaluate(): a leaked key the team still holds is a race.
// 2^12 subsets run in well under 100 ms; fixes() compiles every candidate.
export const maxDevices = 12;
export const maxFixDevices = 8;
const actions = ['payments', 'changes'];
const fields = ['med_threshold', 'high_threshold'];
const fictional = customPolicy(Array(8).fill(1), 1, 1, 1).keys.map(k => k.key);
const bySize = (a, b) => a.length - b.length || a.reduce((d, v, i) => d || v - b[i], 0);
const picked = (ids, m) => ids.filter((_, b) => m >> b & 1);

const note = n => n
  ? `${n} signer${n > 1 ? 's' : ''} of other kinds (hash, pre-authorized transaction or signed payload) ` +
    'are not modelled. These results cover ordinary keys only and never mean the account is safe.'
  : 'No signers of other kinds were recorded.';

/**
 * @param {import('./scenarios.mjs').Snapshot} snapshot
 * @param {number[]} [devices] Device of each key, ordered like assess().signers.
 */
export function compile(snapshot, devices) {
  const window = windowFor(snapshot, devices);
  const {signers, other} = assess(snapshot);
  const owner = devices ?? signers.map((_, i) => i);
  const ids = [...new Set(owner)].sort((a, b) => a - b);
  if (ids.length > maxDevices) return {tooLarge: true};
  const size = 1 << ids.length, full = size - 1;
  const keys = ids.map(id => signers.filter((_, i) => owner[i] === id).map(s => s.key));
  // ok[action][m]: the team still authorizes after losing device set m. Losing
  // more devices never helps, so a set with a failing subset fails without a call.
  const ok = actions.map(() => new Uint8Array(size));
  for (let m = 0; m < size; m++) {
    const live = ok.map(row => ids.every((_, b) => !(m >> b & 1) || row[m ^ (1 << b)]));
    if (!live.includes(true)) continue;
    const result = assess(snapshot, keys.flatMap((k, b) => m >> b & 1 ? k : []));
    actions.forEach((name, a) => { ok[a][m] = live[a] && result[name].canAuthorize ? 1 : 0; });
  }
  const minimal = bad => {
    const sets = [];
    for (let m = 0; m < size; m++) {
      if (bad(m) && ids.every((_, b) => !(m >> b & 1) || !bad(m ^ (1 << b)))) sets.push(picked(ids, m));
    }
    return sets.sort(bySize);
  };
  const single = sets => sets.filter(s => s.length === 1).map(s => s[0]);
  // Exposing set m leaves the attacker exactly what the team keeps after losing the rest.
  const report = row => {
    const minimalLockouts = minimal(m => !row[m]), minimalAttacks = minimal(m => row[full ^ m]);
    return {
      minimalLockouts, minimalAttacks,
      singlePoints: {lockout: single(minimalLockouts), attack: single(minimalAttacks)},
      survives: minimalLockouts[0].length ? minimalLockouts[0].length - 1 : null,
      attackers: minimalAttacks[0]?.length ?? null,
    };
  };
  const [payments, changes] = ok.map(report);
  const survives = [payments.survives, changes.survives];
  return {
    devices: ids, payments, changes,
    survives: survives.includes(null) ? null : Math.min(...survives),
    impossible: !window?.possible,
    unmodelled: {count: other, note: note(other)},
  };
}

const legal = state => { try { assess(state.snapshot); return true; } catch { return false; } };
const devicesOf = state => assess(state.snapshot).signers.map(s => state.assign.get(s.key));
const usable = (state, available) =>
  assess(state.snapshot, assess(state.snapshot).signers.map(s => s.key).filter(k => !available.has(k)));
const signable = (state, available) => usable(state, available).changes.canAuthorize;
// Anyone meeting the high threshold can add a signer and then pay, so a
// payment threshold above it hides real payment attacks.
const ordered = ({limits}) => limits.med_threshold <= limits.high_threshold;
const freshDevice = assign => { const used = new Set(assign.values()); let d = 0; while (used.has(d)) d++; return d; };
const size = change => change.type === 'add' ? change.weight : change.type === 'move' ? 1 : Math.abs(change.to - change.from);

// One edit applied to a copy of {snapshot, assign}; assign maps key to device.
function apply({snapshot, assign}, atom) {
  const keys = snapshot.keys, next = new Map(assign);
  switch (atom.type) {
    case 'threshold': {
      const from = snapshot.limits[atom.field];
      return [{snapshot: {...snapshot, limits: {...snapshot.limits, [atom.field]: atom.to}}, assign},
        {type: 'threshold', field: atom.field, from, to: atom.to}];
    }
    case 'weight': {
      const from = keys.find(k => k.key === atom.key).weight;
      return [{snapshot: {...snapshot, keys: keys.map(k => k.key === atom.key ? {...k, weight: atom.to} : k)}, assign},
        {type: 'weight', key: atom.key, from, to: atom.to}];
    }
    case 'move': {
      const device = freshDevice(assign);
      next.set(atom.key, device);
      return [{snapshot, assign: next}, {type: 'move', key: atom.key, from: assign.get(atom.key), to: device}];
    }
    default: {
      const used = new Set(keys.map(k => k.key));
      const key = fictional.find(k => !used.has(k) && k !== snapshot.address);
      if (!key) return null;
      const device = freshDevice(assign);
      next.set(key, device);
      return [{snapshot: {...snapshot, keys: [...keys, {key, type: 'ed25519_public_key', weight: atom.weight}]}, assign: next},
        {type: 'add', key, weight: atom.weight, device, placeholder: true}];
    }
  }
}

/**
 * Ranked repairs for the single points of failure in compile(snapshot, devices).
 * A repair is kept only when compile() re-verifies it: legal Stellar settings,
 * signable now and afterwards by the available keys at the high threshold, no
 * new single-device lockout or attack, no smaller attack set, and at least one
 * single point gone. Added signers carry a placeholder key for the user to replace.
 * @param {string[]} availableKeys Public keys the team can sign with now.
 * @returns {Array<{changes:object[],snapshot:object,devices:number[],resolves:{kind:string,action:string,device:number}[]}>}
 */
export function fixes(snapshot, devices, availableKeys) {
  const {signers} = assess(snapshot);
  if (!Array.isArray(availableKeys) || !availableKeys.every(k => snapshot.keys.some(s => s.key === k))) {
    throw Error('Unknown available signer.');
  }
  const before = compile(snapshot, devices);
  if (before.tooLarge || before.devices.length > maxFixDevices) return [];
  const available = new Set(availableKeys), owner = devices ?? signers.map((_, i) => i);
  const base = {snapshot, assign: new Map(signers.map((s, i) => [s.key, owner[i]]))};
  if (!signable(base, available)) return [];
  const weak = actions.flatMap(action => ['lockout', 'attack'].flatMap(kind =>
    before[action].singlePoints[kind].map(device => ({kind, action, device}))));
  if (!weak.length) return [];

  const now = usable(base, available), payable = now.payments.canAuthorize;
  const verify = (state, changes) => {
    if (!legal(state) || !signable(state, available) ||
        (!ordered(state.snapshot) && ordered(snapshot)) ||
        (payable && !usable(state, available).payments.canAuthorize) ||
        // Every transaction must meet the source account's low threshold.
        (now.low.canAuthorize && !usable(state, available).low.canAuthorize)) return null;
    const after = compile(state.snapshot, devicesOf(state));
    // An action nobody can ever reach has no single points, which would look
    // like a fix. Reject any action that becomes unreachable.
    const worse = actions.some(a => (after[a].survives === null && before[a].survives !== null) ||
      ['lockout', 'attack'].some(kind =>
      after[a].singlePoints[kind].some(d => !before[a].singlePoints[kind].includes(d))) ||
      (after[a].attackers ?? Infinity) < (before[a].attackers ?? Infinity));
    const resolves = weak.filter(w => !after[w.action].singlePoints[w.kind].includes(w.device));
    return worse || !resolves.length ? null : {changes, snapshot: state.snapshot, devices: devicesOf(state), resolves};
  };

  // Proposals are heuristics from plain weight sums; verify() decides through assess().
  const weights = [...new Set(signers.map(s => s.weight))];
  const perDevice = new Map();
  signers.forEach((s, i) => perDevice.set(owner[i], (perDevice.get(owner[i]) ?? 0) + s.weight));
  const total = signers.reduce((n, s) => n + s.weight, 0);
  const window = windowFor(snapshot, devices);
  const within = (values, now, max = 255) => [...new Set(values)].filter(v => Number.isInteger(v) && v >= 1 && v <= max && v !== now);
  const thresholds = fields.flatMap(field => {
    const now = snapshot.limits[field];
    const values = [now - 1, now + 1, window?.min, window?.max, ...[...perDevice.values()].flatMap(w => [w + 1, total - w])];
    return within(values, now).map(to => ({type: 'threshold', field, to}));
  });
  const others = [
    ...signers.flatMap(s => within([1, s.weight - 1, s.weight + 1, s.weight * 2, ...weights], s.weight)
      .map(to => ({type: 'weight', key: s.key, to}))),
    ...signers.filter((s, i) => owner.filter(d => d === owner[i]).length > 1).map(s => ({type: 'move', key: s.key})),
    ...within([1, ...weights], 0).map(weight => ({type: 'add', weight})),
  ];

  const found = [];
  for (const atom of [...thresholds, ...others]) {
    const edit = apply(base, atom);
    const fix = edit && verify(edit[0], [edit[1]]);
    if (fix) found.push(fix);
  }
  // Pairs only when single edits are scarce: a threshold change that follows
  // another edit, moved to the nearest value inside the new one-loss window.
  if (found.length < 3) {
    for (const atom of others) {
      const edit = apply(base, atom);
      if (!edit || !legal(edit[0])) continue;
      const span = windowFor(edit[0].snapshot, devicesOf(edit[0]));
      if (!span?.possible) continue;
      for (const field of fields) {
        const now = edit[0].snapshot.limits[field], to = Math.min(Math.max(now, span.min), span.max);
        if (to === now) continue;
        const next = apply(edit[0], {type: 'threshold', field, to});
        const fix = verify(next[0], [edit[1], next[1]]);
        if (fix) found.push(fix);
      }
    }
  }
  return found.sort((a, b) => a.changes.length - b.changes.length ||
    a.changes.reduce((n, c) => n + size(c), 0) - b.changes.reduce((n, c) => n + size(c), 0));
}
