import {assess, publicAddress} from './scenarios.mjs';
import {partition} from './org.mjs';
import {rank, staleDays as defaultStale} from './shapes.mjs';

// Passkey and hardware-key custody, as typed by the team. A browser cannot see
// any of it: this module never calls navigator.credentials and cannot tell
// whether a classic Ed25519 key sits on a hardware wallet. Custody is modelled
// as device, platform account, sync state and backup (master document Part 7
// section 4); a shared platform account counts as a shared device. Where a
// classic snapshot is given, every threshold verdict is an assess() call.
export const source = 'self-reported', maxEntries = 21;
const kinds = ['hardware', 'passkey', 'software', 'unknown'];
const bindings = ['device-bound', 'synced', 'unknown'];
const day = 864e5;

export const assumptions = Object.freeze([
  'Every field is typed by the team. Nothing here is observed or checked against a device, a platform account or a key store.',
  'Passkeys use secp256r1, which only smart accounts verify today. A classic P-256 signer is only a draft (CAP-43, facts section 5).',
  'A key whose sync state is unknown is treated as synced, which is the safe direction.',
]);

const need = (ok, text) => { if (!ok) throw Error(text); };
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).sort().join() === keys;
/** A label: 1 to 64 characters, not blank, no control characters. */
export const label = v => typeof v === 'string' && v.trim() !== '' && [...v].length <= 64 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(v);
/** Milliseconds for a date or a full ISO time that round-trips (no 31 February), else NaN. */
export function isoTime(v) {
  if (typeof v !== 'string') return NaN;
  const t = Date.parse(v), iso = Number.isFinite(t) ? new Date(t).toISOString() : '';
  return iso === v || iso.slice(0, 10) === v ? t : NaN;
}
// Names compare without case or spacing differences. Matching too much is the safe direction.
const same = v => v.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const shared = c => c.binding !== 'device-bound' && c.platformAccount !== null;

/**
 * Exact shapes only. `signer` is a classic G key or a smart-account signer id.
 * @returns {import('./shapes.mjs').KeyCustody[]} A copy.
 */
export function parse(entries) {
  need(Array.isArray(entries) && entries.length <= maxEntries && entries.every(c =>
    exact(c, 'backup,binding,confirmed,device,kind,platformAccount,signer') &&
    typeof c.signer === 'string' && (publicAddress(c.signer) || /^[A-Za-z0-9_-]{1,32}$/.test(c.signer)) &&
    kinds.includes(c.kind) && bindings.includes(c.binding) && label(c.device) &&
    (c.platformAccount === null || label(c.platformAccount)) && (c.backup === null || label(c.backup)) &&
    (c.confirmed === null || Number.isFinite(isoTime(c.confirmed)))) &&
    new Set(entries.map(c => c?.signer)).size === entries.length,
  `The key custody details are invalid (at most ${maxEntries} signers, each listed once, labels of 1 to 64 characters).`);
  return structuredClone(entries);
}

function placed(signers, custody) {
  need(Array.isArray(signers) && signers.every(s => typeof s === 'string') && new Set(signers).size === signers.length,
    'Give each signer once.');
  const entries = parse(custody);
  need(entries.every(c => signers.includes(c.signer)), 'Custody names a signer that is not in this account.');
  return {entries, holder: new Map(entries.map(c => [c.signer, c]))};
}

/**
 * Failure domains for compile() or soroban.simulate(), ordered like `signers`.
 * `loss` merges signers on one device, or on one synced platform account. `theft`
 * also merges a backup that sits where another key lives. Unlisted signers stay alone.
 * @param {string[]} signers Classic keys, ordered like assess().signers, or SmartSigner ids.
 * @returns {{loss:number[],theft:number[]}}
 */
export function domains(signers, custody) {
  const {holder} = placed(signers, custody);
  const base = c => ['d:' + same(c.device), ...shared(c) ? ['a:' + same(c.platformAccount)] : []];
  return {loss: partition(signers, holder, base),
    theft: partition(signers, holder, c => [...base(c), ...c.backup === null ? [] : ['d:' + same(c.backup)]])};
}

/**
 * @param {number} now Milliseconds since the epoch.
 * @param {{snapshot?:import('./scenarios.mjs').Snapshot,staleDays?:number}|null} [options]
 * With a classic snapshot, threshold findings are decided by assess(); without
 * one they are raised at medium and say the threshold was not checked.
 */
export function findings(custody, now, options) {
  const {snapshot, staleDays = defaultStale} = options ?? {};
  need(Number.isFinite(now) && Number.isInteger(staleDays) && staleDays >= 1, 'Give the current time and a whole number of stale days.');
  const keys = snapshot ? assess(snapshot).signers.map(s => s.key) : null;
  const {entries} = placed(keys ?? parse(custody).map(c => c.signer), custody);
  const loss = keys && domains(keys, entries).loss;
  const out = [];
  const add = (code, severity, text, subject) => out.push({code, severity, text, subject, source});
  const alone = group => keys.filter(k => !group.includes(k));

  for (const c of entries) {
    if (c.kind === 'passkey' && c.backup === null) {
      if (!keys) add('passkey-no-backup', 'medium', 'This passkey has no backup. Whether another key can recover was not checked.', c.signer);
      else {
        const gone = keys.filter((_, i) => loss[i] === loss[keys.indexOf(c.signer)]);
        if (!assess(snapshot, gone).changes.canAuthorize) {
          add('passkey-no-backup', 'high', 'This passkey has no backup, and without it nothing else can change the signers.', c.signer);
        }
      }
    }
    if (c.kind === 'unknown' || c.binding === 'unknown') add('unknown-custody', 'medium', 'Where this key lives or how it syncs was not recorded.', c.signer);
    if (c.confirmed !== null && isoTime(c.confirmed) > now) {
      add('confirmation-in-future', 'medium', 'This custody was "confirmed" on a date that has not happened yet, so it is not a confirmation. Check the date.', c.signer);
    } else if (c.confirmed !== null && now - isoTime(c.confirmed) >= staleDays * day) {
      add('confirmation-stale', 'medium', `This custody was last confirmed at least ${staleDays} days ago.`, c.signer);
    }
    if (c.kind === 'software') add('software-key', 'info', 'A software key is exposed to anything that runs on its device.', c.signer);
  }
  const accounts = new Map();
  for (const c of entries.filter(shared)) accounts.set(same(c.platformAccount), [...accounts.get(same(c.platformAccount)) ?? [], c]);
  for (const group of accounts.values()) {
    if (group.length < 2) continue;
    const subject = group[0].platformAccount;
    if (!keys) {
      add('synced-shared-account', 'medium', `${group.length} keys share one platform account. Whether they reach a threshold was not checked.`, subject);
      continue;
    }
    const others = alone(group.map(c => c.signer)), held = assess(snapshot, others);
    if (held.changes.canAuthorize || held.payments.canAuthorize) {
      add('synced-shared-account', 'high', `One platform account holds enough keys to ${held.changes.canAuthorize ? 'change the signers' : 'make payments'}.`, subject);
    }
  }
  return out.sort((a, b) => rank(b.severity) - rank(a.severity));
}
