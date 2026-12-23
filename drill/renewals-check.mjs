// Re-derives a full renewal run from its signed envelopes. The report's own claims are not trusted.
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import * as sdk from '@stellar/stellar-sdk';
import {accountHash} from '../web/account-deployment.mjs';
import {check,hex,network,unit} from '../web/account-keys.mjs';

const {Address,Asset,Keypair,TransactionBuilder,scValToNative,xdr} = sdk;
const native = Asset.native().contractId(network);
const horizon = 'https://horizon-testnet.stellar.org/transactions/';

// Transaction hashes exclude signatures, so check the signature of every source as well.
function signedBy(tx,key) {
  const signer = Keypair.fromPublicKey(key);
  return tx.signatures.some(s=>{
    try { return signer.verify(tx.hash(),s.signature.value); } catch { return false; }
  });
}
function call(tx) {
  const {type,value} = tx.operations[0].func;
  check(tx.operations.length===1 && type==='hostFunctionTypeInvokeContract','Expected one contract call.');
  return {contract:Address.fromScAddress(value.contractAddress).toString(),
    method:String(value.functionName),args:value.args.map(scValToNative)};
}
function deployed(func) {
  check(func.type==='hostFunctionTypeCreateContractV2');
  const {contractIdPreimage,executable,constructorArgs} = func.value;
  check(hex(executable.value.value)===accountHash,'Unpinned account code.');
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId:sdk.hash(Buffer.from(network)),contractIdPreimage}));
  return {contract:sdk.StrKey.encodeContract(sdk.hash(preimage.toXdr())),
    owner:Address.fromScAddress(contractIdPreimage.value.address).toString(),
    args:constructorArgs.map(scValToNative)};
}

export function checkRenewals(report) {
  const {holder,spender,expiry,transactions:rows} = report;
  check(report.network===network && expiry.length>=3 && expiry.length<=20 && rows.length===expiry.length+5,
    'Incomplete renewal report.');
  check(expiry.every((n,i)=>Number.isSafeInteger(n) && (i===0||n>expiry[i-1])),'Expiries must increase.');
  check(rows.every((r,i)=>Number.isSafeInteger(r.ledger) && !r.result && (i===0||r.ledger>=rows[i-1].ledger)),
    'Ledgers out of order.');
  check(new Set(rows.map(r=>r.hash)).size===rows.length,'Duplicate transaction.');
  const txs = rows.map(row=>{
    const outer = TransactionBuilder.fromXDR(row.envelope,network);
    check(hex(outer.hash())===row.hash,'Envelope does not match its transaction hash.');
    const inner = outer.innerTransaction ?? outer;
    check(signedBy(outer,outer.feeSource ?? outer.source),'Missing source signature.');
    return inner;
  });

  const [accounts,setup,lock,first,spend,...rest] = txs;
  check(accounts.operations.some(op=>op.type==='createAccount' && op.destination===holder));
  const made = deployed(setup.operations[0].func);
  check(setup.source===holder && signedBy(setup,holder) && made.contract===spender && made.owner===holder &&
    made.args[4]===expiry[0],'The account contract differs.');

  // The lock is the commitment: one hash per later owner transaction, then no usable master key.
  const notes = [first,...rest.slice(0,-1)], pay = rest.at(-1);
  check(signedBy(lock,holder) && lock.operations.length===notes.length);
  lock.operations.forEach((op,i)=>{
    const last = i===notes.length-1;
    check(op.type==='setOptions' && op.source===holder && op.signer.weight===1 &&
      hex(op.signer.preAuthTx)===hex(notes[i].hash()),'A note was not installed by the lock.');
    check(last?op.masterWeight===0 && op.lowThreshold===1 && op.medThreshold===1 && op.highThreshold===1:
      op.masterWeight===undefined,'The original key was not disabled exactly once.');
  });

  const base = BigInt(first.sequence), included = [rows[3],...rows.slice(5,-1)];
  notes.forEach((tx,i)=>{
    const {minLedger,maxLedger} = tx.ledgerBounds;
    check(tx.source===holder && tx.signatures.length===0 && BigInt(tx.sequence)===base+BigInt(i),
      'A note is not the next preauthorized sequence.');
    check(Number(minLedger)===expiry[i]+1 && Number(maxLedger)===0 && included[i].ledger>expiry[i],
      'A note ran before the previous allowance expired.');
    if (i===notes.length-1) return;
    check(included[i].ledger<=expiry[i+1],'A renewal ran after its own window.');
    const {contract,method,args} = call(tx);
    check(contract===native && method==='approve' && args[0]===holder && args[1]===spender &&
      args[2]===(i===0?unit:500n*unit) && args[3]===expiry[i+1],'A renewal approves something else.');
  });

  const order = call(spend);
  check(order.contract===spender && order.method==='pay' && order.args[0].asset===native &&
    order.args[0].amount===unit && order.args[0].nonce===0n,'The budget was not exercised.');

  const [exit] = notes.at(-1).operations, [payment] = pay.operations;
  const key = sdk.StrKey.encodeEd25519PublicKey(Buffer.from(
    sdk.StrKey.decodeEd25519PublicKey(exit.signer.ed25519PublicKey)));
  check(notes.at(-1).operations.length===1 && exit.type==='setOptions' && exit.signer.weight===1 && key!==holder,
    'The exit does not install a separate key.');
  check(pay.operations.length===1 && payment.type==='payment' && payment.source===holder &&
    payment.destination!==holder && signedBy(pay,key) && !signedBy(pay,holder),
    'The exit key did not pay from the original address.');
  return {holder,spender,renewals:notes.length-1,included:rows.length,exitKey:key,
    ledgers:[rows[0].ledger,rows.at(-1).ledger]};
}

// PowerShell redirection writes UTF-16LE with a byte order mark.
export function parseReport(bytes) {
  const text = bytes[0]===0xff && bytes[1]===0xfe ? bytes.toString('utf16le') : bytes.toString('utf8');
  return JSON.parse(text.replace(/^\uFEFF/,''));
}
async function confirm(row) {
  check(/^[0-9a-f]{64}$/.test(row.hash));
  const res = await fetch(horizon+row.hash,{redirect:'error',signal:AbortSignal.timeout(30000)});
  check(res.ok,'Horizon has no record of a transaction. Testnet may have been reset.');
  const tx = await res.json();
  check(tx.successful===true && tx.hash===row.hash && tx.ledger===row.ledger &&
    (row.envelope??tx.envelope_xdr)===tx.envelope_xdr,'Horizon disagrees with the report.');
  return {...row,envelope:tx.envelope_xdr};
}
async function main([file,mode,out,...extra]) {
  if (!file || extra.length || ![undefined,'--offline','--save'].includes(mode) || (mode==='--save')!==!!out)
    throw Error('Usage: node drill/renewals-check.mjs report.json [--offline | --save receipt.json]');
  const report = parseReport(readFileSync(file));
  if (mode!=='--offline') report.transactions = await Promise.all(report.transactions.map(confirm));
  const result = checkRenewals(report);
  if (out) writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({...result,source:mode==='--offline'?'saved envelopes':'Horizon'},null,2));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
