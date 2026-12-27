import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as sdk from '@stellar/stellar-sdk';
import {createAccountRun,reconcilePayroll} from '../web/account.mjs';
import {deploymentAddress,findSettlement,unfundedAddresses} from '../web/account-transport.mjs';
import {network,unit} from '../web/account-keys.mjs';

const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const receipt=read('../web/payroll.receipt.json');
const {staff,expires,contract}=receipt;
const invoice=150n*unit;
const spent=11n*unit;

function snapshot(paid){
  const lines=staff.map(to=>[to,invoice]);
  const distributed=[0n,invoice,invoice,2n*invoice][paid];
  return {
    balance:1000n*unit-spent-distributed,
    payroll:{paid,lines,expires,reserved:2n*invoice-distributed,remaining:100n*unit-spent},
  };
}

test('external_settlement_before_or_during_recovery_does_not_double_count_outflow',()=>{
  // B may collect even before A. The total paid cannot identify the paid row.
  for(const first of [1,2]){
    assert.deepEqual(reconcilePayroll(receipt,snapshot(first),spent,0,0),
      {paid:first,reserved:invoice,externalPaid:first,settled:spent+invoice});
    for(const local of [0,3-first]){
      const complete={paid:3,reserved:0n,externalPaid:3-local,settled:spent+2n*invoice};
      assert.deepEqual(reconcilePayroll(receipt,snapshot(3),spent,first,local),complete);
      assert.deepEqual(reconcilePayroll(receipt,snapshot(3),spent,3,local),complete);
    }
  }
  // Guided retry A returns false, and B has already settled elsewhere.
  assert.deepEqual(reconcilePayroll(receipt,snapshot(3),spent,1,1),
    {paid:3,reserved:0n,externalPaid:2,settled:311n*unit});
  assert.equal(reconcilePayroll(receipt,snapshot(3),spent,1,3).externalPaid,0);
});

test('unexplained_balance_changes_and_inconsistent_payment_bits_are_refused',()=>{
  for(const edit of [
    s=>s.balance++,s=>s.balance--,s=>s.payroll.paid=4,s=>s.payroll.paid=2.5,
    s=>s.payroll.reserved--,s=>s.payroll.remaining++,s=>s.payroll.expires++,
    s=>s.payroll.lines[0][1]--,s=>s.payroll.lines.reverse(),s=>s.payroll.lines.pop(),
  ]){
    const fresh=snapshot(1);
    edit(fresh);
    assert.throws(()=>reconcilePayroll(receipt,fresh,spent,0,0));
  }
  assert.throws(()=>reconcilePayroll(receipt,snapshot(1),spent,3,0));
  assert.throws(()=>reconcilePayroll(receipt,snapshot(1),spent,0,2));
});

test('guided_payroll_uses_distinct_public_accounts_and_funds_only_new_destinations',async()=>{
  const [a,b]=staff;
  for(const rows of [[a],[a,a],[a,b,a],[a,contract],[a,,],null]){
    assert.throws(()=>createAccountRun({sdk,payroll:true,staff:rows}),/two different/);
  }
  assert.throws(()=>createAccountRun({sdk,staff}),/two different/);
  const server={getLedgerEntries:async(...keys)=>{
    assert.equal(keys.length,2);
    return {entries:[{val:{value:{accountId:keys[0].value.accountId}}}]};
  }};
  assert.deepEqual(await unfundedAddresses(sdk,server,staff),[b]);
});

test('a_public_reference_predicted_before_submission_matches_the_recorded_deployment',()=>{
  const records=read('fixtures/payroll-horizon.json');
  const creation=records.find(r=>r.hash===receipt.transactions[1].hash);
  const wrap=sdk.TransactionBuilder.fromXDR(creation.envelope_xdr,network);
  const operation=(wrap.innerTransaction??wrap).toEnvelope().value.tx.operations[0];
  assert.equal(deploymentAddress(sdk,operation),contract);
});

test('independent_evidence_matches_both_the_settlement_and_the_native_transfer',async()=>{
  const original=receipt.transactions[9],start=receipt.transactions[1].ledger;
  const parse=row=>sdk.xdr.InvokeHostFunctionSuccessPreImage.fromXDR(row.outcome,'base64');
  const result=parse(original);
  const event={contractId:new sdk.Contract(contract),txHash:original.hash,ledger:original.ledger,
    topic:result.events[1].body.value.topics,value:result.events[1].body.value.data};
  const skip=parse(receipt.transactions[8]);
  const source={
    getEvents:async query=>{
      assert.equal(query.startLedger,start);
      assert.deepEqual(query.filters,[{type:'contract',contractIds:[contract],topics:[event.topic.map(t=>t.toXdr('base64'))]}]);
      return {events:[{...event,value:skip.events[0].body.value.data},event]};
    },
    getTransaction:async hash=>({status:'SUCCESS',txHash:hash,ledger:original.ledger,returnValue:result.returnValue,
      resultMetaXdr:{value:{operations:[{events:result.events}]}}}),
  };
  const trace=async(identity=receipt)=>findSettlement(sdk,source,identity,1,start);
  assert.deepEqual(await trace(),{hash:original.hash,invoice:1,ledger:original.ledger,outcome:original.outcome});
  await assert.rejects(trace({...receipt,staff:[...staff].reverse()}));
  await assert.rejects(trace({...receipt,owner:staff[0]}));
  result.events[0]=parse(receipt.transactions[6]).events[0];
  await assert.rejects(trace());
  source.getEvents=async()=>({events:[]});
  assert.equal(await trace(),null);
});
