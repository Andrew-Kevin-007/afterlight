import {inspect} from './network.mjs';
import {publicAddress} from './scenarios.mjs';
import {runs} from './runs.mjs';
import {accountRun} from './account-run.mjs';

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
    line('small', 'Account last changed at ledger ' + ledger + '. This checks signing weight only. Account total unknown. Earlier app approvals may still allow spending.');
  } catch {
    if (!signal.aborted) result.textContent = 'Could not read this account. Check the Testnet address and try again.';
  }
});


const byId = id => document.getElementById(id);
const tabs = ['switchLog','rescueLog','accountLog'].map(byId);
const logs = [...runs,accountRun.transactions.map(t=>[t.step,t.ledger,t.hash,t.result])];
const verify = byId('recheck');
let current;
function view(i) {
  current = i;
  document.querySelector('.flow')?.classList.toggle('recovery', i === 1);
  tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(i === index)));
  byId('match').textContent = '';
  byId('ledgerRows').replaceChildren(...logs[i].map(([action,ledger,hash,result]) => {
    const row = document.createElement('tr');
    row.insertCell().textContent = action;
    const state = document.createElement('span');
    const success = ledger && result !== 'failed on ledger';
    state.className = success ? 'confirmed' : 'refused';
    state.textContent = success ? 'Confirmed' : 'Refused';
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
  const proof = accountRun.transactions.find(t=>t.proofBytes);
  byId('note').textContent = i===2 ?
    '1,000 permissions signed locally. A ' + proof.proofBytes.toLocaleString('en-US') +
    '-byte proof revoked them with one writable ledger entry. Both old requests failed on the ledger. The original key was refused before inclusion.' :
    'Stellar rejected the original key before inclusion. That attempt has no ledger entry.';
}
tabs.forEach((tab,i) => tab.onclick = () => view(i));
view(2);
verify.onclick = async () => {
  const index = current;
  verify.disabled = true;
  byId('match').textContent = 'Reading Horizon...';
  try {
    if (index===2) {
      byId('match').textContent='Checking the contract calls and ledger events…';
      const {loadSdk}=await import('./sdk.mjs');
      const {verifyAccountReceipt}=await import('./verify-account.mjs');
      await loadSdk();
      const {count,stopped}=await verifyAccountReceipt(accountRun);
      if(index===current)byId('match').textContent=count+' transactions match. Both old requests failed after recovery replaced their permissions.'+
        (stopped?' Recovery came before the waiting 300 XLM could leave.':'');
      return;
    }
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
    let report, stage = 'file';
    try {
      if (!file || file.size > 32768) throw Error();
      const input=JSON.parse(await file.text());
      stage = 'load';
      const {verifyHandover, validateHandover} = await import('./verify-handover.mjs');
      if(input.format==='afterlight-account-v1'){
        const {verifyAccountReceipt,validateAccountReceipt}=await import('./verify-account.mjs');
        stage = 'file';
        report=validateAccountReceipt(input);
        stage = 'load';
        output.textContent='Checking the account, payments and recovery proof transaction…';
        const {loadSdk}=await import('./sdk.mjs');
        await loadSdk();
        stage = 'ledger';
        const {count,stopped}=await verifyAccountReceipt(report);
        output.textContent=count===13?'13 transactions match. Invoice A settled once and its retry moved nothing. Invoice B settled during recovery.':count===7?'7 transactions match. The over-cap request moved nothing and ended that app’s permission. A different app then paid from the same address.':
          count+' transactions match. Two requests for the replaced permissions failed on the ledger, then the same account paid. '+
          (count===12?'The waiting 300 XLM left before the recovery.':stopped?'Recovery came before the waiting 300 XLM could leave.':'The waiting 300 XLM could have left before the recovery. This receipt would not show it.')+
          ' The ledger cannot confirm who signed the refused requests, the number of local grants or the refusal at submission.';
        return;
      }
      stage = 'file';
      report = validateHandover(input);
      stage = 'load';
      output.textContent = 'Checking the signatures and payment records…';
      const {loadSdk} = await import('./sdk.mjs');
      await loadSdk();
      stage = 'ledger';
      await verifyHandover(report);
      const summary = document.createElement('strong');
      summary.textContent = 'Both ' + report.amount + ' XLM payments match.';
      const address = document.createElement('code');
      address.textContent = report.account;
      output.replaceChildren(summary, address,
        'Same sender and recipient. The signatures and approved key change match Stellar. The refused attempt has no ledger entry and cannot be verified independently.');
    } catch (error) {
      const verdict = document.createElement('strong');
      let detail;
      if (stage === 'file') {
        verdict.textContent = 'This is not a complete Afterlight receipt.';
        detail = 'The file is unfinished, was changed or is over 32 KB. No hashes were sent.';
      } else if (stage === 'load') {
        verdict.textContent = 'The checker did not load.';
        detail = 'This says nothing about your receipt. Check your connection and try again.';
      } else if (error.reason === 'unavailable') {
        verdict.textContent = 'Could not reach Stellar.';
        detail = 'This says nothing about your receipt. Check your connection and try again.';
      } else if (error.reason === 'missing') {
        verdict.textContent = 'Stellar has no matching record.';
        detail = error.message + ' The receipt may have been changed, or Testnet may have been reset since the run.';
      } else {
        verdict.textContent = 'This receipt does not match Stellar.';
        detail = (error.row ? 'Transaction ' + error.row + ' in the file differs from the ledger.' : 'Its details differ from the ledger.') +
          ' The file was probably changed or damaged after the run.';
      }
      output.replaceChildren(verdict, ' ' + detail);
    } finally {
      submit.disabled = picker.disabled = false;
    }
  };
}
