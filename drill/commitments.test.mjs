import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {verifyCommitments} from '../web/verify-commitments.mjs';

const json=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const example=json('../web/commitments.receipt.json');
const records=json('commitments.fixture.json');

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
