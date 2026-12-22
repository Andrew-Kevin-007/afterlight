import {inspect} from './network.mjs';
import {publicAddress} from './scenarios.mjs';
import {runs} from './runs.mjs';

const form = document.querySelector('#lookup');
const input = document.querySelector('#address');
const result = document.querySelector('#answer');
let pending;

function line(tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  result.append(el);
}

input.addEventListener('input', () => {
  pending?.abort();
  result.replaceChildren();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  pending?.abort();
  const address = input.value.trim();
  if (!publicAddress(address)) {
    input.value = '';
    result.textContent = 'Enter a valid public Stellar address starting with G. Nothing was sent.';
    return;
  }
  pending = new AbortController();
  const {signal} = pending;
  result.textContent = 'Reading signer weights from Stellar Testnet…';
  try {
    const {keys, limits, ledger, other} = await inspect(address, 'test', signal);
    if (signal.aborted) return;
    const weight = Math.max(1, limits.med_threshold);
    result.replaceChildren();
    line('strong', 'Payments need a total weight of ' + weight + '.');
    for (const signer of keys) {
      const name = signer.key === address ? 'Original' : 'Additional';
      line('p', name + ' key ' + signer.key.slice(0, 6) + '…' + signer.key.slice(-5) +
        ' · weight ' + signer.weight + (signer.weight >= weight ? ' · meets it alone' : ' · falls short alone'));
    }
    if (!keys.some(key => key.key === address)) line('p', 'The original key has no weight.');
    if (other) line('p', other + ' special signer(s) excluded from this key check.');
    line('small', 'Account last changed at ledger ' + ledger + '. This checks signing weight only.');
  } catch {
    if (!signal.aborted) result.textContent = 'Could not read this account. Check the Testnet address and try again.';
  }
});


const byId = id => document.getElementById(id);
const tabs = ['switchLog','rescueLog'].map(byId);
const verify = byId('recheck');
let current;
function view(i) {
  current = i;
  document.querySelector('.flow')?.classList.toggle('recovery', i === 1);
  tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(i === index)));
  byId('match').textContent = '';
  byId('ledgerRows').replaceChildren(...runs[i].map(([action,ledger,hash]) => {
    const row = document.createElement('tr');
    row.insertCell().textContent = action;
    const state = document.createElement('span');
    state.className = ledger ? 'confirmed' : 'refused';
    state.textContent = ledger ? 'Confirmed' : 'Refused';
    row.insertCell().append(state);
    const cell = row.insertCell();
    if (ledger) {
      const link = document.createElement('a');
      link.href = 'https://stellar.expert/explorer/testnet/tx/' + hash;
      link.textContent = ledger + ' \u2197';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      cell.append(link);
    } else cell.textContent = 'tx_bad_auth';
    return row;
  }));
  byId('note').textContent = 'Stellar rejected the original key before inclusion. That attempt has no ledger entry.';
}
tabs.forEach((tab,i) => tab.onclick = () => view(i));
view(0);
verify.onclick = async () => {
  const index = current;
  verify.disabled = true;
  byId('match').textContent = 'Reading Horizon...';
  try {
    const {corroborate} = await import('./network.mjs');
    const transactions = runs[index].filter(row => row[1]).map(([,ledger,hash]) => ({ledger,hash,result:'success'}));
    const count = await corroborate({network:'Test SDF Network ; September 2015',transactions});
    if (index === current) byId('match').textContent = count + ' included hashes and ledgers matched.';
  } catch {
    if (index === current) byId('match').textContent = 'Could not confirm every record. Testnet history can expire.';
  } finally { verify.disabled = false; }
};

const receiptForm = byId('receiptForm');
if (receiptForm) {
  const picker = byId('receiptFile');
  const submit = receiptForm.querySelector('button');
  const output = byId('receiptResult');
  picker.onchange = () => output.replaceChildren();
  receiptForm.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const [file] = picker.files;
    submit.disabled = picker.disabled = true;
    let report;
    try {
      if (!file || file.size > 16384) throw Error();
      const {verifyHandover, validateHandover} = await import('./verify-handover.mjs');
      report = validateHandover(JSON.parse(await file.text()));
      output.textContent = 'Checking the signatures and payment records…';
      const {loadSdk} = await import('./sdk.mjs');
      await loadSdk();
      await verifyHandover(report);
      const summary = document.createElement('strong');
      summary.textContent = 'Both ' + report.amount + ' XLM payments match.';
      const address = document.createElement('code');
      address.textContent = report.account;
      output.replaceChildren(summary, address,
        'Same sender and recipient. The signatures and approved key change match Stellar. The refused attempt has no ledger entry and cannot be verified independently.');
    } catch {
      output.textContent = report
        ? 'Could not verify the receipt. Check the file and connection. Testnet history can expire.'
        : 'Choose a complete Afterlight handover JSON file (up to 16 KB). No hashes were sent.';
    } finally {
      submit.disabled = picker.disabled = false;
    }
  };
}
