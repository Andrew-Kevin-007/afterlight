import {loadSdk} from './sdk.mjs';
import {runLifeboat} from './lifeboat.mjs';

const el = id => document.getElementById(id);
const format = n => n ? (BigInt(n) / 10000000n) + '.' + (BigInt(n) % 10000000n).toString().padStart(7,'0') : '';
const stages = {
  arm: ['Set a rescue limit.', 'A fresh contract knows your recovery public key. Let it move up to 10 test XLM, then prepare the freeze.', 'Approve 10 XLM and arm', 'A limited allowance', 'The contract can move funds into its own custody only after the separate recovery key signs. This permission expires.'],
  pay: ['Spend before the freeze.', 'Use the original key to send 8 test XLM. You’ll try the same payment again after the freeze.', 'Pay 8 XLM', 'Freeze prepared', 'Without the required one-time secret, Stellar refused the first freeze attempt. The original key can still pay.'],
  freeze: ['Freeze this account?', 'This permanently disables the original test key. Only the 10 XLM allowance can be rescued in this run. The rest stays locked.', 'Freeze this test account', 'Payment confirmed', 'The freeze uses a different account’s sequence, so spending did not cancel it. We’ll recheck your signers and allowance before submitting.'],
  retryOld: ['Can the original key pay?', 'The funds are still there. Try sending 8 XLM to the same recipient using the original key.', 'Try the original key', 'Account frozen', 'The original key now has zero weight. The account needs one to spend.'],
  sweep: ['Rescue the 10 XLM.', 'Authorize the contract with your separate ML-DSA-65 key. Move the approved amount into the contract.', 'Authorize and move 10 XLM', 'Stellar refused the old key', 'The refusal was about permission. The balance was sufficient. The contract still has its limited allowance.'],
  claim: ['Claim at a new address.', 'Sign a claim bound to the contract, asset, destination and next claim number. Soroban checks the signature before releasing the funds.', 'Claim 10 XLM', '10 XLM in the contract', 'The allowance is exhausted. The recovery key must sign again for this destination.'],
  payNew: ['Prove you can spend it.', 'Send 8 test XLM from the new account. It began with just 5, so it needs the recovered money to pay.', 'Pay 8 XLM from the new account', '10 XLM recovered', 'The new address now has 15 XLM. It uses a regular Stellar signing key.'],
};

function showIds(report) {
  const list = el('rescueIds');
  list.replaceChildren();
  const rows = [
    ['Frozen balance', format(report.frozenStroops)],
    ['Remaining after rescue', format(report.remainingStroops)],
    ['Allowance expiry ledger', report.expiresAtLedger],
    ['Original account', report.owner], ['New account', report.destination], ['Contract', report.contract],
  ];
  for (const [name, value] of rows) {
    if (!value) continue;
    const term = document.createElement('dt');
    term.textContent = name;
    const description = document.createElement('dd');
    description.textContent = value;
    list.append(term, description);
  }
}

function onEvent(event) {
  const item = document.createElement('li');
  item.dataset.result = event.result;
  item.append(event.step);
  const included = event.result === 'success';
  const detail = document.createElement(included ? 'a' : 'span');
  if (included) {
    detail.href = 'https://stellar.expert/explorer/testnet/tx/' + event.hash;
    detail.target = '_blank';
    detail.rel = 'noopener noreferrer';
    detail.textContent = 'Ledger ' + event.ledger + ' ↗';
  } else detail.textContent = 'Refused before inclusion · ' + event.code;
  item.append(detail);
  el('rescueEvents').append(item);
  el('rescueStatus').textContent = event.step + ' · ' + (event.code ?? 'ledger ' + event.ledger);
}

export async function beginRescue(download) {
  const panel = el('rescue');
  if (panel.dataset.state) return;
  panel.dataset.state = 'running';
  el('beginRescue').hidden = true;
  const status = el('rescueStatus');
  const button = el('continueRescue');
  status.textContent = 'Checking browser support and Testnet availability…';
  const onStage = async (name, report) => {
    panel.dataset.stage = name;
    if (name === 'start') return;
    showIds(report);
    const [heading, text, action, milestone, mechanism] = stages[name];
    el('headline').textContent = heading;
    el('rescueText').textContent = text;
    el('milestone').textContent = milestone;
    el('mechanism').textContent = mechanism;
    button.textContent = action;
    button.hidden = false;
    button.focus({preventScroll:true});
    await new Promise(resolve => {
      button.onclick = () => {
        button.hidden = true;
        button.onclick = null;
        status.textContent = 'Checking the result on Stellar Testnet…';
        resolve();
      };
    });
  };
  el('again').onclick = () => location.reload();
  try {
    await loadSdk();
    const receipt = await runLifeboat({onStage, onEvent});
    el('headline').textContent = 'The new account paid.';
    el('rescueText').textContent = 'The recipient received 8 test XLM. You used funds recovered through the contract. The original account is still frozen.';
    el('milestone').textContent = 'Payment confirmed';
    el('mechanism').textContent = format(receipt.remainingStroops) + ' test XLM remain locked. Only the approved 10 XLM moved.';
    el('saveRescue').hidden = false;
    el('saveRescue').onclick = () => download(receipt, 'lifeboat-' + receipt.owner.slice(0, 10));
    panel.dataset.state = 'done';
  } catch (error) {
    el('headline').textContent = 'Recovery run stopped.';
    el('rescueText').textContent = 'Check the last confirmed transaction below. A pending request could still land. Start over only with a fresh disposable account.';
    status.textContent = error?.message?.includes('WebCrypto ML-DSA-65')
      ? 'This browser lacks ML-DSA-65. Use a browser that supports it, or try the classic guided run.'
      : 'Could not verify the ' + (panel.dataset.stage ?? 'setup') + ' step. Nothing was retried.';
    panel.dataset.state = 'failed';
  } finally {
    el('again').hidden = false;
  }
}
