import { spawnSync } from 'node:child_process';
import { freemem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';

export const hex = bytes => Buffer.from(bytes).toString('hex');
export function raw(value) {
  if (typeof value !== 'string' || value.length % 2 || !/^[a-f0-9]+$/.test(value)) {
    throw Error('Expected canonical hexadecimal bytes');
  }
  return Buffer.from(value, 'hex');
}
export const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest();
export function uint(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
// Windows can page out inactive data. Check both physical headroom and
// uncommitted capacity. Never change system memory or page file settings.
export function canProve() {
  const gib = 1024 ** 3;
  const available = freemem();
  if (process.platform !== 'win32') return available >= 6 * gib;
  if (available < 4.5 * gib) return false;
  const query = String.raw`$s=(Get-Counter '\Memory\Commit Limit','\Memory\Committed Bytes' -ErrorAction Stop).CounterSamples; [long]($s[0].CookedValue-$s[1].CookedValue)`;
  const result = spawnSync(process.env.SystemRoot + '/System32/WindowsPowerShell/v1.0/powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', query],
    { timeout: 8000, encoding:'utf8', windowsHide:true });
  return result.status===0 ? Number(result.stdout.trim()) >= 6 * gib : available >= 6 * gib;
}
export function native(mode, request, seed) {
  const path = process.env.AFTERLIGHT_BIN ?? fileURLToPath(new URL(
    '../target/release/afterlight' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url));

  const json = Buffer.from(JSON.stringify(request));
  const input = seed ? Buffer.concat([seed, json]) : json;
  try {
    if (mode === 'prove' && !canProve()) throw Error('Insufficient proving memory');
    const r = spawnSync(path, [mode], { input, timeout: 180000, maxBuffer: 1024 * 1024,
      env: {...process.env, RAYON_NUM_THREADS:'2'} });
    if (r.error) throw Error('Native process failed. Build the release CLI and check free memory.');
    if (r.status !== 0) throw Error(mode + ' refused. ' + r.stderr.toString().slice(0, 180));
    return JSON.parse(r.stdout);
  } finally {
    input.fill(0);
    seed?.fill(0);
  }
}
export function member() {
  const { privateKey, publicKey } = generateKeyPairSync('ml-dsa-65');
  const key = publicKey.export({ format: 'der', type: 'spki' }).subarray(-1952);
  return { key, confirm(message) {
    return sign(null, message, {key: privateKey, context: Buffer.from('AFTERLIGHT/RECOVERY/v1')});
  }, attest(request) {
    const { verdict } = native('verify', request);
    const context = Buffer.from('LIFEBOAT/COMMITTEE/v1');
    const sig = sign(null, raw(verdict), { key: privateKey, context });
    if (!verify(null, raw(verdict), { key: publicKey, context }, sig)) throw Error('Bad committee signature');
    return sig;
  } };
}
