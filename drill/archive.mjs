import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TransactionBuilder, Networks, xdr } from '@stellar/stellar-sdk';
import { hex } from './native.mjs';
import { verifyReport } from './verify.mjs';
import assert from 'node:assert/strict';

const path = process.argv[2] ?? 'out/example/report.json';
const data = JSON.parse(readFileSync(path));
verifyReport(data);
const archive = {};
for (const item of data.transactions.filter(t=>t.result==='success')) {
  assert.match(item.hash,/^[a-f0-9]{64}$/);
  const resp = await fetch('https://horizon-testnet.stellar.org/transactions/'+item.hash,{signal:AbortSignal.timeout(20000)});
  assert.ok(resp.ok,'Horizon HTTP '+resp.status);
  const tx = await resp.json();
  assert.equal(tx.hash,item.hash);
  assert.equal(tx.ledger,item.ledger);
  assert.ok(tx.successful);
  assert.equal(hex(TransactionBuilder.fromXDR(tx.envelope_xdr,Networks.TESTNET).hash()),item.hash);
  assert.equal(xdr.TransactionResult.fromXdr(tx.result_xdr,'base64').result.type,'txSuccess');
  archive[tx.hash]={ledger:tx.ledger,envelope:tx.envelope_xdr,result:tx.result_xdr};
}
writeFileSync(join(dirname(path),'transactions.json'),JSON.stringify(archive,null,2),{flag:'wx'});
console.log('Archived',Object.keys(archive).length,'public testnet envelopes and results');
