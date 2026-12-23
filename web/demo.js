import {createHandover} from './handover.mjs';
import {receipt} from './receipt.mjs';
import {verifyHandover} from './verify-handover.mjs';
import {beginRescue} from './rescue.js';

const el = id => document.getElementById(id);
const explorer = 'https://stellar.expert/explorer/testnet/';
const short = s => s.slice(0, 6) + '…' + s.slice(-6);
const button = el('advance');
const events = [];
const names = ['start', 'pay', 'switchKey', 'retryOld', 'payNew'];
const titles = ['Backup authorized', 'Original key paid', 'Keys switched', 'Original key refused', 'Backup key paid'];
const waiting = ['Funding and preparing your test account…', 'Checking the first payment…',
  'Checking the signed switch and both keys…', 'Waiting for the network’s decision…', 'Checking the recipient’s balance…'];
let run, report, busy = false;

function previewPayment() {
  const value = el('choice').hidden ? '1' : el('amount').value.trim();
  el('planned').textContent = /^[1-5](?:\.\d{1,2})?$/.test(value) && Number(value) <= 5 ? value : '—';
}
el('amount').addEventListener('input', previewPayment);

function prepare() {
  const custom = location.hash === '#challenge';
  const rescue = location.hash === '#lifeboat';
  if (run || busy || el('rescue').dataset.state) {
    // Hash navigation must never create a second in-flight payment.
    location.reload();
    return;
  }
  el('classic').hidden = rescue;
  el('rescue').hidden = !rescue;
  el('guided').setAttribute('aria-current', custom || rescue ? 'false' : 'page');
  el('custom').setAttribute('aria-current', custom ? 'page' : 'false');
  el('pq').setAttribute('aria-current', rescue ? 'page' : 'false');
  if (rescue) {
    el('rescueText').before(el('headline'));
    el('headline').textContent = 'Can you pay after a freeze?';
    return;
  }
  el('instruction').before(el('headline'));
  el('choice').hidden = !custom;
  previewPayment();
  el('headline').textContent = custom ? 'Pick a payment you can trace.' : 'Someone copied your key.';
  el('instruction').textContent = custom
    ? 'Choose the amount. Run the switch on a fresh account, then verify both payments with your receipt.'
    : 'Can you stop the copy from spending and still pay from the same address? Try it with a disposable Stellar account.';
  button.disabled = false;
  el('status').textContent = '';
}

function make(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function showEvent(event, index) {
  const item = document.createElement('li');
  const details = document.createElement('details');
  const summary = make('summary', titles[index]);
  summary.append(make('span', event.code ?? 'Ledger ' + event.ledger));
  details.append(summary);
  function tx(label, hash) {
    const link = make('a', label + ' ↗');
    link.href = explorer + 'tx/' + hash;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    details.append(link, make('code', hash));
  }
  if (event.hash) {
    tx('View transaction', event.hash);
    details.append(make('p', 'Fee · ' + event.feeStroops + ' stroops'));
  } else {
    details.append(make('p', 'Horizon refused this attempt before inclusion. Its fingerprint identifies the attempt, but there is no ledger entry to look up.'), make('code', event.attemptedHash));
  }
  if (!index) {
    details.append(make('p', 'Fingerprint approved for the switch'), make('code', report.handoverHash));
    tx('Fund test payer', report.fundingHash);
    tx('Create accounts', report.creationHash);
  }
  item.append(details);
  el('events').append(item);
}

function compareAttempts() {
  const {transactions, account, recipient, amount} = report;
  const group = el('attempts');
  group.replaceChildren();
  el('route').textContent = amount + ' XLM from ' + short(account) + ' to ' + short(recipient);
  for (const [index, label] of [[1,'Original key'], [3,'Retired key'], [4,'Backup key']]) {
    const item = make('div', '');
    item.append(make('small', label));
    const event = transactions[index];
    if (!event) {
      item.append(make('strong', 'Not tried yet'));
    } else if (event.code) {
      item.className = 'denied';
      item.append(make('strong', 'Refused'), make('small', event.code + ' · 0 XLM moved'));
    } else {
      item.className = 'paid';
      const link = make('a', 'Ledger ' + event.ledger + ' ↗');
      link.href = explorer + 'tx/' + event.hash;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      item.append(make('strong', amount + ' XLM paid'), link);
    }
    group.append(item);
  }
  el('comparison').hidden = false;
}

function update(event, index) {
  const {amount, account} = report;
  const stage = [
    ['Make the first payment.', 'The switch is ready. First, prove that your original key can pay ' + short(report.recipient) + '.', 'Send ' + amount + ' XLM'],
    ['Retire the exposed key.', 'The payment went through. Activate the change you approved earlier to give the backup control of this account.', 'Switch to the backup'],
    ['Can the old key still pay?', 'Try the same amount and recipient with the retired key. This tab will check the signature before Stellar decides whether to accept it.', 'Try ' + amount + ' XLM with the old key'],
    ['Stellar stopped the payment.', 'The old key still signs, but it lost permission to spend. Now try the same payment with your backup.', 'Pay ' + amount + ' XLM with the backup'],
    ['Same account. New key.', 'The backup paid ' + amount + ' XLM to the same recipient. Compare all three attempts below, then check the signatures against Stellar.', ''],
  ][index];
  el('headline').textContent = stage[0];
  el('instruction').textContent = stage[1];
  el('step').textContent = report.complete ? 'Complete' : 'Step ' + (index + 2) + ' of 5';
  button.textContent = stage[2];
  button.hidden = report.complete;
  el('restart').hidden = !report.complete;
  el('nextMode').hidden = !report.complete;
  el('decision').hidden = index !== 3;
  if (index === 3) el('unchanged').textContent = 'Balance stayed at ' + event.balance + ' XLM.';
  if (index >= 1) compareAttempts();
  el('intro').hidden = true;
  el('state').hidden = false;
  el('balance').textContent = event.balance;
  el('identity').href = explorer + 'account/' + account;
  el('identity').textContent = short(account) + ' ↗';
  if (!index) {
    for (const [name, value] of [['Account', account], ['Backup', report.replacement], ['Recipient', report.recipient], ['Trigger', report.trigger]]) {
      el('keys').append(make('dt', name), make('dd', value));
    }
  }
  const changed = index >= 2;
  el('original').classList.toggle('on', !changed);
  el('backup').classList.toggle('on', changed);
  el('original').lastElementChild.textContent = changed ? 'Retired · 0' : 'Active · 1';
  el('backup').lastElementChild.textContent = changed ? 'Active · 1' : 'Waiting';
  el('explain').textContent = changed
    ? 'A payment needs weight 1. Only the backup meets it now.'
    : 'Payments need weight 1. The backup is named in the approved switch.';
  el('status').textContent = titles[index] + ' · ' + (event.code ?? 'ledger ' + event.ledger);
  if (index === 2) el('status').append(make('small', ' Approved and executed hashes match · ' + short(event.hash)));
  if (index === 3) el('status').textContent = 'Stellar checked the retired key.';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const node of [el('headline'), index === 3 ? el('decision') : el('balance')]) {
      node.animate([{opacity:.25, transform:'translateY(6px)'}, {opacity:1, transform:'none'}],
        {duration:320, easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
  showEvent(event, index);
  el('save').hidden = false;
  el('verify').hidden = !report.complete;
  el('nextRun').hidden = !report.complete;
  if (report.complete) {
    el('verify').className = 'primary';
    el('nextMode').before(el('receiptActions'), el('checked'));
  }
  if (report.complete && location.hash === '#challenge') {
    el('nextMode').href = '/demo#lifeboat';
    el('nextMode').textContent = 'Try post-quantum recovery ↗';
  }
  el('checked').textContent = '';
}

button.onclick = async () => {
  if (busy || report?.complete) return;
  const index = events.length;
  busy = true;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  el('status').textContent = waiting[index];
  try {
    run ??= createHandover(el('choice').hidden ? '1' : el('amount').value.trim());
    el('choice').hidden = true;
    const event = await run[names[index]]();
    report = receipt([...events, event]);
    events.push(event);
    update(event, index);
  } catch (error) {
    el('status').textContent = error.message;
    if (run) {
      button.hidden = true;
      el('restart').hidden = false;
      el('instruction').textContent = 'Run stopped. An unconfirmed request may still land. Starting over uses new accounts and never repeats this submission.';
    } else el('amount').focus();
  } finally {
    busy = false;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
};

function download(data, name) {
  const file = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'afterlight-' + name + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
el('save').onclick = () => download(report, report.account.slice(0, 10));
el('beginRescue').onclick = () => beginRescue(download);

el('verify').onclick = async () => {
  const current = report;
  el('verify').disabled = true;
  el('checked').textContent = 'Checking transaction hashes and ledgers with Horizon…';
  try {
    const count = await verifyHandover(current);
    if (report === current) el('checked').textContent = count + ' handover records matched on Testnet. Both payments, signatures and the approved change agree. The refused submission has no ledger record.';
  } catch {
    if (report === current) el('checked').textContent = 'Could not match every included transaction. Check the individual links or retry.';
  } finally {
    el('verify').disabled = false;
  }
};
el('restart').onclick = () => location.reload();
window.addEventListener('hashchange', prepare);
prepare();
