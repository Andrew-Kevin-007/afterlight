import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {open, readdir, readFile as read, rename, rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {StrKey} from '@stellar/stellar-sdk';
import {review, holdings} from '../web/network.mjs';
import {snapshot, parse} from '../web/drift.mjs';
import {watch, main, webhook, slackPayload, discordPayload, writeAtomic} from './watch.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/drift/' + name, import.meta.url), 'utf8'));
const account = fixture('account.json');
const drifted = fixture('account-drifted.json');
const address = account.account_id;
const key = n => StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n));
const info = a => ({...review(a), holdings: holdings(a), network: 'test', ledger: a.last_modified_ledger, observed: '2026-12-20T00:00:00.000Z'});
const saved = snapshot(info(account));
const horizonUrl = 'https://horizon-testnet.stellar.org/accounts/' + address;
const slackUrl = 'https://hooks.slack.com/services/T0001/B0002/secretsecretsecret';
const discordUrl = 'https://discord.com/api/webhooks/1234567890/secret-token';
const mutate = fn => { const a = structuredClone(account); fn(a); a.last_modified_ledger = 5100; return a; };
const trust = (code, n) => ({asset_type: 'credit_alphanum4', asset_code: code, asset_issuer: key(n), balance: '1.0000000',
  limit: '10.0000000', is_authorized: true, is_authorized_to_maintain_liabilities: true, is_clawback_enabled: false});

function harness({files = {'base.json': JSON.stringify(saved)}, record = account, hook = () => new Response('ok'), horizon = () => Response.json(record), env = {}} = {}) {
  const calls = [], writes = [], out = [], err = [];
  return {calls, writes, out, err, io: {
    fetch: async (url, options) => {
      calls.push({url, options});
      return url.startsWith('https://horizon') ? horizon() : hook(url, options);
    },
    readFile: async path => { if (!Object.hasOwn(files, path)) throw Error('ENOENT secret/path'); return files[path]; },
    writeFile: async (path, data) => { writes.push([path, data]); },
    stdout: text => out.push(text), stderr: text => err.push(text), env,
  }};
}
const run = (h, ...argv) => main(['--account', address, '--network', 'test', '--baseline', 'base.json', ...argv], h.io);

test('watch makes one hardened GET and validates the record before comparing', async () => {
  const calls = [];
  const fetch = async (url, options) => { calls.push({url, options}); return Response.json(drifted); };
  const {report, current, payloads} = await watch({account: address, network: 'test', baseline: saved, fetch, now: Date.UTC(2026, 11, 21)});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, horizonUrl);
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.redirect, 'error');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(current.version, 2);
  assert.equal(current.observed, '2026-12-21T00:00:00.000Z');
  assert.equal(report.current.ledger, 5200);
  for (const code of ['signer-added', 'threshold-lowered', 'home-domain', 'trustline-added']) assert.ok(report.alerts.some(a => a.code === code), code);
  assert.equal(report.severity, 'critical');
  assert.deepEqual(Object.keys(payloads), ['slack', 'discord']);
  const {report: none, payloads: no} = await watch({account: address, network: 'test', baseline: null, fetch, now: 0});
  assert.equal(none, null);
  assert.equal(no, null);
});

test('mainnet reads use the mainnet Horizon host', async () => {
  const urls = [];
  const fetch = async url => { urls.push(url); return Response.json(account); };
  await watch({account: address, network: 'public', baseline: null, fetch, now: 0});
  assert.deepEqual(urls, ['https://horizon.stellar.org/accounts/' + address]);
});

test('watch refuses bad input before any request and bad answers after one', async () => {
  let calls = 0;
  const reply = response => async () => { calls++; return response(); };
  const run1 = (over, fetch) => watch({account: address, network: 'test', baseline: saved, now: 0, fetch, ...over});
  await assert.rejects(run1({account: 'GABC'}, reply(() => Response.json(account))), /valid public/);
  await assert.rejects(run1({network: 'main'}, reply(() => Response.json(account))), /test or public/);
  await assert.rejects(run1({network: 'public'}, reply(() => Response.json(account))), /different account or network/);
  await assert.rejects(run1({baseline: {...saved, address: key(9)}}, reply(() => Response.json(account))), /different account|Invalid/);
  await assert.rejects(run1({baseline: {...saved, extra: 1}}, reply(() => Response.json(account))));
  assert.equal(calls, 0);
  await assert.rejects(run1({baseline: null}, reply(() => new Response('', {status: 404}))), /not found/);
  await assert.rejects(run1({}, reply(() => new Response('', {status: 429}))), /limit/);
  await assert.rejects(run1({}, reply(() => new Response('', {status: 500}))), /request failed/);
  await assert.rejects(run1({}, async () => { throw Error('https://secret.example/boom'); }), error => error.message === 'Could not reach Horizon.');
  await assert.rejects(run1({}, reply(() => new Response('not json'))), /Unexpected response/);
  await assert.rejects(run1({}, reply(() => Response.json({...account, account_id: key(9)}))), /Unexpected response/);
  await assert.rejects(run1({}, reply(() => Response.json({...account, last_modified_ledger: '5'}))), /Unexpected response/);
  await assert.rejects(run1({}, reply(() => Response.json({...account, last_modified_ledger: 0}))), /Unexpected response/);
  await assert.rejects(run1({}, reply(() => Response.json({...account, signers: []}))), /signer/i);
  await assert.rejects(run1({}, reply(() => Response.json({...account, last_modified_ledger: 4999}))), /older/);
});

test('webhook URLs must be https on the provider host and webhook path', () => {
  assert.equal(webhook('slack', slackUrl), slackUrl);
  assert.equal(webhook('discord', discordUrl), discordUrl);
  assert.equal(webhook('discord', 'https://discordapp.com/api/webhooks/1/t'), 'https://discordapp.com/api/webhooks/1/t');
  const bad = [
    ['slack', 'http://hooks.slack.com/services/T/B/x'], ['slack', 'https://hooks.slack.com.evil.example/services/T/B/x'],
    ['slack', 'https://evil.example/services/T/B/x'], ['slack', 'https://hooks.slack.com@evil.example/services/T/B/x'],
    ['slack', `https://${['user', 'pw'].join(':')}@hooks.slack.com/services/T/B/x`], ['slack', 'https://hooks.slack.com:8443/services/T/B/x'],
    ['slack', 'https://hooks.slack.com/'], ['slack', 'https://hooks.slack.com/services/'], ['slack', 'https://hooks.slack.com/api/webhooks/1/t'],
    ['slack', discordUrl], ['discord', slackUrl], ['discord', 'https://discord.com/api/webhooks/'], ['discord', 'https://discord.com/other'],
    ['discord', 'https://evil.discord.com/api/webhooks/1/t'], ['discord', 'https://cdn.discordapp.com/api/webhooks/1/t'],
    ['discord', 'ftp://discord.com/api/webhooks/1/t'], ['discord', 'javascript:alert(1)'], ['discord', 'not a url'], ['discord', ''],
    ['slack', 'https://127.0.0.1/services/T/B/x'], ['slack', 'file:///etc/passwd'],
  ];
  for (const [kind, url] of bad) assert.throws(() => webhook(kind, url), error => error.message === `Not an allowed ${kind} webhook URL.`, url);
});

async function report(record) {
  return (await watch({account: address, network: 'test', baseline: saved, fetch: async () => Response.json(record), now: 0})).report;
}

test('Slack payloads escape mrkdwn so a hostile value cannot link or mention', async () => {
  const r = await report(mutate(a => { a.home_domain = '<!channel>&<@U1>'; }));
  assert.ok(r.alerts.some(a => a.text.includes('<!channel>')));
  const p = slackPayload(r);
  const all = JSON.stringify(p);
  assert.ok(!all.includes('<!channel>') && !all.includes('<@U1>'));
  assert.ok(!/[<>]/.test(p.text.replace(/&lt;|&gt;/g, '')));
  assert.equal(p.blocks[0].type, 'header');
  assert.equal(p.blocks[1].type, 'section');
  assert.match(p.blocks[1].text.text, /`\\u\{3c\}\\u\{21\}channel\\u\{3e\}\\u\{26\}\\u\{3c\}\\u\{40\}U1\\u\{3e\}`/);
  assert.match(p.blocks[0].text.text, /GABC|G[A-Z0-9]{3}…[A-Z0-9]{4}/);
  assert.ok(!p.text.includes(address));
});

test('Discord payloads cannot ping and stay under the message limit', async () => {
  const hostile = await report(mutate(a => { a.home_domain = '@everyone'; }));
  const p = discordPayload(hostile);
  assert.deepEqual(p.allowed_mentions, {parse: []});
  assert.ok(!p.content.includes('@everyone') && p.content.includes('`\\u{40}everyone`'));
  const big = await report(mutate(a => { for (let n = 20; n < 60; n++) a.balances.push(trust('T' + n, n)); a.home_domain = 'x'.repeat(32); }));
  assert.ok(big.alerts.length > 10);
  const long = discordPayload(big), slack = slackPayload(big);
  assert.ok(long.content.length < 2000 && long.content.length > 300);
  assert.match(long.content, /and \d+ more/);
  assert.ok(slack.blocks[1].text.text.length <= 3000 && slack.text.length <= 3000);
  assert.deepEqual(Object.keys(long), ['content', 'allowed_mentions']);
});

test('exit codes follow the worst alert and a run without a webhook flag makes one request', async () => {
  const cases = [[account, 0], [mutate(a => a.balances.push(trust('NEW', 7))), 2],
    [mutate(a => { a.flags.auth_required = true; }), 3], [drifted, 4]];
  for (const [record, code] of cases) {
    const h = harness({record});
    assert.equal(await run(h), code);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].url, horizonUrl);
    assert.deepEqual(h.writes, []);
    assert.deepEqual(h.err, []);
    assert.ok(h.out.join('').includes(code ? 'alert' : 'none'));
  }
});

test('--json prints only the drift report', async () => {
  const h = harness({record: drifted});
  assert.equal(await run(h, '--json'), 4);
  const r = JSON.parse(h.out.join(''));
  assert.equal(r.format, 'afterlight-drift');
  assert.equal(r.severity, 'critical');
});

test('a webhook flag sends one POST with the matching payload only when there is something to report', async () => {
  const h = harness({record: drifted});
  assert.equal(await run(h, '--slack', slackUrl, '--discord', discordUrl), 4);
  assert.equal(h.calls.length, 3);
  const [slack, discord] = h.calls.slice(1);
  assert.equal(slack.url, slackUrl);
  assert.equal(discord.url, discordUrl);
  assert.equal(slack.options.method, 'POST');
  assert.equal(slack.options.redirect, 'error');
  assert.ok(JSON.parse(slack.options.body).blocks);
  assert.deepEqual(JSON.parse(discord.options.body).allowed_mentions, {parse: []});
  assert.ok(!h.out.join('').includes('secretsecret') && !h.err.join('').includes('secretsecret'));
  const quiet = harness();
  assert.equal(await run(quiet, '--slack', slackUrl), 0);
  assert.equal(quiet.calls.length, 1);
  const only = harness({record: drifted});
  await run(only, '--discord', discordUrl);
  assert.deepEqual(only.calls.map(c => c.url), [horizonUrl, discordUrl]);
});

test('rejected webhook hosts and schemes stop the run before any request', async () => {
  for (const flag of [['--slack', 'https://evil.example/services/T/B/x'], ['--discord', 'http://discord.com/api/webhooks/1/t'],
    ['--slack', discordUrl], ['--discord', 'not a url']]) {
    const h = harness({record: drifted});
    assert.equal(await run(h, ...flag), 1);
    assert.equal(h.calls.length, 0);
    assert.ok(!h.err.join('').includes(flag[1]));
    assert.match(h.err.join(''), /Not an allowed/);
  }
});

test('a failed webhook exits 6, above every severity, after printing the alerts and keeps the old baseline (W4)', async () => {
  for (const hook of [() => new Response('no', {status: 500}), () => { throw Error(slackUrl); }]) {
    const h = harness({record: drifted, hook});
    const code = await run(h, '--slack', slackUrl, '--save-baseline', 'base.json');
    assert.equal(code, 6);
    assert.ok(code >= 4);
    assert.match(h.out.join(''), /\[critical\]/);
    assert.match(h.err.join(''), /slack webhook did not accept/);
    assert.ok(!h.err.join('').includes('secretsecret'));
    assert.deepEqual(h.writes, []);
  }
});

test('the baseline file is written only by --save-baseline, as a v2 snapshot of the current read', async () => {
  const medium = mutate(a => { a.balances.push(trust('NEW', 3)); });
  const h = harness({record: medium});
  assert.equal(await run(h, '--save-baseline', 'next.json'), 2);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0][0], 'next.json');
  const next = JSON.parse(h.writes[0][1]);
  assert.deepEqual(parse(next), next);
  assert.equal(next.ledger, 5100);
  assert.ok(!/"balance"|1234567/.test(h.writes[0][1]));
  const plain = harness({record: medium});
  assert.equal(await run(plain), 2);
  assert.deepEqual(plain.writes, []);
});

test('a high or critical alert never moves the baseline, so the same-file cron setup keeps alerting', async () => {
  for (const [record, expected] of [[drifted, 4], [mutate(a => { a.flags.auth_required = true; }), 3]]) {
    const files = {'base.json': JSON.stringify(saved)};
    const h = harness({files, record});
    h.io.writeFile = async (path, data) => { files[path] = data; };
    for (let n = 0; n < 3; n++) {
      assert.equal(await run(h, '--save-baseline', 'base.json'), expected);
    }
    assert.deepEqual(parse(JSON.parse(files['base.json'])), saved);
    assert.equal(h.out.join('').match(/\[(critical|high)\]/g).length >= 3, true);
    assert.match(h.err.join(''), /Baseline not updated/);
    // Run once without --baseline to accept the new state; the next run is quiet.
    assert.equal(await main(['--account', address, '--network', 'test', '--save-baseline', 'base.json'], h.io), 0);
    assert.equal(JSON.parse(files['base.json']).ledger, record.last_modified_ledger);
    assert.equal(await run(h, '--save-baseline', 'base.json'), 0);
  }
});

test('an info-only change moves the baseline forward', async () => {
  const h = harness({record: mutate(a => { a.thresholds.low_threshold = 0; })});
  assert.equal(await run(h, '--save-baseline', 'base.json'), 0);
  assert.equal(h.writes.length, 1);
});

test('the first baseline can be recorded without an earlier one', async () => {
  const h = harness();
  assert.equal(await main(['--account', address, '--network', 'test', '--save-baseline', 'first.json'], h.io), 0);
  assert.equal(h.writes.length, 1);
  assert.equal(parse(JSON.parse(h.writes[0][1])).address, address);
  assert.match(h.out.join(''), /Baseline saved to first.json/);
  const failing = harness();
  failing.io.writeFile = async () => { throw Error('disk'); };
  assert.equal(await main(['--account', address, '--network', 'test', '--save-baseline', 'x.json'], failing.io), 5);
  assert.match(failing.err.join(''), /Could not write/);
});

test('bad arguments exit 1 and unusable baselines exit 5, each with a plain message', async () => {
  const base = ['--account', address, '--network', 'test'];
  const cases = [
    [['--account', address, '--network', 'test'], /Pass --baseline/], [['--network', 'test', '--baseline', 'base.json'], /valid public G address/],
    [['--account', 'GABC', '--network', 'test', '--baseline', 'base.json'], /valid public G address/],
    [['--account', address, '--network', 'main', '--baseline', 'base.json'], /test or public/],
    [[...base, '--baseline', 'base.json', '--nope'], /Unknown option or unexpected argument/],
    [[...base, 'positional'], /Unknown option or unexpected argument/],
    [[...base, '--baseline', 'missing.json'], /Could not read the baseline file\./, 5],
    [[...base, '--baseline', 'junk.json'], /not a valid Afterlight baseline\./, 5],
    [[...base, '--baseline', 'other.json'], /different account or network/, 5],
  ];
  const files = {'base.json': JSON.stringify(saved), 'junk.json': '{"a": secret}', 'other.json': JSON.stringify({...saved, network: 'public'})};
  for (const [argv, message, code = 1] of cases) {
    const h = harness({files});
    assert.equal(await main(argv, h.io), code, argv.join(' '));
    assert.match(h.err.join(''), message);
    assert.ok(!h.err.join('').includes('secret'));
    assert.deepEqual(h.writes, []);
  }
  const down = harness();
  down.io.fetch = async () => { throw Error('offline'); };
  assert.equal(await run(down), 5);
  assert.match(down.err.join(''), /Could not reach Horizon/);
});

test('the CLI runs when started through a symlink or junction (W1)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'afterlight-watch-'));
  try {
    const link = join(dir, 'drill');
    symlinkSync(fileURLToPath(new URL('.', import.meta.url)), link, 'junction');
    const result = spawnSync(process.execPath, [join(link, 'watch.mjs'), '--nonsense'], {encoding: 'utf8'});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unknown option or unexpected argument/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a merged account is a critical alert that reaches the webhook (W2)', async () => {
  const h = harness({horizon: () => new Response('', {status: 404})});
  assert.equal(await run(h, '--slack', slackUrl, '--save-baseline', 'base.json'), 4);
  assert.deepEqual(h.calls.map(c => c.url), [horizonUrl, slackUrl]);
  assert.match(JSON.parse(h.calls[1].options.body).text, /\[critical\] The account is no longer on this network/);
  assert.match(h.out.join(''), /\[critical\]/);
  assert.deepEqual(h.writes, []);
  const json = harness({horizon: () => new Response('', {status: 404})});
  assert.equal(await run(json, '--json'), 4);
  const r = JSON.parse(json.out.join(''));
  assert.deepEqual([r.severity, r.alerts[0].code, r.current], ['critical', 'account-removed', null]);
});

test('a trustline flood beyond what can be compared is a critical alert, not a silent error (W2)', async () => {
  const flood = mutate(a => { for (let n = 0; n < 1001; n++) a.balances.push(trust('F' + n, n % 200)); });
  const h = harness({record: flood});
  assert.equal(await run(h, '--discord', discordUrl), 4);
  assert.deepEqual(h.calls.map(c => c.url), [horizonUrl, discordUrl]);
  assert.match(JSON.parse(h.calls[1].options.body).content, /\[critical\] More than 1000 trustlines/);
});

test('a run that could not check exits 5 and sends a notice to every webhook (W2)', async () => {
  const failures = [
    [{horizon: () => new Response('', {status: 500})}, /Horizon request failed/],
    [{horizon: () => new Response('', {status: 429})}, /request limit/],
    [{horizon: () => Response.json({...account, signers: []})}, /signer/i],
    [{files: {'base.json': ''}}, /not a valid Afterlight baseline/],
  ];
  for (const [over, message] of failures) {
    const h = harness(over);
    assert.equal(await run(h, '--slack', slackUrl, '--discord', discordUrl), 5);
    const posts = h.calls.filter(c => !c.url.startsWith('https://horizon'));
    assert.deepEqual(posts.map(c => c.url), [slackUrl, discordUrl]);
    const [slack, discord] = posts.map(c => JSON.parse(c.options.body));
    assert.match(slack.text, /could not check/);
    assert.match(discord.content, message);
    assert.deepEqual(discord.allowed_mentions, {parse: []});
    assert.match(h.err.join(''), message);
  }
  // A notice that cannot be delivered either is reported as a delivery failure.
  const both = harness({horizon: () => new Response('', {status: 500}), hook: () => new Response('no', {status: 500})});
  assert.equal(await run(both, '--slack', slackUrl), 6);
});

test('a hostile home domain cannot form a link, markup or reordered text in an alert (W3)', async () => {
  for (const domain of ['[Verify](https://evil.example)', 'https://evil.example/x', '\u202eelpmaxe', 'a`b<https://x.y>']) {
    const r = await report(mutate(a => { a.home_domain = domain; }));
    const slack = JSON.stringify(slackPayload(r)), discord = discordPayload(r).content;
    for (const text of [slack, discord]) {
      assert.ok(!text.includes('](') && !text.includes('https://') && !text.includes('\u202e') && !text.includes('<https'), domain);
    }
    // The value sits in one inline code span with nothing but letters, digits, dots, hyphens and escapes.
    assert.match(discord, /Home domain changed from `example\.org` to `[A-Za-z0-9.\-\\u{}]+`\./);
  }
});

test('webhook URLs can come from the environment, and a stray URL is never echoed (W6)', async () => {
  const h = harness({record: drifted, env: {AFTERLIGHT_SLACK_URL: slackUrl, AFTERLIGHT_DISCORD_URL: discordUrl}});
  assert.equal(await run(h), 4);
  assert.deepEqual(h.calls.map(c => c.url), [horizonUrl, slackUrl, discordUrl]);
  const flag = harness({record: drifted, env: {AFTERLIGHT_SLACK_URL: 'https://evil.example/services/T/B/x'}});
  assert.equal(await run(flag, '--slack', slackUrl), 4);
  assert.deepEqual(flag.calls.map(c => c.url), [horizonUrl, slackUrl]);
  const bad = harness({env: {AFTERLIGHT_DISCORD_URL: 'https://evil.example/api/webhooks/1/t'}});
  assert.equal(await run(bad), 1);
  assert.equal(bad.calls.length, 0);
  const stray = harness();
  assert.equal(await main(['--account', address, '--network', 'test', slackUrl], stray.io), 1);
  assert.ok(!stray.err.join('').includes('secretsecret') && !stray.err.join('').includes('hooks.slack.com'));
});

test('the baseline is replaced atomically: a failed write leaves the old file whole (W5)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'afterlight-baseline-'));
  try {
    const file = join(dir, 'b.json');
    writeFileSync(file, 'old');
    await writeAtomic(file, 'new');
    assert.equal(await read(file, 'utf8'), 'new');
    const broken = {open: async (...args) => {
      const handle = await open(...args);
      return {writeFile: async () => { throw Error('ENOSPC'); }, sync: () => handle.sync(), close: () => handle.close()};
    }, rename, rm};
    await assert.rejects(writeAtomic(file, 'partial', broken), /ENOSPC/);
    assert.equal(await read(file, 'utf8'), 'new');
    assert.deepEqual(await readdir(dir), ['b.json']);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
