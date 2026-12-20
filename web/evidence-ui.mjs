import {badge, indexEntry, verifyReport} from './evidence.mjs';

// Printable evidence section. Built with textContent only; downloads go through
// Blob URLs and nothing leaves the device. Each criterion keeps its reason, and
// the supporting records stay collapsed under the score.
const statusText = {met: 'Met', partial: 'Partly met', missing: 'Not met', 'not-provided': 'Not provided'};
const sourceText = {chain: 'Account on the ledger', compiler: 'Compiler', 'drill-log': 'Drill log',
  attestation: 'Attestations', 'self-reported': 'Self-reported'};

function download(doc, name, type, text) {
  const a = doc.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * @param {HTMLElement} container Emptied and refilled.
 * @param {object} report An afterlight-evidence report from build().
 */
export function renderEvidence(container, report) {
  if (report?.format !== 'afterlight-evidence' || !Array.isArray(report.readiness?.criteria)) throw Error('Not an evidence report.');
  const doc = container.ownerDocument;
  const el = (tag, text, css) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (css) node.className = css;
    return node;
  };
  const action = (text, run) => {
    const button = el('button', text, 'secondary');
    button.type = 'button';
    button.onclick = run;
    return button;
  };
  const {readiness} = report;
  const root = el('section', undefined, 'evidence');
  const number = el('strong', String(readiness.score), 'evidence-score');
  number.append(el('small', ` / ${readiness.max}`));
  const check = el('p', 'Checking the hash…', 'hint');
  root.append(el('h3', 'Evidence report'), number,
    el('p', `Rubric ${readiness.rubric} · ${report.generated.slice(0, 10)} · ${report.network === 'public' ? 'Public network' : 'Testnet'}`, 'hint'),
    el('p', report.disclaimer, 'evidence-disclaimer'));

  const list = el('ul', undefined, 'evidence-criteria');
  for (const c of readiness.criteria) {
    const row = el('li', undefined, 'evidence-criterion');
    row.dataset.status = c.status;
    const head = el('b', c.label);
    head.append(el('span', ` ${c.earned} / ${c.weight} · ${statusText[c.status]}`));
    row.append(head, el('small', `${c.why} Source: ${sourceText[c.source]}.`));
    list.append(row);
  }
  root.append(list, el('h4', 'Labels'));
  const labels = el('ul', undefined, 'evidence-labels');
  labels.append(...report.labels.map(text => el('li', text)));

  const details = el('details');
  details.append(el('summary', 'Evidence behind the score'), el('pre', JSON.stringify(report.sections, null, 2)));
  const include = doc.createElement('input');
  include.type = 'checkbox';
  include.disabled = typeof report.account !== 'string';
  const choice = el('label', ' Include the account address in the badge and index entry');
  choice.prepend(include);
  const options = () => ({account: include.checked});
  // The badge and index entry quote the score and hash, so they wait for the hash check.
  const summaries = [
    action('Download badge (SVG)', () => download(doc, 'afterlight-readiness.svg', 'image/svg+xml', badge(report, options()))),
    action('Download index entry', () => download(doc, 'afterlight-index-entry.json', 'application/json',
      JSON.stringify(indexEntry(report, options()), null, 2) + '\n')),
  ];
  for (const button of summaries) button.disabled = true;
  root.append(labels, details, el('p', `SHA-256 ${report.hash}`, 'evidence-hash'),
    el('p', 'The hash shows this export is unchanged. It does not show who made it.', 'hint'), check, choice,
    action('Download report (JSON)', () => download(doc, 'afterlight-evidence.json', 'application/json', JSON.stringify(report, null, 2) + '\n')),
    ...summaries, action('Print', () => doc.defaultView.print()));
  container.replaceChildren(root);
  verifyReport(report).then(ok => {
    check.textContent = ok ? 'The hash matches this content.' : 'The hash does not match this content: the report was changed.';
    check.dataset.ok = String(ok);
    for (const button of summaries) button.disabled = !ok;
  });
}
