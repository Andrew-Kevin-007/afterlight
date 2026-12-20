import * as soroban from './soroban.mjs';
import * as recovery from './recovery30.mjs';
import * as custody from './assurance-keys.mjs';
import * as pq from './pq.mjs';
import * as presets from './presets.mjs';
import * as agent from './agent-guard.mjs';
import {renderSoroban, renderRecovery, renderKeys} from './models-ui.mjs';
import {renderPicker, renderFit, renderPq, renderAgentEditor, renderAgent} from './plan-ui.mjs';
import {snapshot as settings} from './drift.mjs';
import {assess} from './scenarios.mjs';
import {rank} from './shapes.mjs';

// Tier C panels of the review workspace. Every verdict comes from the pure modules; this file
// only reads the form, hands the account's settings over and shows what came back as text.
// Nothing here is saved, signed or sent.
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const field = (name, input) => {
  const label = make('label', '', name);
  label.append(input);
  return label;
};
const select = (values, names) => {
  const node = make('select');
  node.append(...values.map((v, i) => Object.assign(make('option', '', names[i]), {value: v})));
  return node;
};
const text = (placeholder, label) => Object.assign(make('input'), {type: 'text', maxLength: 64, placeholder, ariaLabel: label, autocomplete: 'off'});
const date = label => Object.assign(make('input'), {type: 'date', ariaLabel: label, min: '2000-01-01', max: '9999-12-31'});
const clear = (...boxes) => boxes.forEach(box => box.replaceChildren());

/** @param {(id:string)=>HTMLElement} $ @param {()=>({snapshot:object,devices?:number[]}|null)} read The live account, or null. */
export function mountModels($, read) {
  const attempt = (box, run) => {
    try {
      run(read());
    } catch (error) {
      box.replaceChildren(make('p', 'warn', error.message));
    }
  };
  const base = snapshot => settings(snapshot);
  const keysOf = snapshot => assess(base(snapshot)).signers.map(s => s.key);
  const short = key => key.slice(0, 7) + '…' + key.slice(-6);

  $('sorobanLoad').onclick = () => attempt($('sorobanOut'), ({snapshot, devices}) => {
    $('sorobanPolicy').value = JSON.stringify(soroban.fromClassic(base(snapshot), devices), null, 2);
    clear($('sorobanOut'));
  });
  $('sorobanRun').onclick = () => attempt($('sorobanOut'), () => {
    let value;
    try {
      value = JSON.parse($('sorobanPolicy').value);
    } catch {
      throw Error('The policy is not valid JSON. Use "Fill from this account" for a starting point.');
    }
    renderSoroban($('sorobanOut'), soroban.simulate(soroban.parse(value)));
  });

  const rows = {servers: [], custody: []};
  function fillRows(snapshot) {
    const keys = keysOf(snapshot);
    rows.servers = keys.map(key => ({key, use: Object.assign(make('input'), {type: 'checkbox', ariaLabel: 'Recovery server ' + short(key)}),
      name: text('Server name', 'Name for ' + short(key)),
      method: select(['stellar_address', 'phone_number', 'email'], ['Stellar address', 'Phone number', 'Email']), date: date('Identity verified on')}));
    $('serverRows').replaceChildren(...rows.servers.map(r => {
      const row = make('div', 'model-row');
      row.append(make('span', 'key', short(r.key)), field('Is a recovery server', r.use), field('Name', r.name), field('Identity', r.method), field('Verified on', r.date));
      return row;
    }));
    rows.custody = keys.map(key => ({key, kind: select(['hardware', 'passkey', 'software', 'unknown'], ['Hardware key', 'Passkey', 'Software key', 'Unknown']),
      binding: select(['device-bound', 'synced', 'unknown'], ['Stays on one device', 'Synced by a platform account', 'Unknown']),
      device: text('Device', 'Device for ' + short(key)), platform: text('Platform account', 'Platform account for ' + short(key)),
      backup: text('Backup place', 'Backup for ' + short(key)), confirmed: date('Last confirmed on')}));
    $('custodyRows').replaceChildren(...rows.custody.map(r => {
      const row = make('div', 'model-row');
      row.append(make('span', 'key', short(r.key)), field('Kind', r.kind), field('Binding', r.binding), field('Device', r.device),
        field('Platform account', r.platform), field('Backup place', r.backup), field('Last confirmed', r.confirmed));
      return row;
    }));
  }
  // A date input takes years past 9999, which toISOString() rejects with a message that names no field.
  // Future dates are left to the models: a limit of "today" would depend on the reader's time zone.
  const when = value => {
    if (!value) return null;
    const time = Date.parse(value + 'T00:00:00Z');
    if (!(time >= Date.UTC(2000, 0, 1) && time <= Date.UTC(9999, 11, 31))) throw Error('Use a date from 2000 to 9999.');
    return new Date(time).toISOString();
  };
  $('recoveryRun').onclick = () => attempt($('recoveryOut'), ({snapshot}) => {
    const ticked = rows.servers.filter(r => r.use.checked);
    if (ticked.some(r => !r.name.value.trim())) throw Error('Name each recovery server you ticked.');
    const servers = ticked.map(r => ({key: r.key, name: r.name.value.trim(),
      identities: r.date.value ? [{method: r.method.value, verified: when(r.date.value)}] : []}));
    renderRecovery($('recoveryOut'), recovery.simulate(base(snapshot), servers, Date.now()));
  });
  $('custodyRun').onclick = () => attempt($('custodyOut'), ({snapshot}) => {
    const entries = rows.custody.filter(r => r.device.value.trim()).map(r => ({signer: r.key, kind: r.kind.value, binding: r.binding.value,
      device: r.device.value.trim(), platformAccount: r.platform.value.trim() || null, backup: r.backup.value.trim() || null, confirmed: when(r.confirmed.value)}));
    if (!entries.length) throw Error('Type a device for at least one signer.');
    renderKeys($('custodyOut'), custody.findings(custody.parse(entries), Date.now(), {snapshot: base(snapshot)}));
  });

  $('pqRun').onclick = () => attempt($('pqOut'), ({snapshot, devices}) => {
    renderPq($('pqOut'), pq.plan(base(snapshot), {devices, contractAccount: $('pqContract').checked}));
  });

  renderPicker($('presetPicker'), presets.list(), id => attempt($('presetOut'), ({snapshot, devices}) => {
    const baseline = base(snapshot);
    renderFit($('presetOut'), presets.get(id), presets.fit(id, baseline, devices), baseline);
  }));

  const runAgent = raw => attempt($('agentOut'), ({snapshot}) => {
    const rules = agent.parse(raw);
    renderAgent($('agentOut'), agent.scenarios.map(s => agent.simulate(rules, s)));
    const [finding] = agent.classic(base(snapshot), rules.agent);
    const note = make('p', rank(finding.severity) >= rank('high') ? 'warn' : 'small', finding.text);
    note.dataset.severity = finding.severity;
    $('agentOut').append(note);
  });

  return {
    reset() {
      $('models').hidden = true;
      clear($('sorobanOut'), $('recoveryOut'), $('custodyOut'), $('pqOut'), $('presetOut'), $('agentOut'), $('serverRows'), $('custodyRows'), $('agentEditor'));
      $('sorobanPolicy').value = '';
      $('pqContract').checked = false;
    },
    show() {
      const live = read();
      if (!live) return;
      fillRows(live.snapshot);
      const [first] = keysOf(live.snapshot);
      const rules = {agent: first, asset: 'native', perTx: '10.0000000', daily: '50.0000000', cosignAbove: '25.0000000',
        allowlist: [live.snapshot.address], revoked: false};
      renderAgentEditor($('agentEditor'), rules, runAgent);
      runAgent(rules);
      $('models').hidden = false;
    },
  };
}
