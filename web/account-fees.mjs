import {check,hex,network} from './account-keys.mjs';

// Large rent quotes can exceed a classic transaction's 32-bit fee field.
// Since protocol 23 the resource declaration can be paid by a 64-bit fee bump.
export async function submitContract(sdk, chain, source, sponsor, op, {limit,ensureFunds} = {}) {
  const {server,build,entries,id} = chain;
  const {xdr,rpc,Transaction,TransactionBuilder,SorobanDataBuilder} = sdk;
  check(chain.network === network && sdk.Networks.TESTNET === network);
  const {values:[entry]} = await entries([source]);
  const draft = build(source,entry.seqNum,[op]);
  const sim = await server.simulateTransaction(draft);
  if (!rpc.Api.isSimulationSuccess(sim) || rpc.Api.isSimulationRestore(sim)) {
    const reason = sim.error?.match(/Error\(\w+, [#\w]+\)/)?.[0] ?? 'State unavailable';
    throw Error('Preflight refused. ' + reason);
  }
  const data = sim.transactionData.build();
  const fee = data.resourceFee;
  check(fee > 0n && fee === BigInt(sim.minResourceFee) && fee <= limit,
    'Testnet quoted more than the disposable fee budget. No request was submitted.');
  const large = fee + 1000n > 0xffffffffn;
  const small = large ? {...sim,transactionData:new SorobanDataBuilder(data).setResourceFee(0n)} : sim;
  let tx = rpc.assembleTransaction(draft,small).build();
  if (large) {
    const inner = new xdr.Transaction({...tx.toEnvelope().value.tx,ext:xdr.TransactionExt.sorobanData(data)});
    tx = new Transaction(xdr.TransactionEnvelope.envelopeTypeTx(
      new xdr.TransactionV1Envelope({tx:inner,signatures:[]})),network);
  }
  check(tx.source === id(source) && tx.sequence === draft.sequence && tx.operations.length === 1 &&
    tx.operations[0].func.toXdr('hex') === op.body.value.hostFunction.toXdr('hex') &&
    tx.operations[0].auth.every(a=>a.credentials.type === 'sorobanCredentialsSourceAccount') &&
    tx.toEnvelope().value.tx.ext.value.resourceFee === fee);
  tx.sign(source);
  if (large || source !== sponsor) {
    tx = TransactionBuilder.buildFeeBumpTransaction(id(sponsor),'1000',tx,network);
    tx.sign(sponsor);
  }
  check(BigInt(tx.fee) <= fee + 2000n);
  await ensureFunds?.(BigInt(tx.fee));
  const hash = hex(tx.hash());
  const sent = await server.sendTransaction(tx);
  if (sent.status !== 'PENDING' || sent.hash !== hash) {
    const code = sent.errorResult?.result?.type;
    throw Error('Submission refused. ' + (/^tx[A-Za-z]+$/.test(code) ? code : 'Check the ledger.'));
  }
  const done = await server.pollTransaction(hash,{attempts:40});
  check(done.txHash === hash && Number.isSafeInteger(done.ledger) && done.ledger > 0);
  check(done.status === 'SUCCESS', 'Transaction failed on ledger ' + done.ledger + '.');
  return done;
}
