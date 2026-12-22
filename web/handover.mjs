import {loadSdk} from './sdk.mjs';

// One disposable, classic Ed25519 handover. The only user input is the size
// of a test payment. No keys, envelopes or destinations are imported or saved.
const network = 'Test SDF Network ; September 2015';
const horizon = 'https://horizon-testnet.stellar.org';
const fee = '1000';
const unit = 10_000_000n;
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const ledger = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff;
const keyType = 'ed25519_public_key';
const thresholds = {lowThreshold:1, medThreshold:1, highThreshold:1};

class HandoverError extends Error {}
function check(ok, message = 'Testnet state changed unexpectedly. Start a fresh run.') {
  if (!ok) throw new HandoverError(message);
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    redirect:'error', cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(55000), ...options,
  });
  check(res.status !== 429, 'Testnet rate limit reached. Please try again later.');
  return res;
}

// Horizon can lag a successful submission. Only account reads are retried.
async function read(address, minLedger) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 1200));
    const res = await request(horizon + '/accounts/' + address);
    if (res.status === 404) continue;
    check(res.ok, 'Testnet account lookup failed.');
    const a = await res.json();
    check(a?.account_id === address && ledger(a.last_modified_ledger) &&
      typeof a.sequence === 'string' && /^\d{1,19}$/.test(a.sequence));
    if (a.last_modified_ledger >= minLedger) return a;
  }
  throw new HandoverError('Testnet has not indexed the latest account changes.');
}

function native(a) {
  const line = a.balances?.[0];
  check(a.balances?.length === 1 && line.asset_type === 'native' &&
    typeof line.balance === 'string' && /^(0|[1-9]\d{0,11})\.\d{7}$/.test(line.balance) &&
    line.selling_liabilities === '0.0000000');
  return BigInt(line.balance.replace('.', ''));
}

function authority(a, masterWeight, key, type) {
  const {low_threshold, med_threshold, high_threshold} = a.thresholds ?? {};
  check([low_threshold, med_threshold, high_threshold].every(n => n === 1) &&
    Array.isArray(a.signers) && a.signers.length === 2 &&
    a.signers.some(s => s.key === a.account_id && s.type === keyType && s.weight === masterWeight) &&
    a.signers.some(s => s.key === key && s.type === type && s.weight === 1),
    'The test account has unexpected signers or thresholds.');
}

export async function submitClassic(tx, reject = false) {
  const {xdr} = globalThis.StellarSdk;
  const hash = hex(tx.hash());
  const envelope = tx.toXDR();
  const res = await request(horizon + '/transactions', {
    method:'POST', body:new URLSearchParams({tx:envelope}),
  });
  const body = await res.json();
  if (reject) {
    // An attempted hash is not an explorer receipt. Require the exact envelope
    // and the binary result, not just the name of an error in a JSON response.
    const details = body?.extras;
    check(res.status === 400 && body?.status === 400 &&
      !('hash' in body || 'ledger' in body || 'successful' in body) &&
      details?.envelope_xdr === envelope && details.result_codes?.transaction === 'tx_bad_auth' &&
      !details.result_codes.operations && typeof details.result_xdr === 'string' &&
      details.result_xdr.length <= 256 &&
      xdr.TransactionResult.fromXDR(details.result_xdr, 'base64').result.type === 'txBadAuth',
      'Testnet did not confirm the expected rejection. Stop this run.');
    return {result:'rejected at submission', attemptedHash:hash, code:'tx_bad_auth'};
  }
  check(res.ok && body?.successful === true && body.hash === hash && ledger(body.ledger) &&
    body.envelope_xdr === envelope && typeof body.result_xdr === 'string',
    'Could not confirm the submitted transaction on testnet.');
  const result = xdr.TransactionResult.fromXDR(body.result_xdr, 'base64');
  const charged = result.feeCharged;
  check(result.result.type === 'txSuccess' && charged > 0n && charged <= BigInt(tx.fee));
  return {result:'success', hash, ledger:body.ledger, feeStroops:String(charged)};
}

export function createHandover(amount) {
  const submit = submitClassic;
  check(typeof amount === 'string' && /^[1-5](?:\.\d{1,2})?$/.test(amount) && Number(amount) <= 5,
    'Choose 1 to 5 test XLM with up to two decimal places.');
  const [whole, fraction = ''] = amount.split('.');
  const send = BigInt(whole) * unit + BigInt(fraction.padEnd(7, '0'));
  let next = 'start';
  let payer, owner, trigger, gate, backup;
  let account, recipient, replacement, source, sequence, preauth, handover, payload;
  let currentLedger, armedLedger, recipientLedger, currentSequence, balance = 20n * unit, received = 2n * unit;

  function build(address, seq, operations, extra) {
    const {TransactionBuilder, Account} = globalThis.StellarSdk;
    const builder = new TransactionBuilder(new Account(address, seq), {networkPassphrase:network, fee});
    for (const operation of operations) builder.addOperation(operation);
    if (extra) builder.setExtraSigners([extra]);
    return builder;
  }

  async function verify(switched, minLedger = currentLedger) {
    const a = await read(account, minLedger);
    authority(a, switched ? 0 : 1, switched ? replacement : preauth, switched ? keyType : 'preauth_tx');
    check(native(a) === balance && a.sequence === currentSequence);
    return a;
  }

  async function verifyTrigger() {
    const t = await read(source, armedLedger);
    authority(t, 0, preauth, 'preauth_tx');
    check(t.sequence === sequence && native(t) === 4n * unit);
  }

  async function start() {
    if (!globalThis.StellarSdk) await loadSdk();
    const {Keypair, Networks, Operation:op, StrKey, SignerKey, xdr} = globalThis.StellarSdk;
    check(Networks.TESTNET === network, 'Stellar testnet unavailable.');
    const fresh = Array.from({length:6}, () => Keypair.random());
    const ids = fresh.map(k => k.publicKey());
    check(new Set(ids).size === ids.length);
    [payer, owner, trigger, gate, backup] = fresh;
    const [fund] = ids;
    [, account, source, , replacement, recipient] = ids;
    const res = await request('https://friendbot.stellar.org/?addr=' + fund);
    check(res.ok, 'Friendbot could not fund a test account. Try again later.');
    const funding = await res.json();
    check(typeof funding?.hash === 'string' && /^[a-f0-9]{64}$/.test(funding.hash) &&
      (!('successful' in funding) || funding.successful === true), 'Test funding was not confirmed.');
    const p = await read(fund, 1);
    const create = build(fund, p.sequence, [
      op.createAccount({destination:account, startingBalance:'20'}),
      op.createAccount({destination:source, startingBalance:'4'}),
      op.createAccount({destination:recipient, startingBalance:'2'}),
    ]).setTimeout(180).build();
    create.sign(payer);
    const created = await submit(create);
    const [g, t, r] = await Promise.all([account, source, recipient].map(k => read(k, created.ledger)));
    check(native(g) === balance && native(t) === 4n * unit && native(r) === received);
    currentSequence = g.sequence;
    sequence = t.sequence;

    // The trigger account supplies the sequence, so payments by G cannot
    // invalidate the commitment. The only authorized operation installs the
    // exact backup signer and disables the master in the same SetOptions.
    payload = new Uint8Array([...new TextEncoder().encode('AFTERLIGHT/HANDOVER/TESTNET/v1'), ...owner.rawPublicKey()]);
    const extra = SignerKey.encodeSignerKey(xdr.SignerKey.signerKeyTypeEd25519SignedPayload(
      new xdr.SignerKeyEd25519SignedPayload({ed25519:gate.rawPublicKey(), payload})));
    handover = build(source, sequence, [op.setOptions({
      source:account, masterWeight:0, ...thresholds, signer:{ed25519PublicKey:replacement, weight:1},
    })], extra).setTimeout(0).build();
    preauth = StrKey.encodePreAuthTx(handover.hash());
    const signer = {preAuthTx:handover.hash(), weight:1};
    const arm = build(fund, create.sequence, [
      op.setOptions({source, masterWeight:0, ...thresholds, signer}),
      op.setOptions({source:account, masterWeight:1, ...thresholds, signer}),
    ]).setTimeout(180).build();
    arm.sign(payer, trigger, owner);
    const armed = await submit(arm);
    check(armed.ledger > created.ledger);
    currentLedger = armedLedger = armed.ledger;
    await Promise.all([verify(false), verifyTrigger()]);
    return {...armed, fundingHash:funding.hash, creationHash:created.hash, creationLedger:created.ledger,
      handoverHash:hex(handover.hash()), trigger:source};
  }

  async function switchKey() {
    await Promise.all([verify(false), verifyTrigger()]);
    const signature = gate.signPayloadDecorated(payload);
    check(gate.verify(payload, signature.signature.value));
    handover.addDecoratedSignature(signature);
    const receipt = await submit(handover);
    check(receipt.ledger > currentLedger);
    currentLedger = receipt.ledger;
    await verify(true);
    return receipt;
  }

  async function payment(step) {
    const {Operation, Asset, Memo} = globalThis.StellarSdk;
    const switched = step !== 'pay';
    const reject = step === 'retryOld';
    await verify(switched);
    check(balance >= send + 2n * unit + BigInt(fee));
    // The rejected attempt does not consume a sequence number. Distinct memos
    // prevent that attempted hash from becoming the new signer's receipt.
    const tx = build(account, currentSequence, [
      Operation.payment({destination:recipient, asset:Asset.native(), amount}),
    ]).addMemo(Memo.text(step)).setTimeout(180).build();
    const signer = step === 'payNew' ? backup : owner;
    tx.sign(signer);
    // Verify the actual payment signature locally, including the attempt
    // expected to fail Stellar's separate signer-weight check.
    check(tx.signatures.length === 1 && signer.verify(tx.hash(), tx.signatures[0].signature.value),
      'Could not verify the payment signature locally. No payment was submitted.');
    const receipt = await submit(tx, reject);
    if (!reject) {
      check(receipt.ledger > currentLedger);
      currentLedger = recipientLedger = receipt.ledger;
      currentSequence = tx.sequence;
      balance -= send + BigInt(receipt.feeStroops);
      received += send;
    }
    const [, r] = await Promise.all([verify(switched), read(recipient, recipientLedger)]);
    check(native(r) === received);
    return receipt;
  }

  function step(name, after, action) {
    return async () => {
      check(next === name, 'This step is unavailable. Follow the current run in order.');
      // Fail closed, including on ambiguous network failures. Do not resubmit.
      next = null;
      try {
        const receipt = await action(name);
        next = after;
        return {...receipt, step:name, account, recipient, replacement, amount,
          balance:String(balance / unit) + '.' + String(balance % unit).padStart(7, '0')};
      } catch (error) {
        if (error instanceof HandoverError) throw error;
        throw new HandoverError('Could not verify this testnet step. Start a fresh run.');
      } finally {
        if (!next) payer = owner = trigger = gate = backup = null;
      }
    };
  }
  return Object.freeze({
    start:step('start', 'pay', start),
    pay:step('pay', 'switchKey', payment),
    switchKey:step('switchKey', 'retryOld', switchKey),
    retryOld:step('retryOld', 'payNew', payment),
    payNew:step('payNew', null, payment),
  });
}
