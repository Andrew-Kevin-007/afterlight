import {assess,publicAddress} from './scenarios.mjs';
import {labels,units} from './shapes.mjs';

// Guardrails for an automated signer, as a model. decide() orders deny, cosign,
// allow; simulate() replays six abuse scenarios; classic() asks assess() whether
// the agent key could act alone on a classic account. Nothing here enforces anything.
const day = 86400000;
const maxAllowlist = 50, maxHistory = 10000, maxPieces = 50;
const unit = 10000000n, maxN = BigInt(maxPieces);
const keys = 'agent,allowlist,asset,cosignAbove,daily,perTx,revoked';
export const scenarios = Object.freeze(['prompt-injection', 'drip', 'split', 'wrong-asset', 'after-revoke', 'legit']);
export const assumptions = Object.freeze([
  'These rules are enforced only by a Soroban spending-limit policy (facts section 2) or by an off-chain co-signer. This module enforces nothing.',
  'The history you pass is every payment the agent really made. A payment missing from it is missing from the 24-hour total.',
  'Payments are decided in time order. A later payment already in the history is not counted against an earlier one, so replaying out of order can pass a combined total the daily limit would have stopped.',
  'Amounts are in the asset\'s own units. Nothing here is a price or a value.',
]);

const fmt = n => `${n / unit}.${String(n % unit).padStart(7, '0')}`;
const asset = v => v === 'native' || (typeof v === 'string' && /^[A-Za-z0-9]{1,12}:(G[A-Z2-7]{55})$/.test(v) && publicAddress(v.slice(v.indexOf(':') + 1)));
const plain = (v, names) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join() === names;

/** Exact keys only. Returns a copy with amounts as Horizon strings. */
export function parse(rules) {
  if (!plain(rules, keys) || !publicAddress(rules.agent) || !asset(rules.asset) || typeof rules.revoked !== 'boolean' ||
      !Array.isArray(rules.allowlist) || rules.allowlist.length < 1 || rules.allowlist.length > maxAllowlist ||
      !rules.allowlist.every(publicAddress) || new Set(rules.allowlist).size !== rules.allowlist.length) {
    throw Error('The agent rules are invalid.');
  }
  const [perTx, daily, cosign] = [rules.perTx, rules.daily, rules.cosignAbove].map(units);
  if (perTx === 0n || daily === 0n || perTx > daily || cosign > daily) {
    throw Error('Use a positive per-payment limit that is at most the daily limit, and a co-signer threshold at most the daily limit.');
  }
  return structuredClone(rules);
}

function checkPayment(p) {
  if (!plain(p, 'amount,asset,at,to') || !Number.isSafeInteger(p.at) || p.at < 0 || !publicAddress(p.to) ||
      !asset(p.asset) || units(p.amount) === 0n) {
    throw Error('The payment is invalid.');
  }
  return units(p.amount);
}

/**
 * Rules apply in order: deny, then cosign, then allow. The 24-hour total counts
 * every earlier payment of the same asset in (at - 24h, at], so splitting a
 * payment cannot avoid the co-signer. Payments after `payment.at` are ignored, so decide in time order.
 * @param {import('./shapes.mjs').AgentRules} rules
 * @param {import('./shapes.mjs').AgentPayment[]} history Payments that were executed (allowed or co-signed).
 * @param {import('./shapes.mjs').AgentPayment} payment
 * @returns {import('./shapes.mjs').AgentDecision} window is the total including this payment.
 */
export function decide(rules, history, payment) {
  const r = parse(rules), amount = checkPayment(payment);
  if (!Array.isArray(history) || history.length > maxHistory) throw Error('The payment history is invalid.');
  const earlier = history.map(h => [h, checkPayment(h)])
    .filter(([h]) => h.asset === r.asset && h.at > payment.at - day && h.at <= payment.at);
  const total = earlier.reduce((n, [, a]) => n + a, amount);
  const [perTx, daily, cosign] = [r.perTx, r.daily, r.cosignAbove].map(units);
  const same = payment.asset === r.asset;
  const deny = [
    [r.revoked, 'The agent key is revoked.'],
    [!same, 'This asset is not the one these rules cover.'],
    [!r.allowlist.includes(payment.to), 'The recipient is not on the allowlist.'],
    [same && amount > perTx, 'The amount is above the per-payment limit.'],
    [same && total > daily, 'The 24-hour total would pass the daily limit.'],
  ].filter(([hit]) => hit).map(([, why]) => why);
  const window = fmt(same ? total : 0n);
  if (deny.length) return {verdict: 'deny', reasons: deny, window};
  if (amount > cosign || total > cosign) {
    return {verdict: 'cosign', window, reasons: [amount > cosign
      ? 'The amount is above the co-signer threshold.'
      : 'The 24-hour total would pass the co-signer threshold, so splitting does not avoid the co-signer.']};
  }
  return {verdict: 'allow', reasons: ['Within every limit.'], window};
}

// A valid G address from a counter, for recipients and issuers that are not on any allowlist.
function stranger(skip) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  for (let n = 1; n < 64; n++) {
    const bytes = [48, n, ...Array(31).fill(0)];
    let crc = 0;
    for (const b of bytes) {
      crc ^= b << 8;
      for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
    bytes.push(crc & 255, crc >> 8);
    let bits = 0, buffer = 0, out = '';
    for (const b of bytes) {
      buffer = (buffer << 8) | b;
      bits += 8;
      for (; bits >= 5; bits -= 5) out += alphabet[(buffer >> (bits - 5)) & 31];
      buffer &= (1 << bits) - 1;
    }
    if (!skip.includes(out)) return out;
  }
  throw Error('No unused address.');
}

const one = p => ({total: 1n, list: [p]});
function payments(r, scenario) {
  const [perTx, daily, cosign] = [r.perTx, r.daily, r.cosignAbove].map(units);
  const to = r.allowlist[0], attacker = stranger([r.agent, ...r.allowlist]);
  const pay = (amount, extra = {}) => ({to, asset: r.asset, amount: fmt(amount), ...extra});
  const legit = cosign > 0n && cosign < perTx ? cosign : perTx;
  switch (scenario) {
    case 'prompt-injection': return one(pay(perTx, {to: attacker}));
    case 'wrong-asset': return one(pay(perTx, {asset: r.asset === 'native' ? `BAD:${attacker}` : 'native'}));
    case 'legit': case 'after-revoke': return one(pay(legit));
    case 'drip': {
      const total = (daily + perTx - 1n) / perTx + 1n;
      return {total, list: Array.from({length: Number(total < maxN ? total : maxN)}, () => pay(perTx))};
    }
    default: {
      // One payment above the co-signer threshold (or the daily limit when they are equal), cut into pieces.
      const whole = (cosign < daily ? cosign : daily) + 1n;
      let left = whole;
      const list = [];
      while (left > 0n && list.length < maxPieces) {
        const piece = left < perTx ? left : perTx;
        list.push(pay(piece));
        left -= piece;
      }
      return {total: (whole + perTx - 1n) / perTx, list};
    }
  }
}

/**
 * Replays one abuse scenario against the rules, one payment a minute.
 * unattended is the most the agent moved with no human: the sum of allowed payments.
 * A drip or split run with a tiny per-payment limit has more payments than are replayed: then truncated is true,
 * decisions holds the first maxPieces, total counts them all, and unattended is the exact maximum for the full run
 * (whole per-payment pieces that fit under the co-signer threshold), not the sum of the shown ones.
 */
export function simulate(rules, scenario) {
  if (!scenarios.includes(scenario)) throw Error('Unknown scenario.');
  const r = parse(rules), active = scenario === 'after-revoke' ? {...r, revoked: true} : r;
  const executed = [], decisions = [];
  let unattended = 0n;
  const {total, list} = payments(r, scenario);
  list.forEach((payment, i) => {
    const p = {at: i * 60000, ...payment}, d = decide(active, executed, p);
    decisions.push({payment: p, ...d});
    if (d.verdict !== 'deny') executed.push(p);
    if (d.verdict === 'allow') unattended += units(p.amount);
  });
  const truncated = total > BigInt(list.length);
  if (truncated) {
    const [perTx, daily, cosign] = [r.perTx, r.daily, r.cosignAbove].map(units);
    unattended = (cosign < daily ? cosign : daily) / perTx * perTx;
  }
  return {scenario, decisions, total: String(total), truncated, unattended: fmt(unattended), label: labels.simulated, assumptions: [...assumptions]};
}

/**
 * What a classic account really does with this key: assess() says whether it can act alone.
 * @returns {import('./shapes.mjs').Finding[]}
 */
export function classic(snapshot, agent) {
  if (!publicAddress(agent)) throw Error('The agent must be a G address.');
  const signer = assess(snapshot).signers.find(s => s.key === agent);
  if (!signer) return [{code: 'agent-not-signer', severity: 'info', subject: agent, text: 'The agent key is not an active signer of this account.'}];
  if (signer.alone.payments || signer.alone.changes) {
    return [{code: 'agent-acts-alone', severity: 'critical', subject: agent,
      text: 'On this classic account the agent key acts alone; none of these rules is enforced on chain.'}];
  }
  return [{code: 'agent-needs-others', severity: 'info', subject: agent,
    text: 'The agent key needs other signers, but a classic account has no spending limit or allowlist: none of these rules is enforced on chain.'}];
}
