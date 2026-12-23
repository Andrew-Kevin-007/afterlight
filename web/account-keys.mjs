// Daily keys stay in memory. A receiver may explicitly retain a non-exportable CryptoKey.
const text = s => new TextEncoder().encode(s);
export const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export const random32 = () => crypto.getRandomValues(new Uint8Array(32));
export const network = 'Test SDF Network ; September 2015';
export const unit = 10_000_000n;

export function check(ok, reason = 'Stellar returned inconsistent evidence. Start again with a fresh account.') {
  if (!ok) throw Error(reason);
}

function unsigned(value, length) {
  check(typeof value === 'bigint' || Number.isSafeInteger(value));
  const bytes = new Uint8Array(length);
  let n = BigInt(value);
  check(n >= 0n && n < 1n << BigInt(length * 8));
  for (let i = length - 1; i >= 0; i--, n >>= 8n) bytes[i] = Number(n & 255n);
  return bytes;
}

export const tag = purpose => text('AFTERLIGHT/' + purpose + '/v1');

// Mirror crates/lb-crypto/src/account.rs. Never ask an RPC which bytes to sign.
export function digests(sdk, contract, owner, label) {
  check(label instanceof Uint8Array && label.length === 32 && sdk.Networks.TESTNET === network);
  const {hash, StrKey} = sdk;
  const address = StrKey.decodeEd25519PublicKey;
  const asset = StrKey.decodeContract;
  const scope = [hash(text(network)), asset(contract), address(owner), label];
  const digest = (...fields) => {
    const message = new Uint8Array(fields.reduce((sum, field) => sum + field.length, 0));
    let pos = 0;
    for (const part of fields) {
      message.set(part, pos);
      pos += part.length;
    }
    return hash(message);
  };
  const u64 = value => unsigned(value, 8);
  const u32 = value => unsigned(value, 4);
  const amount = value => {
    check(value > 0n && value < 1n << 63n);
    return unsigned(value, 16);
  };
  return {
    order(o, grant) {
      check(!grant || grant.length === 32);
      return digest(tag(grant ? 'SPEND' : 'PAY'), ...scope, grant ?? [], u32(o.epoch),
        asset(o.asset), [0], address(o.to), amount(o.amount), u64(o.nonce), u64(o.valid_until));
    },
    permission(p) {
      return digest(tag('PERMIT'), ...scope, u32(p.epoch), asset(p.asset), hash(p.key),
        amount(p.cap), u64(p.expires), u64(p.serial));
    },
    context(key) { return digest(tag('RECOVER'), ...scope, hash(key)); },
  };
}

export async function generatePair() {
  const name = 'ML-DSA-65';
  let pair;
  try {
    pair = await crypto.subtle.generateKey(name, false, ['sign','verify']);
  } catch {
    throw Error('This browser cannot create ML-DSA-65 keys. Try a current Chromium browser or the classic handover.');
  }
  return pair;
}

export async function dailyKey(saved) {
  const pair = saved ?? await generatePair();
  const name = 'ML-DSA-65';
  check(pair.privateKey.algorithm.name === name && !pair.privateKey.extractable);
  const key = new Uint8Array(await crypto.subtle.exportKey('raw-public', pair.publicKey));
  check(key.length === 1952);
  return {key, async sign(action, digest) {
    check(digest.length === 32);
    const algorithm = {name, context:tag(action)};
    const sig = new Uint8Array(await crypto.subtle.sign(algorithm, pair.privateKey, digest));
    check(sig.length === 3309 && await crypto.subtle.verify(algorithm, pair.publicKey, sig, digest));
    return sig;
  }};
}

// Distinct, signed grants. Issuance is local. Only exercised grants write ledger entries.
export async function issueGrants({count, daily, digest, asset, epoch, expires, onProgress}) {
  check(Number.isInteger(count) && count >= 1 && count <= 1000);
  const grants = [], ids = new Set();
  for (let i = 0; i < count; i++) {
    const signer = await dailyKey();
    const permission = {asset, epoch, expires, key:signer.key, cap:5n * unit, serial:BigInt(i)};
    const id = digest.permission(permission);
    const permit = await daily.sign('PERMIT', id);
    const fingerprint = hex(signer.key.subarray(0,32));
    check(!ids.has(fingerprint));
    ids.add(fingerprint);
    grants.push({permission, permit, id, signer});
    if (i % 25 === 24 || i + 1 === count) onProgress?.(i + 1);
  }
  return grants;
}
