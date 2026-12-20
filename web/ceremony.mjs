import {assess} from './scenarios.mjs';
import {compile} from './compiler.mjs';
import {domains, parse as parseOrg} from './org.mjs';
import {findings as custodyFindings, parse as parseCustody, assumptions as custodyAssumptions} from './assurance-keys.mjs';
import {labels, rank} from './shapes.mjs';
import {stamp} from './checklist.mjs';

// A key-ceremony checklist for the layout a team already planned: who prepares each
// key, who watches, where each backup goes, and what to confirm afterwards. It is
// documentation, not a ceremony: nothing here generates, holds or sees a key.
// Every verdict is compile() or assess(); the wording of each step is practice guidance.
const same = v => v.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const short = k => k.slice(0, 4) + '…' + k.slice(-4);
const verbs = {payments: 'make payments', changes: 'change signers'};

const hygiene = Object.freeze({
  hardware: 'Set the hardware wallet up yourself and write its recovery phrase on paper, never in a file or photo.',
  passkey: 'Create the passkey in the device\'s own prompt and note whether it syncs; a synced passkey is only as safe as its platform account.',
  software: 'Create the key on a device you trust. A software key is exposed to anything that runs on that device.',
  unknown: 'Record what kind of key this is before creating it.',
});
const base = [
  'Afterlight cannot see a device, a person or a backup. Every role and location is what the team typed.',
  'The steps are practice guidance, not protocol facts. Afterlight performs none of them.',
];

/**
 * @param {{snapshot:import('./scenarios.mjs').Snapshot, org:object, devices?:number[], custody?:object[], now?:number}} input
 * org must match the snapshot (same account and network). devices, when given, replace the
 * organisation's loss domains in the comparison; custody adds its findings and each key's kind.
 * @returns {import('./shapes.mjs').CeremonyPlan}
 */
export function plan({snapshot, org, devices, custody, now}) {
  const o = parseOrg(org), {theft, loss: orgLoss} = domains(o, snapshot);
  const loss = devices ?? orgLoss;
  const keys = assess(snapshot).signers.map(s => s.key), at = k => keys.indexOf(k);
  const entries = custody === undefined ? null : parseCustody(custody);
  const kind = new Map((entries ?? []).map(c => [c.signer, c.kind]));
  const holding = new Map(o.holdings.filter(h => keys.includes(h.key)).map(h => [h.key, h]));
  const people = new Map(o.people.map(p => [p.id, p]));
  const keysOf = id => keys.filter(k => holding.get(k)?.person === id);
  const holders = o.people.filter(p => p.status === 'active' && keysOf(p.id).length);
  const lossIds = p => new Set(keysOf(p.id).map(k => loss[at(k)]));
  const out = [], add = (code, severity, text, subject) => out.push({code, severity, text, ...subject === undefined ? {} : {subject}});

  const witness = new Map(holders.map(p => {
    const mine = lossIds(p);
    return [p.id, holders.find(w => w.id !== p.id && [...lossIds(w)].every(d => !mine.has(d))) ?? null];
  }));
  const coordinator = o.people.find(p => p.status === 'active' && !keysOf(p.id).length) ?? null;
  for (const p of holders) if (!witness.get(p.id)) {
    add('no-independent-witness', 'medium', `${p.label} has no witness whose keys sit in a different failure domain.`, p.label);
  }
  if (!coordinator) add('no-neutral-coordinator', 'info', 'Everyone active holds a key, so no neutral coordinator was found.');
  for (const p of o.people.filter(p => p.status !== 'active' && keysOf(p.id).length)) {
    add(p.status === 'departed' ? 'departed-holder' : 'holder-on-leave', p.status === 'departed' ? 'high' : 'medium',
      `${p.label} is ${p.status === 'departed' ? 'departed' : 'on leave'} and still holds an active key. This plan skips them.`, p.label);
  }
  for (const k of keys.filter(k => !holding.has(k))) add('unmapped-key', 'medium', `${short(k)} has no holder in the organisation map, so it has no steps.`, k);

  // A backup is flagged when merging backup places adds a single attack point that
  // the primary places alone do not have.
  const lossCompile = compile(snapshot, loss), theftCompile = compile(snapshot, theft);
  const merged = new Map();
  if (lossCompile.tooLarge || theftCompile.tooLarge) {
    add('too-large', 'medium', 'More than 12 failure domains: single points and backup merging were not checked.');
  } else {
    const lossSets = ['payments', 'changes'].flatMap(a => lossCompile[a].singlePoints.attack).map(d => keys.filter((_, i) => loss[i] === d));
    for (const a of ['payments', 'changes']) for (const d of theftCompile[a].singlePoints.attack) {
      const set = keys.filter((_, i) => theft[i] === d);
      if (!lossSets.some(s => s.every(k => set.includes(k)))) merged.set(set.join(), {set, actions: [...merged.get(set.join())?.actions ?? [], a]});
    }
    const named = (devs, d) => [...new Set(keys.filter((_, i) => devs[i] === d).map(k => holding.get(k)?.person).filter(Boolean))].map(id => people.get(id).label);
    for (const a of ['payments', 'changes']) {
      for (const d of lossCompile[a].singlePoints.lockout) {
        const who = named(loss, d);
        add('single-lockout-point', 'high', `Losing ${who.join(', ') || 'one device'} alone would stop the team being able to ${verbs[a]}.`, who[0]);
      }
      for (const d of theftCompile[a].singlePoints.attack) {
        const who = named(theft, d);
        add('single-attack-point', 'high', `Stealing ${who.join(', ') || 'one device'} alone would let an attacker ${verbs[a]}.`, who[0]);
      }
    }
  }
  const mergers = new Set();
  for (const {set} of merged.values()) {
    const held = set.map(k => holding.get(k)).filter(Boolean);
    const found = held.filter(h => h.backup !== undefined && held.some(g => g !== h && loss[at(g.key)] !== loss[at(h.key)] &&
      (same(g.location) === same(h.backup) || (g.backup !== undefined && same(g.backup) === same(h.backup)))));
    for (const h of found.length ? found : held.filter(h => h.backup !== undefined)) mergers.add(same(h.backup));
  }
  for (const {set, actions} of merged.values()) {
    const who = [...new Set(set.map(k => holding.get(k)?.person).filter(Boolean))].map(id => people.get(id).label);
    add('backup-merges-keys', 'high',
      `Backups kept together put the keys of ${who.join(', ')} in one place. Stealing it would let an attacker ${actions.map(a => verbs[a]).join(' and ')}.`, who[0]);
  }
  if (entries) out.push(...custodyFindings(entries, now, {snapshot}));

  const steps = [];
  const step = (id, phase, who, text, check, source, extra) => steps.push({id: stamp(id, who, text, check), phase, who, text, check, source, ...extra});
  const name = p => p.label;
  const tail = k => k.slice(-8);
  const rows = holders.flatMap(p => keysOf(p.id).map(k => ({p, k, h: holding.get(k), w: witness.get(p.id)})));
  const watch = w => w ? `${name(w)} confirms it is the device listed and that no secret is shown to anyone else.`
    : 'No independent witness is available: ask someone outside this account to confirm that no secret is shown to anyone else.';
  for (const {p, k, h, w} of rows) {
    step(`prepare-${p.id}-${tail(k)}`, 'prepare', [name(p), ...w ? [name(w)] : []],
      `${name(p)} gets ${h.device} ready at ${h.location} for the key ${short(k)}. ${hygiene[kind.get(k) ?? 'unknown']} ${watch(w)}`,
      w ? `${name(w)} ticks when the device matches the organisation map.` : null, 'guidance');
  }
  const lead = coordinator ? name(coordinator) : 'the team';
  for (const {p, k, h} of rows) {
    step(`generate-${p.id}-${tail(k)}`, 'generate', [name(p), ...coordinator ? [name(coordinator)] : []],
      `${name(p)} creates the key on ${h.device}. Only the public key (starting with G) leaves it: send that to ${lead}. ` +
      'Never paste a secret key or recovery phrase into this page, a chat or an email.',
      `${lead} ticks when the public key received is ${k}.`, 'guidance');
  }
  const places = new Map();
  for (const {k, h} of rows) if (h.backup !== undefined) places.set(same(h.backup), [...places.get(same(h.backup)) ?? [], {k, h}]);
  const roles = [];
  let n = 0;
  for (const [place, group] of places) {
    const flagged = mergers.has(place), where = group[0].h.backup, who = [...new Set(group.map(({k}) => name(people.get(holding.get(k).person))))];
    step(`backup-${n++}`, 'backup', who,
      `Store the backup of ${group.map(({k}) => short(k)).join(', ')} at ${where}.` +
      (flagged ? ' Keep it apart from the other backups: together they would give one thief an attack the primary places do not.' : ' Keep it apart from the key itself.'),
      `${lead} ticks when each backup is stored at ${where} and nothing else was copied.`, flagged ? 'compiler' : 'guidance');
    roles.push({role: 'backup-custodian', person: null, keys: group.map(({k}) => k)});
  }
  step('enrol', 'enrol', holders.map(name),
    'Before any key is added, removed or reweighted, paste the change into the signing firewall and sign only on an allow. Each holder signs in their own wallet.',
    'Each holder ticks when the firewall verdict was seen before signing.', 'firewall');
  for (const {p, k, w} of rows) {
    step(`verify-${p.id}-${tail(k)}`, 'verify', [name(p), ...w ? [name(w)] : []],
      `${name(p)} completes a signed attestation for ${short(k)} in the Tier B attestation panel.`,
      `${w ? name(w) : lead} ticks when the attestation shows fresh.`, 'practice');
  }
  step('verify-layout', 'verify', [], 'Check the layout under the theft domains: no single device or place should let one thief act or lock the team out.',
    out.some(f => f.code === 'too-large') ? 'Not checked: too many failure domains.'
      : out.some(f => /^single-/.test(f.code)) ? 'Findings list the single points. Fix the layout before relying on it.' : 'The compiler found no single point.', 'compiler');

  roles.unshift(...holders.map(p => ({role: 'holder', person: name(p), keys: keysOf(p.id)})),
    ...holders.map(p => ({role: 'witness', person: witness.get(p.id) ? name(witness.get(p.id)) : null, keys: keysOf(p.id)})),
    {role: 'coordinator', person: coordinator ? name(coordinator) : null, keys: []});
  const unmodelled = lossCompile.tooLarge ? 0 : lossCompile.unmodelled.count;
  return {format: 'afterlight-ceremony', version: 1, account: snapshot.address, network: snapshot.network, roles, steps,
    findings: out.sort((a, b) => rank(b.severity) - rank(a.severity)),
    assumptions: [...base, ...unmodelled ? [lossCompile.unmodelled.note] : [], ...entries ? custodyAssumptions : []],
    label: labels.simulated};
}
