import {customPolicy} from './policy.mjs';
import {allowKeys, bundle, deviceFor, isInt, maxSigners, need, readObject} from './import-core.mjs';

// Reads a pasted Safe (multisig) account: its owners and threshold become a
// smart policy for soroban.simulate(); up to 8 owners also become a classic
// layout for compile(). Safe has no standard export file, so the accepted keys
// are Afterlight's own paste format, named after Safe contract getters
// (docs/research/facts-and-sources.md section 10).
const address = /^0x[0-9a-fA-F]{40}$/;
const zero = /^0x0{40}$/;
const sentinel = /^0x0{39}1$/; // Safe's linked-list marker, never a real owner or module.
const maxModules = 100, maxClassic = 8;
const isAddress = v => typeof v === 'string' && address.test(v);

const notes = Object.freeze([
  'Safe has no standard export file. The accepted fields are Afterlight\'s paste format, named after Safe contract getters (facts section 10).',
  'Every owner counts once toward the threshold, as in Safe. Owner weights are not a Safe feature.',
  'How a guard is read from a deployed Safe was not confirmed (facts section 10), so a pasted guard is taken as typed.',
]);

/**
 * @param {string} text JSON with owners and threshold.
 * @returns {import('./shapes.mjs').ImportResult}
 */
export function importSafe(text) {
  const v = readObject(text);
  allowKeys(v, ['owners', 'threshold'], ['address', 'nonce', 'version', 'masterCopy', 'modules', 'fallbackHandler', 'guard']);
  const {owners, threshold} = v, has = k => Object.hasOwn(v, k);
  need(Array.isArray(owners) && owners.length >= 1, 'Give at least one owner.');
  need(owners.length <= maxSigners, `Refused: more than ${maxSigners} owners.`);
  need(owners.every(isAddress), 'An owner is not a 0x address of 40 hex digits.');
  need(owners.every(o => !zero.test(o) && !sentinel.test(o)), 'The zero address and 0x...01 cannot be a Safe owner.');
  need(new Set(owners.map(o => o.toLowerCase())).size === owners.length, 'An owner appears twice.');
  need(isInt(threshold, 1, owners.length), 'The threshold must be a whole number from 1 to the number of owners.');
  for (const k of ['address', 'masterCopy', 'fallbackHandler', 'guard']) need(!has(k) || isAddress(v[k]), `The ${k} is not a 0x address of 40 hex digits.`);
  need(!has('nonce') || isInt(v.nonce, 0, Number.MAX_SAFE_INTEGER), 'The nonce must be a whole number.');
  need(!has('version') || (typeof v.version === 'string' && /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:\+L2)?$/.test(v.version)), 'The version is not like 1.4.1.');
  const {modules} = v;
  need(!has('modules') || (Array.isArray(modules) && modules.length <= maxModules && modules.every(m => isAddress(m) && !zero.test(m) && !sentinel.test(m))),
    `Modules must be a list of at most ${maxModules} 0x addresses other than zero and 0x...01.`);

  const n = owners.length, id = i => `o${i + 1}`, set = f => has(f) && !zero.test(v[f]);
  const policy = {format: 'afterlight-smart-policy', version: 1,
    signers: owners.map((_, i) => ({id: id(i), scheme: 'delegated', weight: 1, device: deviceFor(i)})),
    rules: [{id: 'default', context: 'default', signers: owners.map((_, i) => id(i)), threshold}]};
  const classic = n <= maxClassic ? customPolicy(Array(n).fill(1), threshold, threshold, threshold) : null;

  const lost = [{feature: 'owner-scheme', severity: 'info', text: 'Owners may be keys or contracts and are opaque here. Each is read as one signer with weight 1.'}];
  if (!has('modules')) lost.push({feature: 'modules', severity: 'medium', text: 'No module list was given, so modules are unknown, not absent. A Safe can have modules that act without owner signatures.'});
  else if (modules.length) lost.push({feature: 'modules', severity: 'critical',
    text: `${modules.length} enabled module${modules.length === 1 ? '' : 's'}. A module can execute transactions from the Safe without owner signatures (execTransactionFromModule), so the threshold does not limit it. What a module can do is not read.`});
  const unknown = ['guard', 'fallbackHandler'].filter(f => !has(f)).map(f => f === 'guard' ? 'guard' : 'fallback handler');
  if (unknown.length) lost.push({feature: 'guard-fallback-unknown', severity: 'info',
    text: `No ${unknown.join(' or ')} was given, so ${unknown.length === 1 ? 'it is' : 'they are'} unknown, not absent. A guard can block transactions and a fallback handler can answer calls for the Safe.`});
  if (set('guard')) lost.push({feature: 'guard', severity: 'medium', text: 'A transaction guard is set. It can block or inspect transactions, and its logic is not modelled.'});
  if (set('fallbackHandler')) lost.push({feature: 'fallback-handler', severity: 'medium', text: 'A fallback handler is set. It answers calls the Safe does not define, and its logic is not modelled.'});
  lost.push({feature: 'chain', severity: 'info', text: 'The account address and its network are not read, and no balance or ownership is verified.'},
    {feature: 'nonce-version', severity: 'info', text: 'Nonce, version and master copy are kept out of the reading. Safe transaction ordering is not modelled.'});
  if (n > 12) lost.push({feature: 'devices', severity: 'medium', text: `Owners beyond the first 12 share simulated devices (the simulator allows 12), so ${n} owners are read on 12 devices and single-device findings are approximate.`});
  if (!classic) lost.push({feature: 'classic', severity: 'info', text: `No classic Stellar layout is given for more than ${maxClassic} owners.`});
  else lost.push({feature: 'classic', severity: 'info', text: 'The classic layout uses fictional Stellar keys with weight 1 each and every threshold set to the Safe threshold. Stellar has no module, guard or fallback-handler equivalent.'});

  return bundle('safe', {policy, classic, ids: owners.map((foreign, i) => ({id: id(i), foreign})), lost, notes});
}
