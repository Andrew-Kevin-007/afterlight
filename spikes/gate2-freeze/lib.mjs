// Throwaway gate 2 spike helpers. Testnet only.
// Secret keys live in this process's memory and are never printed or written.
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  Account, Keypair, Networks, Operation, TimeoutInfinite, TransactionBuilder, rpc,
} from '@stellar/stellar-sdk';

export const PASSPHRASE = Networks.TESTNET;
const HORIZON = 'https://horizon-testnet.stellar.org';
export const soroban = new rpc.Server('https://soroban-testnet.stellar.org');
const FEE_PER_OP = '1000'; // stroops; modest, above the 100 base fee

const evidence = [];

export const hex = (bytes) => Buffer.from(bytes).toString('hex');

export function record(step, data) {
  evidence.push({ step, ...data });
  console.log(`[${step}] ${JSON.stringify(data)}`);
}

export function saveEvidence(file) {
  const out = { network: PASSPHRASE, runAt: new Date().toISOString(), evidence };
  writeFileSync(new URL(file, import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
}

export function expect(label, actual, wanted) {
  if (!isDeepStrictEqual(actual, wanted)) {
    throw new Error(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(actual)}`);
  }
}

async function getJson(path) {
  const res = await fetch(`${HORIZON}${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
  return res.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const lookupTx = (hash) => getJson(`/transactions/${hash}`);

const latestLedger = async () => (await getJson('/')).history_latest_ledger;

export async function waitLedgers(n) {
  const target = (await latestLedger()) + n;
  while ((await latestLedger()) < target) await sleep(2000);
  return target;
}

export async function fund(...keypairs) {
  await Promise.all(keypairs.map(async (kp) => {
    const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!res.ok) throw new Error(`friendbot: HTTP ${res.status}`);
  }));
}

export async function account(publicKey) {
  const a = await getJson(`/accounts/${publicKey}`);
  if (!a) throw new Error(`account not found: ${publicKey}`);
  return a;
}

/** Everything about an account that the freeze may or may not change. */
export async function snapshot(publicKey) {
  const a = await account(publicKey);
  return {
    sequence: a.sequence,
    thresholds: [a.thresholds.low_threshold, a.thresholds.med_threshold, a.thresholds.high_threshold],
    signers: a.signers
      .map((s) => ({ type: s.type, key: s.key, weight: s.weight }))
      .sort((x, y) => x.key.localeCompare(y.key)),
    balances: Object.fromEntries(a.balances.map((b) => [
      b.asset_type === 'native' ? 'XLM' : `${b.asset_code}:${b.asset_issuer}`, b.balance,
    ])),
  };
}

export const weightedSigners = (snap) => snap.signers.filter((s) => s.weight > 0);
export const preAuthSigners = (snap) => snap.signers.filter((s) => s.type === 'preauth_tx');

/** Build (without signing) a transaction from an explicit sequence number. */
export function build(sourceId, sequence, operations, { fee = FEE_PER_OP, extraSigners } = {}) {
  const builder = new TransactionBuilder(new Account(sourceId, sequence), {
    fee, networkPassphrase: PASSPHRASE,
  });
  operations.forEach((op) => builder.addOperation(op));
  if (extraSigners) builder.setExtraSigners(extraSigners);
  return builder.setTimeout(TimeoutInfinite).build(); // no upper time bound
}

/**
 * POST a base64 envelope to Horizon. Needs no key. Returns the outcome whether the
 * transaction succeeded, failed inside a ledger, or was refused at submission.
 */
export async function submitXdr(envelope) {
  const res = await fetch(`${HORIZON}/transactions`, {
    method: 'POST', body: new URLSearchParams({ tx: envelope }),
  });
  const body = await res.json();
  if (res.ok) return { successful: body.successful, hash: body.hash, ledger: body.ledger };
  const codes = body.extras?.result_codes;
  if (!codes) throw new Error(`submit: HTTP ${res.status} ${body.title ?? ''}`);
  return { successful: false, codes };
}

/** Submit a signed (or deliberately unsigned) transaction that must succeed. */
export async function mustSucceed(step, tx, extra = {}) {
  const result = await submitXdr(tx.toXDR());
  const hash = hex(tx.hash());
  if (!result.successful) throw new Error(`${step} failed: ${JSON.stringify(result.codes)} (${hash})`);
  record(step, {
    hash, ledger: result.ledger, result: 'success', signatures: tx.signatures.length, ...extra,
  });
  return hash;
}

/** Submit a transaction that must be refused before reaching any ledger. */
export async function mustBeRejected(step, tx, extra = {}) {
  const result = await submitXdr(tx.toXDR());
  const hash = hex(tx.hash());
  if (result.successful) throw new Error(`${step}: accepted, expected rejection (${hash})`);
  const ledger = await waitLedgers(3);
  const horizonRecord = await lookupTx(hash);
  const rpcStatus = (await soroban.getTransaction(hash)).status;
  expect(`${step} is in no ledger (Horizon)`, horizonRecord, null);
  expect(`${step} is in no ledger (RPC)`, rpcStatus, 'NOT_FOUND');
  record(step, {
    hash, result: 'rejected at submission', codes: result.codes,
    checkedThroughLedger: ledger, horizon: '404', rpc: rpcStatus, ...extra,
  });
  return result.codes;
}

/** Submit a transaction that must be included in a ledger and fail there. */
export async function mustFailInLedger(step, tx, extra = {}) {
  const result = await submitXdr(tx.toXDR());
  const hash = hex(tx.hash());
  if (result.successful) throw new Error(`${step}: succeeded, expected failure (${hash})`);
  await waitLedgers(1);
  const included = await lookupTx(hash);
  if (!included) throw new Error(`${step}: not in any ledger: ${JSON.stringify(result.codes)}`);
  expect(`${step} recorded as failed`, included.successful, false);
  record(step, { hash, ledger: included.ledger, result: 'failed in ledger', codes: result.codes, ...extra });
  return result.codes;
}

/**
 * Arm a lifeboat for account g (design 6.4 steps 1-3): create trigger account T,
 * build F, install PRE_AUTH(hash(F)) on T and on g.
 */
export async function arm(label, g, { otherSigners = [], extraSigners, extraOps = [] } = {}) {
  const t = Keypair.random();
  const gBefore = await account(g.publicKey());

  await mustSucceed(`${label} Tx1 create T`, sign(build(g.publicKey(), gBefore.sequence, [
    Operation.createAccount({ destination: t.publicKey(), startingBalance: '5' }),
  ]), g), { T: t.publicKey() });

  const tSequence = (await account(t.publicKey())).sequence;
  const source = g.publicKey();
  const freeze = build(t.publicKey(), tSequence, [
    Operation.setOptions({ source, masterWeight: 0 }),
    ...otherSigners.map((key) => Operation.setOptions({
      source, signer: { ed25519PublicKey: key, weight: 0 },
    })),
    ...extraOps,
  ], { extraSigners });
  const freezeHash = freeze.hash();
  const highThreshold = gBefore.thresholds.high_threshold;

  await mustSucceed(`${label} Tx2 install pre-auth signer`, sign(build(
    g.publicKey(), (await account(g.publicKey())).sequence, [
      Operation.setOptions({
        source: t.publicKey(),
        signer: { preAuthTx: freezeHash, weight: 1 },
        masterWeight: 0, lowThreshold: 1, medThreshold: 1, highThreshold: 1,
      }),
      Operation.setOptions({
        source, signer: { preAuthTx: freezeHash, weight: Math.max(1, highThreshold) },
      }),
    ],
  ), g, t), { freezeHash: hex(freezeHash) });

  return { t, freeze, freezeHash: hex(freezeHash), tSequence };
}

export function sign(tx, ...keypairs) {
  tx.sign(...keypairs);
  return tx;
}

/** After a successful F: nothing can sign for g, no pre-auth signer is left, T is spent. */
export async function expectFrozen(label, g, lifeboat, before) {
  const after = await snapshot(g.publicKey());
  const trigger = await snapshot(lifeboat.t.publicKey());
  expect(`${label} G weighted signers`, weightedSigners(after), []);
  expect(`${label} G pre-auth signers`, preAuthSigners(after), []);
  expect(`${label} G balances`, after.balances, before.balances);
  expect(`${label} G thresholds`, after.thresholds, before.thresholds);
  expect(`${label} T pre-auth signers`, preAuthSigners(trigger), []);
  expect(`${label} T sequence`, trigger.sequence, String(BigInt(lifeboat.tSequence) + 1n));
  record(`${label} state after F`, { G: after, T: trigger });
}

export async function armedState(label, g, lifeboat) {
  const gSnap = await snapshot(g.publicKey());
  const tSnap = await snapshot(lifeboat.t.publicKey());
  expect(`${label} G has the pre-auth signer`, preAuthSigners(gSnap).length, 1);
  expect(`${label} T has the pre-auth signer`, preAuthSigners(tSnap).length, 1);
  expect(`${label} T can only be moved by the pre-auth signer`,
    weightedSigners(tSnap), preAuthSigners(tSnap));
  return { G: gSnap, T: tSnap };
}
