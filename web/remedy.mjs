import {assess,compare,publicAddress} from './scenarios.mjs';
import {compile} from './compiler.mjs';
import {customPolicy} from './policy.mjs';

// Turns one compiler fix into ordered set-options operations and an unsigned
// transaction. It never signs and never submits. Every state, before, between
// and after the operations, is judged by assess(); this file only orders and
// encodes. In the browser, await loadSdk() from sdk.mjs before build().
export const defaultFee = 1000;
export const validity = 15 * 60;
const minFee = 100, maxFee = 2 ** 32 - 1, maxSequence = 2n ** 63n - 1n;
const kinds = ['add', 'raise', 'thresholds', 'lower', 'remove'];
const names = {low_threshold: 'low', med_threshold: 'payment', high_threshold: 'key-change'};
const sdkNames = {low_threshold: 'lowThreshold', med_threshold: 'medThreshold', high_threshold: 'highThreshold'};
const types = new Set(['threshold', 'weight', 'add', 'move']);
// The compiler's placeholder signers come from the same fictional roles.
const fictional = new Set(customPolicy(Array(8).fill(1), 1, 1, 1).keys.map(k => k.key));
const realKey = (key, snapshot) => publicAddress(key) && !fictional.has(key) &&
  key !== snapshot.address && !snapshot.keys.some(k => k.key === key);
const needKey = 'Each new signer needs a real G address that is not already on the account.';

// An operation is {key, to} (weight 0 removes, the account key uses masterWeight)
// or {limits: {field: value}}. Removing the account key keeps it at weight 0.
function step(state, op) {
  if (op.limits) return {...state, limits: {...state.limits, ...op.limits}};
  const keys = state.keys.filter(k => k.key !== op.key);
  return {...state, keys: op.to || op.key === state.address
    ? [...keys, {key: op.key, type: 'ed25519_public_key', weight: op.to}] : keys};
}
const forward = c => c.type === 'threshold' ? {limits: {[c.field]: c.to}} : {key: c.key, to: c.type === 'add' ? c.weight : c.to};
const backward = c => c.type === 'threshold' ? {limits: {[c.field]: c.from}} : {key: c.key, to: c.type === 'add' ? 0 : c.from};

function describe(state, op) {
  if (op.limits) {
    const changes = Object.entries(op.limits).map(([field, to]) => ({field, from: state.limits[field], to}));
    return {kind: 'thresholds', changes,
      text: `Set ${changes.map(c => `the ${names[c.field]} threshold from ${c.from} to ${c.to}`).join(' and ')}.`};
  }
  const from = state.keys.find(k => k.key === op.key)?.weight ?? null;
  const kind = from === null ? 'add' : op.to === 0 ? 'remove' : op.to > from ? 'raise' : 'lower';
  const who = op.key === state.address ? `the account key ${op.key}` : `signer ${op.key}`;
  return {kind, key: op.key, from, to: op.to,
    text: {add: `Add ${who} with weight ${op.to}.`, remove: `Remove ${who}.`}[kind] ?? `Change the weight of ${who} from ${from} to ${op.to}.`};
}

// Applies the operations in order. Each state must be a legal account on which
// the held keys alone still meet the key-change (high) threshold and the
// transaction-source (low) threshold, so the account can always act again.
function walk(before, ops, held) {
  const check = (state, i) => {
    const at = i ? `After step ${i},` : 'Now,';
    let usable;
    try {
      usable = assess(state, assess(state).signers.map(s => s.key).filter(k => !held.has(k)));
    } catch (e) {
      throw Error(`${at} the account would be invalid: ${e.message}`);
    }
    if (!usable.changes.canAuthorize) throw Error(`${at} the keys you hold could not approve key changes.`);
    if (!usable.low.canAuthorize) throw Error(`${at} the keys you hold could not send any transaction from this account.`);
    return state;
  };
  let state = check(before, 0);
  const steps = ops.map((op, i) => {
    const seen = describe(state, op);
    state = check(step(state, op), i + 1);
    return seen;
  });
  return {after: state, steps};
}

/**
 * Swap a compiler placeholder for the real public key the user will hold,
 * keeping that key on the device the compiler assigned.
 */
export function replace(fix, placeholder, key) {
  const add = fix.changes.find(c => c.type === 'add' && c.key === placeholder);
  if (!add) throw Error('No new signer with that placeholder key.');
  if (!realKey(key, fix.snapshot)) throw Error(needKey);
  const device = new Map(assess(fix.snapshot).signers.map((s, i) => [s.key === placeholder ? key : s.key, fix.devices[i]]));
  const snapshot = {...fix.snapshot, keys: fix.snapshot.keys.map(k => k.key === placeholder ? {...k, key} : k)};
  return {...fix, snapshot, devices: assess(snapshot).signers.map(s => device.get(s.key)),
    changes: fix.changes.map(c => c === add ? {...c, key, placeholder: false} : c)};
}

/**
 * Order a fixes() result as set-options operations: add signers, raise weights,
 * change thresholds (one operation), lower weights, remove signers. Device moves
 * are physical steps with no transaction. The current account is the fix's
 * after-state with its changes undone; the caller must confirm it matches the
 * live account before building.
 * @param {{changes:object[],snapshot:object,devices:number[]}} fix
 * @param {string[]} availableKeys Public keys the team can sign with now.
 */
export function plan(fix, availableKeys) {
  const {changes, snapshot: target, devices} = fix ?? {};
  if (!Array.isArray(changes) || !changes.length ||
      !changes.every(c => types.has(c?.type) && (c.type !== 'threshold' || c.field in names))) {
    throw Error('Unsupported fix.');
  }
  const edits = changes.filter(c => c.type !== 'move');
  const before = edits.reduceRight((state, c) => step(state, backward(c)), target);
  if (edits.some(c => c.type === 'add' && (c.placeholder || !realKey(c.key, before)))) throw Error(needKey);
  if (!Array.isArray(availableKeys) || !availableKeys.every(k => before.keys.some(s => s.key === k))) {
    throw Error('Unknown available signer.');
  }
  const limits = edits.filter(c => c.type === 'threshold').map(forward);
  const ops = [...edits.filter(c => c.type !== 'threshold').map(forward),
    ...limits.length ? [{limits: Object.assign({}, ...limits.map(l => l.limits))}] : []];
  const rank = op => kinds.indexOf(describe(before, op).kind);
  const operations = ops.sort((a, b) => rank(a) - rank(b));
  const held = [...new Set(availableKeys)];
  const {after, steps} = walk(before, operations, new Set(held));
  if (compare(after, target).changed) throw Error('The fix does not match its own changes.');
  return {
    address: before.address, network: before.network, held, before, after, devices, operations, steps,
    physical: changes.filter(c => c.type === 'move').map(c =>
      ({...c, text: `Move ${c.key} to a separate device. This is a physical step with no transaction.`})),
    outcome: compile(after, devices),
  };
}

const options = (op, address) => op.limits
  ? Object.fromEntries(Object.entries(op.limits).map(([field, value]) => [sdkNames[field], value]))
  : op.key === address ? {masterWeight: op.to} : {signer: {ed25519PublicKey: op.key, weight: op.to}};

// Reads a decoded operation back into the plan's form, refusing anything else.
function read(o, address) {
  const limits = Object.fromEntries(Object.entries(sdkNames).filter(([, n]) => o[n] !== undefined).map(([f, n]) => [f, o[n]]));
  const parts = [o.signer, o.masterWeight, Object.keys(limits).length || undefined].filter(p => p !== undefined);
  if (o.type !== 'setOptions' || o.source !== undefined || parts.length !== 1 ||
      ['inflationDest', 'clearFlags', 'setFlags', 'homeDomain'].some(n => o[n] !== undefined) ||
      (o.signer && !o.signer.ed25519PublicKey)) {
    throw Error('Unexpected operation in the transaction.');
  }
  return o.signer ? {key: o.signer.ed25519PublicKey, to: o.signer.weight}
    : o.masterWeight !== undefined ? {key: address, to: o.masterWeight} : {limits};
}

/**
 * Unsigned transaction for a plan, with a preview decoded from the envelope
 * itself and a SEP-7 link. Never signs, never submits.
 * @param {ReturnType<typeof plan>} plan
 * @param {{address:string,sequence:string,network:'test'|'public',fee?:number}} account
 *   sequence is the account's current sequence number; fee is stroops per operation.
 * @param {object} [sdk] The Stellar SDK namespace.
 */
export function build(plan, {address, sequence, network, fee = defaultFee} = {}, sdk = globalThis.StellarSdk) {
  const {Account, Networks, Operation, Transaction, TransactionBuilder, xdr: xdrTypes} = sdk ?? {};
  if (!TransactionBuilder || !Transaction || !xdrTypes?.TransactionEnvelope || !Networks?.TESTNET) throw Error('Load the verified Stellar library first.');
  const passphrase = {test: Networks.TESTNET, public: Networks.PUBLIC}[network];
  if (!passphrase || ![undefined, network].includes(plan.network)) throw Error('Build on the account\'s own network, test or public.');
  if (address !== plan.address) throw Error('The transaction source must be the account being fixed.');
  if (typeof sequence !== 'string' || !/^\d{1,19}$/.test(sequence) || BigInt(sequence) >= maxSequence) {
    throw Error('Invalid account sequence.');
  }
  const count = plan.operations.length;
  if (!count) throw Error('This fix needs no transaction: it is a physical step only.');
  if (!Number.isInteger(fee) || fee < minFee || fee * count > maxFee) throw Error('Invalid fee.');

  const builder = new TransactionBuilder(new Account(address, sequence), {fee: String(fee), networkPassphrase: passphrase});
  for (const op of plan.operations) builder.addOperation(Operation.setOptions(options(op, address)));
  const xdr = builder.setTimeout(validity).build().toXDR();
  // Preview what the envelope says, not what was meant: decode it and re-walk every state.
  // Read the raw envelope with Transaction itself, not the builder's own fromXDR, so the check does not run
  // through the same path that produced the bytes.
  const tx = new Transaction(xdrTypes.TransactionEnvelope.fromXDR(xdr, 'base64'), passphrase);
  const {after, steps} = walk(plan.before, tx.operations.map(o => read(o, address)), new Set(plan.held));
  if (tx.source !== address || compare(after, plan.after).changed) throw Error('The transaction does not produce the planned account.');
  return {
    xdr,
    uri: `web+stellar:tx?xdr=${encodeURIComponent(xdr)}&network_passphrase=${encodeURIComponent(passphrase)}`,
    preview: {
      source: tx.source, network, passphrase, sequence: tx.sequence, fee: tx.fee,
      validUntil: new Date(Number(tx.timeBounds.maxTime) * 1000).toISOString(),
      operations: steps, physical: plan.physical,
      after: {limits: after.limits, signers: assess(after).signers.map(({key, weight}) => ({key, weight})), report: plan.outcome},
      notice: network === 'public'
        ? 'Unsigned mainnet transaction: it changes who controls real funds. Review in your wallet before signing.'
        : 'Unsigned testnet transaction. Review in your wallet before signing.',
    },
  };
}
