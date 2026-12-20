// One-shot drift check, meant for the operator's own cron:
//   node drill/watch.mjs --account G... --network test|public --baseline file.json
//     [--save-baseline file.json] [--slack URL] [--discord URL] [--json]
// Webhook URLs are bearer secrets. Command-line values are visible to other local users (ps, shell
// history), so prefer AFTERLIGHT_SLACK_URL and AFTERLIGHT_DISCORD_URL in the environment; a flag wins.
// Exit codes: 0 none or info, 2 medium, 3 high, 4 critical, 1 bad arguments, 5 could not check
// (baseline unreadable, Horizon unreachable or invalid, baseline not written), 6 an alert or notice
// was not delivered to a webhook. Codes 5 and 6 are above every severity, so `rc >= 3` pages on them.
// With a baseline, a merged account and a trustline flood too large to compare are critical alerts.
// A run that could not check posts a notice to every webhook, on every such run.
// --save-baseline moves the baseline forward only after a run with no alert or a lower one than high.
// After a high or critical alert the old baseline stays, so a cron job that saves over the file it
// compares against raises the alert again on every run until someone reviews it. To accept that
// state, run once without --baseline: node drill/watch.mjs --account G... --network test --save-baseline file.json
// One GET to Horizon, one POST per webhook flag, and a write only for --save-baseline.
import {parseArgs} from 'node:util';
import * as fsp from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {publicAddress} from '../web/scenarios.mjs';
import {review, holdings} from '../web/network.mjs';
import {snapshot, parse, diff, exitCode} from '../web/drift.mjs';
import {rank} from '../web/shapes.mjs';

const horizon = {test: 'https://horizon-testnet.stellar.org', public: 'https://horizon.stellar.org'};
const names = {test: 'testnet', public: 'mainnet'};
const hooks = {slack: [['hooks.slack.com'], '/services/'], discord: [['discord.com', 'discordapp.com'], '/api/webhooks/']};
// Ten alerts of under 200 characters each keep every payload inside Slack (3000) and Discord (2000) limits.
const shown = 10;
const timeout = () => AbortSignal.timeout(20000);
const short = a => a.slice(0, 4) + '…' + a.slice(-4);
const maxBalances = 1001; // network.mjs holdings(): 1000 trustlines and the native balance.
const unchecked = 5, undelivered = 6;
const alarm = (saved, code, text) => ({
  format: 'afterlight-drift', version: 1, address: saved.address, network: saved.network,
  baseline: {ledger: saved.ledger, observed: saved.observed, version: saved.version ?? 1}, current: null,
  severity: 'critical', alerts: [{code, severity: 'critical', text}],
});

/** Read one account from Horizon and compare it with `baseline` (null: only take a snapshot). */
export async function watch({account, network, baseline, fetch, now}) {
  if (!publicAddress(account)) throw Error('Enter a valid public G address.');
  if (!Object.hasOwn(horizon, network)) throw Error('Choose test or public.');
  const saved = baseline && parse(baseline);
  if (saved && (saved.address !== account || saved.network !== network)) throw Error('The baseline is for a different account or network.');
  let response;
  try {
    response = await fetch(`${horizon[network]}/accounts/${account}`, {credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', headers: {accept: 'application/json'}, signal: timeout()});
  } catch {
    throw Error('Could not reach Horizon.');
  }
  // A merge sweeps the funds and deletes the account: the strongest drift there is, not a read error.
  if (response.status === 404 && saved) {
    return withPayloads(alarm(saved, 'account-removed', 'The account is no longer on this network: it was merged, ' +
      'which sends its funds elsewhere, or the network was reset.'), null);
  }
  if (!response.ok) {
    throw Error(response.status === 404 ? 'Account not found on this network.'
      : response.status === 429 ? 'Horizon request limit reached. Wait before retrying.' : 'Horizon request failed.');
  }
  const body = await response.json().catch(() => null);
  if (body?.account_id !== account || !Number.isSafeInteger(body.last_modified_ledger) || body.last_modified_ledger <= 0) {
    throw Error('Unexpected response from Horizon.');
  }
  // Sponsored trustlines cost the account nothing, so a flood is a cheap way to blind the monitor.
  if (saved && Array.isArray(body.balances) && body.balances.length > maxBalances) {
    return withPayloads(alarm(saved, 'trustline-flood', `More than ${maxBalances - 1} trustlines: too many to compare, ` +
      'so other changes may be hidden. Check the account by hand.'), null);
  }
  const current = snapshot({...review(body), holdings: holdings(body), network, ledger: body.last_modified_ledger,
    observed: new Date(now).toISOString()});
  return withPayloads(saved ? diff(saved, current) : null, current);
}
const withPayloads = (report, current) => ({report, current, payloads: report && payloads(lines(report))});
const payloads = text => ({slack: slackPayload(text), discord: discordPayload(text)});

// The home domain is the one value chosen by whoever controls the account. It is shown as one inline code
// span holding only letters, digits, dots and hyphens, with every other character spelled out as \u{hex},
// so it cannot form a link, a mention, markup or bidi-reordered text in a terminal, Slack or Discord.
const inert = v => typeof v === 'string'
  ? '`' + [...v].map(c => /[A-Za-z0-9.-]/.test(c) ? c : `\\u{${c.codePointAt(0).toString(16)}}`).join('') + '`' : 'none';
const say = a => a.code === 'home-domain' ? `Home domain changed from ${inert(a.before)} to ${inert(a.after)}.` : a.text;

/** @returns {string[]} the title line, then up to ten alert lines */
function lines(report) {
  if (Array.isArray(report)) return report;
  const {alerts} = report;
  return [
    `Afterlight drift on ${short(report.address)} (${names[report.network]}): ${report.severity ?? 'none'}, ` +
      `${alerts.length} alert${alerts.length === 1 ? '' : 's'}`,
    ...alerts.slice(0, shown).map(a => `[${a.severity}] ${say(a)}`),
    ...(alerts.length > shown ? [`…and ${alerts.length - shown} more.`] : []),
  ];
}
// Slack parses <, > and & in mrkdwn: escape them so a value cannot form a link or a mention.
const escapeSlack = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** @param {object|string[]} report A drift report, or ready lines (title first) for a notice. */
export function slackPayload(report) {
  const [title, ...rest] = lines(report);
  return {
    text: escapeSlack([title, ...rest].join('\n')),
    blocks: [
      {type: 'header', text: {type: 'plain_text', text: title}},
      ...(rest.length ? [{type: 'section', text: {type: 'mrkdwn', text: escapeSlack(rest.join('\n'))}}] : []),
    ],
  };
}
/** An empty allowed_mentions.parse stops any @everyone or role text in a value from pinging. Same input as slackPayload. */
export function discordPayload(report) {
  return {content: lines(report).join('\n'), allowed_mentions: {parse: []}};
}

/** A webhook URL is only used when it is https on the provider's own host and webhook path. */
export function webhook(kind, value) {
  const [hosts, prefix] = hooks[kind];
  let url;
  try { url = new URL(value); } catch { /* reported below */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || !hosts.includes(url.hostname) ||
      !url.pathname.startsWith(prefix) || url.pathname.length === prefix.length) {
    throw Error(`Not an allowed ${kind} webhook URL.`);
  }
  return url.href;
}

async function post(fetch, url, payload) {
  try {
    const response = await fetch(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(payload),
      credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: timeout()});
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Replace `path` whole or not at all: write a private temp file beside it, flush it, then rename it over.
 * A crash, a full disk or an overlapping run never leaves a truncated baseline for the next run to read.
 */
export async function writeAtomic(path, data, fs = fsp) {
  const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  let handle;
  try {
    handle = await fs.open(temp, 'wx', 0o600);
    await handle.writeFile(data, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temp, path);
  } catch (error) {
    await handle?.close().catch(() => {});
    await fs.rm(temp, {force: true}).catch(() => {});
    throw error;
  }
}

const options = {account: {type: 'string'}, network: {type: 'string'}, baseline: {type: 'string'}, 'save-baseline': {type: 'string'},
  slack: {type: 'string'}, discord: {type: 'string'}, json: {type: 'boolean'}};

/** @param {{fetch: typeof fetch, readFile: (path: string) => Promise<string>, writeFile: (path: string, data: string) => Promise<void>,
 *   stdout: (text: string) => void, stderr: (text: string) => void, env?: Record<string, string | undefined>}} io */
export async function main(argv, io) {
  const out = text => io.stdout(text + '\n'), fail = (text, code = 1) => { io.stderr(text + '\n'); return code; };
  let flags;
  try {
    flags = parseArgs({args: argv, options, strict: true, allowPositionals: false}).values;
  } catch {
    // The parser's own message repeats the argument, which may be a webhook URL passed without its flag.
    return fail('Unknown option or unexpected argument. See the usage at the top of drill/watch.mjs.');
  }
  if (!publicAddress(flags.account)) return fail('Enter a valid public G address with --account.');
  if (!Object.hasOwn(horizon, flags.network)) return fail('Choose --network test or public.');
  if (flags.baseline === undefined && flags['save-baseline'] === undefined) return fail('Pass --baseline, or --save-baseline to record the first one.');
  const env = io.env ?? {};
  const targets = [];
  try {
    for (const kind of Object.keys(hooks)) {
      const value = flags[kind] ?? env[`AFTERLIGHT_${kind.toUpperCase()}_URL`];
      if (value !== undefined) targets.push([kind, webhook(kind, value)]);
    }
  } catch (error) {
    return fail(error.message);
  }
  // Returns false when any webhook refused the message.
  const deliver = async (messages, what) => {
    let ok = true;
    for (const [kind, url] of targets) {
      if (!await post(io.fetch, url, messages[kind])) {
        fail(`The ${kind} webhook did not accept the ${what}.`);
        ok = false;
      }
    }
    return ok;
  };
  // The monitor going blind is itself worth a page: say so on every webhook, not only in a cron log.
  const blind = async text => {
    fail(text);
    const sent = await deliver(payloads([`Afterlight could not check ${short(flags.account)} (${names[flags.network]})`, text]), 'notice');
    return sent ? unchecked : undelivered;
  };

  let baseline = null;
  if (flags.baseline !== undefined) {
    let text;
    try { text = await io.readFile(flags.baseline); } catch { return blind('Could not read the baseline file.'); }
    try { baseline = parse(JSON.parse(text)); } catch { return blind('The baseline file is not a valid Afterlight baseline.'); }
  }
  let result;
  try {
    result = await watch({account: flags.account, network: flags.network, baseline, fetch: io.fetch, now: Date.now()});
  } catch (error) {
    return blind(error.message);
  }
  const {report, current, payloads: messages} = result;
  let code = 0;
  if (report) {
    out(flags.json ? JSON.stringify(report, null, 2) : lines(report).join('\n'));
    code = exitCode(report.severity);
    // A failed delivery raises the code above every severity; it never lowers it to an argument error.
    if (code > 0 && !await deliver(messages, 'alert')) code = undelivered;
  }
  // Keep the old baseline when delivery failed or the alert is high or worse, so the next run raises it again.
  if (flags['save-baseline'] !== undefined && code !== undelivered) {
    if (report && rank(report.severity) >= rank('high')) {
      io.stderr('Baseline not updated: review the alert, then run once without --baseline to accept this state.\n');
    } else {
      try {
        await io.writeFile(flags['save-baseline'], JSON.stringify(current, null, 2) + '\n');
        if (!report) out('Baseline saved to ' + flags['save-baseline']);
      } catch {
        return Math.max(code, fail('Could not write the baseline file.', unchecked));
      }
    }
  }
  return code;
}

// Compare real paths: started through a symlink or junction, argv[1] is the link but import.meta.url
// is the resolved file, and a monitor that silently does nothing would read as "all clear".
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
    fetch: globalThis.fetch, readFile: path => fsp.readFile(path, 'utf8'), writeFile: (path, data) => writeAtomic(path, data),
    stdout: text => process.stdout.write(text), stderr: text => process.stderr.write(text), env: process.env,
  });
}
