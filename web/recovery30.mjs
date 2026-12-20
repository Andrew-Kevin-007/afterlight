import {assess} from './scenarios.mjs';
import {labels, rank, staleDays as defaultStale} from './shapes.mjs';
import {label, isoTime} from './assurance-keys.mjs';

// SEP-30 recovery servers read as ordinary classic signers (master document
// Part 7 section 3): the user pre-registers with one or more servers and adds
// each server's key as a signer. Every verdict below is an assess() call over
// the account snapshot; this file only chooses which keys are gone.
// Server names and identity dates are typed by the team and stay local.
export const maxServers = 10, maxIdentities = 5;
const methods = ['stellar_address', 'phone_number', 'email'];
const day = 864e5;

export const assumptions = Object.freeze([
  'Each recovery server is modelled as a classic signer whose key you entered. No server is called, run or chosen for you.',
  'Server names and identity dates are self-reported and are not checked against any server.',
  'The identity methods stellar_address, phone_number and email are the common ones in the SEP-30 text (checked 20 Dec 2026). A server may define others, which are not modelled.',
  'A server whose newest identity is at least the stale limit old is treated as unavailable for recovery. A server with no dates is not treated as stale.',
  'Recovery means adding a new device key, which needs the high threshold.',
]);

const need = (ok, text) => { if (!ok) throw Error(text); };
const plain = o => o !== null && typeof o === 'object' && !Array.isArray(o);
const exact = (o, keys) => plain(o) && Object.keys(o).sort().join() === keys;

function check(servers, keys, now, limit) {
  need(Number.isFinite(now), 'Give the current time.');
  need(Number.isInteger(limit) && limit >= 1, 'The stale limit is a whole number of days.');
  need(Array.isArray(servers) && servers.length >= 1 && servers.length <= maxServers, `Give 1 to ${maxServers} recovery servers.`);
  need(servers.every(s => exact(s, 'identities,key,name') && label(s.name) && keys.includes(s.key) &&
    Array.isArray(s.identities) && s.identities.length <= maxIdentities &&
    s.identities.every(i => exact(i, 'method,verified') && methods.includes(i.method) && isoTime(i.verified) <= now)),
  'A recovery server is invalid: its key must be an active signer of this account, and identity dates cannot be in the future.');
  need(new Set(servers.map(s => s.key)).size === servers.length, 'A server key is listed twice.');
  return servers.map(s => {
    const newest = s.identities.length ? Math.max(...s.identities.map(i => isoTime(i.verified))) : null;
    return {key: s.key, name: s.name, dated: newest !== null, stale: newest !== null && now - newest >= limit * day};
  });
}

/**
 * @param {import('./scenarios.mjs').Snapshot} snapshot
 * @param {import('./shapes.mjs').RecoveryServer[]} servers
 * @param {number} now Milliseconds since the epoch.
 * @returns {import('./shapes.mjs').RecoverySim}
 */
export function simulate(snapshot, servers, now, staleDays = defaultStale) {
  const keys = assess(snapshot).signers.map(s => s.key);
  const list = check(servers, keys, now, staleDays);
  const serverKeys = list.map(s => s.key), deviceKeys = keys.filter(k => !serverKeys.includes(k));
  const staleKeys = list.filter(s => s.stale).map(s => s.key);
  const without = (...groups) => [...new Set(groups.flat())];
  const reach = (gone, action = 'changes') => assess(snapshot, gone)[action].canAuthorize;
  const nobody = {payments: false, changes: false};

  const lostGone = without(deviceKeys, staleKeys);
  const lost = reach(lostGone);
  const downs = list.map(s => ({s, rescued: reach(without(lostGone, [s.key]))}));
  // Every server whose outage breaks recovery, not just the first one found.
  const fragile = downs.filter(d => !d.rescued).map(d => d.s.name), downOk = fragile.length === 0;
  const names = list => list.join(', ');
  const evil = list.map(s => {
    const alone = without(keys.filter(k => k !== s.key));
    return {s, attacker: {payments: reach(alone, 'payments'), changes: reach(alone)}, rescued: reach([s.key])};
  });
  // The worst servers are every server tied at the top score, so none is singled out by list order.
  const score = e => e.attacker.changes * 4 + e.attacker.payments * 2 + !e.rescued;
  const top = Math.max(...evil.map(score)), tied = evil.filter(e => score(e) === top);
  const bad = tied[0], badNames = names(tied.map(e => e.s.name)), each = tied.length > 1 ? ' each' : '';
  const collude = {payments: reach(deviceKeys, 'payments'), changes: reach(deviceKeys)};
  const stolen = {payments: reach(serverKeys, 'payments'), changes: reach(serverKeys)};
  const dated = list.some(s => s.dated), staleNames = list.filter(s => s.stale).map(s => s.name);

  const scenarios = [
    {id: 'device-lost', rescued: lost, attacker: nobody,
      why: lost ? 'Without the device keys and any stale server, the rest reach the high threshold.'
        : 'Without the device keys and any stale server, the rest cannot reach the high threshold.'},
    {id: 'server-down', rescued: downOk, attacker: nobody,
      why: !lost ? 'Recovery already fails without a server outage, so no server being down changes that.'
        : downOk ? 'Recovery still works with any one server also unavailable.'
          : `Recovery fails if ${fragile.length > 1 ? 'any of ' : ''}${names(fragile)} is also unavailable.`},
    {id: 'identity-stale', rescued: dated ? reach(staleKeys) : null, attacker: nobody,
      why: !dated ? 'No identity dates were entered, so staleness was not checked.'
        : staleNames.length ? `Stale: ${staleNames.join(', ')}. The account is read without them.`
          : 'No server identity is stale.'},
    {id: 'server-malicious', rescued: bad.rescued, attacker: bad.attacker,
      why: bad.attacker.changes ? `${badNames}${each} alone can change signers.`
        : bad.attacker.payments ? `${badNames}${each} alone can make payments.`
          : `No single server can act alone.${tied.length < evil.length ? ` Worst case: ${badNames}.` : ''}`},
    {id: 'servers-collude', rescued: null, attacker: collude,
      why: collude.changes ? 'The servers together can change signers without your device.'
        : collude.payments ? 'The servers together can make payments without your device.'
          : 'The servers together cannot act without your device.'},
    {id: 'device-stolen', rescued: reach(deviceKeys), attacker: stolen,
      why: stolen.changes ? 'The device keys alone can change signers.'
        : stolen.payments ? 'The device keys alone can make payments.'
          : 'The device keys alone cannot act.'},
  ];

  const can = [], cannot = [
    'Recovery cannot return funds already moved.',
    'Recovery cannot stop a thief who holds the device key from racing the recovery.',
  ];
  (lost ? can : cannot).push(lost
    ? 'Recovery can add a new device key when the servers reach the high threshold.'
    : 'Recovery cannot add a new device key after a device loss: the servers do not reach the high threshold.');
  (downOk ? can : cannot).push(downOk
    ? 'Recovery can still run with any one server down.'
    : !lost ? 'Recovery already cannot run, so a server being down changes nothing.'
      : 'Recovery cannot run if one server is down.');
  (bad.attacker.changes ? cannot : can).push(bad.attacker.changes
    ? 'Recovery cannot protect against a single server that can change signers alone.'
    : 'A single server cannot change signers alone.');

  const findings = [];
  const add = (code, severity, text, subject) => findings.push({code, severity, text, ...(subject && {subject})});
  if (stolen.changes || stolen.payments) add('device-alone-acts', stolen.changes ? 'critical' : 'high', scenarios[5].why, 'device');
  if (bad.attacker.changes || bad.attacker.payments) add('server-alone-acts', bad.attacker.changes ? 'critical' : 'high', scenarios[3].why, badNames);
  if (collude.changes) add('servers-collude', 'medium', scenarios[4].why);
  if (!lost) add('recovery-impossible', 'high', scenarios[0].why);
  else if (!downOk) add('server-down-fragile', 'medium', scenarios[1].why, names(fragile));
  for (const name of staleNames) add('identity-stale', 'medium', `${name} has an identity at least ${staleDays} days old, so it is treated as unavailable.`, name);
  if (!dated) add('no-identity-dates', 'info', scenarios[2].why);
  findings.sort((a, b) => rank(b.severity) - rank(a.severity));
  return {format: 'afterlight-sep30-sim', version: 1, scenarios, can, cannot, findings,
    assumptions: [...assumptions], label: labels.simulated};
}
