import {submitClassic} from './handover.mjs';

const pause = () => new Promise(resolve => setTimeout(resolve, 1200));
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const requireState = ok => { if (!ok) throw Error('Testnet response did not match the operation.'); };

// Only used by the disposable browser experiment. There is no endpoint,
// transaction template, key or contract supplied by the visitor.
export function transport(sdk, retryReads=false) {
  const {rpc, Account, TransactionBuilder, xdr, nativeToScVal} = sdk;
  const network = 'Test SDF Network ; September 2015';
  requireState(sdk.Networks.TESTNET === network);
  const server = new rpc.Server('https://soroban-testnet.stellar.org', {timeout:30000});
  if(retryReads){
    // Only reads and fee estimation are repeatable. Never retry a faucet, a signed
    // transaction or a contract write after a transport failure.
    for(const method of ['getNetwork','getLatestLedger','getLedgerEntries','simulateTransaction','getTransaction',
      'getContractWasmByContractId','getContractWasmByHash']){
      const request=server[method].bind(server);
      server[method]=async(...args)=>{
        for(let i=0;;i++){
          try{return await request(...args);}
          catch(error){
            const temporary=error instanceof TypeError||['TimeoutError','AbortError'].includes(error.name)||
              error.name==='AxiosError'&&(!error.response||[429,502,503,504].includes(error.response.status));
            if(i===2||!temporary)throw error;
            await pause();
          }
        }
      };
    }
  }
  const id = k => k.publicKey();
  const bytes = value => nativeToScVal(Uint8Array.from(value));
  const u32 = n => nativeToScVal(n, {type:'u32'});

  function build(key, sequence, operations, extra) {
    const builder = new TransactionBuilder(new Account(id(key), String(sequence)),
      {fee:'1000', networkPassphrase:network});
    for (const op of operations) builder.addOperation(op);
    if (extra) builder.setExtraSigners([extra]);
    return builder.setTimeout(extra ? 0 : 180).build();
  }

  async function entries(keys, minLedger = 0) {
    const requests = keys.map(k => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:k.xdrPublicKey()})));
    for (let i = 0; i < 15; i++) {
      if (i) await pause();
      const response = await server.getLedgerEntries(...requests);
      if (response.latestLedger < minLedger || response.entries.length !== keys.length) continue;
      const values = keys.map(k => response.entries.find(row =>
        row.val.value.accountId.toXdr('hex') === k.xdrPublicKey().toXdr('hex'))?.val.value);
      requireState(values.every(Boolean) && Number.isSafeInteger(response.latestLedger));
      return {ledger:response.latestLedger, values};
    }
    throw Error('Account state not available.');
  }

  async function fund(payer) {
    const res = await fetch('https://friendbot.stellar.org/?addr=' + id(payer), {
      credentials:'omit', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(55000),
    });
    requireState(res.ok);
    const funding = await res.json();
    requireState(/^[0-9a-f]{64}$/.test(funding.hash) && funding.successful !== false);
    await entries([payer], funding.ledger ?? 0);
  }

  function client(payer, record) {
    let latest = 0;
    async function submit(step, tx, reject = false) {
      const event = await submitClassic(tx, reject);
      record(step, event);
      if (!reject) latest = event.ledger;
      return event.ledger;
    }
    async function classic(step, ops, signers = []) {
      const {values:[source]} = await entries([payer], latest);
      const tx = build(payer, source.seqNum, ops);
      tx.sign(payer, ...signers);
      return submit(step, tx);
    }
    async function invoke(step, op) {
      const {values:[source]} = await entries([payer], latest);
      const tx = build(payer, source.seqNum, [op]);
      const ready = await server.prepareTransaction(tx);
      requireState(ready.source === id(payer) && ready.sequence === tx.sequence &&
        ready.networkPassphrase === network && ready.operations.length === 1 &&
        ready.operations[0].func.toXdr('hex') === op.body.value.hostFunction.toXdr('hex'));
      ready.sign(payer);
      const sent = await server.sendTransaction(ready);
      requireState(sent.status === 'PENDING' && sent.hash === hex(ready.hash()));
      const done = await server.pollTransaction(sent.hash, {attempts:30});
      requireState(done.status === 'SUCCESS' && done.txHash === sent.hash &&
        Number.isSafeInteger(done.ledger) && done.ledger > 0);
      latest = done.ledger;
      record(step, {result:'success', hash:sent.hash, ledger:latest});
      return done;
    }
    return {classic, submit, invoke};
  }
  return {network, server, build, id, bytes, u32, client, entries, fund};
}
