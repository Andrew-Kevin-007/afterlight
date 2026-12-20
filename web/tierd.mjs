import * as ceremony from './ceremony.mjs';
import * as runbook from './runbook.mjs';
import * as training from './training.mjs';
import * as checklist from './checklist.mjs';
import * as presets from './presets.mjs';
import * as guardian from './guardian.mjs';
import * as office from './family-office.mjs';
import {importSafe} from './import-safe.mjs';
import {importSquads} from './import-squads.mjs';
import {renderImport} from './import-ui.mjs';
import {renderSteps, renderRunbook, renderCeremony, renderDrill, actionNames} from './steps-ui.mjs';
import {renderSoroban, renderRecovery} from './models-ui.mjs';
import {renderFit} from './plan-ui.mjs';
import {snapshot as settings} from './drift.mjs';
import {assess} from './scenarios.mjs';
import {rank} from './shapes.mjs';

// Tier D panels of the review workspace: key ceremony, incident runbooks, practice drills,
// guardian and succession templates, and the Safe and Squads importers. Every verdict comes
// from the pure modules; this file reads the form and shows what came back as text. Only
// step ids and practice results are saved, in this browser. Nothing is signed or sent.
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const bullets = (className, items) => {
  const list = make('ul', className);
  list.append(...items.map(text => make('li', '', text)));
  return list;
};
const findingList = items => {
  const list = make('ul', 'risks');
  for (const f of items) {
    const li = make('li', rank(f.severity) >= rank('high') ? 'warn' : '', f.text);
    li.dataset.severity = f.severity;
    list.append(li);
  }
  return list;
};
const short = key => key.slice(0, 7) + '…' + key.slice(-6);
const kindNames = {'lost-key': 'A key is lost', 'stolen-device': 'A device is stolen', 'departed-signer': 'A signer has left', 'compromised-signer': 'A key is compromised'};
const importers = {safe: ['Safe multisig', importSafe], squads: ['Squads multisig', importSquads]};

/** @param {(id:string)=>HTMLElement} $ @param {()=>({snapshot:object,devices?:number[],org?:object}|null)} read The live account, or null. */
export function mountTierD($, read) {
  const base = snapshot => settings(snapshot);
  const fail = (box, error) => box.replaceChildren(make('p', 'warn', error.message));
  const attempt = (box, run) => {
    try {
      const live = read();
      if (live) run(live);
    } catch (error) {
      fail(box, error);
    }
  };
  const storing = write => {
    try {
      write(localStorage);
      return '';
    } catch {
      return 'Storage is unavailable, so ticks and results are kept in this tab only.';
    }
  };

  // Saved tick-lists: one per kind and account, step ids only.
  let lists = [];
  const ticks = (box, kind, account, steps, draw) => {
    let saved = '';
    try {
      lists = checklist.load(localStorage);
    } catch (error) {
      saved = error.message.replace('Clear them to start again.', 'This list starts fresh, and your next tick replaces them.');
      lists = [];
    }
    const old = lists.find(l => l.kind === kind && l.account === account);
    let list = old ? checklist.sync(old, steps) : checklist.start(kind, account, steps);
    const paint = () => {
      draw(box, list, id => {
        list = checklist.toggle(list, id);
        lists = checklist.put(lists, list);
        const note = storing(store => checklist.save(lists, store));
        paint();
        if (note) box.append(make('p', 'small', note));
      });
      if (saved) box.append(make('p', 'small', saved));
    };
    paint();
  };

  const people = org => (org?.people ?? []).filter(p => org.holdings.some(h => h.person === p.id));
  const holder = (org, key) => org?.people.find(p => p.id === org.holdings.find(h => h.key === key)?.person)?.label;

  // Key ceremony.
  $('ceremonyRun').onclick = () => attempt($('ceremonyOut'), ({snapshot, devices, org}) => {
    if (!org?.holdings.length) throw Error('Record who holds each key first, in "Who holds each key" above.');
    const snap = base(snapshot), plan = ceremony.plan({snapshot: snap, org, devices, now: Date.now()});
    ticks($('ceremonyOut'), 'ceremony', snap.address, plan.steps, (box, list, onToggle) => renderCeremony(box, plan, list, onToggle));
  });

  // Incident runbooks.
  const incident = {kind: $('incidentKind'), who: $('incidentWho')};
  incident.kind.replaceChildren(...runbook.kinds.map(k => Object.assign(make('option', '', kindNames[k]), {value: k})));
  const fillWho = () => {
    const live = read();
    if (!live) return;
    const person = incident.kind.value === 'departed-signer', keys = assess(base(live.snapshot)).signers.map(s => s.key);
    incident.who.replaceChildren(...(person ? people(live.org).map(p => [p.id, p.label]) :
      keys.map(k => [k, short(k) + (holder(live.org, k) ? ' · ' + holder(live.org, k) : '')])).map(([value, name]) => Object.assign(make('option', '', name), {value})));
    incident.who.ariaLabel = person ? 'Person who left' : 'Affected key';
  };
  incident.kind.onchange = fillWho;
  $('incident-runbooks').ontoggle = event => { if (event.target.open) fillWho(); };
  $('runbookRun').onclick = () => attempt($('runbookOut'), ({snapshot, devices, org}) => {
    const snap = base(snapshot), pick = incident.who.value;
    if (!pick) throw Error(incident.kind.value === 'departed-signer' ? 'Record a key holder first, in "Who holds each key" above.' : 'Pick the affected key.');
    const run = runbook.generate({snapshot: snap, org, devices, availableKeys: assess(snap).signers.map(s => s.key),
      incident: incident.kind.value === 'departed-signer' ? {kind: 'departed-signer', person: pick} : {kind: incident.kind.value, keys: [pick]}});
    ticks($('runbookOut'), 'runbook', snap.address, run.steps, (box, list, onToggle) => renderRunbook(box, run, list, onToggle));
  });

  // Training mode: fictional accounts only.
  let progress = training.fresh(), queue = [], at = 0, loadNote = '';
  const tally = () => `Saved here: ${progress.attempts.filter(a => a.correct).length} right of ${progress.attempts.length} practice answers.`;
  const drillNow = () => {
    const box = $('trainingOut');
    if (at >= queue.length) return box.replaceChildren(make('p', '', 'Round finished. ' + tally()));
    const drill = queue[at];
    renderDrill(box, drill, chosen => {
      const result = training.score(drill, chosen);
      progress = training.record(progress, drill, chosen, Date.now());
      const note = storing(store => training.save(progress, store));
      const next = Object.assign(make('button', '', at + 1 < queue.length ? 'Next drill' : 'Finish'), {type: 'button'});
      next.onclick = () => { at++; drillNow(); };
      box.replaceChildren(make('p', 'label', drill.label), make('p', result.correct ? '' : 'warn', (result.correct ? 'Right. ' : 'Not quite. The runbook says: ' + actionNames[drill.expected] + '. ') + result.why),
        make('p', 'small', [tally(), loadNote, note].filter(Boolean).join(' ')), next);
    });
    if (loadNote) box.append(make('p', 'small', loadNote));
  };
  $('trainingRun').onclick = () => {
    const box = $('trainingOut');
    try {
      const seed = Number($('trainingSeed').value);
      progress = training.fresh();
      loadNote = '';
      try {
        progress = training.load(localStorage);
      } catch (error) {
        loadNote = error.message.includes('invalid') ? error.message.replace('Clear it to start again.', 'This round starts fresh, and your next answer replaces it.')
          : 'Storage is unavailable, so results are kept in this tab only.';
      }
      queue = training.drills(seed);
      at = 0;
      drillNow();
    } catch (error) {
      fail(box, error);
    }
  };

  // Guardian, inheritance and family-office templates, in the presets picker.
  const guardianPanel = template => {
    const box = make('div'), reading = make('div'), steps = make('div');
    box.append(make('p', 'label', template.label), make('h4', '', template.title),
      make('p', 'small', 'Holders: ' + template.holders.map(h => `${h.role} (${h.device}, ${h.location})`).join('; ') + '.'));
    if (template.model === 'smart') renderSoroban(reading, template.reading);
    else if (template.model === 'sep30') renderRecovery(reading, template.reading);
    else reading.append(make('p', 'small', `Pre-authorised signer weight ${template.reading.preauthWeight}. The readings before and after the heir's key come from the compiler.`));
    renderSteps(steps, template.steps);
    box.append(bullets('assumptions small', template.assumptions), reading, findingList(template.findings), steps);
    $('presetOut').replaceChildren(box);
  };
  const succession = ({snapshot, devices}) => {
    const baseline = base(snapshot), out = $('presetOut'), drill = office.drill(), steps = make('div');
    renderFit(out, office.preset, presets.fit(office.preset, baseline, devices), baseline);
    renderSteps(steps, drill.steps);
    out.append(make('h4', '', 'Succession drill on the template (not your account)'), make('p', 'label', drill.label),
      bullets('assumptions small', drill.assumptions), steps, findingList(drill.findings), make('p', 'small', drill.privacy));
  };
  const picker = $('presetPicker');
  for (const entry of [...office.entries, ...guardian.entries]) {
    const button = Object.assign(make('button', '', entry.label), {type: 'button'});
    button.dataset.preset = entry.id;
    button.dataset.kind = entry.kind;
    button.onclick = () => attempt($('presetOut'), live => entry.kind === 'guardian' ?
      guardianPanel(guardian.templates().find(t => t.id === entry.id)) : succession(live));
    picker.append(button);
  }

  // Safe and Squads import.
  const source = $('importSource');
  source.replaceChildren(...Object.entries(importers).map(([id, [name]]) => Object.assign(make('option', '', name), {value: id})));
  $('importRun').onclick = () => {
    const box = $('importOut');
    try {
      renderImport(box, importers[source.value][1]($('importText').value));
    } catch (error) {
      fail(box, error);
    }
  };

  $('forgetPractice').onclick = () => {
    let note = 'Saved checklists and practice results removed from this browser.';
    try {
      localStorage.removeItem(checklist.storageKey);
      localStorage.removeItem(training.storageKey);
    } catch {
      note = 'Could not remove data. Clear site storage in your browser.';
    }
    lists = [];
    progress = training.fresh();
    queue = [];
    at = 0;
    for (const id of ['ceremonyOut', 'runbookOut', 'trainingOut']) $(id).replaceChildren();
    $('practiceNote').textContent = note;
  };

  return {
    reset() {
      $('tierd').hidden = true;
      for (const id of ['ceremonyOut', 'runbookOut', 'trainingOut', 'importOut', 'practiceNote']) $(id).replaceChildren();
      $('importText').value = '';
      queue = [];
      at = 0;
    },
    show() {
      if (!read()) return;
      fillWho();
      $('tierd').hidden = false;
    },
  };
}
