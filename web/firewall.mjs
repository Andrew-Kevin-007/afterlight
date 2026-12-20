import {assess,compare} from './scenarios.mjs';
import {compile} from './compiler.mjs';

// Pre-signing firewall. Every verdict comes from assess() and compile(); this
// file only compares the layout before and after a proposed change.
const actions = ['payments', 'changes'];
// Every transaction must also meet its source account's low threshold, so
// losing it stops the account sending anything, including an undo.
const reach = ['low', ...actions];
const verbs = {low: 'send any transaction from this account', payments: 'make payments', changes: 'change keys'};
const letter = d => (d >= 26 ? letter((d / 26 | 0) - 1) : '') + String.fromCharCode(65 + d % 26);
const deviceName = d => 'Device ' + letter(d);
const count = n => `${n} device${n > 1 ? 's' : ''}`;
// What the held keys can still do, after excluding every key not held.
const usable = (snapshot, held) => {
  const keys = assess(snapshot).signers.map(s => s.key);
  return assess(snapshot, keys.filter(k => !held.has(k)));
};
// compile() wants device numbers below the key count; labels keep before-ids.
function compileAt(snapshot, labels) {
  const ids = [...new Set(labels)].sort((a, b) => a - b);
  const r = compile(snapshot, labels.map(l => ids.indexOf(l)));
  if (r.tooLarge) return r;
  for (const a of actions) {
    for (const kind of ['lockout', 'attack']) r[a].singlePoints[kind] = r[a].singlePoints[kind].map(d => ids[d]);
  }
  return r;
}

/**
 * Judge a proposed signer layout against the current one. block: an action no
 * key set can reach any more, or the held keys lose payment or key-change
 * authority. warn: a new single device point, a smaller attacker count,
 * payments above key changes, an unmodelled signer added, or too many devices
 * to check structure. Keys new in `after` are assumed to sit on fresh devices.
 * @param {import('./scenarios.mjs').Snapshot} before
 * @param {import('./scenarios.mjs').Snapshot} after
 * @param {number[]} [devices] Device of each key, ordered like assess(before).signers.
 * @param {string[]} availableKeys Public keys the team can sign with now.
 */
export function check(before, after, devices, availableKeys) {
  compare(before, after);
  if (!Array.isArray(availableKeys) || !availableKeys.every(k => before.keys.some(s => s.key === k))) {
    throw Error('Unknown available signer.');
  }
  const held = new Set(availableKeys), was = assess(before), now = assess(after);
  const x = compile(before, devices);
  const owner = devices ?? was.signers.map((_, i) => i);
  const label = new Map(was.signers.map((s, i) => [s.key, owner[i]]));
  let next = Math.max(-1, ...owner) + 1;
  const placed = [];
  const labels = now.signers.map(({key}) => {
    if (label.has(key)) return label.get(key);
    placed.push({key, device: next});
    return next++;
  });
  const y = compileAt(after, labels);

  const reasons = [];
  const add = (level, code, text, extra) => reasons.push({level, code, text, ...extra});
  const mineBefore = usable(before, held), mineAfter = usable(after, held);
  for (const action of reach) {
    if (was[action].canAuthorize && !now[action].canAuthorize) {
      add('block', 'unreachable', `No set of keys could ${verbs[action]} after this change.`, {action});
    } else if (mineBefore[action].canAuthorize && !mineAfter[action].canAuthorize) {
      add('block', 'authority', `The keys you hold could no longer ${verbs[action]}.`, {action});
    }
  }
  if (x.tooLarge || y.tooLarge) {
    add('warn', 'too-large', 'More than 12 devices: single points and attacker counts were not checked.');
  } else {
    for (const action of actions) {
      for (const device of y[action].singlePoints.lockout) {
        if (!x[action].singlePoints.lockout.includes(device)) add('warn', 'single-point',
          `Losing ${deviceName(device)} alone would stop the team being able to ${verbs[action]}.`, {action, kind: 'lockout', device});
      }
      for (const device of y[action].singlePoints.attack) {
        if (!x[action].singlePoints.attack.includes(device)) add('warn', 'single-point',
          `Stealing ${deviceName(device)} alone would let an attacker ${verbs[action]}.`, {action, kind: 'attack', device});
      }
      const from = x[action].attackers, to = y[action].attackers;
      if ((to ?? Infinity) < (from ?? Infinity)) add('warn', 'attackers', from === null
        ? `An attacker with ${count(to)} could ${verbs[action]}; before, no devices were enough.`
        : `An attacker would need ${count(to)} to ${verbs[action]}, down from ${from}.`, {action, from, to});
    }
  }
  // Whoever meets the key-change bar can add a signer and pay, so a higher
  // payment bar only hides payment attacks.
  if (now.payments.required > now.changes.required && was.payments.required <= was.changes.required) {
    add('warn', 'order', 'Payments would need more weight than key changes. Anyone who can change keys can add a signer and pay.');
  }
  if (after.other > before.other) {
    const n = after.other - before.other;
    add('warn', 'unmodelled', `${n} signer${n > 1 ? 's' : ''} of a kind the model cannot judge (hash, ` +
      'pre-authorized transaction or signed payload) would be added.', {count: n});
  }
  return {verdict: reasons.some(r => r.level === 'block') ? 'block' : reasons.length ? 'warn' : 'allow', reasons, placed};
}

const passphrases = {test: 'TESTNET', public: 'PUBLIC'};
const fields = [['lowThreshold', 'low_threshold'], ['medThreshold', 'med_threshold'], ['highThreshold', 'high_threshold']];
const unjudged = {inflationDest: 'inflation destination', clearFlags: 'cleared flags', setFlags: 'set flags', homeDomain: 'home domain'};
// The strkey of a hash, pre-authorized or signed-payload signer in an operation.
const specialId = (sdk, signer) => signer.sha256Hash ? sdk.StrKey.encodeSha256Hash(signer.sha256Hash)
  : signer.preAuthTx ? sdk.StrKey.encodePreAuthTx(signer.preAuthTx)
  : typeof signer.ed25519SignedPayload === 'string' ? signer.ed25519SignedPayload : null;
const put = (keys, key, weight) => weight === 0 ? keys.filter(k => k.key !== key)
  : keys.some(k => k.key === key) ? keys.map(k => k.key === key ? {...k, weight} : k)
  : [...keys, {key, type: 'ed25519_public_key', weight}];

/**
 * Decode a pasted transaction envelope (fee bumps use their inner transaction)
 * into the `after` snapshot for check(). Only set-options operations on this
 * account are applied, in order; everything else is listed as not judged.
 * Needs the Stellar SDK: pass it as `sdk`, or it is read from globalThis (web/sdk.mjs loadSdk()). Never signs or submits.
 * @param {string} xdrBase64
 * @param {import('./scenarios.mjs').Snapshot} snapshot Current account state.
 * @param {'test'|'public'} network
 * @param {{type:string,key:string}[]} [special] The account's current hash,
 * pre-authorized and signed-payload signers. With it, weight changes and
 * removals of these signers are judged exactly; without it they are counted.
 * @param {object} [sdk] The Stellar SDK namespace. Default: globalThis.StellarSdk.
 */
export function decodeChange(xdrBase64, snapshot, network, special, sdk = globalThis.StellarSdk) {
  if (!sdk?.TransactionBuilder) throw Error('Load the Stellar library first.');
  if (!Object.hasOwn(passphrases, network) || (snapshot?.network !== undefined && snapshot.network !== network)) {
    throw Error('Choose the network of this account.');
  }
  assess(snapshot);
  let tx;
  try {
    tx = sdk.TransactionBuilder.fromXDR(xdrBase64.replace(/\s+/g, ''), sdk.Networks[passphrases[network]]);
  } catch {
    throw Error('Not a Stellar transaction envelope.');
  }
  tx = tx.innerTransaction ?? tx;
  const {address} = snapshot;
  let keys = snapshot.keys.map(k => ({...k})), other = snapshot.other;
  const known = special && new Set(special.map(s => s.key));
  if (known && known.size !== other) throw Error('Special signers do not match the account.');
  const limits = {...snapshot.limits};
  const state = () => ({address, network: snapshot.network, keys, other, limits: {...limits}});
  const operations = tx.operations.map((op, index) => {
    const own = sdk.extractBaseAddress(op.source ?? tx.source) === address;
    if (op.type !== 'setOptions' || !own) {
      return {index, type: op.type, judged: false,
        note: op.type === 'setOptions' ? 'Changes another account: not judged.' : 'Not judged: only set-options operations are checked.'};
    }
    const notes = [];
    let judged = true;
    if (op.masterWeight !== undefined) keys = put(keys, address, op.masterWeight);
    for (const [from, to] of fields) if (op[from] !== undefined) limits[to] = op[from];
    if (op.signer) {
      const {ed25519PublicKey: key, weight} = op.signer;
      if (key === address) throw Error('Stellar rejects the master key as an added signer.');
      const id = key === undefined && known && specialId(sdk, op.signer);
      if (key !== undefined) keys = put(keys, key, weight);
      else if (id && known.has(id)) {
        if (weight === 0) { known.delete(id); other--; }
        notes.push(weight ? 'Changes the weight of an existing unmodelled signer.' : 'Removes an unmodelled signer.');
      } else if (weight > 0) {
        other++;
        if (id) known.add(id);
        notes.push('Adds a hash, pre-authorized or signed-payload signer: counted, not modelled.');
      } else if (id) {
        notes.push('Removes an unmodelled signer the account does not have: no change.');
      } else {
        judged = false;
        notes.push('Removes a hash, pre-authorized or signed-payload signer if present: not judged.');
      }
    }
    const ignored = Object.keys(unjudged).filter(f => op[f] !== undefined);
    if (ignored.length) {
      judged = false;
      notes.push(`Not judged: ${ignored.map(f => unjudged[f]).join(', ')}.`);
    }
    try { assess(state()); } catch { throw Error(`Operation ${index + 1} leaves an invalid account setting.`); }
    return {index, type: op.type, judged, ...(notes.length && {note: notes.join(' ')})};
  });
  return {after: state(), operations, complete: operations.every(o => o.judged)};
}
