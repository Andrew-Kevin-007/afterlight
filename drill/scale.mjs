// Offline. Feed an existing public proof and possession signature to a local Soroban host.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Address,Networks,StrKey,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk';
import {payrollHash,verifierHash,proofDependencies} from '../web/account-deployment.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(join(root,path));
const digest=b=>createHash('sha256').update(b).digest();
const files={
  'account/dist/afterlight_account.wasm':payrollHash,
  'stark-verifier/dist/pokos_verifier.wasm':verifierHash,
  'stark-verifier/dist/pokos_periodic.wasm':proofDependencies[0][1],
  'stark-verifier/dist/pokos_constraints.wasm':proofDependencies[1][1],
};
for(const [path,expected] of Object.entries(files)){
  assert.equal(digest(read('contracts/'+path)).toString('hex'),expected,'Unrecognized Wasm '+path);
}
const r=JSON.parse(read('web/payroll.receipt.json'));
assert.equal(r.network,Networks.TESTNET);
const recovery=r.transactions.find(t=>t.proofBytes);
const row=JSON.parse(read('drill/fixtures/payroll-horizon.json')).find(t=>t.hash===recovery.hash);
assert.ok(row.successful);
const tx=TransactionBuilder.fromXDR(row.envelope_xdr,r.network);
assert.equal(Buffer.from(tx.hash()).toString('hex'),row.hash);
const call=tx.operations[0].func.value;
assert.equal(Address.fromScAddress(call.contractAddress).toString(),r.contract);
assert.equal(call.functionName.toString(),'recover');
const [proof,key,signature]=call.args.map(a=>scValToNative(a));
assert.deepEqual([proof.length,key.length,signature.length],[recovery.proofBytes,1952,3309]);
const temp=mkdtempSync(join(tmpdir(),'afterlight-scale-'));
try{
  const input=join(temp,'public.bin');
  writeFileSync(input,Buffer.concat([digest(r.network),StrKey.decodeEd25519PublicKey(r.owner),key,signature,proof]));
  const run=spawnSync('cargo',['test','--locked','--manifest-path','contracts/account/Cargo.toml',
    '--test','scale','--','--ignored','--nocapture'],{cwd:root,encoding:'utf8',
    env:{...process.env,AFTERLIGHT_PUBLIC_INPUT:input,AFTERLIGHT_PUBLIC_CONTRACT:r.contract}});
  if(run.error)throw run.error;
  if(run.status!==0){
    console.error(run.stderr.slice(-3000));
    throw Error('Local Wasm benchmark failed. No results reported.');
  }
  const names=['issued','exercised','invoices','entries','entryBytes','recoveryInstructions',
    'recoveryMemoryBytes','settleInstructions','retryInstructions'];
  const samples=run.stdout.split(/\r?\n/).filter(l=>l.startsWith('scale ')).map(line=>{
    const columns=line.split(' ').slice(1).map(Number);
    assert.ok(columns.length===names.length&&columns.every(Number.isSafeInteger));
    return Object.fromEntries(names.map((name,i)=>[name,columns[i]]));
  });
  assert.equal(samples.length,5);
  console.log(JSON.stringify({source:'Local Soroban Wasm execution',wasm:files,
    publicProofTransaction:row.hash,proofBytes:proof.length,serialRetriesPerCase:32,samples},null,2));
}finally{
  rmSync(temp,{recursive:true,force:true});
}
