import * as soroban from './soroban.mjs';
import * as recovery from './recovery30.mjs';
import {compile} from './compiler.mjs';
import {customPolicy} from './policy.mjs';
import {assess} from './scenarios.mjs';
import {labels, rank} from './shapes.mjs';

// Guardian, social-recovery and inheritance templates. Smart-account templates are read by
// soroban.simulate(), the SEP-30 one by recovery30.simulate(), and the classic one by compile()
// before and after the heir's key. This file only assembles the layouts and words the readings;
// it decides no threshold or weight rule. Every key and date here is fictional. Nothing is
// signed, sent or saved, and no guardian, heartbeat or executor service exists.
/** Fixed time for the SEP-30 identity dates, so the template never changes with the clock. */
export const referenceTime = Date.UTC(2026, 11, 20);
const asset = 'native', capAmount = '500.0000000';
const heirDelayHours = 2160, recoveryDelayHours = 72;
const holder = (role, device, location) => ({role, device, location});
const finding = (code, severity, text, subject) => ({code, severity, text, ...subject && {subject}});
const step = (id, phase, who, text, source, check = null, verdict) => ({id, phase, who, text, check, source, ...verdict && {verdict}});
const byRank = list => list.sort((a, b) => rank(b.severity) - rank(a.severity));
const ok = good => good ? 'allow' : 'warn';
const times = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const assume = Object.freeze({
  people: 'Guardians, heirs and servers are whoever the team says they are. Afterlight does not check who they are or whether they act.',
  fictional: 'Every key, device, location and date in this template is fictional. Replace them with your own.',
  notLegal: 'This is a starting point, not legal or estate-planning advice.',
});

// Smart-account layout shared by the first two templates: an owner passkey and three guardians, each on its own device.
const social = () => ({format: 'afterlight-smart-policy', version: 1,
  signers: [{id: 'owner', scheme: 'webauthn-p256', weight: 2, device: 0}, ...['g1', 'g2', 'g3'].map((id, i) => ({id, scheme: 'ed25519', weight: 1, device: i + 1}))],
  rules: [
    {id: 'pay', context: 'payment', signers: ['owner'], threshold: 1, limit: {asset, amount: capAmount, periodHours: 24}},
    // The owner (weight 2) plus any one guardian (weight 1) reaches 3; three guardians reach it without the owner.
    {id: 'admin', context: 'admin', signers: ['owner', 'g1', 'g2', 'g3'], threshold: 3},
    {id: 'recover', context: 'recovery', signers: ['g1', 'g2', 'g3'], threshold: 2, delayHours: recoveryDelayHours}]});
const heirPolicy = () => {
  const p = social();
  p.signers = [...p.signers, {id: 'heir', scheme: 'ed25519', weight: 1, device: 4}];
  p.rules = [...p.rules, {id: 'inherit', context: 'recovery', signers: ['heir'], threshold: 1, delayHours: heirDelayHours}];
  return p;
};
const guardianHolders = () => [holder('Owner', 'Passkey on the owner\'s phone', 'Owner home'), holder('Guardian 1', 'Hardware key', 'Guardian 1 home'),
  holder('Guardian 2', 'Hardware key', 'Guardian 2 home'), holder('Guardian 3', 'Hardware key', 'Guardian 3 home')];

const op = (sim, name) => sim.ops.find(o => o.op === name);
const ownerSteps = [
  step('owner', 'prepare', ['Owner'], 'The owner registers a passkey on a device only they hold.', 'guidance'),
  step('guardians', 'generate', ['Guardian 1', 'Guardian 2', 'Guardian 3'],
    'Each guardian creates their own key on their own device and shares only the public key. Nobody else sees a secret.', 'guidance'),
];

function socialRecovery() {
  const reading = soroban.simulate(social()), admin = op(reading, 'admin'), recover = op(reading, 'recovery');
  const quiet = !admin.singlePoints.attack.length, held = recover.cancellable === true;
  const findings = [
    finding(quiet ? 'admin-needs-two' : 'admin-single-point', quiet ? 'info' : 'critical',
      quiet ? 'No single device can change the rules: the owner needs one guardian, or three guardians must agree.'
        : `One device (${admin.singlePoints.attack.join(', ')}) can change the rules alone.`, 'admin'),
    finding(held ? 'recovery-cancellable' : 'recovery-not-cancellable', held ? 'info' : 'high',
      held ? `Two guardians can start a recovery, but it waits ${recoveryDelayHours} hours and the owner with one guardian can cancel it.`
        : 'A recovery started by two guardians cannot be cancelled by the rest.', 'recovery'),
    finding('guardians-collude', 'medium', 'Two guardians who agree can start a recovery; the delay is the only protection if the owner does not notice.', 'recovery'),
  ];
  return {id: 'social-recovery', title: 'Social recovery', model: 'smart', holders: guardianHolders(), reading,
    steps: [...ownerSteps,
      step('rules', 'enrol', ['Owner'], `Set up three rules: the owner pays up to ${capAmount} of the asset a day, the owner plus one guardian changes rules, and two guardians start a recovery that waits ${recoveryDelayHours} hours.`, 'soroban'),
      step('simulate', 'verify', ['Owner'], `Read the layout with the simulator: ${reading.recoverable ? 'recoverable' : 'not recoverable'} after losing any one device.`,
        'soroban', 'recoverable is true and no single device changes rules.', ok(reading.recoverable && quiet && held)),
      step('rehearse', 'record', ['Owner', 'Guardian 1'], 'Rehearse a guardian recovery on a test account before relying on it, and note the date.', 'practice')],
    findings: byRank([...findings, ...reading.findings]),
    assumptions: [assume.people, assume.fictional, assume.notLegal, ...reading.assumptions], label: labels.simulated};
}

function inheritanceDelay() {
  const reading = soroban.simulate(heirPolicy()), recover = op(reading, 'recovery');
  const alone = recover.singlePoints.attack.includes(4), held = recover.cancellable === true;
  const findings = [
    finding(alone ? 'heir-alone' : 'heir-not-alone', alone ? (held ? 'medium' : 'critical') : 'info',
      alone ? `The heir can start a recovery alone. It waits ${heirDelayHours} hours (${Math.round(heirDelayHours / 24)} days) and is ${held ? 'cancellable' : 'not cancellable'} by the owner with a guardian.`
        : 'The heir cannot start a recovery alone.', 'recovery'),
    finding('delay-starts-on-action', 'medium', 'The delay starts when the heir acts. There is no on-chain heartbeat in this model, so the owner must notice and cancel inside the delay.', 'recovery'),
    finding('no-heartbeat', 'info', 'Nothing here proves the owner is alive or absent. Afterlight runs no heartbeat, executor or notification service.'),
  ];
  return {id: 'inheritance-delay', title: 'Inheritance with a delay', model: 'smart',
    holders: [...guardianHolders(), holder('Heir', 'Hardware key', 'Heir home')], reading,
    steps: [...ownerSteps,
      step('heir', 'generate', ['Heir'], 'The heir creates their own key on their own device and shares only the public key.', 'guidance'),
      step('delay', 'enrol', ['Owner'], `Add a recovery rule for the heir that waits ${heirDelayHours} hours, on top of the social-recovery rules.`, 'soroban'),
      step('simulate', 'verify', ['Owner'], `Read the layout with the simulator: the heir ${alone ? 'is' : 'is not'} a single attack point on recovery and the delay is ${held ? 'cancellable' : 'not cancellable'}.`,
        'soroban', 'The recovery reading shows cancellable true.', ok(held)),
      step('notice', 'record', ['Owner'], 'Decide how the owner will notice a recovery that starts, and test it. Nothing in this template alerts anyone.', 'practice')],
    findings: byRank([...findings, ...reading.findings]),
    assumptions: [assume.people, assume.fictional, assume.notLegal, ...reading.assumptions], label: labels.simulated};
}

function sep30() {
  const snapshot = customPolicy([1, 1, 1, 1], 1, 2, 3);
  const servers = ['A', 'B', 'C'].map((name, i) => ({key: snapshot.keys[i + 1].key, name: `Recovery server ${name}`,
    identities: [{method: 'email', verified: new Date(referenceTime - (30 + i * 10) * 864e5).toISOString()}]}));
  const reading = recovery.simulate(snapshot, servers, referenceTime);
  const lost = reading.scenarios.find(s => s.id === 'device-lost');
  return {id: 'sep30-recovery', title: 'Device key and recovery servers', model: 'sep30',
    holders: [holder('Owner', 'Phone', 'Owner home'), ...servers.map(s => holder(s.name, 'Server', 'Operator-run'))], reading, snapshot,
    steps: [
      step('device', 'generate', ['Owner'], 'The owner creates the device key on their own device.', 'guidance'),
      step('register', 'enrol', ['Owner'], 'The owner registers with each recovery server through that server\'s own process, then adds each server\'s key as a signer. Afterlight calls no server.', 'recovery30'),
      step('simulate', 'verify', ['Owner'], `Read every scenario as returned. After a device loss the account ${lost.rescued ? 'can' : 'cannot'} be rescued.`, 'recovery30',
        'Each scenario below matches what the team expects.', ok(lost.rescued)),
      step('dates', 'record', ['Owner'], 'Note when each identity was last verified and re-check them before they go stale.', 'practice')],
    findings: byRank([...reading.findings]),
    assumptions: [assume.people, assume.fictional, assume.notLegal, ...reading.assumptions], label: labels.simulated};
}

const maxPreauths = 20;
/**
 * Classic pre-authorised inheritance. A transaction H, sourced from a trigger account, adds the
 * heir's key. Its pre-auth signer on the account must carry weight at or above the high threshold
 * (design 6.4, gate 2); with several, the lightest is judged. A pre-auth signer is counted in `other`, so before.unmodelled reports it.
 * @param {object} snapshot An account snapshot with `other` and a `special` list holding at least one `preauth_tx` signer.
 * @param {number} heirWeight Weight the heir's key gets when H runs.
 * @returns {import('./shapes.mjs').InheritanceReading}
 */
export function inherit(snapshot, heirWeight) {
  const {signers: active} = assess(snapshot);
  const special = snapshot.special;
  const pre = Array.isArray(special) && special.length <= maxPreauths && special.every(s => s !== null && typeof s === 'object' &&
    typeof s.key === 'string' && s.key !== '' && s.key.length <= 80 && Number.isInteger(s.weight) && s.weight >= 1 && s.weight <= 255 &&
    ['sha256_hash', 'preauth_tx', 'ed25519_signed_payload'].includes(s.type)) ? special.filter(s => s.type === 'preauth_tx') : [];
  if (!pre.length || special.length > snapshot.other) throw Error('Record the pre-authorised signer first: the account needs a preauth_tx signer counted in other.');
  if (!Number.isInteger(heirWeight) || heirWeight < 1 || heirWeight > 255) throw Error('The heir weight is a whole number from 1 to 255.');
  const heirKey = customPolicy(Array(8).fill(1), 1, 1, 1).keys.map(k => k.key).find(k => !active.some(s => s.key === k));
  if (heirKey === undefined) throw Error('Too many keys to add a fictional heir.');
  // The pre-auth signer is removed when H is applied (Stellar: signatures and multisig), so the account after H no longer has it.
  const consumed = pre.reduce((a, b) => b.weight < a.weight ? b : a);
  const after = {...snapshot, other: snapshot.other - 1, special: special.filter(s => s !== consumed),
    keys: [...snapshot.keys, {key: heirKey, type: 'ed25519_public_key', weight: heirWeight}]};
  const [beforeReading, afterReading] = [compile(snapshot), compile(after)];
  // Which pre-auth signer is H is not known here, so the lightest one decides.
  const preauthWeight = Math.min(...pre.map(s => s.weight)), high = snapshot.limits.high_threshold;
  const heirAt = assess(after).signers.findIndex(s => s.key === heirKey);
  const alone = afterReading.tooLarge ? [] : ['payments', 'changes'].filter(a => afterReading[a].singlePoints.attack.includes(heirAt));
  const thief = beforeReading.tooLarge ? null : beforeReading.changes.attackers;

  const findings = [
    finding(preauthWeight >= high ? 'preauth-weight-ok' : 'preauth-too-light', preauthWeight >= high ? 'info' : 'high',
      preauthWeight >= high ? `The pre-authorised signer weighs ${preauthWeight}, at or above the high threshold ${high}, so H can add a key. Raising the high threshold above ${preauthWeight} makes H fail (design 6.4).`
        : `The pre-authorised signer weighs ${preauthWeight}, below the high threshold ${high}, so H would fail and the signer would be burned (design 6.4, CAP-28).`, 'preauth'),
    finding('anyone-can-submit', 'high', 'Once H is valid, anyone holding its envelope can submit it. Nothing in the account checks who sends it (gate 2, rows 2.6 and 2+0).', 'preauth'),
    finding('failed-burns-signer', 'medium', 'If H fails, the pre-authorised signer is removed anyway (CAP-28, gate 2 row 2.9), so the inheritance stops working until it is armed again.', 'preauth'),
    finding('trigger-sequence-fixed', 'medium', 'H is built for one sequence number on the trigger account. If that account sends any other transaction, H can never apply and the inheritance fails without any alert while this reading still says allow. Keep the trigger account for H alone.', 'preauth'),
    finding('thief-removes-signer', thief === null ? 'info' : 'medium', thief === null
      ? 'Whoever can change keys can remove the pre-authorised signer before it is used (not compiled: more than 12 devices).'
      : `Whoever meets the key-change threshold can remove the pre-authorised signer first. ${times(thief, 'stolen device')} would be enough, and nothing alerts the heir (compile()).`, 'preauth'),
    finding('checking-in-rearms', 'info', 'Checking in means re-arming: a new trigger account, a new H, and the old pre-authorised signer removed in the transaction that adds the new one (design 6.4, rules).', 'preauth'),
    ...afterReading.tooLarge ? [] : !alone.length ? [finding('heir-needs-others', 'info', 'After H runs, the heir cannot pay or change keys alone.', 'heir')]
      : [finding('heir-acts-alone', 'medium', `After H runs, the heir can ${alone.map(a => a === 'payments' ? 'make payments' : 'change keys').join(' and ')} alone. That is the point of inheritance, and the same power a thief of the heir's key would have.`, 'heir')],
    ...beforeReading.unmodelled?.count ? [finding('unmodelled-signer', 'info', beforeReading.unmodelled.note, 'preauth')] : [],
  ];
  return {format: 'afterlight-inheritance', version: 1, before: beforeReading, after: afterReading, preauthWeight,
    findings: byRank(findings), assumptions: [
      'A lower time bound on H keeps it invalid until a chosen date: Stellar\'s documentation says a transaction submitted before its lower bound is rejected, not applied, so submitting too early does not burn the signer. No gate in this repository tested that; confirm it against Stellar\'s documentation before relying on it.',
      'H is built, held and submitted outside Afterlight. Nothing here builds, signs or submits a transaction.',
      assume.people, assume.fictional, assume.notLegal], label: labels.simulated};
}

function classicPreauth() {
  const base = customPolicy([1, 1, 1], 1, 2, 2);
  const snapshot = {...base, other: 1, special: [{type: 'preauth_tx', key: 'PREAUTH-H (fictional)', weight: 2}]};
  const reading = inherit(snapshot, 2);
  return {id: 'classic-preauth-inheritance', title: 'Classic account with a pre-authorised heir', model: 'classic-preauth',
    holders: [holder('Owner', 'Hardware key A', 'Owner home'), holder('Owner', 'Hardware key B', 'Owner safe'), holder('Trusted advisor', 'Hardware key C', 'Advisor office'),
      holder('Heir', 'H envelope', 'Held by the heir or a lawyer')], reading, snapshot,
    steps: [
      step('trigger', 'prepare', ['Owner'], 'Create a trigger account and read its sequence number. H is built for that number, so never send any other transaction from the trigger account.', 'guidance'),
      step('build', 'generate', ['Owner'], 'Build H from the trigger account: one set-options operation on the account adds the heir\'s key, and a lower time bound should keep it invalid until the chosen date (not confirmed here: check the Stellar documentation first).', 'guidance'),
      step('install', 'enrol', ['Owner'], `Add H's hash as a pre-authorised signer with weight at or above the high threshold (${snapshot.limits.high_threshold}). Judge the change with the firewall first.`, 'guidance'),
      step('compile', 'verify', ['Owner'], `Compare the account before and after the heir's key: the heir ${reading.findings.some(f => f.code === 'heir-acts-alone') ? 'acts alone' : 'needs others'} after H runs.`, 'compiler',
        'Both compile() readings match what the owner intends.', ok(reading.findings.every(f => f.code !== 'preauth-too-light'))),
      step('rearm', 'record', ['Owner'], 'Check in: arm a new H and remove the old signer in the same transaction. Do it again after any signer or threshold change.', 'practice')],
    findings: reading.findings, assumptions: reading.assumptions, label: labels.simulated};
}

/** @returns {import('./shapes.mjs').GuardianTemplate[]} Fresh objects each call; `title` is the display name. */
export const templates = () => [socialRecovery(), inheritanceDelay(), sep30(), classicPreauth()];

/** @type {import('./shapes.mjs').PresetEntry[]} */
export const entries = [{id: 'social-recovery', label: 'Social recovery', kind: 'guardian'},
  {id: 'inheritance-delay', label: 'Inheritance with a delay', kind: 'guardian'},
  {id: 'sep30-recovery', label: 'Device key and recovery servers', kind: 'guardian'},
  {id: 'classic-preauth-inheritance', label: 'Classic account with a pre-authorised heir', kind: 'guardian'}];
