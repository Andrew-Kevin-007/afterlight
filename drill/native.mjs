import { spawnSync } from 'node:child_process';
import { freemem } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';

export const hex = bytes => Buffer.from(bytes).toString('hex');
export const raw = value => Buffer.from(value, 'hex');
export const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest();
export function uint(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
export function native(mode, request, seed) {
  const path = process.env.AFTERLIGHT_BIN ?? fileURLToPath(new URL(
    '../target/release/afterlight' + (process.platform === 'win32' ? '.exe' : ''), import.meta.url));
  if (mode === 'prove' && freemem() < 6 * 1024 ** 3) throw Error('Proving requires 6 GiB of free memory');
  const json = Buffer.from(JSON.stringify(request));
  const input = seed ? Buffer.concat([seed, json]) : json;
  try {
    const r = spawnSync(path, [mode], { input, timeout: 180000, maxBuffer: 1024 * 1024 });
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
