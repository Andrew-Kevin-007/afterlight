// A single-asset bound at a named ledger, in stroops. An unknown path never becomes a zero.
import {check, unit} from './account-keys.mjs';

export function xlm(n) {
  check(typeof n === 'bigint' && n >= 0n);
  const fraction = (n % unit).toString().padStart(7, '0').replace(/0+$/, '');
  return (n / unit).toLocaleString('en-US') + (fraction ? '.' + fraction : '');
}

const valid = n => typeof n === 'bigint' && n >= 0n && n < 1n << 127n;
const min = (...values) => values.reduce((a,b) => a < b ? a : b);
const index = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const same = (a,b) => ['epoch','revision','ledger','time'].every(k => a[k] === b[k]);

// The transport pins the contract, owner and asset for all calls. Mixed pages must be reread.
export function exposureAt({state, exposure:e, pages, external = null}) {
  const a = e.at, s = state.account;
  const retry = 'Ledger changed while checking permissions. Refreshing the account is required.';
  check(index(a.ledger) && a.ledger > 0 && valid(a.time) && valid(a.revision) && index(a.epoch));
  check(same(state.at, a) && s.epoch === a.epoch && s.revision === a.revision, retry);
  check(['Pending','On','Off'].includes(s.recovery[0]));
  check([e.balance,e.daily,e.left,e.ready,e.waiting,e.now,e.allowance].every(valid) && e.left <= e.daily);
  check(index(e.first) && index(e.next) && e.first <= e.next);
  const payments = [];
  let cursor = e.first, ready = 0n, waiting = 0n;
  for (const page of pages) {
    check(same(page.at,a) && page.first === e.first && page.next === e.next &&
      page.payments.length > 0 && page.payments.length <= 100, retry);
    for (const p of page.payments) {
      check(p.id === cursor++ && valid(p.amount) && p.amount > 0n && typeof p.released === 'boolean' &&
        valid(p.ready_time) && index(p.ready_ledger), retry);
      const eligible = p.ready_time <= a.time && p.ready_ledger <= a.ledger;
      if (p.released) { check(eligible); continue; }
      if (eligible) ready += p.amount;
      else waiting += p.amount;
      payments.push({...p, eligible});
    }
  }
  check(cursor === e.next && ready === e.ready && waiting === e.waiting, retry);
  const pending = s.recovery[0] === 'Pending';
  const managed = pending ? 0n : min(e.balance, e.allowance, e.left + ready);
  check(managed === e.now, retry);
  let total = null;
  if (external !== null) {
    check(Array.isArray(external));
    const ids = new Set();
    let other = 0n;
    for (const path of external) {
      check(typeof path.id === 'string' && path.id.length && !ids.has(path.id) &&
        valid(path.amount) && path.ledger === a.ledger, retry);
      ids.add(path.id);
      other += path.amount;
    }
    total = min(e.balance, managed + other);
  }
  return {...a, managed, total, pending, payments, ready, waiting, balance:e.balance,
    daily:e.daily, left:e.left, allowance:e.allowance};
}
