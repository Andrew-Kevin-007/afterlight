import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {changeByte,instructionLimit,verifyProof} from '../web/proof-check.mjs';
import {verifier} from '../web/account-deployment.mjs';

const sdk=createRequire(import.meta.url)('@stellar/stellar-sdk');
const proof=Uint8Array.from({length:400},(_,i)=>i&255);
const owner=new Uint8Array(32).fill(1),context=new Uint8Array(32).fill(2);
const answer=reply=>({simulateTransaction:async()=>reply});
const ask=reply=>verifyProof(sdk,answer(reply),proof,owner,context);
const accepted={transactionData:{},result:{},latestLedger:1};

test('changed_copy_differs_in_one_bit_of_the_stark_and_leaves_the_proof_alone',()=>{
  const before=proof.slice();
  for(const random of [0,1,255,256,2**32-1]){
    const {copy,at,from,to}=changeByte(proof,random);
    assert.ok(at>=144&&at<proof.length);
    assert.deepEqual([...copy.keys()].filter(i=>copy[i]!==proof[i]),[at]);
    assert.equal(from,proof[at]);
    assert.equal(to,copy[at]);
    assert.equal(from^to,1);
  }
  assert.deepEqual(proof,before);
  assert.throws(()=>changeByte(proof.slice(0,144)));
});

test('check_calls_only_the_pinned_verifier_with_the_exact_proof',async()=>{
  let seen;
  assert.equal(await verifyProof(sdk,{simulateTransaction:async tx=>{seen=tx;return accepted;}},proof,owner,context),true);
  assert.equal(seen.networkPassphrase,sdk.Networks.TESTNET);
  assert.equal(seen.signatures.length,0);
  const call=seen.operations[0].func.value;
  assert.equal(sdk.Address.fromScAddress(call.contractAddress).toString(),verifier);
  assert.equal(call.functionName.toString(),'verify');
  assert.deepEqual(call.args.map(a=>Uint8Array.from(sdk.scValToNative(a))),[proof,owner,context]);
});

test('only_a_verdict_from_the_contract_counts_as_a_refusal',async()=>{
  for(const code of [1,4,5,8])
    assert.equal(await ask({error:'HostError: Error(Contract, #'+code+')\n\nEvent log'}),false);
  for(const error of ['HostError: Error(Budget, ExceededLimit)','HostError: Error(Contract, #17)',
    'HostError: Error(Storage, MissingValue)','HostError: Error(Budget, ExceededLimit)\nError(Contract, #5)',''])
    await assert.rejects(ask({error}),/did not answer/);
  await assert.rejects(ask({...accepted,restorePreamble:{transactionData:{}}}),/did not answer/);
  await assert.rejects(verifyProof(sdk,{simulateTransaction:async()=>{throw Error('offline');}},proof,owner,context),/offline/);
});

test('instruction_limit_comes_from_the_network_or_fails',async()=>{
  const server=entries=>({getLedgerEntries:async key=>{
    assert.equal(key.type,'configSetting');
    return {entries};
  }});
  const entry=txMaxInstructions=>({val:{value:{value:{txMaxInstructions}}}});
  assert.equal(await instructionLimit(sdk,server([entry(400000000n)])),400000000);
  for(const entries of [[],[entry(0n)],[entry(undefined)]])
    await assert.rejects(instructionLimit(sdk,server(entries)));
});
