import {test} from 'node:test';
import assert from 'node:assert/strict';
import './node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js';
import {createHandover} from '../web/handover.mjs';
import {receipt} from '../web/receipt.mjs';
import {verifyHandover} from '../web/verify-handover.mjs';

const {Keypair, StrKey, TransactionBuilder, Networks, xdr} = globalThis.StellarSdk;
const steps = ['start', 'pay', 'switchKey', 'retryOld', 'payNew'];
const horizon = 'https://horizon-testnet.stellar.org';
const hash = tx => Buffer.from(tx.hash()).toString('hex');
const signed = (tx, key) => tx.signatures.some(s =>
  Keypair.fromPublicKey(key).verify(tx.hash(), s.signature.value));
const result = outcome => new xdr.TransactionResult({
  feeCharged:xdr.Int64.fromString('100'), result:outcome, ext:xdr.TransactionResultExt.v0(),
}).toXDR('base64');

// Feed the deployed SDK's signed envelopes into a tiny in-memory ledger. Keep
// last_modified_ledger per account so unrelated payments never update T.
function setup(t, mutate = () => {}) {
  const records = new Map();
  const state = {txs:[], records, funding:0};
  let fund, owner, trigger, recipient;
  function create(id, balance, ledger) {
    records.set(id, {
      account_id:id, last_modified_ledger:ledger, sequence:'100',
      balances:[{asset_type:'native', balance, selling_liabilities:'0.0000000'}],
      signers:[{key:id, type:'ed25519_public_key', weight:1}],
    });
  }
  function answer(type, body, status = 200) {
    const reply = {body:structuredClone(body), status};
    mutate(type, reply, state);
    return Response.json(reply.body, {status:reply.status});
  }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    if (url.startsWith('https://friendbot.stellar.org/?addr=')) {
      state.funding++;
      fund = new URL(url).searchParams.get('addr');
      create(fund, '10000.0000000', 100);
      return answer('funding', {hash:'a'.repeat(64)});
    }
    if (url.startsWith(horizon + '/accounts/')) {
      const id = url.split('/').at(-1);
      return answer(id === owner ? 'owner' : id === trigger ? 'trigger' : 'other', records.get(id));
    }
    assert.equal(url, horizon + '/transactions');
    assert.equal(options.method, 'POST');
    const envelope_xdr = options.body.get('tx');
    const tx = TransactionBuilder.fromXDR(envelope_xdr, Networks.TESTNET);
    const index = state.txs.push(tx);
    const ledger = 100 + index;
    const operations = tx.operations;
    if (index === 5) {
      return answer('rejected', {status:400, extras:{
        result_codes:{transaction:'tx_bad_auth'}, envelope_xdr,
        result_xdr:result(xdr.TransactionResultResult.txBadAuth()),
      }}, 400);
    }
    const source = records.get(tx.source);
    assert.equal(Number(source.sequence) + 1, Number(tx.sequence));
    source.sequence = tx.sequence;
    source.last_modified_ledger = ledger;
    for (const op of operations) {
      if (op.type === 'createAccount') {
        [owner, trigger, recipient] = operations.map(o => o.destination);
        create(op.destination, op.startingBalance, ledger);
      } else if (op.type === 'setOptions') {
        const a = records.get(op.source);
        a.signers[0].weight = op.masterWeight;
        a.thresholds = {low_threshold:op.lowThreshold, med_threshold:op.medThreshold, high_threshold:op.highThreshold};
        a.signers[1] = op.signer.preAuthTx
          ? {type:'preauth_tx', key:StrKey.encodePreAuthTx(op.signer.preAuthTx), weight:op.signer.weight}
          : {type:'ed25519_public_key', key:op.signer.ed25519PublicKey, weight:op.signer.weight};
        a.last_modified_ledger = ledger;
      } else {
        assert.equal(op.type, 'payment');
        const dest = records.get(recipient);
        const balance = account => Number(account.balances[0].balance);
        source.balances[0].balance = (balance(source) - Number(op.amount) - 0.00001).toFixed(7);
        dest.balances[0].balance = (balance(dest) + Number(op.amount)).toFixed(7);
        dest.last_modified_ledger = ledger;
      }
    }
    return answer('included', {successful:true, hash:hash(tx), ledger, envelope_xdr,
      result_xdr:result(xdr.TransactionResultResult.txSuccess([]))});
  });
  return state;
}

test('rejects tampered receipts before asking Horizon and never exports extra fields', async t => {
  setup(t);
  const run = createHandover('2.75');
  const events = [];
  for (const name of steps) events.push(await run[name]());
  events[0].untrusted = 'internal value';
  const valid = receipt(events);
  assert.ok(!JSON.stringify(valid).includes('internal value'));
  const requests = globalThis.fetch.mock.callCount();
  for (const change of [
    r => { r.amount = '3'; },
    r => { r.network = 'another network'; },
    r => { r.handoverHash = r.fundingHash; },
    r => { r.transactions[3].ledger = 111; },
    r => { r.transactions[3].code = 'tx_bad_seq'; },
    r => { r.transactions[4].balance = '1.0000000'; },
    r => { r.transactions.reverse(); },
    r => { r.extra = true; },
  ]) {
    const altered = structuredClone(valid);
    change(altered);
    await assert.rejects(verifyHandover(altered));
  }
  assert.equal(globalThis.fetch.mock.callCount(), requests);
});

test('accepts only bounded decimal strings before funding', t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const value of [undefined, null, true, 1, ['1'], '0.99', '5.01', '1.000', '1e0', ' 1', '01', '1.', '1\n']) {
    assert.throws(() => createHandover(value), /1 to 5/);
  }
  for (const value of ['1', '1.25', '2.5', '4.99', '5.00']) createHandover(value);
  assert.equal(fetch.mock.callCount(), 0);
});

test('a failed local signature check stops the retired-key attempt before submission', async t => {
  const state = setup(t);
  const run = createHandover('1.25');
  await run.start();
  await run.pay();
  await run.switchKey();
  t.mock.method(Keypair.prototype, 'verify', () => false);
  await assert.rejects(run.retryOld(), /signature locally/);
  assert.equal(state.txs.length, 4);
  await assert.rejects(run.payNew(), /unavailable/);
});

test('precommits a single gated signer change and proves spending before and after', async t => {
  const state = setup(t);
  const run = createHandover('1.25');
  await assert.rejects(run.pay(), /unavailable/);
  const starting = run.start();
  await assert.rejects(run.start(), /unavailable/);
  const first = await starting;
  const events = [first];
  for (const step of steps.slice(1)) events.push(await run[step]());
  await assert.rejects(run.payNew(), /unavailable/);
  assert.equal(state.funding, 1);
  const [create, arm, pay, change, retry, payNew] = state.txs;
  const {account, recipient, trigger, replacement} = first;
  assert.equal(new Set([create.source, account, recipient, trigger, replacement]).size, 5);
  assert.ok(signed(create, create.source));
  assert.equal(first.creationHash, hash(create));
  assert.equal(first.hash, hash(arm));
  assert.equal(arm.signatures.length, 3);
  for (const id of [create.source, account, trigger]) assert.ok(signed(arm, id));
  assert.equal(first.handoverHash, hash(change));
  assert.equal(change.source, trigger);
  assert.equal(change.operations.length, 1);
  assert.equal(change.operations[0].source, account);
  assert.equal(change.operations[0].masterWeight, 0);
  assert.equal(change.operations[0].signer.ed25519PublicKey, replacement);
  assert.deepEqual(arm.operations.map(op => op.source), [trigger, account]);
  for (const op of arm.operations) assert.deepEqual(op.signer.preAuthTx, change.hash());
  assert.equal(change.extraSigners.length, 1);
  const gate = change.extraSigners[0].ed25519SignedPayload;
  const canary = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(gate.ed25519.value));
  assert.equal(change.signatures.length, 1);
  assert.ok(canary.verify(gate.payload, change.signatures[0].signature.value));
  assert.ok(!signed(change, account));
  for (const tx of [pay, retry, payNew]) {
    assert.equal(tx.source, account);
    assert.equal(tx.signatures.length, 1);
    assert.equal(tx.operations.length, 1);
    const op = tx.operations[0];
    assert.equal(op.destination, recipient);
    assert.equal(op.amount, '1.2500000');
    assert.ok(op.asset.isNative());
    assert.ok(signed(tx, tx === payNew ? replacement : account));
  }
  assert.equal(retry.sequence, payNew.sequence);
  assert.notEqual(hash(retry), hash(payNew));
  assert.deepEqual(events.map(e => e.step), steps);
  assert.deepEqual(events.map(e => e.balance),
    ['20.0000000', '18.7499900', '18.7499900', '18.7499900', '17.4999800']);
  assert.equal(events[3].code, 'tx_bad_auth');
  assert.equal(events[3].attemptedHash, hash(retry));
  assert.ok(!('hash' in events[3] || 'ledger' in events[3]));
  assert.doesNotMatch(JSON.stringify(events), /"S[A-Z2-7]{55}"|"(seed|private|secret|envelope)":/);
  for (let i = 1; i <= events.length; i++) {
    const report = receipt(events.slice(0, i));
    assert.equal(report.complete, i === events.length);
    assert.equal(report.transactions.length, i);
  }
});

for (const [cause, type, count, tamper] of [
  ['failed funding', 'funding', 0, r => { r.body.successful = false; }],
  ['unverified inclusion', 'included', 1, r => { r.body.hash = 'b'.repeat(64); }],
  ['mismatched envelope', 'included', 2, r => { r.body.envelope_xdr = ''; }],
  ['unexpected signer', 'owner', 2, r => { r.body.signers[1].key = 'wrong'; }],
  ['changed trigger sequence', 'trigger', 3, r => { r.body.sequence = '101'; }],
  ['unexpected balance', 'owner', 3, r => { r.body.balances[0].balance = '18.7500000'; }],
  ['old signer still active', 'owner', 4, r => { r.body.signers[0].weight = 1; }],
  ['wrong payment threshold', 'owner', 4, r => { r.body.thresholds.med_threshold = 2; }],
  ['different rejected transaction', 'rejected', 5, r => { r.body.extras.envelope_xdr = 'other'; }],
  ['unrelated refusal', 'rejected', 5, r => { r.body.extras.result_codes.transaction = 'tx_bad_seq'; }],
  ['inconsistent result XDR', 'rejected', 5, r => { r.body.extras.result_xdr = result(xdr.TransactionResultResult.txSuccess([])); }],
  ['rejection with a ledger', 'rejected', 5, r => { r.body.ledger = 105; }],
  ['wrong final sequence', 'owner', 6, r => { r.body.sequence = '100'; }],
]) {
  test('stops without resubmitting on ' + cause, async t => {
    const state = setup(t, (kind, reply, s) => {
      if (kind === type && s.txs.length === count) tamper(reply);
    });
    const run = createHandover('1.25');
    await assert.rejects(async () => { for (const step of steps) await run[step](); });
    for (const step of steps) await assert.rejects(run[step](), /unavailable/);
    assert.equal(state.funding, 1);
    assert.equal(state.txs.length, count);
  });
}
