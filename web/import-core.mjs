import {simulate, maxSigners, maxDevices} from './soroban.mjs';
import {labels, maxImportChars, rank} from './shapes.mjs';

// Shared boundary and packaging for the Safe and Squads importers. Imports are
// read-only translations into Afterlight's own models: nothing is fetched, no
// signature is checked and no foreign rule is enforced here.
export {maxSigners, maxDevices};

export const assumptions = Object.freeze([
  'Imported for reading only. This is a translation into Afterlight\'s models and is not equivalent to the original account.',
  'Nothing was read from any chain: no address was looked up and no signature was checked.',
  'Each signer is assumed to keep its key on a separate device. Afterlight cannot see where keys are kept.',
]);

/** True for a non-null, non-array object. */
export const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
/** Throws a plain Error with a fixed sentence. */
export const need = (ok, text) => { if (!ok) throw Error(text); };

/**
 * Size-checks the text before JSON.parse, then returns the parsed object.
 * Every failure is a plain Error with a fixed sentence.
 * @param {unknown} text
 */
export function readObject(text) {
  need(typeof text === 'string', 'Paste the account as text.');
  need(text.length <= maxImportChars, `Too large: paste at most ${maxImportChars} characters.`);
  let value;
  try { value = JSON.parse(text); } catch { throw Error('Not valid JSON.'); }
  need(isPlain(value), 'Expected one JSON object.');
  return value;
}

/** Refuses any key outside the allowlist (including __proto__), then any missing required key. */
export function allowKeys(value, required, optional = []) {
  for (const k of Object.keys(value)) {
    need(required.includes(k) || optional.includes(k), `Unknown field ${JSON.stringify(k.slice(0, 32))}.`);
  }
  for (const k of required) need(Object.hasOwn(value, k), `Missing field "${k}".`);
}

/** Device for signer i: one each up to `cap` devices, then shared round-robin (simulate() allows 12). */
export const deviceFor = (i, cap = maxDevices) => i % cap;

/** @returns {import('./shapes.mjs').ImportResult} */
export function bundle(source, {policy, classic = null, ids, lost, notes}) {
  return {format: 'afterlight-import', version: 1, source, policy, classic, ids, sim: simulate(policy),
    lost: [...lost].sort((a, b) => rank(b.severity) - rank(a.severity)),
    assumptions: [...assumptions, ...notes], label: labels.simulated};
}
