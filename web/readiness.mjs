import {assess} from './scenarios.mjs';
import {compile} from './compiler.mjs';
import {due} from './drills.mjs';
import {rank} from './shapes.mjs';

// Readiness rubric v1: 100 points over nine criteria, each with the source it
// read and why it earned its points. Structure verdicts come from compile() and
// assess(); this file only counts them. Input that was not provided earns
// nothing and is never assumed. A transparent checklist, not an assessment.
export const rubric = 'readiness-v1';
export const disclaimer = 'Self-assessed rubric. Not an audit, certification, insurance assessment or financial advice.';
const actions = ['payments', 'changes'];
const verbs = {payments: 'make payments', changes: 'change keys'};
// id: [points, label, source]
const spec = {
  'no-single-theft': [25, 'No single stolen device can pay or change keys', 'compiler'],
  'survives-one-loss': [15, 'The team survives losing any one device', 'compiler'],
  'master-limited': [5, 'The master key cannot change keys alone', 'chain'],
  'all-modelled': [5, 'Every signer is a modelled key', 'chain'],
  'drill-current': [15, 'A testnet recovery rehearsal passed within its schedule', 'drill-log'],
  'attested': [15, 'Signers recently proved they hold their keys', 'attestation'],
  'org-mapped': [5, 'Every signer key has a named holder', 'self-reported'],
  'no-departed': [5, 'No signer key sits with someone who left', 'self-reported'],
  'drift-clear': [10, 'No high or critical change since the saved baseline', 'chain'],
};
// 'claimed' is an imported record whose date the signer chose: it earns nothing.
const statuses = new Set(['fresh', 'stale', 'missing', 'claimed']);
const severities = new Set([null, 'info', 'medium', 'high', 'critical']);
const met = (id, why) => ['met', spec[id][0], why];
const lacking = why => ['missing', 0, why];
const absent = why => ['not-provided', 0, why];
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const date = iso => iso.slice(0, 10);
const day = 86400000;
// A baseline saved moments ago is compared with itself; only one that stood for a week shows anything.
const settledDays = 7;
const isoTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

/**
 * Compiled verdicts for the device partitions the criteria read: the
 * organisation's loss and theft domains when every signer key has a holder,
 * else the review's device map. With neither, nothing is compiled: one device
 * per signer would be an assumption, and so would treating unmapped keys as apart.
 */
export function compiled({baseline, devices, org}) {
  assess(baseline);
  if (Array.isArray(org?.unmapped) && !org.unmapped.length) return {source: 'organisation', loss: compile(baseline, org.loss), theft: compile(baseline, org.theft)};
  if (devices == null) return {source: 'none'};
  return {source: 'review', loss: compile(baseline, devices), theft: compile(baseline, devices)};
}

// An action nobody can reach has no single points, which would look like a pass.
function structure(id, result, source, usable) {
  if (source === 'none') return absent('No device map or organisation map was provided.');
  const attack = id === 'no-single-theft', kind = attack ? 'attack' : 'lockout';
  const map = source === 'organisation' ? 'the organisation map' : 'the device map from this review';
  if (!usable) return lacking('Payments or key changes cannot be authorized by any set of keys, so nothing was credited.');
  if (result.tooLarge) return absent('More than 12 devices: single points were not checked.');
  const hits = actions.filter(a => result[a].singlePoints[kind].length).map(a => verbs[a]);
  if (!hits.length) {
    return met(id, `Using ${map}, ${attack ? 'no single stolen device could pay or change keys.'
      : 'no single lost device stops the team paying or changing keys.'}`);
  }
  return lacking(`Using ${map}, ${attack ? `one stolen device alone could ${hits.join(' and ')}.`
    : `losing one device alone would stop the team being able to ${hits.join(' and ')}.`}`);
}

function attested(snapshot, freshness) {
  const active = new Map(assess(snapshot).signers.map(s => [s.key, s.weight]));
  const seen = new Set();
  for (const f of Array.isArray(freshness) ? freshness : [null]) {
    if (!active.has(f?.signer) || active.get(f.signer) !== f.weight || !statuses.has(f.status) || seen.has(f.signer)) {
      throw Error('Attestation list does not match this account.');
    }
    seen.add(f.signer);
  }
  const total = [...active.values()].reduce((n, w) => n + w, 0);
  const good = freshness.filter(f => f.status === 'fresh').reduce((n, f) => n + f.weight, 0);
  // Full points only when every active weight is fresh, so rounding never hides a lapsed signer.
  const full = spec.attested[0], earned = !total ? 0 : good === total ? full : Math.min(full - 1, Math.round(full * good / total));
  return [earned === full ? 'met' : earned ? 'partial' : 'missing', earned,
    `${good} of ${total} signing weight has a fresh attestation.`];
}

// Drills run on testnet with disposable keys. They show the team can run the procedure, not that this
// account's keys recover, so a public-network account earns at most 5 and nothing once overdue.
function drilled(state, now, network) {
  const {last, next, overdue} = due(state, now);
  const what = 'testnet rehearsal with disposable keys';
  if (!last) return lacking('No passing testnet rehearsal is logged.');
  if (network === 'public') {
    return overdue ? lacking(`The last passing ${what} was ${date(last)} and is overdue.`)
      : ['partial', 5, `The last passing ${what} was ${date(last)}; it is not a recovery of this account, so it earns at most 5.`];
  }
  if (!overdue) return met('drill-current', `The last passing ${what} was ${date(last)}; the next is due ${date(next)}.`);
  return ['partial', 5, `The last passing ${what} was ${date(last)} and is overdue.`];
}

function drifted(snapshot, report, now) {
  if (report?.format !== 'afterlight-drift' || report.address !== snapshot.address ||
      report.network !== snapshot.network || !severities.has(report.severity) || !Array.isArray(report.alerts) ||
      !isoTime(report.baseline?.observed) || ![1, 2].includes(report.baseline.version)) {
    throw Error('The drift report does not match this account.');
  }
  const worst = report.alerts.reduce((w, a) => Math.max(w, rank(a?.severity)), -1);
  if (worst !== (report.severity === null ? -1 : rank(report.severity)) || report.alerts.some(a => rank(a?.severity) < 0)) {
    throw Error('The drift report severity does not match its alerts.');
  }
  const {severity} = report;
  const age = Math.max(0, Math.floor((now - Date.parse(report.baseline.observed)) / day));
  const since = `since the baseline saved ${date(report.baseline.observed)} (${plural(age, 'day')} ago)`;
  if (severity === 'high' || severity === 'critical') return lacking(`A ${severity} change was found ${since}.`);
  if (severity === 'medium') return ['partial', 5, `A medium change was found ${since}.`];
  if (report.baseline.version === 1) {
    return ['partial', 5, `No high or critical change ${since}, but assets, flags and special signers were not compared. Save a new baseline.`];
  }
  if (now - Date.parse(report.baseline.observed) < settledDays * day) {
    return ['partial', 5, `No high or critical change ${since}, which is too recent to show the account stayed unchanged; full credit after ${settledDays} days.`];
  }
  return met('drift-clear', `No high or critical change ${since}.`);
}

function mapped(org) {
  if (!Array.isArray(org?.unmapped) || !Array.isArray(org.departedActive)) throw Error('Invalid organisation summary.');
  const gap = org.unmapped.length, gone = org.departedActive.length;
  return {
    'org-mapped': gap ? lacking(`${plural(gap, 'signer key')} with no named holder.`)
      : met('org-mapped', 'Every signer key has a named holder.'),
    // A key with no recorded holder may sit with someone who left, so nobody leaving cannot be credited yet.
    'no-departed': gone ? lacking(`${plural(gone, 'signer key')} held by someone who left.`)
      : gap ? absent(`${plural(gap, 'signer key')} with no named holder, so departures cannot be ruled out.`)
      : met('no-departed', 'No signer key is held by someone who left.'),
  };
}

/**
 * @param {{baseline:object,devices?:number[],org?:object,drills?:object,attestations?:object[],drift?:object|null,now?:number}} input
 *   baseline: a review snapshot or v2 baseline; devices: the review's device map; org: an OrgSummary;
 *   drills: the drill log state; attestations: Freshness[]; drift: a DriftReport; now: milliseconds.
 * @param {ReturnType<typeof compiled>} [found] Verdicts already compiled for this input.
 * @returns {{rubric:'readiness-v1',score:number,max:100,criteria:object[],disclaimer:string}}
 */
export function score(input, found) {
  if (!input?.baseline) throw Error('A baseline is required.');
  const {baseline, org, drills, attestations, drift, now = Date.now()} = input;
  if (!Number.isFinite(now)) throw Error('Invalid time.');
  const verdict = assess(baseline);
  const usable = verdict.payments.canAuthorize && verdict.changes.canAuthorize;
  const {source, loss, theft} = found ?? compiled(input);
  const master = verdict.signers.find(s => s.master);
  const rows = {
    'no-single-theft': structure('no-single-theft', theft, source, usable),
    'survives-one-loss': structure('survives-one-loss', loss, source, usable),
    'master-limited': master?.alone.changes ? lacking('The master key alone can change every signer.')
      : met('master-limited', master ? 'The master key needs other signers to change keys.' : 'The master key is disabled.'),
    'all-modelled': verdict.other ? lacking(`${plural(verdict.other, 'signer')} of other kinds are not modelled.`)
      : met('all-modelled', 'No signers of other kinds were recorded.'),
    'drill-current': drills ? drilled(drills, now, baseline.network) : absent('No drill log was provided.'),
    'attested': attestations ? attested(baseline, attestations) : absent('No attestations were provided.'),
    'drift-clear': drift ? drifted(baseline, drift, now) : absent('No saved baseline was compared.'),
    ...(org ? mapped(org) : {
      'org-mapped': absent('No organisation map was provided.'),
      'no-departed': absent('No organisation map was provided.'),
    }),
  };
  const criteria = Object.entries(spec).map(([id, [weight, label, origin]]) => {
    const [status, earned, why] = rows[id];
    return {id, label, weight, earned, status, why, source: origin};
  });
  return {rubric, score: criteria.reduce((n, c) => n + c.earned, 0), max: 100, criteria, disclaimer};
}
