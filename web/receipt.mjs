import {publicAddress} from './scenarios.mjs';

const steps = ['start', 'pay', 'switchKey', 'retryOld', 'payNew'];
const hash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const ledger = n => Number.isSafeInteger(n) && n > 0;
const units = s => BigInt(s.replace('.', ''));
const assert = ok => { if (!ok) throw Error('Inconsistent handover receipt. Stop this run.'); };

// Only explicit public fields may leave the runner. A rejection has no ledger
// number and must never be passed off as an included transaction.
export function receipt(events) {
  assert(Array.isArray(events) && events.length > 0 && events.length <= steps.length);
  const {account, recipient, replacement, trigger, fundingHash, creationHash,
    creationLedger, handoverHash, amount} = events[0];
  const ids = [account, recipient, replacement, trigger];
  assert(ids.every(publicAddress) && new Set(ids).size === ids.length);
  assert([fundingHash, creationHash, handoverHash].every(hash) && ledger(creationLedger));
  assert(typeof amount === 'string' && /^[1-5](?:\.\d{1,2})?$/.test(amount) && Number(amount) <= 5);
  const [whole, fraction = ''] = amount.split('.');
  const sent = BigInt(whole + fraction.padEnd(7, '0'));
  let balance = 200000000n;
  let latest = creationLedger;
  assert(new Set([fundingHash, creationHash, handoverHash]).size === 3);
  const seen = new Set([fundingHash, creationHash]);
  const transactions = events.map((e, i) => {
    assert(e.step === steps[i] && e.account === account && e.amount === amount &&
      e.recipient === recipient && e.replacement === replacement);
    const item = {step:e.step, result:e.result, balance:e.balance};
    assert(typeof e.balance === 'string' && /^\d{1,2}\.\d{7}$/.test(e.balance));
    if (e.step === 'retryOld') {
      assert(e.result === 'rejected at submission' && e.code === 'tx_bad_auth' &&
        hash(e.attemptedHash) && !seen.has(e.attemptedHash) && !('ledger' in e || 'hash' in e));
      seen.add(e.attemptedHash);
      Object.assign(item, {attemptedHash:e.attemptedHash, code:e.code});
    } else {
      assert(e.result === 'success' && ledger(e.ledger) && e.ledger > latest &&
        hash(e.hash) && !seen.has(e.hash) && (e.step === 'switchKey') === (e.hash === handoverHash));
      assert(typeof e.feeStroops === 'string' && /^[1-9]\d{0,6}$/.test(e.feeStroops));
      if (e.step === 'pay' || e.step === 'payNew') {
        balance -= sent + BigInt(e.feeStroops);
      }
      latest = e.ledger;
      seen.add(e.hash);
      Object.assign(item, {hash:e.hash, ledger:e.ledger, feeStroops:e.feeStroops});
    }
    assert(units(e.balance) === balance);
    return item;
  });
  return {
    format:'afterlight-handover-v1', network:'Test SDF Network ; September 2015',
    account, recipient, replacement, trigger, amount, fundingHash, creationHash, creationLedger,
    handoverHash, transactions, complete:transactions.length === steps.length,
  };
}
