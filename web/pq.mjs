import {assess} from './scenarios.mjs';
import {compile} from './compiler.mjs';
import {labels} from './shapes.mjs';

// Post-quantum readiness as a checklist of what exists, what was rehearsed and what is
// still waiting on the protocol. No score and no claim that an account is quantum-safe.
// A quantum adversary breaks the whole elliptic family at once, so cryptoDomains()
// puts every elliptic signer in one failure domain and compile() does the reporting.
const kinds = {ed25519_public_key: 'elliptic', ed25519_signed_payload: 'elliptic', sha256_hash: 'hash', preauth_tx: 'preauth'};
const hash = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const iso = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
const step = (id, status, text, source) => ({id, status, text, source});
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const keyed = v => object(v) && typeof v.key === 'string' && v.key !== '';

/**
 * Active signers of the snapshot first, in assess().signers order, then the special signers as given.
 * firstSeen is the earliest `observed` of the baselines that list the key: the key has been exposed
 * at least since then. A G address is its public key, so the real first exposure may be earlier.
 * @param {{address:string,keys:object[],other:number,limits:object}} snapshot
 * @param {Array<{type:string,key:string}>} [special]
 * @param {Array<{observed:string,keys:Array<{key:string}>,special?:Array<{key:string}>}>} [baselines]
 * @returns {import('./shapes.mjs').PqSigner[]}
 */
export function families(snapshot, special = [], baselines = []) {
  if (!Array.isArray(special) || !special.every(s => s?.type !== 'ed25519_public_key' && Object.hasOwn(kinds, s?.type) && keyed(s)) ||
      !Array.isArray(baselines) || !baselines.every(b => iso(b?.observed) && Array.isArray(b.keys) && b.keys.every(keyed) &&
        (b.special === undefined || (Array.isArray(b.special) && b.special.every(keyed))))) {
    throw Error('Invalid signers or baselines.');
  }
  // A special signer cannot share its key with an active signer or with another special signer.
  const active = assess(snapshot).signers.map(s => s.key);
  if (new Set([...active, ...special.map(s => s.key)]).size !== active.length + special.length) throw Error('Invalid signers or baselines.');
  const first = new Map();
  for (const b of baselines) {
    for (const {key} of [...b.keys, ...b.special ?? []]) {
      const seen = first.get(key);
      if (seen === undefined || b.observed < seen) first.set(key, b.observed);
    }
  }
  return [...active.map(key => ({key, type: 'ed25519_public_key'})), ...special]
    .map(({key, type}) => ({key, family: kinds[type], firstSeen: first.get(key) ?? null}));
}

/** One device number per item: all elliptic items share device 0, every other item has its own. */
export function cryptoDomains(items) {
  if (!Array.isArray(items) || !items.every(i => ['elliptic', 'hash', 'preauth'].includes(i?.family))) throw Error('Invalid signer families.');
  let next = 1;
  return items.map(i => i.family === 'elliptic' ? 0 : next++);
}

// The rehearsal counts only when both confirmed milestones of the recorded drill are present, with receipts.
function receipts(milestones) {
  if (!Array.isArray(milestones) || !milestones.every(object)) throw Error('Invalid milestones.');
  const found = ['Successor', 'Attestation'].map(title => milestones.filter(m => m?.title === title));
  const ok = found.every(([m, ...rest]) => m && !rest.length && m.event?.result === 'success' && hash(m.event.hash) &&
    Number.isInteger(m.event.ledger) && m.event.ledger > 0);
  return ok ? found.map(([m]) => ({title: m.title, hash: m.event.hash, ledger: m.event.ledger, labels: [labels.drill, labels.committee]})) : null;
}

/**
 * @param {object} snapshot A review snapshot or v2 baseline.
 * @param {{special?:object[],baselines?:object[],milestones?:object[],devices?:number[],contractAccount?:boolean}} [input]
 *   devices: the device map, ordered like assess(snapshot).signers; milestones: timeline.milestones() of the recorded drill;
 *   contractAccount: the team says it holds a contract account (self-reported, never observed).
 * @returns {import('./shapes.mjs').PqReport}
 */
export function plan(snapshot, input) {
  if (!object(snapshot)) throw Error('Invalid snapshot.');
  const {special = snapshot.special ?? [], baselines = [], milestones = [], devices, contractAccount = false} = input ?? {};
  if (typeof contractAccount !== 'boolean') throw Error('contractAccount is true or false.');
  const signers = families(snapshot, special, baselines);
  const found = receipts(milestones);
  const own = devices === undefined ? null : compile(snapshot, devices);
  const quantum = compile(snapshot, cryptoDomains(signers.slice(0, assess(snapshot).signers.length)));
  const survives = own?.tooLarge ? null : own?.survives ?? null;
  const steps = [
    step('recoverable-now', survives >= 1 ? 'done' : 'todo', survives >= 1
      ? `The team survives losing any ${survives === 1 ? 'one device' : `${survives} devices`} today (compiler).`
      : devices === undefined ? 'No device map was given, so survival of a lost device was not checked.'
      : own.tooLarge ? 'More than 12 devices: survival of a lost device was not checked.'
      : survives === null ? 'The thresholds cannot be met even with every device present, so the team cannot act today. Fix this before any migration.'
      : 'The team does not survive losing one device. Fix this before any migration.', 'compiler'),
    step('contract-account-option', contractAccount ? 'done' : 'waiting', contractAccount
      ? 'The team states it holds a contract account that can verify ML-DSA. Afterlight cannot see this.'
      : 'ML-DSA verification is live for contract accounts (Protocol 30, CAP-87); network-level signatures are not part of CAP-87. ' +
        'A classic signature is 64 bytes, so ML-DSA cannot be a classic signer today. This classic account is not a contract account.',
      'facts sections 4 and 5'),
    step('rehearsed', found ? 'done' : 'todo', found
      ? `Testnet rehearsal of a contract-level ML-DSA-65 successor, not a migration of this account. ${labels.drill} ${labels.committee} ` +
        found.map(e => `${e.title}: transaction ${e.hash}, ledger ${e.ledger}.`).join(' ')
      : 'No recorded rehearsal shows both a confirmed ML-DSA successor and the quorum receipts.', 'drill-log'),
    step('classic-pq-signers', 'waiting',
      'Post-quantum signers for classic accounts, without an address change, are planned for Q1 2027 (SDF Stage 2). ' +
      'No CAP was listed when checked on 16 Dec 2026.', 'facts section 4'),
    step('ed25519-retirement', 'waiting',
      'Recovery for accounts that do not migrate is an open design: SDF names a proof of ownership of the secret key as one option.', 'facts section 4'),
  ];
  const findings = [];
  const attack = !quantum.tooLarge && quantum.changes.singlePoints.attack.length > 0;
  if (attack) {
    const others = signers.filter(s => s.family !== 'elliptic').length;
    findings.push({code: 'elliptic-only', severity: 'high', text: 'A quantum adversary breaks every elliptic signer at once, and together they can change keys. ' +
      (others ? `${others} hash or pre-authorized signer${others === 1 ? ' is' : 's are'} not modelled, so none is counted as a defence.` : 'No other kind of signer exists.')});
  }
  findings.push({code: 'key-sizes', severity: 'info', text: 'FIPS 204 key and signature sizes: ML-DSA-44 1,312 / 2,420 bytes, ML-DSA-65 1,952 / 3,309, ML-DSA-87 2,592 / 4,627, ' +
    'against 32 and 64 bytes for Ed25519 (facts section 7). Storage and fee context only.'});
  return {format: 'afterlight-pq', version: 1, signers, steps, evidence: found ?? [], findings};
}
