// Ceremony, runbook and practice-drill panels. Every string, including labels typed by
// the team, goes in through textContent: nothing here can become markup. The label and
// assumptions sit above every result.
const severity = {critical: 'Critical', high: 'High', medium: 'Medium', info: 'Note'};
const phases = {assess: 'Assess', contain: 'Contain', repair: 'Repair', verify: 'Verify', record: 'Record', prepare: 'Prepare', generate: 'Create key',
  backup: 'Back up', enrol: 'Enrol', succession: 'Succession'};
/** What each runbook action means, for pickers and summaries. */
export const actionNames = Object.freeze({'remove-key': 'Remove the affected keys', 'race-remove': 'Remove the affected keys first, before anyone else can',
  'move-funds': 'Move the funds to a new account', 'locked-out': 'Nothing can be done on chain'});
const roleNames = {holder: 'Holder', witness: 'Witness', coordinator: 'Coordinator', 'backup-custodian': 'Backup custodian'};

const make = (doc, tag, className, text) => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const list = (doc, className, items) => {
  const ul = make(doc, 'ul', className);
  for (const text of items) ul.append(make(doc, 'li', '', text));
  return ul;
};
const header = (doc, result) => [make(doc, 'p', 'label', result.label), list(doc, 'assumptions', result.assumptions)];
function findings(doc, items) {
  const ul = make(doc, 'ul', 'risks');
  for (const f of items) {
    const li = make(doc, 'li', f.severity === 'high' || f.severity === 'critical' ? 'warn' : '');
    li.dataset.severity = f.severity;
    li.append(make(doc, 'b', '', (severity[f.severity] ?? f.severity) + ': '), f.text);
    ul.append(li);
  }
  return ul;
}

function stepList(doc, steps, checklist, onToggle) {
  const ol = make(doc, 'ol', 'steps');
  for (const s of steps) {
    const li = make(doc, 'li', s.verdict ? 'verdict-' + s.verdict : '');
    li.dataset.step = s.id;
    li.dataset.phase = s.phase;
    if (checklist) {
      const box = make(doc, 'input');
      box.type = 'checkbox';
      box.checked = checklist.done.includes(s.id);
      box.dataset.step = s.id;
      box.setAttribute?.('aria-label', 'Done: ' + s.id);
      box.onchange = () => onToggle?.(s.id);
      li.append(box);
    }
    li.append(make(doc, 'b', '', (phases[s.phase] ?? s.phase) + (s.verdict ? ' (' + s.verdict + ')' : '') + ': '), s.text);
    if (s.who.length) li.append(make(doc, 'span', 'who', ' Who: ' + s.who.join(', ') + '.'));
    if (s.check) li.append(make(doc, 'span', 'check', ' Check: ' + s.check));
    li.append(make(doc, 'span', 'source', ' [' + s.source + ']'));
    ol.append(li);
  }
  return ol;
}

/** Steps only, for succession and guardian panels. checklist (optional) adds a tick box per step; onToggle gets the step id. */
export function renderSteps(container, steps, checklist, onToggle) {
  const doc = container.ownerDocument;
  container.replaceChildren(stepList(doc, steps, checklist, onToggle));
}

export function renderRunbook(container, runbook, checklist, onToggle) {
  const doc = container.ownerDocument;
  container.replaceChildren(...header(doc, runbook), make(doc, 'h4', '', actionNames[runbook.action]),
    findings(doc, runbook.findings), stepList(doc, runbook.steps, checklist, onToggle),
    make(doc, 'h4', '', 'Do not'), list(doc, 'do-not', runbook.doNot));
}

export function renderCeremony(container, plan, checklist, onToggle) {
  const doc = container.ownerDocument;
  container.replaceChildren(...header(doc, plan),
    list(doc, 'roles', plan.roles.map(r => `${roleNames[r.role]}: ${r.person ?? 'nobody found'}${r.keys.length ? ` (${r.keys.length} key${r.keys.length === 1 ? '' : 's'})` : ''}`)),
    findings(doc, plan.findings), stepList(doc, plan.steps, checklist, onToggle));
}

/** A practice drill: the prompt, the account's settings and one button per action. onChoose receives the action id. */
export function renderDrill(container, drill, onChoose) {
  const doc = container.ownerDocument, {low_threshold: low, med_threshold: med, high_threshold: high} = drill.snapshot.limits;
  const buttons = drill.choices.map(a => {
    const b = make(doc, 'button', '', actionNames[a]);
    b.type = 'button';
    b.dataset.choice = a;
    b.onclick = () => onChoose(a);
    return b;
  });
  container.replaceChildren(make(doc, 'p', 'label', drill.label), make(doc, 'p', '', drill.prompt),
    make(doc, 'p', '', `Weights ${drill.snapshot.keys.map(k => k.weight).join(', ')}. Thresholds: low ${low}, payment ${med}, key-change ${high}. ` +
      `Devices ${drill.devices.join(', ')} (one number per key).`), ...buttons);
}
