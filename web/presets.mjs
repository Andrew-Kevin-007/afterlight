import {customPolicy} from './policy.mjs';
import {compile} from './compiler.mjs';
import {domains} from './org.mjs';
import {assess} from './scenarios.mjs';
import {rank} from './shapes.mjs';

// Vertical starting points. Each template is a fictional-key policy that compile() has
// to find free of single points (the tests assert it); the emphasis only decides which
// readiness-v1 criteria the UI shows first and never changes a point.
const holder = (role, device, location, backup) => ({role, device, location, ...backup && {backup}});
const risk = (code, text, severity = 'medium') => ({code, severity, text});
const presets = [
  {id: 'anchor-issuer', label: 'Anchor or issuer', policy: {weights: [1, 1, 1, 1, 1], low: 2, med: 3, high: 4},
    holders: [holder('Operations lead', 'Hardware key A', 'Office safe', 'Bank box'), holder('Finance lead', 'Hardware key B', 'Finance office'),
      holder('Compliance officer', 'Hardware key C', 'Compliance office'), holder('Engineering lead', 'Hardware key D', 'Engineering office'),
      holder('Executive sponsor', 'Hardware key E', 'Executive office')],
    emphasis: ['no-single-theft', 'drift-clear', 'master-limited'],
    risks: [risk('issuance-control', 'A misconfigured issuance account can mean losing control of the asset.', 'high'),
      risk('revocable-flags', 'Revocable or clawback flags put holders\' trustlines in reach of whoever controls key changes.')],
    evidence: {account: true}},
  {id: 'grant-program', label: 'Grant program', policy: {weights: [1, 1, 1, 1], low: 1, med: 2, high: 3},
    holders: [holder('Program director', 'Hardware key A', 'Director office'), holder('Finance lead', 'Hardware key B', 'Finance office'),
      holder('Board member', 'Hardware key C', 'Board member home'), holder('Operations lead', 'Hardware key D', 'Operations office')],
    emphasis: ['no-single-theft', 'survives-one-loss', 'attested'],
    risks: [risk('one-person-moves-funds', 'The program should show that no one person can move the funds.'),
      risk('signer-disappears', 'The program should show that funds still move if a signer disappears.')],
    evidence: {account: true}},
  {id: 'protocol-treasury', label: 'Protocol treasury', policy: {weights: [1, 1, 1, 1, 1], low: 1, med: 3, high: 4},
    holders: [holder('Core contributor 1', 'Hardware key A', 'Contributor 1 home'), holder('Core contributor 2', 'Hardware key B', 'Contributor 2 home'),
      holder('Core contributor 3', 'Hardware key C', 'Contributor 3 home'), holder('Foundation delegate', 'Hardware key D', 'Foundation office'),
      holder('Community delegate', 'Hardware key E', 'Community delegate home')],
    emphasis: ['no-departed', 'attested', 'drill-current'],
    risks: [risk('assembled-early', 'Signer sets are often assembled early and people leave.'),
      risk('departed-holders', 'A key kept by someone who left is a hidden loss and theft risk.', 'high')],
    evidence: {account: true}},
  {id: 'family-office', label: 'Family office', policy: {weights: [2, 1, 1, 1], low: 1, med: 3, high: 3},
    holders: [holder('Principal', 'Hardware key A', 'Principal home', 'Family safe'), holder('Spouse or partner', 'Hardware key B', 'Partner home'),
      holder('Trusted advisor', 'Hardware key C', 'Advisor office'), holder('Family lawyer', 'Hardware key D', 'Law office')],
    emphasis: ['survives-one-loss', 'org-mapped', 'no-departed'],
    risks: [risk('succession', 'Succession and staff turnover decide whether the funds stay reachable.'),
      risk('public-badge', 'A public readiness badge would reveal the account; evidence stays private.', 'info')],
    evidence: {account: false}},
];
const byId = new Map(presets.map(p => [p.id, p]));
const find = id => {
  if (!byId.has(id)) throw Error('Unknown preset.');
  return byId.get(id);
};

/** @returns {import('./shapes.mjs').Preset[]} Copies. */
export const list = () => structuredClone(presets);
/** @returns {import('./shapes.mjs').Preset} A copy. */
export const get = id => structuredClone(find(id));

// Fictional keys on network 'test' so org.domains() accepts the holders. Nothing is read or sent.
function template(p) {
  const snapshot = {...customPolicy(p.policy.weights, p.policy.low, p.policy.med, p.policy.high), network: 'test'};
  const org = {format: 'afterlight-org', version: 1, account: snapshot.address, network: 'test',
    people: p.holders.map((h, i) => ({id: 'p' + i, label: h.role, role: '', status: 'active'})),
    holdings: p.holders.map((h, i) => ({key: snapshot.keys[i].key, person: 'p' + i, device: h.device, location: h.location,
      ...h.backup && {backup: h.backup}}))};
  return {snapshot, org};
}

/** compile() of the template under the preset's own holders. */
export function evaluate(id) {
  const p = find(id), {snapshot, org} = template(p), d = domains(org, snapshot);
  return {preset: get(id), snapshot, domains: d, loss: compile(snapshot, d.loss), theft: compile(snapshot, d.theft)};
}

const verbs = {payments: 'make payments', changes: 'change keys'};
// Same order as a signer set's real power: changing keys outranks paying, theft outranks loss.
const severity = (action, kind) => kind === 'attack' ? (action === 'changes' ? 'critical' : 'high') : (action === 'changes' ? 'high' : 'medium');

/**
 * Gaps between the account and the preset's compiled template, each one a difference
 * between two compile() results. Reads Baseline fields only.
 * @param {object} baseline A review snapshot or v2 baseline.
 * @param {number[]} [devices] Device of each key, ordered like assess(baseline).signers; one device per key when omitted.
 * @returns {import('./shapes.mjs').Finding[]} Most severe first.
 */
export function fit(id, baseline, devices) {
  const want = evaluate(id).loss, have = (assess(baseline), compile(baseline, devices));
  const out = [];
  const add = (code, level, text) => out.push({code, severity: level, text});
  if (devices === undefined) add('devices-assumed', 'info', 'No device map was given, so each key counts as its own device.');
  if (have.tooLarge) add('gap-too-large', 'info', 'More than 12 devices: the account was not compared with the template.');
  else {
    for (const action of ['payments', 'changes']) {
      const a = have[action], t = want[action];
      if (a.survives === null) add('gap-unreachable', 'high', `No set of keys can ${verbs[action]}.`);
      else if (a.survives < t.survives) add('gap-survives', a.survives === 0 ? 'high' : 'medium',
        `The team can ${verbs[action]} after losing ${a.survives} device${a.survives === 1 ? '' : 's'}; the ${find(id).label} template survives ${t.survives}.`);
      for (const kind of ['attack', 'lockout']) {
        const now = a.singlePoints[kind];
        if (now.length && !t.singlePoints[kind].length) {
          add('gap-single-point', severity(action, kind), kind === 'attack'
            ? `One stolen device can ${verbs[action]} alone (device${now.length === 1 ? '' : 's'} ${now.join(', ')}).`
            : `Losing one device stops the team from being able to ${verbs[action]} (device${now.length === 1 ? '' : 's'} ${now.join(', ')}).`);
        }
      }
      if (a.attackers !== null && a.attackers > 1 && a.attackers < t.attackers) {
        add('gap-attackers', 'medium', `${a.attackers} stolen devices can ${verbs[action]}; the template needs ${t.attackers}.`);
      }
    }
    if (have.unmodelled.count) add('gap-unmodelled', 'info', have.unmodelled.note);
  }
  if (id === 'anchor-issuer' && (baseline.flags?.auth_revocable || baseline.flags?.auth_clawback_enabled)) {
    add('issuer-flags', 'high', 'Revocable or clawback flags are set, so stealing the key-change quorum also reaches holders\' trustlines.');
  }
  if (id === 'family-office') add('evidence-private', 'info', 'Export evidence without the account address.');
  return out.sort((a, b) => rank(b.severity) - rank(a.severity));
}

/** The criteria, emphasised ones first in the preset's order, the rest as they were. Points are untouched. */
export function order(id, criteria) {
  const {emphasis} = find(id), at = c => emphasis.indexOf(c.id);
  return criteria.map((c, i) => [c, i]).sort(([a, i], [b, j]) => (at(a) < 0 ? 99 : at(a)) - (at(b) < 0 ? 99 : at(b)) || i - j).map(([c]) => c);
}
