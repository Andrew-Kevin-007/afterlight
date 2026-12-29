import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from '@stellar/stellar-sdk';
import {auditSnapshot,compareAudit,referenceFromReport} from '../web/continuity-audit.mjs';
import {verifier} from '../web/account-deployment.mjs';
import {network} from '../web/account-keys.mjs';

const publicKey=n=>sdk.StrKey.encodeEd25519PublicKey(new Uint8Array(32).fill(n));
const ref={contract:sdk.StrKey.encodeContract(new Uint8Array(32).fill(4)),exit:publicKey(1)};
function report(fields={},proof={status:'observed',ledger:91,until:[250,230,280,260,240,220]}){
  return auditSnapshot(ref,{
    owner:publicKey(2),verifier,ledger:90,storageLedger:89,expires:200,until:[220,210],
    epoch:1,recovery:'Pending',balance:9007199254740993n,allowance:400n,flexible:0n,owed:300n,
    locked:true,funded:true,stored:true,open:true,confirmed:true,
    rows:[{to:publicKey(3),paid:true,amount:200n},{to:publicKey(4),paid:false,amount:300n}],
    ...fields,
  },proof);
}
const result=(r,name)=>r.controls.find(c=>c.subject.startsWith(name)).result;

test('pending recovery freezes spending while unpaid rows retain separate collection conditions',()=>{
  const r=JSON.parse(JSON.stringify(report()));
  assert.equal(r.network,network);
  assert.equal(r.balanceStroops,'9007199254740993');
  assert.equal(result(r,'Daily'),'Frozen');
  assert.equal(result(r,'Collection'),'Conditional');
  assert.equal(result(r,'Loss'),'Activation pending');
  assert.equal(result(r,'Proof'),'Covers window');
  assert.deepEqual(referenceFromReport(sdk,r),ref);
  assert.deepEqual(r.rows.map(({invoice,paid,stroops})=>[invoice,paid,stroops]),[[1,true,'200'],[2,false,'300']]);
});

test('storage shortfall, funding shortfall, closed windows and paid rows have distinct evidence',()=>{
  for(const fields of [{stored:false,until:[185,210]},{funded:false,allowance:1n},{locked:false}]){
    const r=report({...fields,confirmed:false});
    assert.equal(result(r,'Collection'),'Conditions incomplete');
    assert.equal(r.checks.filter(([,ok])=>ok).length,3);
  }
  assert.equal(result(report({confirmed:false,open:false,ledger:200}),'Collection'),'Window closed');
  assert.equal(result(report({owed:0n,rows:[{to:publicKey(3),paid:true,amount:200n}]}),'Collection'),'All paid');
  assert.equal(result(report({recovery:'Off'}),'Loss'),'Proof recovery disabled');
  assert.equal(result(report({recovery:'On',flexible:5n}),'Daily'),'Key access unknown');
});

test('unverified or short-lived proof dependencies do not change independent collection checks',()=>{
  for(const status of ['archived','unconfirmed','unrecognized verifier']){
    const r=report({},{status});
    assert.equal(result(r,'Proof'),status);
    assert.equal(result(r,'Collection'),'Conditional');
    assert.equal(r.checks.every(([,ok])=>ok),true);
  }
  assert.equal(result(report({},{status:'observed',ledger:92,until:[199,200]}),'Proof'),'Renewal needed');
});

test('recheck permits advancing ledger observations and JSON object order only',()=>{
  const old=report(),current=report({ledger:92,storageLedger:91},{...structuredClone(old.proof),ledger:93});
  old.rows[0]=Object.fromEntries(Object.entries(old.rows[0]).reverse());
  assert.deepEqual(compareAudit(old,current),[]);
  old.checks[0][1]=false;
  old.rows.reverse();
  old.proof.until[0]++;
  old.controls[0].result='unlimited';
  old.explanation='unsupported';
  assert.deepEqual(compareAudit(old,current).sort(),['checks','controls','explanation','proof','rows']);
});

test('a different payroll, wrong network, malformed IDs or rollback cannot pass',()=>{
  const r=report();
  for(const fields of [{network:'Public'},{format:'other'},{ledger:-1},{storageLedger:null},{contract:'untrusted'},{exit:'X'.repeat(56)}]){
    assert.throws(()=>referenceFromReport(sdk,{...r,...fields}));
  }
  for(const fields of [{exit:publicKey(3)},{contract:'wrong'},{ledger:91},{storageLedger:90},{proof:{...r.proof,ledger:92}}]){
    assert.throws(()=>compareAudit({...r,...fields},r));
  }
});
