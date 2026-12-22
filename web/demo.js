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
  el('headline').textContent = custom ? 'Pick your own payment.' : 'Can the old key still pay?';
  el('instruction').textContent = custom
    ? 'Run the same test on a fresh account. Choose an amount you can recognize in both ledger records.'
    : 'Start with a temporary account. Pay once, change the key and try the same payment again.';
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

function update(event, index) {
  const {amount, account} = report;
  const stage = [
    ['Pay with the original key.', 'Your backup is ready. Make the first payment while the original key still has permission.', 'Send ' + amount + ' XLM'],
    ['Now retire that key.', 'The first payment went through. Trigger the exact change your account approved before you paid.', 'Switch to the backup'],
    ['Try the old key again.', 'The same account still has funds. Ask Stellar to accept the same amount and recipient with the original key.', 'Try ' + amount + ' XLM again'],
    ['Stellar refused the old key.', 'The signature was valid but the key has zero weight. Try the same payment with your backup.', 'Pay ' + amount + ' XLM with backup'],
    ['Same account. New key.', 'Your backup paid ' + amount + ' XLM. Check both payments below. The sender address stayed the same.', ''],
  ][index];
  el('headline').textContent = stage[0];
  el('instruction').textContent = stage[1];
  el('step').textContent = report.complete ? 'Complete' : 'Step ' + (index + 2) + ' of 5';
  button.textContent = stage[2];
  button.hidden = report.complete;
  el('restart').hidden = !report.complete;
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
  el('original').lastElementChild.textContent = changed ? 'Weight 0' : 'Weight 1';
  el('backup').lastElementChild.textContent = changed ? 'Weight 1' : 'Waiting';
  el('explain').textContent = changed
    ? 'A payment needs weight 1. Only the backup meets it now.'
    : 'Payments need weight 1. The backup is named in the approved switch.';
  el('status').textContent = titles[index] + ' · ' + (event.code ?? 'ledger ' + event.ledger);
  showEvent(event, index);
  el('save').hidden = false;
  el('verify').hidden = !report.complete;
  el('nextRun').hidden = !report.complete;
  if (report.complete && location.hash === '#challenge') {
    el('nextMode').href = '/demo#lifeboat';
    el('nextMode').textContent = 'Try post-quantum recovery →';
  }
  el('checked').textContent = '';
}

button.onclick = async () => {
  if (busy || report?.complete) return;
  const index = events.length;
  busy = true;
  button.disabled = true;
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
