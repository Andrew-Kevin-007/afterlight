import {assess} from './scenarios.mjs';
import {compile, fixes} from './compiler.mjs';
import {check} from './firewall.mjs';
import {plan as remedyPlan} from './remedy.mjs';
import {domains, parse as parseOrg} from './org.mjs';
import {labels, rank} from './shapes.mjs';
import {stamp} from './checklist.mjs';

// An incident runbook for a classic account. What to do comes only from assess() for
// the team and for whoever holds the affected keys; the removal is judged by the
// signing firewall and the repair by fixes() and remedy.plan(). The sentences around
// them are practice guidance. Nothing is built, signed or submitted.
export const kinds = Object.freeze(['lost-key', 'stolen-device', 'departed-signer', 'compromised-signer']);
export const actions = Object.freeze(['remove-key', 'race-remove', 'move-funds', 'locked-out']);
/** Why each action was chosen, in one sentence. */
export const meaning = Object.freeze({
  'locked-out': 'Nobody left can authorize payments or key changes, so no on-chain step can restore this account.',
  'race-remove': 'Whoever holds the affected keys can already change signers, so removing them is a race: do it first.',
  'move-funds': 'The remaining keys can pay but cannot change signers, so the affected keys cannot be removed: move the funds to a new account.',
  'remove-key': 'The remaining keys can change signers and the affected keys cannot, so remove them and repair the layout.',
});
const theft = new Set(['stolen-device', 'compromised-signer']);
/** Shown instead of meaning['remove-key'] when the affected keys can change signers alone too. */
const sharedControl = 'The remaining keys can change signers, and so can the affected keys on their own, so remove them first: until then whoever holds them can act too.';
const base = Object.freeze([
  'Never paste a secret key or recovery phrase into this page, a chat or an email.',
  'Do not lower a threshold to get past a lockout without checking it in the signing firewall first.',
  'Afterlight never signs or submits, so nothing here moves funds.',
]);
const extra = Object.freeze({
  'lost-key': 'Do not treat a lost key as safe: if it was kept unprotected, handle it as stolen.',
  'stolen-device': 'Do not restore a stolen key\'s backup onto a new device. Replace the key; the old one stays exposed.',
  'departed-signer': 'Do not rely on a departed person deleting their key. Remove it from the account.',
  'compromised-signer': 'Do not keep using a key you think is compromised "just for now". Remove it first.',
});
const short = k => k.slice(0, 4) + '…' + k.slice(-4);
const field = {low_threshold: 'low', med_threshold: 'payment', high_threshold: 'key-change'};
const verbs = {low: 'sign anything', payments: 'pay', changes: 'change signers'};
const can = r => ['payments', 'changes'].map(a => `${verbs[a]} ${r[a].canAuthorize ? 'yes' : 'no'}`).join(', ');
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const need = (ok, text) => { if (!ok) throw Error(text); };

function describe(c) {
  switch (c.type) {
    case 'threshold': return `set the ${field[c.field]} threshold from ${c.from} to ${c.to}`;
    case 'weight': return `change the weight of ${short(c.key)} from ${c.from} to ${c.to}`;
    case 'move': return `move ${short(c.key)} to a separate device`;
    default: return `add a signer of weight ${c.weight} (a placeholder: a key you hold must replace it)`;
  }
}

/**
 * @param {{snapshot:import('./scenarios.mjs').Snapshot, org?:object, devices?:number[], availableKeys:string[],
 *   incident:{kind:string, keys?:string[], person?:string}}} input
 * incident.keys are active signers; incident.person is an org person id whose active keys are used
 * (required for departed-signer). Without devices, the organisation's loss domains are used, else one device per key.
 * @returns {import('./shapes.mjs').Runbook}
 */
export function generate({snapshot, org, devices, availableKeys, incident}) {
  const all = assess(snapshot).signers.map(s => s.key);
  need(incident !== null && typeof incident === 'object' && kinds.includes(incident.kind), 'Choose an incident kind.');
  need(Array.isArray(availableKeys) && availableKeys.every(k => snapshot.keys.some(s => s.key === k)), 'Unknown available signer.');
  need((incident.keys === undefined) !== (incident.person === undefined), 'Name the keys or the person, not both.');
  need(incident.kind !== 'departed-signer' || incident.person !== undefined, 'A departed signer needs a person from the organisation.');
  const o = org === undefined ? null : parseOrg(org);
  const loss = o && domains(o, snapshot).loss;
  const gone = incident.person === undefined ? incident.keys : (need(o, 'Give the organisation to name a person.'),
    o.holdings.filter(h => h.person === incident.person && all.includes(h.key)).map(h => h.key));
  need(Array.isArray(gone) && gone.length && new Set(gone).size === gone.length && gone.every(k => all.includes(k)),
    'Name at least one distinct active signer.');
  const held = [...new Set(availableKeys)].filter(k => !gone.includes(k));
  const layoutDevices = devices ?? loss ?? undefined;
  const people = o ? new Map(o.holdings.map(h => [h.key, o.people.find(p => p.id === h.person).label])) : new Map();
  const who = [...new Set(held.map(k => people.get(k) ?? short(k)))];

  const team = assess(snapshot, gone), thief = assess(snapshot, all.filter(k => !gone.includes(k)));
  const action = !team.payments.canAuthorize && !team.changes.canAuthorize ? 'locked-out'
    : !team.changes.canAuthorize ? 'move-funds'
    : theft.has(incident.kind) && thief.changes.canAuthorize ? 'race-remove' : 'remove-key';
  const holdsChange = assess(snapshot, all.filter(k => !held.includes(k))).changes.canAuthorize;
  const out = [], add = (code, severity, text) => out.push({code, severity, text});
  const steps = [];
  const step = (id, phase, text, check, source, extra) => steps.push({id: stamp(id, incident.kind, [...gone].sort(), who, text, check), phase, who, text, check, source, ...extra});
  const names = gone.map(k => people.get(k) ?? short(k)).join(', ');

  step('assess', 'assess', `With ${plural(gone.length, 'key')} gone (${names}), the rest of the team can: ${can(team)}. ` +
    `Whoever holds only those keys can: ${can(thief)}. ${action === 'remove-key' && thief.changes.canAuthorize ? sharedControl : meaning[action]}`, null, 'compiler');
  if (action === 'locked-out') add('locked-out', 'critical', meaning[action]);
  if (thief.changes.canAuthorize && action !== 'locked-out') add('race', 'high', 'The affected keys alone can change signers. Every hour they stay on the account is a risk.');
  if (snapshot.other > 0) add('unmodelled', 'medium', `${plural(snapshot.other, 'signer')} of other kinds (hash, pre-authorized or signed payload) are not modelled.`);

  // The layout the repair starts from, and the compile() result the verify step reads.
  let layout = {snapshot, devices: layoutDevices}, fix = null, verdict = null;
  const devicesFor = next => {
    const owner = new Map(assess(snapshot).signers.map((s, i) => [s.key, layoutDevices?.[i] ?? i]));
    const ids = [...new Set(assess(next).signers.map(s => owner.get(s.key)))].sort((a, b) => a - b);
    return assess(next).signers.map(s => ids.indexOf(owner.get(s.key)));
  };
  if (action === 'locked-out') {
    const open = thief.payments.canAuthorize || thief.changes.canAuthorize;
    if (open) add('affected-keys-still-act', 'high', 'The affected keys can still act on this account and nothing the team holds can stop them. It cannot be defended on chain.');
    step('contain', 'contain', 'Nothing remaining can sign. No removal, repair or payment can be made from this account.' +
      (open ? ' The affected keys can still act on it, so treat the funds as exposed.' : ''), null, 'compiler');
  } else if (action === 'move-funds') {
    add('signers-fixed', 'high', 'The remaining keys cannot change signers, so the affected keys stay on the account.');
    step('contain', 'contain', 'The remaining keys cannot meet the key-change threshold, so the affected keys cannot be removed.',
      'Do not try to remove them: the change would fail.', 'compiler');
  } else {
    const after = {...snapshot, keys: snapshot.keys.filter(k => !gone.includes(k.key))};
    const judged = check(snapshot, after, layoutDevices, held);
    verdict = judged.verdict;
    const why = judged.reasons.map(r => r.text).join(' ');
    if (verdict !== 'block') layout = {snapshot: after, devices: devicesFor(after)};
    else add('contain-blocked', 'high', 'The firewall blocks removing the affected keys as one change.');
    if (!holdsChange) add('held-cannot-sign', 'high', 'The keys you hold now cannot meet the key-change threshold.');
    step('contain', 'contain', verdict === 'block'
      ? `The firewall blocks removing the affected keys: ${why} Do not sign this removal.`
      : `Remove ${plural(gone.length, 'key')} (${names}) in one transaction. The firewall says ${verdict}${why ? ': ' + why : '.'}` +
        (holdsChange ? '' : ' The keys you hold now cannot meet the key-change threshold: gather more holders first.'),
      'Sign in your own wallet only after reading the firewall verdict.', 'firewall', {verdict});
  }

  if (action === 'move-funds') {
    step('repair', 'repair', 'Create a new account with fresh keys and pay the funds across using the payment threshold, each asset in its own units. ' +
      'Afterlight signs nothing: use your wallet.', 'Review the new account\'s layout before paying across.', 'guidance');
    step('verify', 'verify', 'Read the new account\'s layout in the compiler: it should show no single point before it holds funds.',
      'No single lockout or attack point is listed.', 'compiler');
  } else if (action !== 'locked-out') {
    const candidates = fixes(layout.snapshot, layout.devices, held);
    fix = candidates[0] ?? null;
    const before = compile(layout.snapshot, layout.devices);
    const singles = before.tooLarge ? null : ['payments', 'changes'].reduce((n, a) =>
      n + before[a].singlePoints.lockout.length + before[a].singlePoints.attack.length, 0);
    if (fix) {
      let note = 'It needs a real new key before it can be planned.';
      if (!fix.changes.some(c => c.placeholder)) {
        // remedy.plan() refuses states the held keys could not sign, such as a low threshold they cannot meet.
        try { note = `That is ${plural(remedyPlan(fix, held).operations.length, 'set-options operation')}; none is built or signed here.`; }
        catch (e) { note = `It cannot be planned yet: ${e.message}`; }
      }
      step('repair', 'repair', `Then ${fix.changes.map(describe).join(', then ')}. ${note}`,
        'Run the change through the signing firewall before signing.', 'fixes');
    } else {
      step('repair', 'repair', singles === 0 ? 'No single point remains, so no repair is proposed.'
        : singles === null ? 'The layout has more devices than the repair search checks. Review it by hand.'
        : holdsChange ? 'No one- or two-edit repair was found for the single points left. Review them by hand.'
        : 'The keys you hold cannot change signers yet, so no repair is proposed.', null, 'fixes');
    }
    const target = fix ?? layout, result = compile(target.snapshot, target.devices);
    step('verify', 'verify', result.tooLarge ? 'More than 12 devices: single points were not checked.'
      : 'Single points left after this: ' + ['payments', 'changes'].map(a =>
        `${a} lockout ${result[a].singlePoints.lockout.length}, attack ${result[a].singlePoints.attack.length}`).join('; ') + '.',
      'Each single point listed is a device whose loss or theft alone decides the account.', 'compiler');
  }
  step('record', 'record', 'Save a new drift baseline, ask each remaining holder to attest again, and update the organisation map.',
    'The new baseline shows no signer you did not expect.', 'org');

  return {format: 'afterlight-runbook', version: 1, account: snapshot.address, network: snapshot.network ?? 'sample',
    incident: {kind: incident.kind, keys: gone}, action, steps, doNot: [...base, extra[incident.kind]],
    findings: out.sort((a, b) => rank(b.severity) - rank(a.severity)),
    assumptions: ['Every key not in the incident is assumed to cooperate, and whoever holds the affected keys to act alone and at once.',
      'Afterlight reads the account\'s settings and what the team typed. It cannot see who holds a key now.',
      ...verdict === null ? [] : ['A removal that the firewall allows still needs the keys you hold to meet the key-change threshold.']],
    label: labels.simulated};
}
