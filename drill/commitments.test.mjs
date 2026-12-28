import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {imports,registryTerms,verifyCommitments} from '../web/verify-commitments.mjs';
import {runRegistry} from '../web/registry-run.mjs';

const json=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const example=json('../web/commitments.receipt.json');
const records=json('commitments.fixture.json');

test('custom_registry_rejects_invalid_terms_before_touching_the_network',async()=>{
  const ids=['INV_01','INV_02','INV-03'];
  for(const terms of [null,{},...[[],ids.slice(1),[...ids,'D'],['A','A','C'],['','B','C'],
    ['a','B','C'],['A\0','B','C'],['A\n','B','C'],['A'.repeat(33),'B','C'],[1,'B','C']]
    .map(ids=>({ids,amount:'150'})),
    ...[1,'','01','0','-1','1501','1.0','1e2','150 ','1\n'].map(amount=>({ids,amount}))]){
    await assert.rejects(runRegistry(null,null,terms),/Use /);
  }
  const terms=registryTerms({ids,amount:'1500'});
  ids[0]='CHANGED';
  assert.equal(terms.ids[0],'INV_01');
});

test('custom_registry_pins_three_ids_and_the_exact_amount_to_all_seven_calls',()=>{
  const ids=['INV_01','INV_010','X'.repeat(32)];
  const r={...example,format:'afterlight-commitments-v2',terms:{ids,amount:'37'}};
  const {steps}=imports(sdk,r);
  const raw=name=>Buffer.from(name.padEnd(32,'\0'));
  const value=370000000n;
  assert.deepEqual(steps.map(step=>step[3]),[2n*value,true,value,false,true,true,0n]);
  for(const [i,order] of [[0,[0,1]],[2,[1,2,0]],[6,[2,0,1]]]){
    const rows=sdk.scValToNative(steps[i][2]);
    assert.equal(rows.length,order.length);
    rows.forEach(([id,terms],j)=>{
      assert.deepEqual(Buffer.from(id),raw(ids[order[j]]));
      assert.deepEqual(terms,{amount:value,recipient:r.recipient,opens:r.opens,expires:r.expires});
    });
  }
  for(const [i,j] of [[1,0],[3,0],[4,1],[5,2]]){
    assert.deepEqual(Buffer.from(sdk.scValToNative(steps[i][2])),raw(ids[j]));
  }
});

// Public envelopes and transaction results, fetched independently of the receipt.
// No signatures, hashes or operation outcomes are synthesized in this replay.
function offline(source=records,passphrase=sdk.Networks.TESTNET){
  class Server {
    async getNetwork(){return {passphrase};}
    async getTransaction(hash){
      const row=source[hash];
      assert.ok(row);
      return {status:'SUCCESS',txHash:hash,ledger:row.ledger,
        envelopeXdr:sdk.xdr.TransactionEnvelope.fromXDR(row.envelope,'base64'),
        resultXdr:sdk.xdr.TransactionResult.fromXDR(row.result,'base64')};
    }
  }
  return {...sdk,rpc:{Server}};
}

test('custom_registry_checks_actual_envelopes_even_when_labels_match',async()=>{
  const r=structuredClone(example);
  r.terms={ids:['A','B','C'],amount:'150'};
  await assert.rejects(verifyCommitments(offline(),r)); // V1 cannot carry custom terms.
  r.format='afterlight-commitments-v2';
  await assert.rejects(verifyCommitments(offline(),r)); // V2 zero padding differs.
  // The exact bytes in the published ledger calls were 32 repetitions per ID.
  r.terms.ids=r.terms.ids.map(id=>id.repeat(32));
  imports(sdk,r).steps.forEach(([step],i)=>r.transactions[i+1].step=step);
  assert.equal((await verifyCommitments(offline(),r)).totalXlm,450);
  r.terms.amount='149';
  await assert.rejects(verifyCommitments(offline(),r));
  r.terms.amount='150';
  r.terms.ids[1]='B'.repeat(31)+'Z';
  imports(sdk,r).steps.forEach(([step],i)=>r.transactions[i+1].step=step);
  await assert.rejects(verifyCommitments(offline(),r));
});

test('cross_batch_replay_matches_the_pinned_deployment_transfers_and_consumed_ids',async()=>{
  const {results,totalXlm}=await verifyCommitments(offline(),example);
  assert.equal(totalXlm,450);
  assert.deepEqual(results.map(r=>r.xlm),[300,150,150,0,150,150,0]);
  assert.deepEqual(results.map(r=>r.writes),[4,3,3,0,3,3,0]);
  assert.equal(results[3].instructions,530465);
  assert.deepEqual(results.filter(r=>r.method==='settle').map(r=>r.step),['Pay A','Retry A','Pay B','Pay C']);
});

test('cross_batch_replay_accepts_matching_horizon_records_after_rpc_expiry',async t=>{
  const stub=offline();
  t.mock.method(stub.rpc.Server.prototype,'getTransaction',async()=>({status:'NOT_FOUND'}));
  const calls=t.mock.method(globalThis,'fetch',async url=>{
    const hash=url.split('/').at(-1);
    const {envelope,result,ledger}=records[hash];
    return Response.json({hash,ledger,envelope_xdr:envelope,result_xdr:result,successful:true});
  });
  assert.equal((await verifyCommitments(stub,example)).totalXlm,450);
  assert.equal(calls.mock.callCount(),8);
});

test('cross_batch_verifier_refuses_altered_metadata_missing_or_substituted_evidence',async()=>{
  for(const change of [
    r=>{r.wasmHash='0'.repeat(64);},
    r=>{r.network=sdk.Networks.PUBLIC;},
    r=>{r.contract=r.asset;},
    r=>{r.asset=r.contract;},
    r=>{[r.treasury,r.relay]=[r.relay,r.treasury];},
    r=>{r.recipient=sdk.Keypair.random().publicKey();},
    r=>{r.opens++;r.expires++;},
    r=>{r.transactions.shift();},
    r=>{r.transactions.pop();},
    r=>{r.transactions[3].hash=r.transactions[2].hash;},
    r=>{r.transactions[1].feeStroops='1';},
    r=>{r.transactions[4].step='Pay A';},
    r=>{r.transactions[4].outcome=r.transactions[2].outcome;},
    r=>{r.transactions[7].ledger++;},
  ]){
    const altered=structuredClone(example);
    change(altered);
    await assert.rejects(verifyCommitments(offline(),altered));
  }
  await assert.rejects(verifyCommitments(offline(records,sdk.Networks.PUBLIC),example));
});

test('cross_batch_verifier_checks_both_envelope_and_result_hashes',async()=>{
  const [,,paid,,retry]=example.transactions;
  for(const field of ['envelope','result']){
    const altered=structuredClone(records);
    altered[retry.hash][field]=records[paid.hash][field];
    await assert.rejects(verifyCommitments(offline(altered),example));
  }
});
