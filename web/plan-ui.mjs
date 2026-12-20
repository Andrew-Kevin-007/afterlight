import {rank,labels} from './shapes.mjs';

const names = {critical: 'Critical', high: 'High', medium: 'Medium', info: 'Note'};
const states = {done: 'Done', todo: 'To do', waiting: 'Waiting'};
const make = (doc, tag, className, text) => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// Text only, through textContent: nothing from a rule, a label or a finding can become markup.
function findings(doc, items) {
  const list = make(doc, 'ul', 'risks');
  for (const f of items) {
    const item = make(doc, 'li', rank(f.severity) >= rank('high') ? 'warn' : '');
    item.dataset.severity = f.severity;
    item.append(make(doc, 'b', '', names[f.severity] + ': '), f.text);
    list.append(item);
  }
  return list;
}

/** A button per preset. onPick receives the preset id. */
export function renderPicker(container, presets, onPick) {
  const doc = container.ownerDocument;
  container.replaceChildren(...presets.map(p => {
    const button = make(doc, 'button', '', p.label);
    button.type = 'button';
    button.dataset.preset = p.id;
    button.onclick = () => onPick(p.id);
    return button;
  }));
}

/** The preset's risks and emphasis, then the gaps fit() found for the account. */
export function renderFit(container, preset, gaps) {
  const doc = container.ownerDocument, gap = gaps.filter(f => f.code.startsWith('gap-') || f.code === 'issuer-flags');
  const head = make(doc, 'div', 'decision' + (gap.some(f => rank(f.severity) >= rank('high')) ? ' at-risk' : gap.length ? '' : ' both'));
  head.dataset.severity = gap[0]?.severity ?? 'none';
  head.append(make(doc, 'strong', '', gap.length ? `${gap.length} difference${gap.length === 1 ? '' : 's'} from the ${preset.label} template.`
    : `No difference from the ${preset.label} template.`),
    make(doc, 'p', 'small', `Shown first for this vertical: ${preset.emphasis.join(', ')}. The rubric points are unchanged. Nothing is signed or sent.`));
  container.replaceChildren(head, findings(doc, [...gaps, ...preset.risks]));
}

/** @param {import('./shapes.mjs').PqReport} report */
export function renderPq(container, report) {
  if (report?.format !== 'afterlight-pq' || !Array.isArray(report.steps)) throw Error('Not a post-quantum report.');
  const doc = container.ownerDocument, list = make(doc, 'ul', 'risks');
  for (const s of report.steps) {
    const item = make(doc, 'li', s.status === 'todo' ? 'warn' : '');
    item.dataset.status = s.status;
    item.append(make(doc, 'b', '', states[s.status] + ': '), s.text, make(doc, 'span', 'small', ` (${s.source})`));
    list.append(item);
  }
  container.replaceChildren(make(doc, 'p', 'small', 'A checklist of what exists and what is rehearsed. It is not a score and does not say any account is quantum-safe.'),
    list, findings(doc, report.findings));
}

const fields = ['agent', 'asset', 'perTx', 'daily', 'cosignAbove'];
/** Text fields for the rules; onChange gets the raw rules object, to hand to parse(). Allowlist: one address per line. */
export function renderAgentEditor(container, rules, onChange) {
  const doc = container.ownerDocument, inputs = {};
  const read = () => ({...Object.fromEntries(fields.map(f => [f, inputs[f].value])),
    allowlist: inputs.allowlist.value.split('\n').map(s => s.trim()).filter(Boolean), revoked: inputs.revoked.checked});
  const row = (name, input, text) => {
    inputs[name] = input;
    input.id = 'agent-' + name;
    input.oninput = input.onchange = () => onChange(read());
    const label = make(doc, 'label', '', text);
    label.htmlFor = input.id;
    return [label, input];
  };
  const text = (name, label) => row(name, Object.assign(make(doc, 'input'), {value: rules[name], type: 'text'}), label);
  const area = make(doc, 'textarea');
  area.value = rules.allowlist.join('\n');
  const revoked = make(doc, 'input');
  revoked.type = 'checkbox';
  revoked.checked = rules.revoked;
  container.replaceChildren(...text('agent', 'Agent key'), ...text('asset', 'Asset (native or CODE:issuer)'), ...text('perTx', 'Limit per payment'),
    ...text('daily', 'Limit per rolling 24 hours'), ...text('cosignAbove', 'Co-signer needed above'),
    ...row('allowlist', area, 'Allowed recipients, one per line'), ...row('revoked', revoked, 'Agent key revoked'));
}

/** @param {Array<ReturnType<typeof import('./agent-guard.mjs').simulate>>} runs One per scenario. */
export function renderAgent(container, runs) {
  const doc = container.ownerDocument, table = make(doc, 'table', 'small');
  const row = (tag, cells) => {
    const tr = make(doc, 'tr');
    tr.append(...cells.map(c => make(doc, tag, '', c)));
    return tr;
  };
  table.append(row('th', ['Scenario', 'Payments', 'Allowed', 'Co-signer', 'Denied', 'Moved with no human']));
  for (const r of runs) {
    const count = v => String(r.decisions.filter(d => d.verdict === v).length);
    table.append(row('td', [r.scenario, String(r.decisions.length), count('allow'), count('cosign'), count('deny'), r.unattended]));
  }
  const notes = make(doc, 'ul', 'small');
  notes.append(...(runs[0]?.assumptions ?? []).map(a => make(doc, 'li', '', a)));
  container.replaceChildren(make(doc, 'strong', '', runs[0]?.label ?? labels.simulated), notes, table);
}
