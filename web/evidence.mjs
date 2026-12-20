import {assess, publicAddress} from './scenarios.mjs';
import {due} from './drills.mjs';
import {compiled, disclaimer, rubric, score} from './readiness.mjs';

// Evidence report: the compiler's verdicts, the readiness rubric and the
// supporting records, as one exportable document with a SHA-256 hash. The hash
// proves the export is unchanged, not who made it. Settings only: no balances,
// no amounts, no prices. Signer keys appear as ordinals; the account address
// appears only when the caller opts in. Everything here stays on the device.
const networks = new Set(['public', 'test']);
const networkNames = {public: 'Public network', test: 'Testnet'};
const verdicts = new Set(['allow', 'warn', 'block']);
const levels = new Set(['warn', 'block']);
const severities = new Set(['info', 'medium', 'high', 'critical']);
const origins = new Set([null, 'local', 'imported']);
const thresholds = {med_threshold: 'payment threshold', high_threshold: 'key-change threshold'};
const verbs = {payments: 'make payments', changes: 'change keys'};
const maxFixes = 3, maxFirewall = 20, maxReasons = 20, maxAlerts = 50, maxScenarios = 20;
// Codes are lowercase slugs; drift structure codes carry one namespace colon, as in structure:single-point.
const slug = /^[a-z][a-z0-9-]{0,39}(?::[a-z][a-z0-9-]{0,39})?$/;
const hex = /^[0-9a-f]{64}$/;
const isoTime = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
const bad = what => Error(`Invalid ${what}.`);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const bool = (o, names, what) => {
  if (!record(o) || !names.every(n => typeof o[n] === 'boolean')) throw bad(what);
  return Object.fromEntries(names.map(n => [n, o[n]]));
};
// Free text from other modules (alert and reason sentences) can carry keys, domains and
// asset labels, so only their codes, levels and counts are exported, never their text.
const code = (v, what) => {
  if (typeof v !== 'string' || !slug.test(v)) throw bad(what);
  return v;
};
const count = (v, what) => {
  if (!Number.isSafeInteger(v) || v < 1) throw bad(what);
  return v;
};
const stamp = (v, what) => {
  if (!isoTime(v)) throw bad(what);
  return v;
};

/** Canonical JSON: keys sorted at every depth, no whitespace, finite numbers, no undefined. */
export function canonical(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw Error('Only finite numbers can be hashed.');
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (typeof v !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) {
    throw Error('Only plain JSON values can be hashed.');
  }
  return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

/** SHA-256 hex of the canonical report without its own hash field. */
export async function hash(report) {
  const body = {...report};
  delete body.hash;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(body)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyReport(report) {
  if (!record(report) || report.format !== 'afterlight-evidence' || report.version !== 1 || !hex.test(report.hash)) return false;
  try { return report.hash === await hash(report); } catch { return false; }
}

const structureView = r => r.tooLarge ? {tooLarge: true} : {
  devices: r.devices.length,
  ...Object.fromEntries(['payments', 'changes'].map(a => [a, {
    survives: r[a].survives, attackers: r[a].attackers,
    singleLossPoints: r[a].singlePoints.lockout.length, singleTheftPoints: r[a].singlePoints.attack.length,
  }])),
};

function fixWords(fix, signers) {
  if (!Array.isArray(fix?.changes) || !Array.isArray(fix.resolves)) throw bad('fix');
  const who = key => {
    const i = signers.findIndex(s => s.key === key);
    return i < 0 ? 'a new signer' : `signer ${i + 1}`;
  };
  const num = (...n) => n.every(Number.isInteger);
  return {
    changes: fix.changes.map(c => {
      if (c?.type === 'threshold' && Object.hasOwn(thresholds, c.field) && num(c.from, c.to)) {
        return `Change the ${thresholds[c.field]} from ${c.from} to ${c.to}.`;
      }
      if (c?.type === 'weight' && num(c.from, c.to)) return `Change the weight of ${who(c.key)} from ${c.from} to ${c.to}.`;
      if (c?.type === 'move') return `Move ${who(c.key)} to a device of its own.`;
      if (c?.type === 'add' && num(c.weight)) return `Add a signer of weight ${c.weight} on a device of its own, replacing the placeholder key.`;
      throw bad('fix');
    }),
    resolves: fix.resolves.map(r => {
      if (!Object.hasOwn(verbs, r?.action) || !['attack', 'lockout'].includes(r.kind)) throw bad('fix');
      return r.kind === 'attack' ? `One stolen device alone could no longer ${verbs[r.action]}.`
        : `Losing one device would no longer stop the team being able to ${verbs[r.action]}.`;
    }),
  };
}

function firewallView(decisions) {
  if (!Array.isArray(decisions)) throw bad('firewall record');
  return decisions.slice(-maxFirewall).map(d => {
    if (!verdicts.has(d?.verdict) || !Array.isArray(d.reasons) || d.reasons.length > maxReasons) throw bad('firewall record');
    return {verdict: d.verdict, reasons: d.reasons.map(r => {
      if (!levels.has(r?.level)) throw bad('firewall record');
      return {level: r.level, code: code(r.code, 'firewall record')};
    })};
  });
}

function attestationView(list, signers) {
  return list.map(f => {
    if (!(f.ageDays === null || Number.isFinite(f.ageDays)) || !origins.has(f.origin)) throw bad('attestation record');
    return {signer: signers.findIndex(s => s.key === f.signer) + 1, weight: f.weight, status: f.status,
      issued: f.issued === null ? null : stamp(f.issued, 'attestation record'), ageDays: f.ageDays, origin: f.origin};
  });
}

// Ledger numbers are kept only with the account opt-in: a last-modified ledger finds the account's own operations.
function driftView(report, account) {
  const {baseline: from, current: to, alerts} = report;
  if (!record(report) || !record(from) || !record(to) || !Array.isArray(alerts)) throw bad('drift report');
  const what = 'drift report', ledger = v => (count(v, what), account ? v : null);
  return {severity: report.severity,
    baseline: {ledger: ledger(from.ledger), observed: stamp(from.observed, what), version: count(from.version, what)},
    current: {ledger: ledger(to.ledger), observed: stamp(to.observed, what)}, alertCount: alerts.length,
    alerts: alerts.slice(0, maxAlerts).map(a => {
      if (!severities.has(a?.severity)) throw bad(what);
      return {code: code(a.code, what), severity: a.severity};
    })};
}

function orgView(org) {
  if (!Array.isArray(org.scenarios) || org.scenarios.length > maxScenarios) throw bad('organisation summary');
  return {unmapped: org.unmapped.length, departedActive: org.departedActive.length,
    scenarios: org.scenarios.map(s => {
      if (!['departed', 'stale'].includes(s?.kind) || !Array.isArray(s.keys)) throw bad('organisation summary');
      return {kind: s.kind, keys: s.keys.length, team: bool(s.team, ['low', 'payments', 'changes'], 'organisation summary'),
        alone: bool(s.alone, ['payments', 'changes'], 'organisation summary')};
    })};
}

const drillView = (state, now) => ({
  every: state.every, ...due(state, now),
  entries: state.entries.map(e => ({at: e.at, status: e.status, refused: e.refused,
    receipts: e.receipts.map(({hash: id, ledger}) => ({hash: id, ledger}))})),
});

/**
 * Builds the report. compile() runs here, so it can never carry a stale verdict.
 * @param {{baseline:object,devices?:number[],org?:object,fixes?:object[],firewall?:object[],drills?:object,
 *   attestations?:object[],drift?:object,options?:{account?:boolean,names?:boolean},now?:number}} input
 *   baseline: a saved public or testnet baseline; org: an OrgSummary; fixes: fixes() results; firewall: check()
 *   results; drills: drill log state; attestations: Freshness[]; drift: a DriftReport; now: milliseconds.
 * @returns {Promise<object>} An afterlight-evidence report, hash included.
 */
export async function build(input) {
  if (!record(input?.baseline)) throw Error('A baseline is required.');
  const {baseline, org, fixes, firewall, drills, attestations, drift, options = {}, now = Date.now()} = input;
  const {account = false, names = false} = options;
  if (typeof account !== 'boolean' || names !== false) throw Error('Account must be true or false, and person labels are not exported.');
  if (!networks.has(baseline.network) || !Number.isSafeInteger(baseline.ledger) || baseline.ledger < 1) {
    throw Error('Evidence needs a baseline read from the public network or testnet.');
  }
  if (!Number.isFinite(now)) throw Error('Invalid time.');
  if (fixes !== undefined && !Array.isArray(fixes)) throw bad('fix');
  const driftSection = drift ? driftView(drift, account) : null;
  const found = compiled(input);
  const readiness = score({...input, now}, found);
  const verdict = assess(baseline), master = verdict.signers.find(s => s.master);
  const sections = {
    signers: {count: verdict.signers.length, totalWeight: verdict.totalWeight, unmodelled: verdict.other,
      thresholds: {low: verdict.low.threshold, payments: verdict.payments.threshold, changes: verdict.changes.threshold},
      masterAloneChangesKeys: master ? master.alone.changes : null},
    structure: found.source === 'none' ? {basis: 'not provided', loss: null, theft: null}
      : {basis: found.source === 'organisation' ? 'organisation map' : 'review device map',
        loss: structureView(found.loss), theft: structureView(found.theft)},
    fixes: fixes?.slice(0, maxFixes).map(f => fixWords(f, verdict.signers)) ?? null,
    firewall: firewall ? firewallView(firewall) : null,
    drills: drills ? drillView(drills, now) : null,
    attestations: attestations ? attestationView(attestations, verdict.signers) : null,
    drift: driftSection,
    org: org ? orgView(org) : null,
  };
  const gaps = Array.isArray(org?.unmapped) ? org.unmapped.length : 0;
  const labels = [
    found.source === 'none' ? 'No device map or organisation map was provided: the structure criteria earned nothing.'
      : found.source === 'organisation' ? '[SIMULATED CAPABILITY] Organisation map: people, devices and locations are labels the team entered, not observed.'
      : '[SIMULATED CAPABILITY] Device map: which signer keys share a device is as the team entered it, not observed.',
    ...(gaps ? [`The organisation map was not used for structure: ${gaps} signer key${gaps === 1 ? ' has' : 's have'} no recorded holder.`] : []),
    ...(account ? [] : ['Without the account address, ledger numbers are left out. Structural settings (signer count, weights and thresholds) can still identify an account.']),
    ...(sections.drills?.entries.length ? ['[DRILL KEY] Drill receipts are testnet rehearsal evidence with disposable keys, not mainnet recovery.'] : []),
    ...(sections.fixes?.length ? ['[SIMULATED CAPABILITY] Fix plans are proposals checked by the compiler; none was signed or submitted.'] : []),
  ];
  const body = {format: 'afterlight-evidence', version: 1, generated: new Date(now).toISOString(),
    account: account ? baseline.address : null, network: baseline.network, ledger: account ? baseline.ledger : null,
    sections, readiness, labels, disclaimer};
  return {...body, hash: await hash(body)};
}

// Facts a badge or index entry may carry, every one checked against a strict pattern.
function facts(report, options = {}) {
  const {account = false} = options;
  const r = report?.readiness;
  if (typeof account !== 'boolean') throw Error('Account must be true or false.');
  if (report?.format !== 'afterlight-evidence' || report.version !== 1 || r?.rubric !== rubric || r.max !== 100 ||
      !Number.isInteger(r.score) || r.score < 0 || r.score > 100 || !networks.has(report.network) || !hex.test(report.hash) ||
      !isoTime(report.generated)) throw bad('evidence report');
  if (account && !publicAddress(report.account)) throw Error('This report does not include an account address.');
  return {rubric, score: r.score, network: report.network, date: report.generated.slice(0, 10),
    hash: report.hash, ...(account && {account: report.account})};
}

/** A fixed-template SVG with only the facts above and no free text. The network word comes from a fixed set. */
export function badge(report, options) {
  const f = facts(report, options), short = f.account && `${f.account.slice(0, 4)}…${f.account.slice(-4)}`;
  const where = networkNames[f.network];
  const note = `Afterlight readiness ${f.score} out of 100, self-assessed, ${where}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="${short ? 124 : 110}" viewBox="0 0 280 ${short ? 124 : 110}" role="img" aria-label="${note}">` +
    `<title>${note}</title><rect x=".5" y=".5" width="279" height="${short ? 123 : 109}" rx="10" fill="#fff" stroke="#d8d8d4"/>` +
    '<text x="20" y="30" font-family="Inter,Arial,sans-serif" font-size="12" fill="#666660">Afterlight readiness · Self-assessed</text>' +
    `<text x="20" y="74" font-family="Inter,Arial,sans-serif" font-size="40" font-weight="650" fill="#252525">${f.score}` +
    '<tspan font-size="16" font-weight="400" fill="#666660"> / 100</tspan></text>' +
    `<text x="260" y="74" text-anchor="end" font-family="Inter,Arial,sans-serif" font-size="12" fill="#666660">${where}</text>` +
    `<text x="20" y="98" font-family="monospace" font-size="10" fill="#666660">${f.rubric} · ${f.date} · ${f.hash.slice(0, 8)}</text>` +
    (short ? `<text x="20" y="114" font-family="monospace" font-size="10" fill="#666660">${short}</text>` : '') + '</svg>';
}

/** For export only: there is no registry and no server. */
export function indexEntry(report, options) {
  const f = facts(report, options);
  return {format: 'afterlight-index-entry', version: 1, rubric: f.rubric, score: f.score, network: f.network,
    date: f.date, reportHash: f.hash, ...(f.account && {account: f.account})};
}
