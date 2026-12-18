// Operation-weight analysis for classic accounts. Other signer types, source
// account authorization, and unrelated transaction conditions remain separate.
const actions = {low: 'low_threshold', payments: 'med_threshold', changes: 'high_threshold'};
const signatureLimit = 20;
const networks = new Set(['sample', 'test', 'public', undefined]);
const byte = value => Number.isInteger(value) && value >= 0 && value <= 255;

/**
 * @typedef {object} Snapshot
 * @property {string} address Classic account G address.
 * @property {'sample'|'test'|'public'} [network] Omit only for untagged local reviews.
 * @property {Array<{type:'ed25519_public_key',key:string,weight:number}>} keys
 * @property {number} other Count of active non-Ed25519 signers excluded from the model.
 * @property {{low_threshold:number,med_threshold:number,high_threshold:number}} limits
 */

// SEP-23 G addresses encode a version byte, 32 public bytes, and a little-
// endian CRC16-XMODEM. Validate saved snapshots even when working offline.
export function publicAddress(value) {
  if (typeof value !== 'string' || !/^G[A-D][A-Z2-7]{54}$/.test(value)) return false;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, buffer = 0, crc = 0;
  const bytes = [];
  for (const char of value) {
    buffer = (buffer << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 255);
    }
  }
  for (const b of bytes.slice(0, 33)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
  }
  return crc === (bytes[33] | (bytes[34] << 8));
}

function activeKeys(snapshot) {
  if (!publicAddress(snapshot?.address) || !networks.has(snapshot.network) ||
      !Array.isArray(snapshot.keys) || snapshot.keys.length > 21 ||
      !byte(snapshot.other) || !Object.values(actions).every(field => byte(snapshot.limits?.[field]))) {
    throw Error('Invalid account snapshot.');
  }
  const seen = new Set();
  for (const s of snapshot.keys) {
    if (s?.type !== 'ed25519_public_key' || !publicAddress(s.key) || !byte(s.weight) || seen.has(s.key)) {
      throw Error('Invalid or duplicate Ed25519 signer.');
    }
    seen.add(s.key);
  }
  if (seen.size - Number(seen.has(snapshot.address)) + snapshot.other > 20) {
    throw Error('Too many additional signers.');
  }
  return snapshot.keys.filter(s => s.weight > 0)
    .sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : 1));
}

const sum = keys => keys.reduce((weight, s) => weight + s.weight, 0);
const capacity = keys => sum(keys.slice(0, signatureLimit));
const address = s => s.key;

function permissions(keys, limits) {
  const result = {};
  for (const [name, field] of Object.entries(actions)) {
    const threshold = limits[field];
    const required = Math.max(1, threshold);
    const margin = capacity(keys) - required;
    // For nonnegative weights the n largest signers maximize the weight of
    // any n keys. The first sufficient prefix gives one minimum-size set.
    const minimumKeys = [];
    if (margin >= 0) {
      let weight = 0;
      for (const s of keys) {
        minimumKeys.push(s.key);
        weight += s.weight;
        if (weight >= required) break;
      }
    }
    result[name] = {
      threshold, required, margin, canAuthorize: margin >= 0,
      minimum: margin >= 0 ? minimumKeys.length : null,
      minimumKeys,
      solo: keys.filter(s => s.weight >= required).map(address),
      critical: margin < 0 ? [] : keys.filter(s => capacity(keys.filter(k => k !== s)) < required).map(address),
    };
  }
  return result;
}

/**
 * @param {Snapshot} snapshot
 * @param {string[]} lost Distinct unavailable public keys in the active set.
 * Each action's minimum is null when its threshold is unreachable. Margin is
 * signed usable weight minus required weight after excluding unavailable keys.
 */
export function assess(snapshot, lost = []) {
  const keys = activeKeys(snapshot);
  if (!Array.isArray(lost) || lost.length > keys.length) throw Error('Invalid unavailable signers.');
  const missing = new Set(lost);
  const available = keys.filter(s => !missing.has(s.key));
  if (missing.size !== lost.length || keys.length - available.length !== lost.length) {
    throw Error('Unknown or repeated unavailable signer.');
  }
  const baseline = permissions(keys, snapshot.limits);
  const totalWeight = sum(keys);
  const availableWeight = sum(available);
  return {
    totalWeight, availableWeight, usableWeight: capacity(available), lostWeight: totalWeight - availableWeight,
    masterActive: keys.some(s => s.key === snapshot.address),
    other: snapshot.other,
    ...(missing.size ? permissions(available, snapshot.limits) : baseline),
    // Compromise and single-key loss describe the recorded configuration,
    // even when the interactive scenario marks that signer as unavailable.
    signers: keys.map(({key, weight}) => {
      const alone = {}, essential = {};
      for (const name of Object.keys(actions)) {
        alone[name] = baseline[name].solo.includes(key);
        essential[name] = baseline[name].critical.includes(key);
      }
      return {key, weight, master: key === snapshot.address, lost: missing.has(key), alone, essential};
    }),
  };
}

/** Compare active Ed25519 weights, raw thresholds and count of other signers.
 * The normalized input only gives a count for non-Ed25519 signers.
 * @param {Snapshot} previous
 * @param {Snapshot} current
 */
export function compare(previous, current) {
  const beforeKeys = new Map(activeKeys(previous).map(s => [s.key, s.weight]));
  const afterKeys = new Map(activeKeys(current).map(s => [s.key, s.weight]));
  if (previous.address !== current.address || previous.network !== current.network) {
    throw Error('Select the same account and network for both snapshots.');
  }
  const signers = [], thresholds = [];
  const addresses = new Set([...beforeKeys.keys(), ...afterKeys.keys()]);
  for (const key of [...addresses].sort()) {
    const before = beforeKeys.get(key) ?? null;
    const after = afterKeys.get(key) ?? null;
    if (before !== after) signers.push({key, before, after});
  }
  for (const [action, field] of Object.entries(actions)) {
    const before = previous.limits[field];
    const after = current.limits[field];
    if (before !== after) thresholds.push({action, before, after});
  }
  const other = {before: previous.other, after: current.other};
  const changed = signers.length > 0 || thresholds.length > 0 || other.before !== other.after;
  return {changed, signers, thresholds, other};
}
