import {rank} from './shapes.mjs';
import {assumptions as keyAssumptions, source} from './assurance-keys.mjs';

// Three read-only panels for the Tier C models. Each shows its label and its
// assumptions above the result, and writes text only, through textContent:
// a server name or custody label typed by the team can never become markup.
const severity = {critical: 'Critical', high: 'High', medium: 'Medium', info: 'Note'};
const opName = {payment: 'Payments', admin: 'Changes to rules', recovery: 'Recovery'};
const scenarioName = {'device-lost': 'Device lost', 'server-down': 'A server is down', 'identity-stale': 'Identity gone stale',
  'server-malicious': 'One server turns malicious', 'servers-collude': 'Servers collude', 'device-stolen': 'Device stolen'};
const yesNo = v => v === null ? 'not applicable' : v ? 'yes' : 'no';
const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

function builder(container) {
  const doc = container.ownerDocument;
  return (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
}

const list = (el, items, className = 'risks') => {
  const ul = el('ul', className);
  for (const text of items) ul.append(el('li', '', text));
  return ul;
};

function findingList(el, findings) {
  const ul = el('ul', 'risks');
  for (const f of [...findings].sort((a, b) => rank(b.severity) - rank(a.severity))) {
    const item = el('li', rank(f.severity) >= rank('high') ? 'warn' : '');
    item.dataset.severity = f.severity;
    item.append(el('b', '', severity[f.severity] + ': '), f.text);
    if (f.subject !== undefined && f.subject !== null) item.append(el('span', 'small', ` (${f.subject})`));
    ul.append(item);
  }
  return ul;
}

function panel(container, el, {kind, label, assumptions, headline, body}) {
  const box = el('div', 'decision');
  box.dataset.model = kind;
  box.append(el('strong', '', label), el('p', 'small', 'Assumptions:'), list(el, assumptions, 'small'), el('p', '', headline));
  container.replaceChildren(box, ...body);
}

/** @param {Element} container @param {import('./shapes.mjs').SmartSim} sim */
export function renderSoroban(container, sim) {
  if (sim?.format !== 'afterlight-smart-sim' || !Array.isArray(sim.ops)) throw Error('Not a smart account reading.');
  const el = builder(container);
  const rows = sim.ops.map(o => {
    const need = o.attacks[0]?.length, survive = o.lockouts[0]?.length;
    return `${opName[o.op]}: ` + (need === undefined ? 'no set of devices can act. ' : `a thief needs ${count(need, 'device')}. `) +
      (survive === undefined ? '' : survive === 0 ? 'Already unreachable. ' : `The team survives losing ${count(survive - 1, 'device')}. `) +
      `Capped: ${yesNo(o.bounded)}. Delayed change cancellable: ${yesNo(o.cancellable)}.`;
  });
  panel(container, el, {kind: 'soroban', label: sim.label, assumptions: sim.assumptions,
    headline: `Rules can be lifted by a thief: ${yesNo(sim.capBypass)}. Recoverable after losing one device: ${yesNo(sim.recoverable)}.`,
    body: [list(el, rows), findingList(el, sim.findings)]});
}

/** @param {Element} container @param {import('./shapes.mjs').RecoverySim} sim */
export function renderRecovery(container, sim) {
  if (sim?.format !== 'afterlight-sep30-sim' || !Array.isArray(sim.scenarios)) throw Error('Not a recovery server reading.');
  const el = builder(container);
  const rows = sim.scenarios.map(s => `${scenarioName[s.id]}: ` +
    `rescued ${yesNo(s.rescued)}; attacker pays ${yesNo(s.attacker.payments)}, changes ${yesNo(s.attacker.changes)}. ${s.why}`);
  panel(container, el, {kind: 'sep30', label: sim.label, assumptions: sim.assumptions,
    headline: 'Each line is a separate scenario read from the account thresholds.',
    body: [list(el, rows), el('p', 'small', 'Recovery can:'), list(el, sim.can, 'small'),
      el('p', 'small', 'Recovery cannot:'), list(el, sim.cannot, 'small'), findingList(el, sim.findings)]});
}

/** @param {Element} container @param {object[]} found From assurance-keys findings(). */
export function renderKeys(container, found) {
  if (!Array.isArray(found) || !found.every(f => f?.source === source)) throw Error('Not a key custody reading.');
  const el = builder(container);
  panel(container, el, {kind: 'keys', label: 'Self-reported key custody', assumptions: keyAssumptions,
    headline: found.length ? `${count(found.length, 'finding')} from what you typed.` : 'Nothing to flag in what you typed.',
    body: found.length ? [findingList(el, found)] : []});
}
