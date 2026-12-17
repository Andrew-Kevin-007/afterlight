import { Account, Address, Contract, Networks, Operation, TransactionBuilder,
  rpc, xdr, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { hex, sha } from './native.mjs';

const horizon = 'https://horizon-testnet.stellar.org';
export const server = new rpc.Server('https://soroban-testnet.stellar.org');
export const network = Networks.TESTNET;
export const id = key => key.publicKey();
export const bytes = b => nativeToScVal(Buffer.from(b));
export const vector = items => xdr.ScVal.scvVec(items);
export const u32 = n => nativeToScVal(n, { type: 'u32' });
export const build = (key, seq, ops, extra) => {
  const b = new TransactionBuilder(new Account(id(key), String(seq)), { fee: '1000', networkPassphrase: network });
  for (const op of ops) b.addOperation(op);
  if (extra) b.setExtraSigners([extra]);
  return b.setTimeout(extra ? 0 : 180).build();
};

async function json(url, options = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45000), ...options });
  if (!res.ok && res.status !== 400) throw Error('Testnet HTTP ' + res.status);
  return res.json();
}
export async function fund(k) {
  const result = await json('https://friendbot.stellar.org/?addr=' + id(k));
  if (!result.successful && !result.hash) throw Error('Friendbot funding unavailable');
  for (let i = 0; i < 12; i++) {
    try { await server.getAccount(id(k)); return; } catch { await sleep(1500); }
  }
  throw Error('Funding not indexed');
}
export async function snapshot(k, issuer, minLedger) {
  for (let i = 0; i < 15; i++) {
    // A credit payment can update only the trustline. The account entry's
    // last_modified_ledger may stay behind even after Horizon has ingested it.
    const head = await json(horizon + '/');
    if (head.history_latest_ledger >= minLedger) {
      const a = await json(horizon + '/accounts/' + id(k));
      const line = a.balances.find(b => b.asset_code === 'LFUND' && b.asset_issuer === id(issuer));
      assert.ok(line?.is_authorized, 'issuer authorization missing');
      return { address: id(k), LFUND: line.balance, authorized: line.is_authorized,
        XLM: a.balances.find(b => b.asset_type === 'native').balance,
        weight: a.signers.find(s => s.key === id(k)).weight,
        active: a.signers.filter(s => s.weight > 0).length };
    }
    await sleep(1200);
  }
  throw Error('Account state not indexed');
}
export async function entries(keys, minLedger = 0) {
  const requests = keys.map(k => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: k.xdrPublicKey() })));
  for (let i = 0; i < 15; i++) {
    const response = await server.getLedgerEntries(...requests);
    if (response.latestLedger >= minLedger && response.entries.length === keys.length) {
      const values = keys.map(k => response.entries.find(row =>
        row.val.value.accountId.toXdr('hex') === k.xdrPublicKey().toXdr('hex')).val.value);
      return { ledger: response.latestLedger, values };
    }
    await sleep(1200);
  }
  throw Error('Account entries unavailable');
}

export function client(payer, record) {
  async function submit(step, tx, reject = false) {
    const hash = hex(tx.hash());
    const res = await json(horizon + '/transactions', { method: 'POST', body: new URLSearchParams({ tx: tx.toXDR() }) });
    const code = res.extras?.result_codes?.transaction;
    if (reject) {
      assert.equal(code, 'tx_bad_auth', step + ' must fail authorization');
      record(step, { result: 'rejected at submission', code, attemptedHash: hash });
      return;
    }
    if (!res.successful || res.hash !== hash) throw Error(step + ' failed ' + JSON.stringify(res.extras?.result_codes));
    record(step, { result: 'success', hash, ledger: res.ledger });
    return res.ledger;
  }
  async function classic(step, ops, signers = [], reject = false) {
    const a = await json(horizon + '/accounts/' + id(payer));
    const tx = build(payer, a.sequence, ops);
    tx.sign(payer, ...signers);
    return submit(step, tx, reject);
  }
  async function invoke(step, op, refusedCode) {
    const source = await server.getAccount(id(payer));
    const tx = build(payer, source.sequenceNumber(), [op]);
    if (refusedCode) {
      const sim = await server.simulateTransaction(tx);
      if (!rpc.Api.isSimulationError(sim) || !sim.error.includes('Contract, #' + refusedCode + ')')) {
        throw Error('Expected contract error ' + refusedCode + ' at ' + step);
      }
      record(step, { result: 'refused in simulation', code: refusedCode });
      return;
    }
    const ready = await server.prepareTransaction(tx);
    ready.sign(payer);
    const sent = await server.sendTransaction(ready);
    if (sent.status !== 'PENDING') throw Error(step + ' send ' + sent.status);
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== 'SUCCESS' || sent.hash !== hex(ready.hash())) throw Error(step + ' confirmation failed');
    record(step, { result: 'success', hash: sent.hash, ledger: done.ledger });
    return done;
  }
  async function deploy(owner, canary, members) {
    const wasm = readFileSync(new URL('../contracts/dist/afterlight_recovery.wasm', import.meta.url));
    const wasmHash = sha(wasm);
    assert.equal(hex(wasmHash), '58383a4f7f5047441f5ba25502c3590b5250f1078edb243adb5d9fd51fe1bedf');
    await invoke('Upload registry', Operation.uploadContractWasm({ wasm }));
    const result = await invoke('Deploy registry', Operation.createCustomContract({
      address: new Address(id(payer)), wasmHash, salt: randomBytes(32),
      constructorArgs: [bytes(owner.rawPublicKey()), bytes(canary.rawPublicKey()), vector(members.map(m => bytes(m.key)))]
    }));
    return new Contract(Address.fromScVal(result.returnValue).toString());
  }
  return { submit, classic, invoke, deploy };
}
export { scValToNative };
