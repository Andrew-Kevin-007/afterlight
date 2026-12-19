// The disposable mirror receives numeric policy only. The separate payer
// satisfies the transaction's source threshold, isolating operation weights.
const horizon = 'https://horizon-testnet.stellar.org';
const passphrase = 'Test SDF Network ; September 2015';
const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
class RehearsalError extends Error {}

function policy(input) {
  const {weights, available, medium, high} = input ?? {};
  if (!Array.isArray(weights) || !Array.isArray(available) || !byte(medium) || !byte(high) ||
      weights.length < 1 || weights.length > 8 || available.length > weights.length ||
      Object.keys(input).some(k => !['weights','available','medium','high'].includes(k))) {
    throw new RehearsalError('Choose one to eight signers and valid thresholds.');
  }
  const w = Array.from(weights);
  const ids = Array.from(available);
  if (!w.every(n => byte(n) && n > 0) || !ids.every(i => byte(i) && i < w.length) ||
      new Set(ids).size !== ids.length) {
    throw new RehearsalError('Choose valid signer weights and distinct available signers.');
  }
  // Capture the policy before the first await, so a later UI change cannot
  // affect signing. Never include an unused signature in a successful test.
  return {weights: w, available: ids.sort((a, b) => w[b] - w[a] || a - b), medium, high};
}

async function request(url, options) {
  const response = await fetch(url, {
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(55000), ...options,
  });
  if (response.status === 429) throw new RehearsalError('Testnet request limit reached. Try again later.');
  return response;
}

// Retry stale reads, never a funding request or transaction submission.
async function indexed(address, minimumLedger) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 1200));
    const response = await request(horizon + '/accounts/' + address);
    if (response.status === 404) continue;
    if (!response.ok) break;
    const a = await response.json();
    if (a.account_id !== address || !Number.isSafeInteger(a.last_modified_ledger) ||
        typeof a.sequence !== 'string' || !/^\d{1,19}$/.test(a.sequence)) break;
    if (a.last_modified_ledger >= minimumLedger) return a;
  }
  throw new RehearsalError('Testnet account state unavailable. Try a fresh rehearsal later.');
}

function denial(result, envelope) {
  const codes = result?.extras?.result_codes;
  if (result?.status !== 400 || 'successful' in result || 'ledger' in result || 'hash' in result) return;
  // The transaction source is the payer, never the account under review.
  // A transaction-level auth error says nothing about the tested operation.
  if (codes?.transaction !== 'tx_failed' || !Array.isArray(codes.operations) ||
      codes.operations.length !== 1 || codes.operations[0] !== 'op_bad_auth' ||
      result.extras.envelope_xdr !== envelope || typeof result.extras.result_xdr !== 'string' ||
      result.extras.result_xdr.length > 256) return;
  try {
    const {result: body} = globalThis.StellarSdk.xdr.TransactionResult.fromXDR(result.extras.result_xdr, 'base64');
    if (body.type === 'txFailed' && body.results.length === 1 &&
        body.results[0].type === 'opBadAuth') return 'op_bad_auth';
  } catch { /* Unknown result encodings are inconclusive. */ }
}

/** Run an isolated weighted access test. Available signers are zero-based indices. */
export async function rehearse(input, update = () => {}) {
  try {
    const {weights, available, medium, high} = policy(input);
    const {Keypair, Networks, Account, TransactionBuilder, Operation, Asset} = globalThis.StellarSdk;
    if (Networks.TESTNET !== passphrase) throw new RehearsalError('Testnet unavailable.');
    const payer = Keypair.random();
    const keys = weights.map(() => Keypair.random());
    const source = payer.publicKey();
    const account = keys[0].publicKey();
    const signers = new Map(keys.map((k, i) => [k.publicKey(), weights[i]]));
    if (signers.size !== keys.length || signers.has(source)) throw new RehearsalError('Fresh keys required.');

    update('Funding a disposable testnet payer');
    const funding = await request('https://friendbot.stellar.org/?addr=' + source);
    if (!funding.ok) throw new RehearsalError('Friendbot funding unavailable. Try again later.');
    let lastLedger = 1;
    async function submit(operations, signatures, action, expected = true) {
      const payerState = await indexed(source, lastLedger);
      const builder = new TransactionBuilder(new Account(source, payerState.sequence),
        {fee: '1000', networkPassphrase: passphrase});
      for (const op of operations) builder.addOperation(op);
      const tx = builder.setTimeout(180).build();
      tx.sign(payer, ...signatures);
      const hash = hex(tx.hash());
      const envelope = tx.toXDR();
      const response = await request(horizon + '/transactions',
        {method: 'POST', body: new URLSearchParams({tx: envelope})});
      const result = await response.json();
      const code = response.status === 400 ? denial(result, envelope) : undefined;
      const authorized = response.ok && result.successful === true && !result.extras && result.hash === hash &&
        Number.isSafeInteger(result.ledger) && result.ledger > lastLedger && result.ledger <= 0xffffffff;
      if (!authorized && !code) throw new RehearsalError('Testnet returned no matching transaction result.');
      if (authorized !== expected) throw new RehearsalError('Testnet authorization differed from the prediction.');
      if (authorized) lastLedger = result.ledger;
      const outcome = authorized ? {hash, ledger: result.ledger} : {code};
      return action ? {action, expected, authorized, ...outcome} : outcome;
    }

    update('Creating a temporary account');
    const created = await submit([Operation.createAccount({destination: account, startingBalance: '20'})], []);
    update('Installing signer weights and thresholds');
    const operations = keys.slice(1).map((key, i) => Operation.setOptions({
      source: account, signer: {ed25519PublicKey: key.publicKey(), weight: weights[i + 1]},
    }));
    operations.push(Operation.setOptions({
      source: account, masterWeight: weights[0], lowThreshold: 1, medThreshold: medium, highThreshold: high,
    }));
    const configured = await submit(operations, [keys[0]]);
    const state = await indexed(account, configured.ledger);
    if (state.thresholds?.med_threshold !== medium || state.thresholds?.high_threshold !== high ||
        state.thresholds?.low_threshold !== 1 || !Array.isArray(state.signers) ||
        state.signers.length !== signers.size || new Set(state.signers.map(s => s.key)).size !== signers.size ||
        !state.signers.every(s => s.type === 'ed25519_public_key' && signers.has(s.key) && signers.get(s.key) === s.weight)) {
      throw new RehearsalError('Could not confirm the disposable account configuration.');
    }

    function probe(action, threshold, operation) {
      const signatures = [];
      let weight = 0;
      for (const i of available) {
        signatures.push(keys[i]);
        weight += weights[i];
        if (weight >= Math.max(1, threshold)) break;
      }
      return submit([operation], signatures, action, weight >= Math.max(1, threshold));
    }
    update('Testing a one-stroop payment');
    const payment = await probe('payments', medium, Operation.payment({
      source: account, destination: source, asset: Asset.native(), amount: '0.0000001',
    }));
    update('Testing authority to change signers');
    // Reassert the existing master weight to exercise the high threshold
    // without weakening or changing the configuration being measured.
    const change = await probe('changes', high, Operation.setOptions({source: account, masterWeight: weights[0]}));
    return {account, tests: [payment, change], setup: [created, configured]};
  } catch (error) {
    if (error instanceof RehearsalError) throw error;
    // Never echo SDK exceptions, signed envelopes, network responses or callback data.
    throw new RehearsalError('Rehearsal interrupted. Check testnet availability and try again.');
  }
}
