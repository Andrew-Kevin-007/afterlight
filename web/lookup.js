import {inspect} from './network.mjs';
import {publicAddress} from './scenarios.mjs';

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


// These are public receipts, never a substitute for a new run.
const runs = [
  [
    ['Approve the backup',6377414,'d57177882ebced21e94ba26e958d9f3978a866b709b08157de49dab40c51bfca'],
    ['Send 2.75 XLM',6377415,'7ba66a1e6322e57b8f1fb0970bedbf59a884c279fdde23ff7ca5170d4bd7e746'],
    ['Switch signing keys',6377416,'934b02b986db216c8a6a5167f8877094b55927975c4e236ac98b561fc8f287f2'],
    ['Retry the original key'],
    ['Pay 2.75 XLM with backup',6377417,'977c73d3bf8ac07a2f9f9daa6c70ecfb518ab7e17826e9fa6b908a912a3d0c8b'],
  ],[
    ['Freeze the account',6370045,'c32a070c8e0bce071ca104cea64aa705874206172324341297fc1b89e3135db7'],
    ['Retry the original key'],
    ['Authorize with ML-DSA',6370046,'5edb0ffe34f20d1666720fbea71edf1c9d3c06f91da864d1927e43fb31550b7a'],
    ['Move 10 XLM to contract',6370047,'4c54cb90d23929b417b8060adba02306e9991f8b6ecf483138a5a2547e1e76fa'],
    ['Claim 10 XLM',6370049,'7522d52705f7a079a196a63c39c2542885047d9ce67d4c769fd3d502c6b14ae1'],
    ['Pay 8 XLM from new address',6370051,'bc3d55b0ab76f475554a3a53f633e9f91b157fce3fb09c55e15b4fad5211d7b9'],
  ],
];
const byId = id => document.getElementById(id);
const tabs = ['switchLog','rescueLog'].map(byId);
const verify = byId('recheck');
let current;
function view(i) {
  current = i;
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

if (document.querySelector('.cinema')) import('./landing.js');
