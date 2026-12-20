import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {StrKey} from '@stellar/stellar-sdk';
import {main} from './afterlight.mjs';

const fixture = name => readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const account = JSON.parse(fixture('drift/account.json'));
const address = account.account_id;
const horizonUrl = 'https://horizon-testnet.stellar.org/accounts/' + address;
const files = {'base.json': fixture('sdk/baseline.json'), 'solo.json': fixture('sdk/baseline-solo.json'),
  'shared.json': fixture('sdk/org-shared.json'), 'apart.json': fixture('sdk/org-apart.json'), 'bad.json': '{not json secret-text'};
files['medium.json'] = JSON.stringify({...JSON.parse(files['base.json']), limits: {low_threshold: 1, med_threshold: 4, high_threshold: 2}});
files['other.json'] = JSON.stringify({...JSON.parse(files['shared.json']), account: 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U'});

function harness({record = account, horizon = () => Response.json(record)} = {}) {
  const calls = [], out = [], err = [], reads = [];
  return {calls, out, err, reads, io: {
    fetch: async (url, options) => { calls.push({url, options}); return horizon(); },
    readFile: async path => { reads.push(path); if (!Object.hasOwn(files, path)) throw Error('ENOENT secret/path'); return files[path]; },
    stdout: text => out.push(text), stderr: text => err.push(text),
  }};
}
const run = async (...argv) => { const h = harness(); return {code: await main(argv, h.io), ...h}; };

test('--account makes exactly one Horizon read and --file makes none', async () => {
  const live = await run('check', '--account', address, '--network', 'test');
  assert.equal(live.code, 0);
  assert.deepEqual(live.calls.map(c => c.url), [horizonUrl]);
  assert.equal(live.calls[0].options.credentials, 'omit');
  assert.deepEqual(live.reads, []);
  const offline = await run('check', '--file', 'base.json');
  assert.equal(offline.code, 0);
  assert.deepEqual(offline.calls, []);
  assert.match(offline.out.join(''), /Afterlight check on GCFI…YOJR \(testnet\): info/);
});

test('exit codes follow the severity: 0, 2, 3 and 4', async () => {
  assert.equal((await run('check', '--file', 'base.json')).code, 0);
  assert.equal((await run('check', '--file', 'base.json', '--org', 'apart.json')).code, 0);
  assert.equal((await run('check', '--file', 'base.json', '--org', 'shared.json')).code, 3);
  assert.equal((await run('check', '--file', 'base.json', '--devices', '0,0,1,2')).code, 3);
  assert.equal((await run('check', '--file', 'solo.json')).code, 4);
  // Medium: losing one device stops payments only (4 of 4 for payments, 2 of 4 for key changes).
  assert.equal((await run('check', '--file', 'medium.json', '--devices', '0,1,2,3')).code, 2);
});

test('--json prints the whole summary and plain output prints lines with the labels', async () => {
  const json = await run('check', '--file', 'base.json', '--org', 'shared.json', '--json');
  const summary = JSON.parse(json.out.join(''));
  assert.equal(summary.format, 'afterlight-assurance');
  assert.equal(summary.severity, 'high');
  assert.equal(summary.devices, 'organisation');
  const plain = (await run('check', '--file', 'base.json', '--org', 'shared.json')).out.join('');
  assert.match(plain, /\[high\] Stealing Device A alone/);
  assert.match(plain, /\[SIMULATED CAPABILITY\] Organisation map/);
});

test('--file output says it is a saved baseline, with its time and ledger; --account does not', async () => {
  const saved = (await run('check', '--file', 'base.json')).out.join('');
  assert.match(saved, /From a saved baseline observed \d{4}-\d\d-\d\dT[\d:.]+Z, ledger \d+/);
  assert.doesNotMatch((await run('check', '--account', address, '--network', 'test')).out.join(''), /saved baseline/);
  assert.equal(JSON.parse((await run('check', '--file', 'base.json', '--json')).out.join('')).observed.slice(0, 2), '20');
});

test('more than 12 devices prints not checked, never zero single points', async () => {
  const base = JSON.parse(files['base.json']);
  files['big.json'] = JSON.stringify({...base, keys: Array.from({length: 14}, (_, i) => ({...base.keys[i % base.keys.length], key: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, i + 1)), weight: 1})),
    limits: {low_threshold: 1, med_threshold: 8, high_threshold: 10}});
  const r = await run('check', '--file', 'big.json');
  const text = r.out.join('');
  assert.match(text, /not checked \(more than 12 devices\)/);
  assert.doesNotMatch(text, /0 single|survives the loss of an unknown/);
  assert.equal(JSON.parse((await run('check', '--file', 'big.json', '--json')).out.join('')).singlePoints, null);
});

test('bad arguments exit 1 and name nothing the caller passed', async () => {
  const bad = [
    [], ['status'], ['check'], ['check', 'extra', '--file', 'base.json'],
    ['check', '--file', 'base.json', '--account', address], ['check', '--account', address],
    ['check', '--network', 'test'], ['check', '--account', address, '--network', 'main'],
    ['check', '--account', 'GNOTANADDRESS', '--network', 'test'], ['check', '--file', 'base.json', '--bogus'],
    ['check', '--file', 'base.json', '--devices', '0,,1'], ['check', '--file', 'base.json', '--devices', '1.5,2'],
    ['check', '--file', 'base.json', '--devices', '0,1,2,3', '--org', 'apart.json'],
  ];
  for (const argv of bad) {
    const r = await run(...argv);
    assert.equal(r.code, 1, argv.join(' '));
    assert.deepEqual(r.calls, []);
    assert.deepEqual(r.out, []);
    assert.equal(r.err.join('').includes('bogus'), false);
  }
});

test('a check that could not run exits 5 and leaks no path or file contents', async () => {
  const cases = [
    ['check', '--file', 'missing.json'], ['check', '--file', 'bad.json'], ['check', '--file', 'base.json', '--org', 'bad.json'],
    ['check', '--file', 'base.json', '--org', 'missing.json'],
    ['check', '--file', 'base.json', '--org', 'other.json'],
  ];
  for (const argv of cases) {
    const r = await run(...argv);
    assert.equal(r.code, 5, argv.join(' '));
    assert.deepEqual(r.out, []);
    assert.equal(/secret|missing\.json|bad\.json|not json/.test(r.err.join('')), false, r.err.join(''));
  }
  for (const horizon of [() => new Response('', {status: 404}), () => new Response('', {status: 429}), () => Response.json({account_id: 'x'}),
    () => { throw Error('offline secret'); }]) {
    const h = harness({horizon});
    assert.equal(await main(['check', '--account', address, '--network', 'test'], h.io), 5);
    assert.deepEqual(h.out, []);
    assert.equal(/secret/.test(h.err.join('')), false);
  }
});

test('the source has no way to write, and a real run leaves the directory unchanged', () => {
  const source = readFileSync(new URL('./afterlight.mjs', import.meta.url), 'utf8');
  for (const word of ['writeFile', 'appendFile', 'mkdir', 'unlink', 'rename', 'createWriteStream', 'localStorage']) assert.ok(!source.includes(word), word);
  const dir = mkdtempSync(join(tmpdir(), 'afterlight-cli-'));
  try {
    const script = fileURLToPath(new URL('./afterlight.mjs', import.meta.url));
    const baseline = fileURLToPath(new URL('./fixtures/sdk/baseline.json', import.meta.url));
    const r = spawnSync(process.execPath, [script, 'check', '--file', baseline, '--json'], {cwd: dir, encoding: 'utf8'});
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).severity, 'info');
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a --devices list that does not fit the account is a bad argument (1), not an unchecked account (5)', async () => {
  const short = await run('check', '--file', 'base.json', '--devices', '0,1');
  assert.equal(short.code, 1);
  assert.deepEqual(short.out, []);
  assert.equal(/secret|base\.json/.test(short.err.join('')), false);
  assert.equal((await run('check', '--file', 'bad.json', '--devices', '0,1')).code, 5, 'an unreadable account stays 5');
  assert.equal((await run('check', '--file', 'other.json', '--org', 'shared.json')).code, 5, 'an organisation that does not fit stays 5');
});
