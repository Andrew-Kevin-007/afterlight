import {rank} from './shapes.mjs';

const labels = {critical: 'Critical', high: 'High', medium: 'Medium', info: 'Note'};
// An alert is a change only when the account itself changed. Structure alerts
// restate a change as its effect, and the v1 note says what was not compared.
const isChange = a => a.code !== 'baseline-v1' && !a.code.startsWith('structure:');
const when = iso => iso.slice(0, 16).replace('T', ' ') + ' UTC';

// Text only, through textContent: a home domain or asset code from the network
// can never become markup. Colours come from the data-severity attribute.
/** @param {Element} container @param {import('./shapes.mjs').DriftReport} report */
export function renderDrift(container, report) {
  if (report?.format !== 'afterlight-drift' || !Array.isArray(report.alerts)) throw Error('Not a drift report.');
  const doc = container.ownerDocument;
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const {severity, alerts} = report;
  const changes = alerts.filter(isChange).length;
  const box = el('div', 'decision' + (severity === null ? ' both' : rank(severity) >= rank('high') ? ' at-risk' : ''));
  box.dataset.severity = severity ?? 'none';
  box.append(
    el('strong', '', severity === null ? 'No drift from the saved baseline.'
      : `${changes ? `${changes} change${changes === 1 ? '' : 's'}` : 'No changes'} since the baseline. Worst: ${labels[severity]}.`),
    el('p', 'small', `Baseline: ledger ${report.baseline.ledger}, ${when(report.baseline.observed)}. ` +
      `Now: ledger ${report.current.ledger}, ${when(report.current.observed)}. Nothing is signed or sent.`));
  const list = el('ul', 'risks');
  for (const a of alerts) {
    const item = el('li', rank(a.severity) >= rank('high') ? 'warn' : '');
    item.dataset.severity = a.severity;
    const detail = el('details');
    detail.append(el('summary', '', 'Evidence'),
      el('pre', 'small', JSON.stringify({code: a.code, subject: a.subject, before: a.before, after: a.after}, null, 2)));
    item.append(el('b', '', labels[a.severity] + ': '), a.text, detail);
    list.append(item);
  }
  container.replaceChildren(box, ...(alerts.length ? [list] : []));
}
