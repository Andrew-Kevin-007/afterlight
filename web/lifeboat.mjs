// Gate 4 on disposable Stellar testnet accounts. The classic freeze, ML-DSA
// pull, sweep and claim are distinct transactions. No signing keys persist.
export const WASM_HASH = 'ef825470f78ac7adae3e69d29aea29f2ae0204922582c14d1392be1185b9b3d1';
const network = 'Test SDF Network ; September 2015';
const XLM = 10_000_000n;
const limit = 10n * XLM;
const payment = 8n * XLM;
const text = value => new TextEncoder().encode(value);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = () => crypto.getRandomValues(new Uint8Array(32));
const context = text('AFTERLIGHT/LIFEBOAT/v1');

function check(ok, message = 'Unexpected testnet state. This run has stopped.') {
  if (!ok) throw Error(message);
}

// Match the spike's typed ScVal XDR, including the account or contract tag.
export function messages(sdk, contract, owner, destination, nonce) {
  check(typeof nonce === 'bigint' && nonce >= 0n && nonce < (1n << 64n));
  const address = value => new sdk.Address(value).toScVal().toXdr();
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, nonce, false);
  const common = [...sdk.hash(text(network)), ...address(contract), ...address(owner)];
  const sac = sdk.Asset.native().contractId(network);
  return {
    pull: sdk.hash(new Uint8Array([...text('AFTERLIGHT/PULL/v1'), ...common])),
    claim: sdk.hash(new Uint8Array([...text('AFTERLIGHT/CLAIM/v1'), ...common,
      ...address(sac), ...address(destination), ...counter])),
  };
}

export async function recoverySigner() {
  const algorithm = { name: 'ML-DSA-65', context };
  let pair, key;
  try {
    pair = await crypto.subtle.generateKey(algorithm.name, false, ['sign', 'verify']);
    key = new Uint8Array(await crypto.subtle.exportKey('raw-public', pair.publicKey));
  } catch {
    throw Error('This browser needs WebCrypto ML-DSA-65 support to run the experiment.');
  }
  check(key.length === 1952);
  return { key, async authorize(message) {
    const signature = new Uint8Array(await crypto.subtle.sign(algorithm, pair.privateKey, message));
    check(signature.length === 3309 && await crypto.subtle.verify(algorithm, pair.publicKey, signature, message));
    return signature;
  } };
}

const disabled = { masterWeight: 0, lowThreshold: 1, medThreshold: 1, highThreshold: 1 };

export function freezePlan({ Operation, StrKey }, { id, build }, owner, trigger, sequence, commitment) {
  check(id(owner) !== id(trigger));
  const freeze = build(trigger, sequence, [Operation.setOptions({ source: id(owner), ...disabled })],
    StrKey.encodeSha256Hash(commitment));
  const signer = { preAuthTx: freeze.hash(), weight: 1 };
  const arm = [
    Operation.setOptions({ source: id(trigger), ...disabled, signer }),
    Operation.setOptions({ source: id(owner), signer }),
  ];
  return { arm, freeze };
}

export function checkArmed(owner, trigger, freeze) {
  check(trigger.seqNum + 1n === BigInt(freeze.sequence));
  check(hex(owner.thresholds.value) === '01000000');
  check(hex(trigger.thresholds.value) === '00010101');
  for (const entry of [owner, trigger]) {
    check(entry.signers.length === 1);
    const [signer] = entry.signers;
    check(signer.weight === 1);
    check(signer.key.type === 'signerKeyTypePreAuthTx');
    check(hex(signer.key.preAuthTx.value) === hex(freeze.hash()));
  }
}

// Read-only RPC simulation. Never present a simulation as a submitted transaction.
async function read(sdk, { entries, server, build }, payer, operation, minLedger) {
  const { rpc, scValToNative } = sdk;
  const { values: [source] } = await entries([payer], minLedger);
  const sim = await server.simulateTransaction(build(payer, source.seqNum, [operation]));
  check(rpc.Api.isSimulationSuccess(sim) && !rpc.Api.isSimulationRestore(sim));
  check(sim.latestLedger >= minLedger);
  return scValToNative(sim.result.retval);
}

// onStage may pause. Refresh authority and allowance *after* the freeze prompt.
// onEvent receives public transaction outcomes only, never an envelope or key.
export async function runLifeboat({ sdk = globalThis.StellarSdk, chain, onEvent = () => {}, onStage = () => {} } = {}) {
  chain ??= (await import('./lifeboat-transport.mjs')).transport(sdk);
  const { server, id, build, bytes, u32, fund, entries, client } = chain;
  const { Address, Asset, Contract, Keypair, Operation, nativeToScVal, scValToNative } = sdk;
  check(sdk.Networks.TESTNET === network && chain.network === network, 'Only Stellar testnet is supported.');
  const hash = Uint8Array.from(WASM_HASH.match(/../g), byte => parseInt(byte, 16));
  const sac = Asset.native().contractId(network);
  const address = value => new Address(value).toScVal();
  const transactions = [];
  const record = (step, result) => {
    const event = { step, ...result };
    transactions.push(event);
    onEvent({ ...event });
  };
  const report = {
    network, label: '[DRILL KEY] Disposable testnet accounts', wasm: WASM_HASH, asset: sac,
    limitStroops: String(limit), paymentStroops: String(payment),
  };
  const stage = name => onStage(name, { ...report });
  await stage('start');
  const recovery = await recoverySigner();
  check((await server.getNetwork()).passphrase === network);
  const accounts = Array.from({ length: 5 }, () => Keypair.random());
  check(new Set(accounts.map(k => id(k))).size === accounts.length);
  const [payer, owner, trigger, destination, recipient] = accounts;
  Object.assign(report, { owner: id(owner), trigger: id(trigger), destination: id(destination), recipient: id(recipient) });
  const { classic, invoke, submit } = client(payer, record);
  const query = (op, ledger) => read(sdk, chain, payer, op, ledger);
  // Only the Node CLI supplies the upload hook, gated by --upload-built.
  if (chain.uploadBuilt) {
    await fund(payer);
    await chain.uploadBuilt(invoke);
  }
  const wasm = await server.getContractWasmByHash(hash);
  check(hex(sdk.hash(wasm)) === WASM_HASH, 'Unexpected Lifeboat module on testnet.');
  if (!chain.uploadBuilt) await fund(payer);
  const created = await classic('Create accounts', [owner, trigger, destination, recipient].map(k =>
    Operation.createAccount({ destination: id(k), startingBalance: k === owner ? '25' : '5' })));
  const { values: [initial] } = await entries([trigger, owner, payer], created);

  const deployed = await invoke('Create Lifeboat instance', Operation.createCustomContract({
    address: new Address(id(payer)), wasmHash: hash, salt: random(),
    constructorArgs: [address(id(owner)), bytes(recovery.key)],
  }));
  report.contract = Address.fromScVal(deployed.returnValue).toString();
  const lifeboat = new Contract(report.contract);
  const token = new Contract(sac);
  const holder = address(id(owner));
  const spender = address(report.contract);
  const amount = nativeToScVal(limit, { type: 'i128' });
  const allowance = token.call('allowance', holder, spender);
  const credit = lifeboat.call('credit', address(sac));
  const msg = messages(sdk, report.contract, id(owner), id(destination), 0n);
  // A pull signature authorizes an actual operation. Keep it out of all
  // preflight requests until the visitor chooses to move the funds.
  await stage('arm');
  check(await query(lifeboat.call('pulled'), deployed.ledger) === false);
  report.expiresAtLedger = deployed.ledger + 1000;
  const approved = await client(owner, record).invoke('Approve 10 XLM',
    token.call('approve', holder, spender, amount, u32(report.expiresAtLedger)));
  check(await query(allowance, approved.ledger) === limit);

  const cord = random();
  const { arm, freeze } = freezePlan(sdk, chain, owner, trigger, initial.seqNum, sdk.hash(cord));
  const armed = await classic('Arm freeze', arm, [owner, trigger]);
  await submit('Missing HashX preimage', freeze, true);
  const pay = (key, entry) => {
    const tx = build(key, entry.seqNum, [Operation.payment({
      destination: id(recipient), asset: Asset.native(), amount: String(payment / XLM),
    })]);
    tx.sign(key);
    return tx;
  };
  await stage('pay');
  const { values: [before, beneficiary] } = await entries([owner, recipient], armed);
  const paid = await submit('Old key payment', pay(owner, before));
  await stage('freeze');
  const { values: [live, source, received], ledger } = await entries([owner, trigger, recipient], paid);
  check(received.balance - beneficiary.balance === payment);
  checkArmed(live, source, freeze);
  check(live.balance >= limit + 2n * XLM);
  check(ledger < report.expiresAtLedger);
  check(await query(allowance, ledger) === limit);

  freeze.signHashX(cord);
  const frozen = await submit('Freeze', freeze);
  cord.fill(0);
  const { values: [locked, consumed] } = await entries([owner, trigger], frozen);
  for (const account of [locked, consumed]) {
    check(hex(account.thresholds.value) === '00010101');
    check(account.signers.length === 0);
  }
  check(consumed.seqNum === BigInt(freeze.sequence));
  check(locked.balance === live.balance);
  report.frozenStroops = String(locked.balance);
  await stage('retryOld');
  await submit('Old key payment after freeze', pay(owner, locked), true);
  check(await query(allowance, frozen) === limit);

  await stage('sweep');
  await invoke('ML-DSA pull', lifeboat.call('pull', bytes(await recovery.authorize(msg.pull))));
  const swept = await invoke('Sweep approved XLM', lifeboat.call('sweep', address(sac), amount));
  check(scValToNative(swept.returnValue) === limit);
  const { values: [remaining, empty] } = await entries([owner, destination], swept.ledger);
  check(locked.balance - remaining.balance === limit);
  check(await query(allowance, swept.ledger) === 0n);
  check(await query(credit, swept.ledger) === limit);
  report.remainingStroops = String(remaining.balance);

  await stage('claim');
  const claim = lifeboat.call('claim', address(sac), address(id(destination)),
    nativeToScVal(0n, { type: 'u64' }), bytes(await recovery.authorize(msg.claim)));
  const claimed = await invoke('ML-DSA claim', claim);
  check(scValToNative(claimed.returnValue) === limit);
  const { values: [funded] } = await entries([destination], claimed.ledger);
  check(funded.balance - empty.balance === limit);
  check(await query(credit, claimed.ledger) === 0n);
  if (chain.checkReplay) await chain.checkReplay(invoke, claim);
  report.destinationBeforeStroops = String(empty.balance);
  report.destinationClaimedStroops = String(funded.balance);
  await stage('payNew');
  check(empty.balance < payment);
  const settled = await submit('Destination payment', pay(destination, funded));
  const { values: [final] } = await entries([recipient], settled);
  check(final.balance - received.balance === payment);
  return { ...report, transactions };
}
