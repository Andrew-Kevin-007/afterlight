import {rank} from './shapes.mjs';
import {renderSoroban} from './models-ui.mjs';

// Read-only panel for an imported Safe or Squads account. Everything is written
// through textContent: a foreign address, key or field can never become markup.
const severity = {critical: 'Critical', high: 'High', medium: 'Medium', info: 'Note'};
const sourceName = {safe: 'Safe', squads: 'Squads'};

/** @param {Element} container @param {import('./shapes.mjs').ImportResult} result */
export function renderImport(container, result) {
  if (result?.format !== 'afterlight-import' || !(result.source in sourceName) || !Array.isArray(result.lost) ||
      !Array.isArray(result.ids) || !Array.isArray(result.assumptions) || result.sim === null || typeof result.sim !== 'object' ||
      !result.lost.every(l => l !== null && typeof l === 'object' && l.severity in severity && typeof l.text === 'string' && typeof l.feature === 'string') ||
      !result.ids.every(i => i !== null && typeof i === 'object' && typeof i.id === 'string' && typeof i.foreign === 'string')) throw Error('Not an imported account.');
  const doc = container.ownerDocument;
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const list = (items, className) => {
    const ul = el('ul', className);
    for (const text of items) ul.append(el('li', '', text));
    return ul;
  };

  const head = el('div', 'decision');
  head.dataset.model = 'import';
  head.append(el('strong', '', result.label), el('p', 'small', 'Assumptions:'), list(result.assumptions, 'small'),
    el('p', '', `${sourceName[result.source]} account imported for reading only. Not equivalent to the original.`));

  const lost = el('ul', 'risks');
  for (const l of [...result.lost].sort((a, b) => rank(b.severity) - rank(a.severity))) {
    const item = el('li', rank(l.severity) >= rank('high') ? 'warn' : '');
    item.dataset.severity = l.severity;
    item.append(el('b', '', `${severity[l.severity]}: `), `${l.text} `, el('span', 'small', `(${l.feature})`));
    lost.append(item);
  }
  const sim = el('div');
  renderSoroban(sim, result.sim);
  const map = list(result.ids.map(({id, foreign}) => `${id} = ${foreign}`), 'small');
  map.dataset.role = 'ids';
  container.replaceChildren(head, el('p', '', 'Not carried over, or only approximated:'), lost, sim, el('p', 'small', 'Signers as imported:'), map);
}
