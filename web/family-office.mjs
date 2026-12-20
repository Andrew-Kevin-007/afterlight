import * as org from './org.mjs';
import * as firewall from './firewall.mjs';
import {compile} from './compiler.mjs';
import {assess} from './scenarios.mjs';
import {template, check} from './presets.mjs';
import {labels, rank} from './shapes.mjs';

// A family-office succession preset and a rehearsal of handing over from the principal to a
// successor who has held a key since day one. Every verdict comes from firewall.check(),
// org.summary() and compile(). Nothing is signed, sent or saved.
const holder = (role, device, location, backup) => ({role, device, location, ...backup && {backup}});
const risk = (code, text, severity = 'medium') => ({code, severity, text});

/** @type {import('./shapes.mjs').Preset} Weights 2,1,1,1,1,1 with thresholds 1/3/4: no single device pays or changes keys, before or after the handover. */
export const preset = check({id: 'family-office-succession', label: 'Family office with a successor',
  policy: {weights: [2, 1, 1, 1, 1, 1], low: 1, med: 3, high: 4},
  holders: [holder('Principal', 'Hardware key A', 'Principal home', 'Family safe'), holder('Spouse or partner', 'Hardware key B', 'Partner home'),
    holder('Trusted advisor', 'Hardware key C', 'Advisor office'), holder('Family lawyer', 'Hardware key D', 'Law office'),
    holder('Successor', 'Hardware key E', 'Successor home'), holder('Family trustee', 'Hardware key F', 'Trustee office')],
  emphasis: ['survives-one-loss', 'org-mapped', 'no-departed', 'attested'],
  risks: [risk('succession', 'Succession and staff turnover decide whether the funds stay reachable.'),
    risk('successor-key', 'The successor holds a key from day one, so handing over is a weight change and a removal, not an emergency addition.', 'info'),
    risk('public-badge', 'A public readiness badge would reveal the account; evidence stays private.', 'info')],
  evidence: {account: false}});

/** @type {import('./shapes.mjs').PresetEntry[]} */
export const entries = [{id: preset.id, label: preset.label, kind: 'vertical'}];

/** Fixed sentence shown with every succession drill. */
export const privacy = 'A public readiness badge would reveal this family\'s account. Keep the evidence private: export it without the account address and share it only with people you choose.';

const assumptions = Object.freeze([
  'Afterlight cannot see a death, an illness or a departure. A person is departed because the team marked them so.',
  'The drill reads settings only. No key is changed, signed or sent, and the successor must prove control from their own wallet.',
  'The successor takes the principal\'s weight and the principal\'s key is then removed; thresholds do not change.',
  'These are starting points, not legal or estate-planning advice.',
]);

const one = (org_, snapshot, person) => {
  const active = assess(snapshot).signers.map(s => s.key);
  const keys = org_.holdings.filter(h => h.person === person && active.includes(h.key)).map(h => h.key);
  if (keys.length !== 1) throw Error('The principal and the successor must each hold exactly one active key.');
  return keys[0];
};
const label = (o, id) => o.people.find(p => p.id === id).label;
const reasons = r => r.reasons.length ? ' ' + r.reasons.map(x => x.text).join(' ') : '';
const word = {allow: 'allowed', warn: 'a warning', block: 'blocked'};

/**
 * Rehearses a handover from the principal to the successor. With no argument it runs on the template.
 * @param {{snapshot:object,org:object,principal:string,successor:string,devices?:number[],availableKeys?:string[]}} [input]
 *   principal and successor are person ids of `org`. devices: device of each key, ordered like assess(snapshot).signers;
 *   default the organisation's theft domains. availableKeys: default every key except the principal's.
 * @returns {import('./shapes.mjs').SuccessionDrill}
 */
export function drill(input) {
  const base = input ?? {...template(preset), principal: 'p0', successor: 'p4'};
  const {snapshot, principal, successor} = base;
  const o = org.parse(base.org);
  const keys = assess(snapshot).signers;
  if (principal === successor) throw Error('The principal and the successor must be different people.');
  const [gone, heir] = [principal, successor].map(id => {
    if (!o.people.some(p => p.id === id)) throw Error('Unknown person.');
    return one(o, snapshot, id);
  });
  const devices = base.devices ?? org.domains(o, snapshot).theft;
  if (!Array.isArray(devices) || devices.length !== keys.length || !devices.every(d => Number.isInteger(d) && d >= 0 && d < keys.length)) {
    throw Error('Give one device number for each active key.');
  }
  const held = base.availableKeys ?? keys.map(s => s.key).filter(k => k !== gone);
  const [from, to] = [gone, heir].map(k => keys.find(s => s.key === k).weight);

  const out = [];
  const step = (id, phase, who, text, source, verdict) => out.push({id, phase, who, text, check: null, source, ...verdict && {verdict}});

  // 1. The principal is marked departed: what the rest can and cannot do.
  const departed = {...o, people: o.people.map(p => p.id === principal ? {...p, status: 'departed'} : p)};
  const read = org.summary(departed, snapshot).scenarios.find(s => s.kind === 'departed');
  const {team, alone} = read, can = (b, w) => b ? `can ${w}` : `cannot ${w}`;
  const lost = !team.payments || !team.changes;
  step('departed', 'assess', [label(o, principal)],
    `Without ${label(o, principal)}'s key, the rest of the team ${can(team.payments, 'make payments')} and ${can(team.changes, 'change keys')}. ` +
    `That key alone ${can(alone.payments, 'make payments')} and ${can(alone.changes, 'change keys')}.`,
    'org', !team.payments && !team.changes ? 'block' : lost || alone.payments || alone.changes ? 'warn' : 'allow');

  // 2. The successor takes the principal's weight. 3. The principal's key is removed.
  const raised = {...snapshot, keys: snapshot.keys.map(k => k.key === heir ? {...k, weight: Math.max(k.weight, from)} : k)};
  const removed = {...raised, keys: raised.keys.filter(k => k.key !== gone)};
  const first = to >= from ? {verdict: 'allow', reasons: []} : firewall.check(snapshot, raised, devices, held);
  const second = firewall.check(raised, removed, devices, held);
  step('raise-successor', 'succession', [label(o, successor)],
    to >= from ? `${label(o, successor)}'s weight is already ${to}, at or above ${label(o, principal)}'s ${from}, so no weight change is needed.`
      : `Raise ${label(o, successor)}'s weight from ${to} to ${from}: the firewall says ${word[first.verdict]}.${reasons(first)}`, to >= from ? 'org' : 'firewall', first.verdict);
  step('remove-principal', 'succession', [label(o, principal)],
    `Remove ${label(o, principal)}'s key: the firewall says ${word[second.verdict]}.${reasons(second)}`, 'firewall', second.verdict);

  // 4. The result.
  const byKey = new Map(keys.map((s, i) => [s.key, devices[i]])), rest = assess(removed).signers.map(s => byKey.get(s.key)), used = [...new Set(rest)], end = compile(removed, rest.map(d => used.indexOf(d)));
  const bad = !end.tooLarge && ['payments', 'changes'].some(a => end[a].singlePoints.attack.length);
  const weak = end.tooLarge || ['payments', 'changes'].some(a => end[a].singlePoints.lockout.length);
  const points = a => end.tooLarge ? 'not checked' : `${end[a].singlePoints.attack.length} attack and ${end[a].singlePoints.lockout.length} lockout single points`;
  step('verify', 'verify', [label(o, successor)],
    `After the handover, payments have ${points('payments')} and key changes have ${points('changes')}. ` +
    `${label(o, successor)} completes an attestation from their own wallet; Afterlight cannot do it for them.`,
    'compiler', bad ? 'block' : weak ? 'warn' : 'allow');
  out.at(-1).check = `${label(o, successor)} has a fresh attestation, and compile() shows no single point.`;

  step('record', 'record', [], 'Export the evidence report without the account address, save a new drift baseline and update the organisation map.', 'practice');
  out.at(-1).check = 'The evidence report shows no account address.';

  const findings = out.filter(s => s.verdict && s.verdict !== 'allow').map(s => ({
    code: 'succession-' + s.id, severity: s.verdict === 'block' ? 'high' : 'medium', text: s.text, subject: s.id}))
    .sort((a, b) => rank(b.severity) - rank(a.severity));
  return {format: 'afterlight-succession', version: 1, steps: out, privacy, findings,
    assumptions: [...assumptions], label: labels.simulated};
}
