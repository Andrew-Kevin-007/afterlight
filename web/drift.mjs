import {assess, compare, publicAddress} from './scenarios.mjs';
import {check} from './firewall.mjs';
import {rank, severities} from './shapes.mjs';

// Drift between a saved baseline and a fresh read of the same account. Every
// verdict is a scenarios.compare(), assess() or firewall.check() result; this
// file only maps those results to alerts. Baselines hold settings, never amounts.
const networks = ['public', 'test'];
const flagNames = ['auth_required', 'auth_revocable', 'auth_immutable', 'auth_clawback_enabled'];
const limitNames = ['low_threshold', 'med_threshold', 'high_threshold'];
const core = ['address', 'network', 'ledger', 'observed', 'other', 'limits', 'keys'];
const extra = ['format', 'version', 'special', 'flags', 'homeDomain', 'sponsoring', 'sponsored', 'assets'];
const special = {sha256_hash: /^X[A-Z2-7]{55}$/, preauth_tx: /^T[A-Z2-7]{55}$/, ed25519_signed_payload: /^P[A-Z2-7]{60,170}$/};
const keyless = new Set(['sha256_hash', 'preauth_tx']);
const exits = {info: 0, medium: 2, high: 3, critical: 4};
const flagsOf = ['authorized', 'maintain', 'clawback'];

const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const uint = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const byKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
const short = key => key.length > 12 ? key.slice(0, 4) + '…' + key.slice(-4) : key;
const idOf = a => a.pool ?? a.code + ':' + a.issuer;
const label = a => a.kind === 'pool' ? 'pool ' + short(a.pool) : a.code + ':' + short(a.issuer);

function exact(value, keys, what) {
  if (!plain(value) || Object.keys(value).sort().join() !== [...keys].sort().join()) throw Error(`Invalid ${what}.`);
  return value;
}
function list(value, max, what) {
  if (!Array.isArray(value) || value.length > max) throw Error(`Invalid ${what}.`);
  return value;
}
function unique(items, id, what) {
  if (new Set(items.map(id)).size !== items.length) throw Error(`Duplicate ${what}.`);
  return items;
}

/**
 * Validate a saved baseline: v2, or the v1 shape from policy.baseline(). Exact
 * key sets only. Returns a clean copy; a v1 copy has no `version` field.
 * @returns {import('./shapes.mjs').Baseline}
 */
export function parse(value) {
  const v2 = plain(value) && 'version' in value;
  exact(value, v2 ? [...core, ...extra] : core, 'baseline');
  if (v2 && (value.format !== 'afterlight-baseline' || value.version !== 2)) throw Error('Unsupported baseline version.');
  if (!networks.includes(value.network) || !Number.isSafeInteger(value.ledger) || value.ledger < 1 ||
      typeof value.observed !== 'string' || !(new Date(value.observed).getTime() >= 0) ||
      new Date(value.observed).toISOString() !== value.observed) throw Error('Invalid baseline metadata.');
  exact(value.limits, limitNames, 'thresholds');
  const keys = list(value.keys, 21, 'signer list').map(k => ({...exact(k, ['key', 'type', 'weight'], 'signer')}));
  const clean = {
    address: value.address, network: value.network, ledger: value.ledger, observed: value.observed, other: value.other,
    limits: Object.fromEntries(limitNames.map(n => [n, value.limits[n]])), keys,
  };
  assess(clean);
  if (!v2) return clean;

  const specials = unique(list(value.special, 20, 'special signer list').map(s => {
    exact(s, ['type', 'key', 'weight'], 'special signer');
    if (!Object.hasOwn(special, s.type) || typeof s.key !== 'string' || !special[s.type].test(s.key) || !uint(s.weight, 255) || !s.weight) {
      throw Error('Invalid special signer.');
    }
    return {type: s.type, key: s.key, weight: s.weight};
  }), s => s.key, 'special signer');
  exact(value.flags, flagNames, 'account flags');
  if (!flagNames.every(f => typeof value.flags[f] === 'boolean') || !uint(value.sponsoring, 2 ** 32 - 1) || !uint(value.sponsored, 2 ** 32 - 1)) {
    throw Error('Invalid account flags.');
  }
  const domain = value.homeDomain;
  if (domain !== null && (typeof domain !== 'string' || !domain || new TextEncoder().encode(domain).length > 32 || /[\x00-\x1f\x7f]/.test(domain))) {
    throw Error('Invalid home domain.');
  }
  if (specials.length !== clean.other) throw Error('Special signers do not match the account.');
  const assets = unique(list(value.assets, 1000, 'asset list').map(a => {
    exact(a, ['kind', 'code', 'issuer', 'pool', ...flagsOf], 'asset');
    const credit = a.kind === 'credit', pool = a.kind === 'pool';
    if (!(credit ? /^[A-Za-z0-9]{1,12}$/.test(a.code) && publicAddress(a.issuer) && a.pool === null
        : pool && a.code === null && a.issuer === null && typeof a.pool === 'string' && /^[0-9a-f]{64}$/.test(a.pool)) ||
        !flagsOf.every(f => typeof a[f] === 'boolean')) throw Error('Invalid asset.');
    return {kind: a.kind, code: a.code, issuer: a.issuer, pool: a.pool, authorized: a.authorized, maintain: a.maintain, clawback: a.clawback};
  }), idOf, 'asset');
  return {
    format: 'afterlight-baseline', version: 2, ...clean, special: specials,
    flags: Object.fromEntries(flagNames.map(f => [f, value.flags[f]])), homeDomain: domain,
    sponsoring: value.sponsoring, sponsored: value.sponsored, assets,
  };
}

/**
 * Build a v2 baseline from network.mjs inspect() output. Balances, limits and
 * sponsors are dropped; only settings and trustline identities are kept.
 * @returns {import('./shapes.mjs').Baseline}
 */
export function snapshot(info) {
  const held = info?.holdings;
  if (!Array.isArray(info?.keys) || !Array.isArray(held?.special) || !Array.isArray(held.balances) || !plain(info.limits)) {
    throw Error('Incomplete account details.');
  }
  return parse({
    format: 'afterlight-baseline', version: 2,
    address: info.address, network: info.network, ledger: info.ledger, observed: info.observed,
    keys: info.keys.map(({key, type, weight}) => ({key, type, weight})).sort(byKey), other: info.other,
    limits: Object.fromEntries(limitNames.map(n => [n, info.limits[n]])),
    special: held.special.map(({type, key, weight}) => ({type, key, weight})).sort(byKey),
    flags: held.flags, homeDomain: held.homeDomain ?? null, sponsoring: held.sponsoring, sponsored: held.sponsored,
    assets: held.balances.filter(b => b.kind !== 'native').map(b => ({
      kind: b.kind, code: b.code, issuer: b.issuer, pool: b.pool, authorized: b.authorized, maintain: b.maintain, clawback: b.clawback,
    })).sort((a, b) => idOf(a) < idOf(b) ? -1 : 1),
  });
}

// Keyed set difference: ids only in `a`, only in `b`, and in both with a different value.
function delta(a, b, id) {
  const before = new Map(a.map(x => [id(x), x])), after = new Map(b.map(x => [id(x), x]));
  return {
    removed: [...before].filter(([k]) => !after.has(k)).map(([, x]) => x),
    added: [...after].filter(([k]) => !before.has(k)).map(([, x]) => x),
    changed: [...after].filter(([k, x]) => before.has(k) && JSON.stringify(before.get(k)) !== JSON.stringify(x)).map(([k, x]) => [before.get(k), x]),
  };
}

// Reason codes from firewall.check() mapped to severities and drift wording
// (the firewall words them for a proposal). Held keys are every baseline
// signer, so `authority` means the baseline signers have lost control.
const verbs = {low: 'send any transaction from this account', payments: 'make payments', changes: 'change keys'};
const count = n => `${n} device${n > 1 ? 's' : ''}`;
const structure = {
  unreachable: r => ['critical', 'unreachable', `Now no set of signers can ${verbs[r.action]}.`],
  authority: r => ['critical', 'control-lost', `The baseline signers together can no longer ${verbs[r.action]}.`],
  'single-point': (r, who) => r.kind === 'attack'
    ? ['critical', 'single-point', `Stealing ${who} alone would now let an attacker ${verbs[r.action]}.`]
    : ['high', 'single-point', `Losing ${who} alone would now stop the team being able to ${verbs[r.action]}.`],
  attackers: r => ['high', 'attackers', r.from === null
    ? `An attacker with ${count(r.to)} could now ${verbs[r.action]}; before, no devices were enough.`
    : `An attacker now needs only ${count(r.to)} to ${verbs[r.action]}, down from ${r.from}.`],
  order: () => ['high', 'order', 'Payments now need more weight than key changes. Anyone who can change keys can add a signer and pay.'],
  unmodelled: r => ['high', 'unmodelled', `${r.count} signer${r.count > 1 ? 's' : ''} of a kind the model cannot judge (hash, ` +
    'pre-authorized transaction or signed payload) were added.'],
  'too-large': () => ['info', 'too-large', 'More than 12 devices: single points and attacker counts were not checked.'],
};

/**
 * Compare a saved baseline with the account as read now. Throws when the
 * account or network differ, or when the current read is older than the baseline.
 * @param {number[]} [devices] Device of each baseline signer, ordered like assess(baseline).signers.
 * @returns {import('./shapes.mjs').DriftReport}
 */
export function diff(baseline, current, devices) {
  const was = parse(baseline), now = parse(current);
  if (now.version !== 2) throw Error('The current account state must be a full snapshot.');
  const moved = compare(was, now);
  if (now.ledger < was.ledger) throw Error('Horizon returned an older account version. Try again later.');
  const alerts = [];
  const add = (code, severity, text, subject, before, after) =>
    alerts.push({code, severity, text, ...(subject !== undefined && {subject}), ...(before !== undefined && {before}), ...(after !== undefined && {after})});

  const effect = {before: assess(was), after: assess(now)};
  const sole = which => effect[which].signers.find(s => s.master)?.alone.changes === true;
  for (const {key, before, after} of moved.signers) {
    const name = short(key);
    if (key === was.address) {
      // Critical only when the change gave the master key sole control; a key that already had it stays high.
      const gained = sole('after') && !sole('before');
      add('master-weight', gained ? 'critical' : 'high', gained
        ? `The account's own key now has weight ${after} and can change keys alone.`
        : `The account's own key weight changed from ${before ?? 0} to ${after ?? 0}` +
          (sole('after') ? ' and it can still change keys alone.' : '.'), key, before, after);
    } else if (before === null) add('signer-added', 'high', `Signer ${name} was added with weight ${after}.`, key, before, after);
    else if (after === null) add('signer-removed', 'high', `Signer ${name} was removed (weight was ${before}).`, key, before, after);
    else add('signer-weight', 'high', `Signer ${name} weight changed from ${before} to ${after}.`, key, before, after);
  }
  for (const {action, before, after} of moved.thresholds) {
    const required = which => effect[which][action].required;
    const real = required('before') !== required('after');
    const fell = real && action !== 'low' && (effect.after[action].minimum ?? Infinity) < (effect.before[action].minimum ?? Infinity);
    if (after < before) {
      add('threshold-lowered', fell ? 'critical' : real ? 'high' : 'info', `The ${action} threshold fell from ${before} to ${after}` +
        (fell ? ', so fewer signers can act.' : real ? '.' : ' with no effect (0 counts as 1).'), action, before, after);
    } else add('threshold-raised', 'info', `The ${action} threshold rose from ${before} to ${after}.`, action, before, after);
  }

  if (was.version === undefined) {
    if (moved.other.before !== moved.other.after) {
      const more = moved.other.after > moved.other.before;
      // A v1 baseline only counted special signers, so any of them may have been keyless already.
      // Critical only when more keyless signers exist now than special signers of any kind before.
      const keyed = now.special.filter(s => keyless.has(s.type)).length > moved.other.before;
      add(more ? 'special-added' : 'special-removed', more && keyed ? 'critical' : 'high',
        `${Math.abs(moved.other.after - moved.other.before)} ${more ? 'more' : 'fewer'} hash, pre-authorized or signed-payload signers than the baseline.`,
        undefined, moved.other.before, moved.other.after);
    }
    add('baseline-v1', 'info', 'This baseline predates asset, flag and special-signer tracking, so those were not compared. Save a new baseline.');
  } else {
    const signers = delta(was.special, now.special, s => s.key);
    for (const s of signers.added) {
      add('special-added', keyless.has(s.type) ? 'critical' : 'high',
        `A ${s.type.replaceAll('_', ' ')} signer ${short(s.key)} was added with weight ${s.weight}.`, s.key, undefined, s);
    }
    for (const s of signers.removed) add('special-removed', 'high', `The ${s.type.replaceAll('_', ' ')} signer ${short(s.key)} was removed.`, s.key, s);
    for (const [a, b] of signers.changed) {
      add('special-weight', 'high', `The ${b.type.replaceAll('_', ' ')} signer ${short(b.key)} changed weight from ${a.weight} to ${b.weight}.`, b.key, a.weight, b.weight);
    }
    for (const f of flagNames) {
      if (was.flags[f] !== now.flags[f]) add('issuer-flag', 'high', `Account flag ${f} changed from ${was.flags[f]} to ${now.flags[f]}.`, f, was.flags[f], now.flags[f]);
    }
    const assets = delta(was.assets, now.assets, idOf);
    for (const a of assets.added) add('trustline-added', 'medium', `Trustline to ${label(a)} was added.`, idOf(a), undefined, a);
    for (const a of assets.removed) add('trustline-removed', 'medium', `Trustline to ${label(a)} was removed.`, idOf(a), a);
    for (const [a, b] of assets.changed) {
      add('trustline-auth', 'medium', `Authorization or clawback on ${label(b)} changed.`, idOf(b),
        Object.fromEntries(flagsOf.map(f => [f, a[f]])), Object.fromEntries(flagsOf.map(f => [f, b[f]])));
    }
    if (was.homeDomain !== now.homeDomain) {
      add('home-domain', 'medium', `Home domain changed from ${was.homeDomain ?? 'none'} to ${now.homeDomain ?? 'none'}.`, undefined, was.homeDomain, now.homeDomain);
    }
    for (const f of ['sponsoring', 'sponsored']) {
      if (was[f] !== now[f]) add('sponsorship', 'medium', `Number of entries ${f} changed from ${was[f]} to ${now[f]}.`, f, was[f], now[f]);
    }
  }

  const result = check(was, now, devices, effect.before.signers.map(s => s.key));
  // The firewall names devices; resolve each to the current keys on it.
  const device = new Map(effect.before.signers.map((s, i) => [s.key, devices?.[i] ?? i]));
  for (const {key, device: d} of result.placed) device.set(key, d);
  for (const r of result.reasons) {
    const keys = r.device === undefined ? [] : effect.after.signers.filter(s => device.get(s.key) === r.device).map(s => s.key);
    const who = keys.length === 1 ? 'signer ' + short(keys[0]) : 'the device holding ' + keys.map(short).join(' and ');
    const [severity, name, text] = structure[r.code](r, who);
    if (r.code === 'single-point') add('structure:' + name, severity, text, keys.join(', '), undefined, {action: r.action, kind: r.kind, device: r.device});
    else add('structure:' + name, severity, text, r.action, r.from, r.to ?? r.count);
  }
  alerts.sort((a, b) => rank(b.severity) - rank(a.severity));
  return {
    format: 'afterlight-drift', version: 1, address: now.address, network: now.network,
    baseline: {ledger: was.ledger, observed: was.observed, version: was.version ?? 1},
    current: {ledger: now.ledger, observed: now.observed},
    severity: alerts[0]?.severity ?? null, alerts,
  };
}

/** Process exit code for a report severity. Codes 1, 5 and 6 are reserved for the CLI (drill/watch.mjs). */
export function exitCode(severity) {
  if (severity === null) return 0;
  if (!severities.includes(severity)) throw Error('Unknown severity.');
  return exits[severity];
}
