import {allowKeys, bundle, deviceFor, isInt, isPlain, maxDevices, maxSigners, need, readObject} from './import-core.mjs';

// Reads a pasted Squads (Solana) multisig: voting members become signers,
// timeLock becomes a delay and a non-default configAuthority becomes its own
// admin signer, all for soroban.simulate(). Roles and delays have no classic
// Stellar form, so classic is always null. Field names, permission bits and
// limits are from docs/research/facts-and-sources.md section 10.
const base58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const autonomous = '1'.repeat(32); // Pubkey::default(): no config authority.
const maxTimeLock = 3 * 30 * 24 * 60 * 60; // MAX_TIME_LOCK, 3 months in seconds.
const [initiate, vote, execute] = [1, 2, 4];
const isKey = v => typeof v === 'string' && base58.test(v);

const notes = Object.freeze([
  'Field names, the permission bits (Initiate 1, Vote 2, Execute 4) and the 3-month time-lock limit are from Squads\' public program source (facts section 10).',
  'Only members with the Vote permission count toward the threshold, as in Squads. Initiate and Execute are not modelled.',
  'A time lock is read as a delay on the member rule. Afterlight has no model of a cancel step during the lock.',
]);

/**
 * @param {string} text JSON with members and threshold.
 * @returns {import('./shapes.mjs').ImportResult}
 */
export function importSquads(text) {
  const v = readObject(text);
  allowKeys(v, ['members', 'threshold'], ['timeLock', 'configAuthority', 'createKey', 'transactionIndex', 'staleTransactionIndex', 'rentCollector', 'bump']);
  const {members, threshold} = v, has = k => Object.hasOwn(v, k);
  need(Array.isArray(members) && members.length >= 1, 'Give at least one member.');
  need(members.length <= maxSigners, `Refused: more than ${maxSigners} members.`);
  need(members.every(m => isPlain(m) && Object.keys(m).length === 2 && isKey(m.key) && isPlain(m.permissions) &&
    Object.keys(m.permissions).length === 1 && isInt(m.permissions.mask, 0, 7)), 'A member needs only a key and permissions with a mask from 0 to 7.');
  need(new Set(members.map(m => m.key)).size === members.length, 'A member appears twice.');
  const voters = members.filter(m => m.permissions.mask & vote);
  need(voters.length >= 1, 'No member can vote.');
  need(isInt(threshold, 1, voters.length), 'The threshold must be a whole number from 1 to the number of voting members.');
  need(!has('timeLock') || isInt(v.timeLock, 0, maxTimeLock), `The timeLock must be whole seconds from 0 to ${maxTimeLock}.`);
  need(!has('configAuthority') || v.configAuthority === null || isKey(v.configAuthority), 'The configAuthority is not a base58 key or null.');
  for (const k of ['createKey', 'rentCollector']) need(!has(k) || v[k] === null || isKey(v[k]), `The ${k} is not a base58 key or null.`);
  for (const k of ['transactionIndex', 'staleTransactionIndex', 'bump']) need(!has(k) || isInt(v[k], 0, Number.MAX_SAFE_INTEGER), `The ${k} must be a whole number.`);

  const controlled = has('configAuthority') && v.configAuthority !== null && v.configAuthority !== autonomous;
  need(voters.length < maxSigners || !controlled, `Refused: a config authority is one more signer, so at most ${maxSigners - 1} voting members.`);
  const cap = controlled ? maxDevices - 1 : maxDevices, id = i => `m${i + 1}`;
  const delayHours = Math.floor((v.timeLock ?? 0) / 3600);
  const delay = delayHours > 0 ? {delayHours} : {};
  const signers = voters.map((_, i) => ({id: id(i), scheme: 'delegated', weight: 1, device: deviceFor(i, cap)}));
  const ids = voters.map((m, i) => ({id: id(i), foreign: m.key}));
  // Under an authority the members cannot change the configuration, so their rule must not match admin.
  const rules = [{id: 'default', context: controlled ? 'payment' : 'default', signers: ids.map(x => x.id), threshold, ...delay}];
  if (controlled) {
    // The authority changes members, threshold and time lock without a vote or the delay.
    signers.push({id: 'authority', scheme: 'delegated', weight: 1, device: Math.min(voters.length, cap)});
    ids.push({id: 'authority', foreign: v.configAuthority});
    rules.push({id: 'authority-admin', context: 'admin', signers: ['authority'], threshold: 1});
  }
  const policy = {format: 'afterlight-smart-policy', version: 1, signers, rules};

  const executors = members.filter(m => m.permissions.mask & execute).length;
  const proposers = members.filter(m => m.permissions.mask & initiate).length;
  const lost = [
    {feature: 'initiate-execute-roles', severity: executors <= 1 ? 'high' : 'info',
      text: `${voters.length} of ${members.length} members vote, ${proposers} can initiate and ${executors} can execute. ` +
        (executors <= 1 ? `${executors ? 'One member' : 'No member'} can execute, so execution depends on ${executors ? 'that member' : 'no one'}. ` : '') +
        'Initiate and execute rights are not modelled; each voting member is read as able to do everything.'},
    {feature: 'spending-limits', severity: 'medium', text: 'Squads spending limits live in separate accounts and are not read, so any cap they put on a member is missing.'},
    {feature: 'rent-collector', severity: 'info', text: 'The rent collector and the create key are not read.'},
    {feature: 'indices', severity: 'info', text: 'Transaction and stale-transaction indices and the bump are not read. Pending proposals are not modelled.'},
  ];
  if (controlled) lost.push({feature: 'config-authority', severity: 'critical',
    text: 'A config authority is set. It can change members, threshold and time lock without a vote or the delay, so it is read as a signer with its own admin rule, and the members\' rule governs payments only.'});
  else if (!has('configAuthority')) lost.push({feature: 'config-authority-unknown', severity: 'medium',
    text: 'No config authority was given, so it is unknown, not absent. The multisig is read as autonomous, with its members controlling every change. A real config authority could change members, threshold and time lock without a vote.'});
  const remainder = (v.timeLock ?? 0) % 3600;
  if (remainder) lost.push({feature: 'time-lock-rounding', severity: delayHours ? 'info' : 'medium',
    text: delayHours ? `The time lock is rounded down by ${remainder} seconds to whole hours, which understates the protection.` :
      `The time lock is under one hour (${remainder} seconds), so it reads as no delay at all.`});
  if (delayHours) lost.push({feature: 'time-lock-cancel', severity: 'info',
    text: 'Squads may let members reject a proposal during the lock; this was not confirmed from source. Afterlight models no cancel step, so a finding that a delayed change cannot be cancelled may overstate the risk.'});
  if (voters.length > cap) lost.push({feature: 'devices', severity: 'medium',
    text: `Voting members beyond the first ${cap} share simulated devices (the simulator allows ${maxDevices}), so single-device findings are approximate.`});
  lost.push({feature: 'classic', severity: 'info', text: 'No classic Stellar layout is given: Stellar signers have no roles or delays.'});

  return bundle('squads', {policy, classic: null, ids, lost, notes});
}
