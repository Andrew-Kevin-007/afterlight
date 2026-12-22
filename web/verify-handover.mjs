import {receipt} from './receipt.mjs';

const network = 'Test SDF Network ; September 2015';
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const text = value => new TextEncoder().encode(value);
function check(ok) {
  if (!ok) throw Error('The handover receipt does not match Stellar Testnet.');
}

// Compare to the public export, independent of JSON property order. Reject
// extra fields and incomplete reports before making any external request.
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

export function validateHandover(input) {
  check(input?.complete === true && Array.isArray(input.transactions) && input.transactions.length === 5);
  const report = receipt(input.transactions.map(row => ({...input, ...row})));
  check(same(report, input) && report.transactions[4].ledger <= 0xffffffff);
  return report;
}

async function lookup(sdk, {hash, ledger, feeStroops}) {
  const response = await fetch('https://horizon-testnet.stellar.org/transactions/' + hash, {
    cache:'no-store', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error('A transaction is unavailable on Stellar Testnet. Try again later.');
  const record = await response.json();
  check(record?.hash === hash && record.successful === true &&
    Number.isInteger(record.ledger) && record.ledger > 0 && (!ledger || record.ledger === ledger) &&
    typeof record.envelope_xdr === 'string' && record.envelope_xdr.length <= 16384 &&
    typeof record.result_xdr === 'string' && record.result_xdr.length <= 16384);
  const tx = sdk.TransactionBuilder.fromXDR(record.envelope_xdr, network);
  const result = sdk.xdr.TransactionResult.fromXDR(record.result_xdr, 'base64');
  check(!tx.innerTransaction && tx.toXDR() === record.envelope_xdr && hex(tx.hash()) === hash &&
    tx.source === record.source_account && result.result.type === 'txSuccess' &&
    result.feeCharged > 0n && result.feeCharged <= BigInt(tx.fee) &&
    String(result.feeCharged) === record.fee_charged && (!feeStroops || feeStroops === record.fee_charged));
  return {tx, ledger:record.ledger};
}

function signed(sdk, tx, ...keys) {
  check(!tx.extraSigners?.length && tx.signatures.length === keys.length);
  for (const key of keys) {
    const pair = sdk.Keypair.fromPublicKey(key);
    check(tx.signatures.some(sig => hex(sig.hint.value) === hex(pair.signatureHint()) &&
      pair.verify(tx.hash(), sig.signature.value)));
  }
}

function options(op, source, master) {
  check(op?.type === 'setOptions' && op.source === source && op.masterWeight === master &&
    op.lowThreshold === 1 && op.medThreshold === 1 && op.highThreshold === 1 &&
    op.signer?.weight === 1 && op.clearFlags === undefined && op.setFlags === undefined &&
    op.inflationDest === undefined && op.homeDomain === undefined);
}

function verifyGate(sdk, tx, account, ids) {
  check(tx.extraSigners?.length === 1 && tx.signatures.length === 1);
  const gate = tx.extraSigners[0].ed25519SignedPayload;
  const address = sdk.StrKey.encodeEd25519PublicKey(gate.ed25519.value);
  const pair = sdk.Keypair.fromPublicKey(address);
  const payload = new Uint8Array([...text('AFTERLIGHT/HANDOVER/TESTNET/v1'), ...sdk.StrKey.decodeEd25519PublicKey(account)]);
  const signature = tx.signatures[0];
  const hint = pair.signatureHint().map((b, i) => b ^ payload[payload.length - 4 + i]);
  check(!ids.includes(address) && hex(gate.payload) === hex(payload) &&
    hex(signature.hint.value) === hex(hint) && pair.verify(payload, signature.signature.value));
}

// Horizon supplies inclusion and fee data. The four successful events and
// their two setup transactions are checkable. retryOld has no ledger entry.
export async function verifyHandover(report, sdk = globalThis.StellarSdk) {
  const {account, recipient, trigger, replacement, handoverHash, amount, transactions,
    fundingHash, creationHash, creationLedger} = validateHandover(report);
  check(sdk?.Networks?.TESTNET === network);
  const included = transactions.filter(t => t.result === 'success');
  const [funding, {tx:create}, {tx:arm}, {tx:pay}, {tx:change}, {tx:payNew}] = await Promise.all([
    {hash:fundingHash}, {hash:creationHash, ledger:creationLedger}, ...included,
  ].map(t => lookup(sdk, t)));

  const payer = create.source;
  const ids = [payer, account, recipient, trigger, replacement];
  check(new Set(ids).size === ids.length && funding.ledger < creationLedger &&
    funding.tx.operations.some(op => op.type === 'createAccount' && op.destination === payer));
  signed(sdk, create, payer);
  check(create.operations.length === 3 && BigInt(create.sequence) === (BigInt(funding.ledger) << 32n) + 1n);
  for (const [i, id, initial] of [[0, account, '20'], [1, trigger, '4'], [2, recipient, '2']]) {
    const op = create.operations[i];
    check(op.type === 'createAccount' && !op.source && op.destination === id &&
      op.startingBalance === initial + '.0000000');
  }
  signed(sdk, arm, payer, trigger, account);
  check(arm.source === payer && BigInt(arm.sequence) === BigInt(create.sequence) + 1n &&
    arm.operations.length === 2 && hex(change.hash()) === handoverHash);
  options(arm.operations[0], trigger, 0);
  options(arm.operations[1], account, 1);
  for (const op of arm.operations) check(hex(op.signer.preAuthTx) === handoverHash);

  const initialSequence = BigInt(creationLedger) << 32n;
  check(change.source === trigger && BigInt(change.sequence) === initialSequence + 1n &&
    change.operations.length === 1);
  options(change.operations[0], account, 0);
  check(change.operations[0].signer.ed25519PublicKey === replacement);
  verifyGate(sdk, change, account, ids);

  const [whole, fraction = ''] = amount.split('.');
  for (const [tx, key, sequence, memo] of [[pay, account, 1n, 'pay'], [payNew, replacement, 2n, 'payNew']]) {
    signed(sdk, tx, key);
    const op = tx.operations[0];
    check(tx.source === account && BigInt(tx.sequence) === initialSequence + sequence &&
      tx.memo.type === 'text' && hex(tx.memo.value) === hex(text(memo)) && tx.operations.length === 1 &&
      op.type === 'payment' && !op.source && op.destination === recipient && op.asset.isNative() &&
      op.amount === whole + '.' + fraction.padEnd(7, '0'));
  }
  // receipt() checked each balance against the starting amount and fees.
  // Both inputs now match the corresponding successful testnet transactions.
  return included.length;
}
