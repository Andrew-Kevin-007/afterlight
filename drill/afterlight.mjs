// Read-only assurance check for one account:
//   node drill/afterlight.mjs check (--account G... --network test|public | --file baseline.json)
//     [--devices 0,0,1] [--org org.json] [--json]
// --devices lists the device of each active signer, ordered like the SDK documents (weight descending, then key).
// One GET to Horizon with --account, none with --file. It writes nothing and posts nothing; drill/watch.mjs
// keeps baselines and webhooks.
// Exit codes: 0 none or info, 2 medium, 3 high, 4 critical, 1 bad arguments (also a --devices list that does not fit the
// account), 5 the account could not be checked. With neither --devices nor --org every key is assumed to be on its own
// device, so the code is only a gate when one of them is given.
import {parseArgs} from 'node:util';
import * as fsp from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {publicAddress} from '../web/scenarios.mjs';
import {parse} from '../web/drift.mjs';
import {parse as parseOrg} from '../web/org.mjs';
import {watch} from './watch.mjs';
import {check, exitCode} from './afterlight-sdk.mjs';

const options = {account: {type: 'string'}, network: {type: 'string'}, file: {type: 'string'}, devices: {type: 'string'},
  org: {type: 'string'}, json: {type: 'boolean'}};
const unchecked = 5;
const names = {test: 'testnet', public: 'mainnet'};
// Messages from a failed read or parse never repeat the path or the file's contents.
const readJson = async (io, path) => {
  let text;
  try { text = await io.readFile(path); } catch { throw Error('Could not read the file.'); }
  try { return JSON.parse(text); } catch { throw Error('The file is not valid JSON.'); }
};
const short = a => a.slice(0, 4) + '…' + a.slice(-4);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function lines(s, saved) {
  const point = p => p === null ? 'single points not checked (more than 12 devices)' : `${count(p.lockout.length, 'single loss point')}, ${count(p.attack.length, 'single theft point')}`;
  const thief = n => n === null ? 'no attacker set found' : `a thief needs ${count(n, 'device')}`;
  const sp = s.singlePoints;
  return [
    `Afterlight check on ${short(s.account)} (${names[s.network] ?? s.network}): ${s.severity}`,
    ...saved ? [`From a saved baseline observed ${s.observed ?? 'at an unknown time'}${s.ledger ? `, ledger ${s.ledger}` : ''}; the account may have changed since.`] : [],
    `Payments: ${sp ? `${thief(s.attackers.payments)}; ` : ''}${point(sp?.payments ?? null)}.`,
    `Key changes: ${sp ? `${thief(s.attackers.changes)}; ` : ''}${point(sp?.changes ?? null)}.`,
    `The team survives the loss of ${sp === null ? 'an unchecked number of devices' : s.survives === null ? 'an unknown number of devices' : count(s.survives, 'device')}.`,
    ...s.findings.map(f => `[${f.severity}] ${f.text}`),
    ...s.labels,
  ];
}

/** @param {{fetch: typeof fetch, readFile: (path: string) => Promise<string>, stdout: (text: string) => void,
 *   stderr: (text: string) => void}} io */
export async function main(argv, io) {
  const fail = (text, code = 1) => { io.stderr(text + '\n'); return code; };
  let flags, positionals;
  try {
    ({values: flags, positionals} = parseArgs({args: argv, options, strict: true, allowPositionals: true}));
  } catch {
    return fail('Unknown option or unexpected argument. See the usage at the top of drill/afterlight.mjs.');
  }
  if (positionals.length !== 1 || positionals[0] !== 'check') return fail('Use the check command.');
  const live = flags.account !== undefined || flags.network !== undefined;
  if (live === (flags.file !== undefined)) return fail('Give --account with --network, or --file.');
  if (live && (!publicAddress(flags.account) || !Object.hasOwn(names, flags.network))) {
    return fail('Give a valid public G address with --account and --network test or public.');
  }
  if (flags.devices !== undefined && flags.org !== undefined) return fail('Give --devices or --org, not both.');
  let devices;
  if (flags.devices !== undefined) {
    devices = flags.devices.split(',').map(Number);
    if (!/^\d+(,\d+)*$/.test(flags.devices) || !devices.every(Number.isSafeInteger)) return fail('--devices is a comma-separated list of whole numbers.');
  }

  let account, org, summary;
  try {
    account = live
      ? (await watch({account: flags.account, network: flags.network, baseline: null, fetch: io.fetch, now: Date.now()})).current
      : parse(await readJson(io, flags.file));
    org = flags.org === undefined ? undefined : parseOrg(await readJson(io, flags.org));
  } catch (error) {
    return fail(error.message, unchecked);
  }
  try {
    summary = check(account, {devices, org});
  } catch (error) {
    // The account and the organisation file were read; a --devices list that does not fit is a bad argument.
    return fail(error.message, devices === undefined ? unchecked : 1);
  }
  io.stdout((flags.json ? JSON.stringify(summary, null, 2) : lines(summary, !live).join('\n')) + '\n');
  return exitCode(summary.severity);
}

// Compare real paths so a symlinked start still runs, as drill/watch.mjs does.
function entry() {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return realpathSync(started) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return pathToFileURL(started).href === import.meta.url;
  }
}

if (entry()) {
  process.exitCode = await main(process.argv.slice(2), {
    fetch: globalThis.fetch, readFile: path => fsp.readFile(path, 'utf8'),
    stdout: text => process.stdout.write(text), stderr: text => process.stderr.write(text),
  });
}
