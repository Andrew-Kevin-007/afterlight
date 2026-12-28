import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {createReimport} from '../web/reimport.mjs';
import {verifyCommitments} from '../web/verify-commitments.mjs';

test('local_import_and_payouts_match_all_seven_testnet_calls_decoded_from_public_envelopes',async()=>{
  const read=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
  const receipt=read('../web/commitments.receipt.json');
  const records=read('commitments.fixture.json');
  class Server {
    async getNetwork(){return {passphrase:sdk.Networks.TESTNET};}
    async getTransaction(hash){
      const {ledger,envelope,result}=records[hash];
      return {ledger,txHash:hash,status:'SUCCESS',
        envelopeXdr:sdk.xdr.TransactionEnvelope.fromXDR(envelope,'base64'),
        resultXdr:sdk.xdr.TransactionResult.fromXDR(result,'base64')};
    }
  }
  const {results,totalXlm}=await verifyCommitments({...sdk,rpc:{Server}},receipt);
  function label(id){
    assert.equal(id.length,32);
    assert.ok(id.every(b=>b===id[0]));
    return String.fromCharCode(id[0]);
  }
  const model=createReimport();
  const {opens,expires}=model.report();
  for(const {hash,method,xlm} of results){
    const tx=sdk.TransactionBuilder.fromXDR(records[hash].envelope,receipt.network);
    const arg=sdk.scValToNative(tx.operations[0].func.value.args[0]);
    if(method==='fund'){
      const rows=arg.map(([id,terms])=>{
        assert.equal(terms.opens,opens);
        assert.equal(terms.expires,expires);
        assert.equal(terms.recipient,receipt.recipient);
        assert.equal(terms.amount%10_000_000n,0n);
        return [label(id),terms.amount/10_000_000n,'PAYEE'].join(',');
      });
      assert.equal(model.fund(rows.join('\n')).debit,String(xlm));
    }else assert.equal(model.close(label(arg)).amount,String(xlm));
  }
  const report=model.report();
  assert.equal(report.paid,String(totalXlm));
  assert.equal(report.escrow,'0');
  assert.deepEqual(report.history.filter(h=>h.action==='fund').map(h=>h.added),[['A','B'],['C'],[]]);
});

test('a_late_conflict_rolls_back_the_whole_import_and_preview_has_no_side_effects',()=>{
  const m=createReimport();
  const original='A,150,PAYEE\nB,150,PAYEE';
  m.fund(original);
  m.close('A');
  const before=m.report();
  assert.equal(m.preview('B,150,PAYEE\nC,150,PAYEE').debit,'150');
  assert.deepEqual(m.report(),before);
  for(const changed of ['A,150.0000001,PAYEE','A,150,OTHER','B,90,PAYEE','C,150,OTHER']){
    assert.throws(()=>m.fund('C,150,PAYEE\n'+changed),/Conflict/);
    assert.deepEqual(m.report().rows,before.rows);
    assert.equal(m.report().escrow,'150');
  }
  assert.equal(m.fund('B,150.0000000,PAYEE\nA,150,PAYEE').debit,'0');
  assert.equal(m.close('A').amount,'0');
  assert.equal(m.report().paid,'150');
});

test('expired_funded_rows_can_only_return_to_the_treasury_and_terminal_ids_stay_spent',()=>{
  const m=createReimport(),rows='A,1.0000001,PAYEE\nA,1.0000001,PAYEE\nB,0.0000001,PAYEE';
  assert.equal(m.fund(rows).debit,'1.0000002');
  m.close('A');
  assert.throws(()=>m.close('B','refund'),/after expiry/);
  m.expire();
  assert.throws(()=>m.close('B'),/Expired/);
  assert.equal(m.close('B','refund').amount,'0.0000001');
  assert.equal(m.close('B','refund').amount,'0');
  assert.equal(m.close('A','refund').amount,'0');
  assert.equal(m.fund(rows).debit,'0');
  assert.throws(()=>m.fund('C,150,PAYEE'),/closed/);
  const report=JSON.parse(JSON.stringify(m.report()));
  assert.equal(report.evidence,'Local simulation only');
  assert.deepEqual([report.escrow,report.paid,report.refunded],['0','1.0000001','0.0000001']);
  assert.deepEqual(report.rows.map(r=>r.status),['Paid','Refunded']);
});

test('invalid_rows_limits_and_overflow_do_not_create_pending_obligations',()=>{
  const m=createReimport();
  const max=Array.from({length:32},(_,i)=>'INV-'+i+',1,EXAMPLE').join('\n');
  for(const text of ['',max+'\nA,150,X','A,922337203685.4775808,X','A,922337203685.4775807,X\nB,0.0000001,Y',
    'A,0,X','A,-1,X','A,1.00000001,X','A,1e5,X','A,1,<b>','A,1','a,2,Y','A,1,Y,Z'])assert.throws(()=>m.fund(text));
  assert.equal(m.report().rows.length,0);
  assert.equal(m.fund(max).debit,'32');
  assert.throws(()=>m.close('UNKNOWN'));
});
