// Afterlight SDK, API version 1: the compiler, firewall, remedy planner, drift check and evidence
// report as one small surface a wallet can call before it shows a signer change.
// Every verdict comes from compile(), assess() or firewall.check(); this file validates input,
// maps results to one summary and nothing else. It reads no network, signs nothing, sends nothing
// and stores nothing: the caller passes records in and acts on what comes back.
// Errors are Error objects with code 'invalid-input' (the input was refused) or 'internal-error' (a defect, with the
// original error as `cause`). A device map lists the device of each key,
// ordered like assess(account).signers (weight descending, then key).
import {compile, fixes} from '../web/compiler.mjs';
import {assess, publicAddress} from '../web/scenarios.mjs';
import {check as firewallCheck, decodeChange} from '../web/firewall.mjs';
import {plan, build, replace} from '../web/remedy.mjs';
import {snapshot, diff, exitCode} from '../web/drift.mjs';
import {build as buildEvidence, verifyReport} from '../web/evidence.mjs';
import {review, holdings} from '../web/horizon-read.mjs';
import {domains} from '../web/org.mjs';

/** @typedef {import('../web/scenarios.mjs').Snapshot} Snapshot */
/** @typedef {import('../web/shapes.mjs').Baseline} Baseline */
/** @typedef {import('../web/shapes.mjs').AssuranceSummary} AssuranceSummary */

export const apiVersion = 1;
export {exitCode};

const simulated = '[SIMULATED CAPABILITY]';
const networks = ['public', 'test'];
const actions = ['payments', 'changes'];
const verbs = {low: 'send any transaction', payments: 'make payments', changes: 'change keys'};
// Severity of one single point, by what it lets a thief or a loss do.
const levels = {attack: {payments: 'high', changes: 'critical'}, lockout: {payments: 'medium', changes: 'high'}};
const order = ['info', 'medium', 'high', 'critical'];
const letter = d => (d >= 26 ? letter((d / 26 | 0) - 1) : '') + String.fromCharCode(65 + d % 26);

const invalid = (message, cause) => Object.assign(Error(message, {cause}), {code: 'invalid-input'});
// A TypeError, RangeError and the like is a defect (here, in a module or in the SDK the caller passed in), never
// a verdict on the input, so it must not look like one: callers that retry or re-ask on 'invalid-input' would hide it.
const defects = [TypeError, RangeError, ReferenceError, SyntaxError, EvalError, URIError];
const fail = error => {
  if (error?.code === 'invalid-input' || error?.code === 'internal-error') throw error;
  if (defects.some(kind => error instanceof kind)) {
    throw Object.assign(Error('Internal error: ' + error.message, {cause: error}), {code: 'internal-error'});
  }
  throw invalid(error?.message ?? 'Invalid input.', error);
};
/** Run `fn`, turning a failure (also a rejected promise) into an 'invalid-input' error, or 'internal-error' for a defect. */
const guard = fn => (...args) => {
  try {
    const result = fn(...args);
    return result instanceof Promise ? result.catch(fail) : result;
  } catch (error) {
    return fail(error);
  }
};

/**
 * Turn a Horizon account record into a v2 baseline. Nothing is read from the network.
 * @param {object} record The JSON body of GET /accounts/{id}.
 * @param {{network:'public'|'test',observed:string}} when observed: ISO time of the read.
 * @returns {Baseline}
 */
export const fromHorizon = guard((record, when) => {
  const {network, observed} = when ?? {};
  if (!networks.includes(network)) throw invalid('Choose test or public.');
  return snapshot({...review(record), holdings: holdings(record), network, ledger: record.last_modified_ledger, observed});
});

// Device maps for the loss and theft readings: the organisation's domains, a given map, or none.
function structure(account, {devices, org} = {}) {
  if (devices != null && org != null) throw invalid('Give a device map or an organisation, not both.');
  if (org != null) {
    const {loss, theft} = domains(org, account);
    const held = new Set(org.holdings.map(h => h.key));
    return {basis: 'organisation', loss, theft, unmapped: assess(account).signers.filter(s => !held.has(s.key)).length};
  }
  if (devices != null) return {basis: 'given', loss: devices, theft: devices};
  return {basis: 'assumed-separate'};
}

const basisLabel = {
  organisation: `${simulated} Organisation map: people, devices and locations are labels the team entered, not observed.`,
  given: `${simulated} Device map: which signer keys share a device is as the caller entered it, not observed.`,
};

/**
 * Judge an account: every number is compile() output, every finding a fixed mapping over it.
 * critical: an unreachable action (low, payments or key changes), or one stolen device that can change keys. high: one stolen device
 * that can pay, or one lost device that stops key changes. medium: one lost device that stops payments,
 * signers the model cannot judge, or too many devices to check (then singlePoints is null: not checked).
 * Otherwise info.
 * @param {Snapshot|Baseline} account
 * @param {{devices?:number[],org?:object}} [options] Neither: every key is assumed to sit on its own device.
 * @returns {AssuranceSummary}
 */
export const check = guard((account, options) => {
  const {basis, loss, theft, unmapped} = structure(account, options ?? {});
  const lossRun = compile(account, loss), theftRun = loss === theft ? lossRun : compile(account, theft);
  const tooLarge = Boolean(lossRun.tooLarge || theftRun.tooLarge);
  const findings = [];
  const add = (code, severity, text, subject) => findings.push({code, severity, text, ...subject && {subject}});
  if (basis === 'assumed-separate') {
    add('devices-assumed', 'info', 'No device map was given, so every key was assumed to sit on its own device. Real shared devices can create single points this reading cannot see.');
  }
  if (unmapped) add('org-unmapped', 'info', `${unmapped} signer key${unmapped === 1 ? ' has' : 's have'} no recorded holder and ${unmapped === 1 ? 'was' : 'were'} treated as on a device of its own.`);
  // Reachability needs no device map, so it is read even when the device search is too large.
  const reach = assess(account);
  for (const action of ['low', ...actions]) {
    if (!reach[action].canAuthorize) add('unreachable', 'critical', `No set of keys can ${verbs[action]}.`, action);
  }
  let single = null;
  if (tooLarge) {
    add('too-large', 'medium', 'More than 12 devices: single points and attacker counts were not checked.');
  } else {
    single = {};
    for (const action of actions) {
      single[action] = {lockout: lossRun[action].singlePoints.lockout, attack: theftRun[action].singlePoints.attack};
      for (const device of single[action].attack) {
        add('single-attack', levels.attack[action], `Stealing Device ${letter(device)} alone would let an attacker ${verbs[action]}.`, `Device ${letter(device)}`);
      }
      for (const device of single[action].lockout) {
        add('single-lockout', levels.lockout[action], `Losing Device ${letter(device)} alone would stop the team being able to ${verbs[action]}.`, `Device ${letter(device)}`);
      }
    }
  }
  const other = reach.other;
  if (other) add('unmodelled', 'medium', lossRun.unmodelled?.note ?? `${other} signers of other kinds are not modelled.`);
  const read = tooLarge ? null : lossRun;
  const {address, network, ledger, observed} = account;
  return {
    format: 'afterlight-assurance', version: 1, account: address, network: network ?? 'sample',
    ledger: Number.isSafeInteger(ledger) && ledger > 0 ? ledger : null,
    observed: typeof observed === 'string' ? observed : null, devices: basis,
    survives: read?.survives ?? null,
    attackers: {payments: tooLarge ? null : theftRun.payments.attackers, changes: tooLarge ? null : theftRun.changes.attackers},
    singlePoints: single, unmodelled: other,
    severity: findings.reduce((worst, f) => order.indexOf(f.severity) > order.indexOf(worst) ? f.severity : worst, 'info'),
    findings, labels: basisLabel[basis] ? [basisLabel[basis]] : [],
  };
});

/**
 * The compiler's full structure for a device map, and the team's reach when `lost` keys are unavailable.
 * @param {string[]} [lost] Public keys of active signers.
 */
export const simulate = guard((account, devices, lost) => ({
  structure: compile(account, devices ?? undefined),
  scenario: lost == null ? null : assess(account, lost),
}));

/**
 * Ranked repairs from fixes(), each with its set-options plan. Nothing is built.
 * A fix that adds a signer needs real keys: pass `keys`, one G address per added signer, in order.
 * Without enough keys its plan is null and `placeholders` lists the keys still to be chosen.
 * @param {string[]} availableKeys Public keys the team can sign with now.
 * @param {string[]} [keys]
 */
export const fix = guard((account, devices, availableKeys, keys = []) => {
  if (!Array.isArray(keys) || !keys.every(publicAddress)) throw invalid('New signer keys must be public G addresses.');
  return fixes(account, devices ?? undefined, availableKeys).map(found => {
    const placeholders = found.changes.filter(c => c.type === 'add' && c.placeholder).map(c => c.key);
    if (placeholders.length > keys.length) return {fix: found, plan: null, placeholders};
    const filled = placeholders.reduce((f, hole, i) => replace(f, hole, keys[i]), found);
    return {fix: filled, plan: plan(filled, availableKeys), placeholders: []};
  });
});

/**
 * Unsigned transaction, preview and SEP-7 link for a plan. The Stellar SDK must be passed in: it is never
 * looked up on globalThis, so a page cannot swap one in. The SDK you pass is trusted: the preview is decoded
 * from the envelope with that SDK's own classes, so a tampered SDK could make a preview and an envelope disagree
 * with what you meant. Pass the library you ship, not one a page supplies.
 * @param {object} fixPlan A plan from fix().
 * @param {{address:string,sequence:string,network:'public'|'test',fee?:number}} source
 * @param {object} sdk The Stellar SDK namespace.
 */
export const prepare = guard((fixPlan, source, sdk) => {
  if (!sdk?.TransactionBuilder) throw invalid('Pass the Stellar SDK as the third argument.');
  return build(fixPlan, source ?? {}, sdk);
});

/**
 * Judge a proposed layout against the current one. block: no key set could act, or the keys held lose authority.
 * @param {number[]} [devices]
 * @param {string[]} availableKeys
 */
export const firewall = guard((before, after, devices, availableKeys) =>
  firewallCheck(before, after, devices ?? undefined, availableKeys));

/**
 * The embed function: call it before showing a signing prompt for a signer change. Give the proposed layout
 * as `after`, or a pasted `envelope`. For an envelope pass the Stellar SDK as `sdk`: without it the guard falls back
 * to globalThis.StellarSdk, which is only as trustworthy as the page that sets it. A block means the wallet must not
 * show a prompt, and so does any thrown error: never show the prompt after a failure. `availableKeys` must list the
 * keys the user really holds (an empty list is refused). An operation the model cannot judge raises allow to at least warn.
 * @param {{account:Snapshot|Baseline,after?:Snapshot,envelope?:string,sdk?:object,network:'public'|'test',devices?:number[],availableKeys:string[]}} change
 */
export const guardSignerChange = guard(change => {
  const {account, after, envelope, sdk, network, devices, availableKeys} = change ?? {};
  if (!Array.isArray(availableKeys) || !availableKeys.length) throw invalid('List the keys you hold in availableKeys.');
  if ((after === undefined) === (envelope === undefined)) throw invalid('Give either the proposed layout or an envelope.');
  if (!networks.includes(network) || (account?.network !== undefined && account.network !== network)) {
    throw invalid('Choose the network of this account.');
  }
  const decoded = envelope === undefined ? null : decodeChange(envelope, account, network, account?.special, sdk);
  const result = firewallCheck(account, decoded?.after ?? after, devices ?? undefined, availableKeys);
  const unjudged = decoded?.operations.filter(o => !o.judged) ?? [];
  const reasons = unjudged.length
    ? [...result.reasons, {level: 'warn', code: 'unjudged', text: `${unjudged.length} of ${decoded.operations.length} operations cannot be judged by this model and were not checked.`, count: unjudged.length}]
    : result.reasons;
  const verdict = result.verdict === 'allow' && unjudged.length ? 'warn' : result.verdict;
  return {verdict, reasons, placed: result.placed, operations: decoded?.operations ?? null, showPrompt: verdict !== 'block'};
});

/**
 * Compare two baselines of the same account; diff() validates both.
 * @param {number[]} [devices] Device of each signer of the earlier baseline.
 */
export const drift = guard((baseline, current, devices) => diff(baseline, current, devices ?? undefined));

/**
 * The exportable evidence report. Returns a Promise: await it. @see ../web/evidence.mjs build().
 * @returns {Promise<object>}
 */
export const evidence = guard(input => buildEvidence(input));

/**
 * Resolves true when the report's hash matches its content. The hash shows the export is unchanged, not who made it.
 * It returns a Promise, which is truthy for any input: `if (verifyEvidence(r))` always passes, so write `await`.
 * @returns {Promise<boolean>}
 */
export const verifyEvidence = guard(report => verifyReport(report));
