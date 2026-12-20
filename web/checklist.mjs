import {publicAddress} from './scenarios.mjs';

// Tick-lists for a ceremony, a runbook or a succession drill. Only the account and
// step ids are kept: no labels, keys of other kinds or step text ever reach storage.
// A tick records what the team says it did. Nothing here observes or performs a step.
export const storageKey = 'afterlight.checklist.v1';
export const maxLists = 20, maxSteps = 200;
const kinds = ['ceremony', 'runbook', 'succession'];
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/;
const exact = (o, keys) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).sort().join() === keys;
const unique = a => Array.isArray(a) && new Set(a).size === a.length && a.every(id => typeof id === 'string' && idPattern.test(id));

/** Exact shape only. Returns a copy; throws a plain Error on anything else. */
export function parse(list) {
  if (!exact(list, 'account,done,format,kind,steps,version') || list.format !== 'afterlight-checklist' || list.version !== 1 ||
      !kinds.includes(list.kind) || !publicAddress(list.account) || !unique(list.steps) || list.steps.length > maxSteps ||
      !unique(list.done) || !list.done.every(id => list.steps.includes(id))) throw Error('The checklist is invalid.');
  return structuredClone(list);
}

/** An id that changes with what the step says and who does it (FNV-1a), so a tick never follows a step whose task changed. */
export function stamp(id, ...parts) {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(parts)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return `${id}.${(h >>> 0).toString(36)}`;
}

// Step objects or their ids.
const ids = steps => Array.isArray(steps) ? steps.map(s => typeof s === 'string' ? s : s?.id) : steps;

/** @param {Array<{id:string}|string>} steps Step objects or their ids. */
export const start = (kind, account, steps) =>
  parse({format: 'afterlight-checklist', version: 1, kind, account, steps: ids(steps), done: []});

/** Flips one step. An id that is not in `steps` is refused. Returns a new list. */
export function toggle(list, stepId) {
  const l = parse(list);
  if (!l.steps.includes(stepId)) throw Error('That step is not in this checklist.');
  return {...l, done: l.steps.filter(id => l.done.includes(id) !== (id === stepId))};
}

/** Follows regenerated steps: ticks for steps that no longer exist are dropped. */
export function sync(list, steps) {
  const l = parse(list), now = ids(steps);
  return parse({...l, steps: now, done: l.done.filter(id => Array.isArray(now) && now.includes(id))});
}

/** Puts a list in place of any list of the same kind and account. Past the limit the oldest goes. */
export function put(lists, list) {
  const l = parse(list);
  return [...lists.filter(x => x.kind !== l.kind || x.account !== l.account), l].slice(-maxLists);
}

/** The saved lists, or [] when none are saved. A corrupt entry throws; it is never half-read. */
export function load(storage = globalThis.localStorage) {
  const saved = storage.getItem(storageKey);
  if (saved === null) return [];
  try {
    const lists = JSON.parse(saved);
    if (!Array.isArray(lists) || lists.length > maxLists) throw 0;
    return lists.map(parse);
  } catch {
    throw Error('The saved checklists are invalid. Clear them to start again.');
  }
}

export function save(lists, storage = globalThis.localStorage) {
  if (!Array.isArray(lists) || lists.length > maxLists) throw Error('Keep at most ' + maxLists + ' checklists.');
  storage.setItem(storageKey, JSON.stringify(lists.map(parse)));
}
