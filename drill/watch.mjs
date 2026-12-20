// One-shot drift check, meant for the operator's own cron:
//   node drill/watch.mjs --account G... --network test|public --baseline file.json
//     [--save-baseline file.json] [--slack URL] [--discord URL] [--json]
// Exit codes: 0 none or info, 2 medium, 3 high, 4 critical, 1 input, read or delivery error.
// --save-baseline moves the baseline forward only after a run with no alert or a lower one than high.
// After a high or critical alert the old baseline stays, so a cron job that saves over the file it
// compares against raises the alert again on every run until someone reviews it. To accept that
// state, run once without --baseline: node drill/watch.mjs --account G... --network test --save-baseline file.json
// One GET to Horizon, one POST per webhook flag, and a write only for --save-baseline.
import {parseArgs} from 'node:util';
import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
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
  if (!response.ok) {
    throw Error(response.status === 404 ? 'Account not found on this network.'
      : response.status === 429 ? 'Horizon request limit reached. Wait before retrying.' : 'Horizon request failed.');
  }
  const body = await response.json().catch(() => null);
  if (body?.account_id !== account || !Number.isSafeInteger(body.last_modified_ledger) || body.last_modified_ledger <= 0) {
    throw Error('Unexpected response from Horizon.');
  }
  const current = snapshot({...review(body), holdings: holdings(body), network, ledger: body.last_modified_ledger,
    observed: new Date(now).toISOString()});
  const report = saved ? diff(saved, current) : null;
  return {report, current, payloads: report && {slack: slackPayload(report), discord: discordPayload(report)}};
}

function lines(report) {
  const {alerts} = report;
  return [
    `Afterlight drift on ${short(report.address)} (${names[report.network]}): ${report.severity ?? 'none'}, ` +
      `${alerts.length} alert${alerts.length === 1 ? '' : 's'}`,
    ...alerts.slice(0, shown).map(a => `[${a.severity}] ${a.text}`),
    ...(alerts.length > shown ? [`…and ${alerts.length - shown} more.`] : []),
  ];
}
// Slack parses <, > and & in mrkdwn: escape them so a value cannot form a link or a mention.
const escapeSlack = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
/** An empty allowed_mentions.parse stops any @everyone or role text in a value from pinging. */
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

const options = {account: {type: 'string'}, network: {type: 'string'}, baseline: {type: 'string'}, 'save-baseline': {type: 'string'},
  slack: {type: 'string'}, discord: {type: 'string'}, json: {type: 'boolean'}};

/** @param {{fetch: typeof fetch, readFile: (path: string) => Promise<string>, writeFile: (path: string, data: string) => Promise<void>,
 *   stdout: (text: string) => void, stderr: (text: string) => void}} io */
export async function main(argv, io) {
  const out = text => io.stdout(text + '\n'), fail = text => { io.stderr(text + '\n'); return 1; };
  let flags;
  try {
    flags = parseArgs({args: argv, options, strict: true, allowPositionals: false}).values;
  } catch (error) {
    return fail(error.message);
  }
  if (!publicAddress(flags.account)) return fail('Enter a valid public G address with --account.');
  if (!Object.hasOwn(horizon, flags.network)) return fail('Choose --network test or public.');
  if (flags.baseline === undefined && flags['save-baseline'] === undefined) return fail('Pass --baseline, or --save-baseline to record the first one.');
  const targets = [];
  try {
    for (const kind of Object.keys(hooks)) if (flags[kind] !== undefined) targets.push([kind, webhook(kind, flags[kind])]);
  } catch (error) {
    return fail(error.message);
  }

  let baseline = null;
  if (flags.baseline !== undefined) {
    let text;
    try { text = await io.readFile(flags.baseline); } catch { return fail('Could not read the baseline file.'); }
    try { baseline = parse(JSON.parse(text)); } catch { return fail('The baseline file is not a valid Afterlight baseline.'); }
  }
  let result;
  try {
    result = await watch({account: flags.account, network: flags.network, baseline, fetch: io.fetch, now: Date.now()});
  } catch (error) {
    return fail(error.message);
  }
  const {report, current, payloads} = result;
  let code = 0;
  if (report) {
    out(flags.json ? JSON.stringify(report, null, 2) : lines(report).join('\n'));
    code = exitCode(report.severity);
    if (code > 0) {
      for (const [kind, url] of targets) {
        if (!await post(io.fetch, url, payloads[kind])) code = fail(`The ${kind} webhook did not accept the alert.`);
      }
    }
  }
  // Keep the old baseline when delivery failed or the alert is high or worse, so the next run raises it again.
  if (flags['save-baseline'] !== undefined && code !== 1) {
    if (report && rank(report.severity) >= rank('high')) {
      io.stderr('Baseline not updated: review the alert, then run once without --baseline to accept this state.\n');
    } else {
      try {
        await io.writeFile(flags['save-baseline'], JSON.stringify(current, null, 2) + '\n');
        if (!report) out('Baseline saved to ' + flags['save-baseline']);
      } catch {
        return fail('Could not write the baseline file.');
      }
    }
  }
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    fetch: globalThis.fetch, readFile: path => readFile(path, 'utf8'), writeFile,
    stdout: text => process.stdout.write(text), stderr: text => process.stderr.write(text),
  });
}
