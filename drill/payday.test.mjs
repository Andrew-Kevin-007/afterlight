import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from '@stellar/stellar-sdk';
import {assess,formatLink,maxPeople,parseLink,parsePeople} from '../web/payday.mjs';
import {decimal,exitTransaction} from '../web/account-transport.mjs';
import {unit} from '../web/account-keys.mjs';

const person=()=>sdk.Keypair.random().publicKey();
const [asha,ben]=[person(),person()];
const contract=sdk.StrKey.encodeContract(new Uint8Array(32).fill(7));

test('pasted rows keep names, exact amounts and spreadsheet separators',()=>{
  const {lines,errors,total}=parsePeople(`Asha, ${asha}, 150\r\n\n${ben};0.0000001\nLee, Jr.\t${ben}\t90.5`,sdk);
  assert.deepEqual(errors,[]);
  assert.deepEqual(lines,[{name:'Asha',to:asha,amount:150n*unit},{name:'',to:ben,amount:1n},
    {name:'Lee, Jr.',to:ben,amount:905000000n}]);
  assert.equal(total,2405000001n);
  assert.equal(decimal(total),'240.5000001');
});

test('ambiguous or unsafe rows are refused with their line number',()=>{
  const secret=sdk.Keypair.random().secret();
  for(const bad of [`A, ${asha}, 1,500`,`A, ${asha}, 0`,`A, ${asha}, -5`,`A, ${asha}, 1e3`,`A, ${asha}, 1.00000001`,
    `A, ${asha}`,`A, ${secret}, 5`,`A, ${contract}, 5`,`A, ${asha.slice(0,-1)+(asha.endsWith('A')?'B':'A')}, 5`,'name, address, amount']){
    const {lines,errors}=parsePeople('\n'+bad,sdk);
    assert.equal(lines.length,0,bad);
    assert.equal(errors[0].line,2,bad);
    assert.ok(!errors[0].reason.includes(secret));
  }
  const twice=parsePeople(`A, ${asha}, 5\nB, ${asha}, 5.0\nC, ${asha}, 6`,sdk);
  assert.equal(twice.lines.length,2);
  assert.match(twice.errors[0].reason,/line 1/);
  const many=n=>Array.from({length:n},(_,i)=>`${asha}, ${i+1}`).join('\n');
  assert.equal(parsePeople(many(maxPeople),sdk).errors.length,0);
  assert.equal(parsePeople(many(maxPeople+1),sdk).errors.length,1);
  assert.equal(parsePeople(`${asha}, 5000`,sdk).errors.length,0);
  assert.equal(parsePeople(`${asha}, 5000.0000001`,sdk).errors.length,1);
});

test('links round trip and reject anything else',()=>{
  for(const ref of [{contract,exit:asha},{contract,exit:asha,row:0},{contract,exit:asha,row:31}])
    assert.deepEqual(parseLink(formatLink(ref),sdk),ref);
  for(const bad of ['','#',contract,contract+'.'+contract,`${contract}.${asha}.0`,`${contract}.${asha}.33`,
    `${contract}.${asha}.01`,`${contract}.${asha}.`,`${contract}.${asha}.1.2`,`${asha}.${asha}`])
    assert.equal(parseLink(bad,sdk),null,bad);
});

function ledgerState(){
  const owner=person(),exit=person(),expires=5000,seqNum=77n;
  const hash=exitTransaction(sdk,owner,seqNum,exit,expires).hash();
  return {exit,storedUntil:expires,
    account:{balance:55n*unit,seqNum,numSubEntries:1,
      ext:{value:{liabilities:{selling:0n},ext:{value:{numSponsoring:0}}}},thresholds:{value:new Uint8Array([0,1,1,1])},
      signers:[{weight:1,key:{type:'signerKeyTypePreAuthTx',preAuthTx:{value:hash}}}]},
    batch:{lines:[[asha,30n*unit],[ben,50n*unit]],paid:1,reserved:50n*unit,remaining:1n,expires},
    exposure:{owner,allowance:1n<<100n,at:{ledger:4000}}};
}

test('pay is locked in only while every condition holds',()=>{
  const good=assess(sdk,ledgerState());
  assert.equal(good.guaranteed,true);
  assert.deepEqual(good.rows.map(r=>r.paid),[true,false]);
  assert.equal(good.owed,50n*unit);
  assert.ok(good.closeCode.endsWith('.5000.77'));
  const edits={
    'the company key works':s=>{s.account.thresholds.value=new Uint8Array([1,1,1,1]);},
    'another signer exists':s=>s.account.signers.push(s.account.signers[0]),
    'no signer to rebuild':s=>{s.account.signers=[];},
    'an ordinary signer':s=>{s.account.signers[0].key.type='signerKeyTypeEd25519';},
    'a different exit wallet':s=>{s.exit=person();},
    'an earlier exit':s=>{s.account.signers[0].key.preAuthTx.value=
      exitTransaction(sdk,s.exposure.owner,77n,s.exit,3000).hash();},
    'a used sequence':s=>{s.account.seqNum++;},
    'a short allowance':s=>{s.exposure.allowance=50n*unit-1n;},
    'a balance the reserve blocks':s=>{s.account.balance=515n*unit/10n-1n;},
    'an open offer':s=>{s.account.numSubEntries=2;},
    'money promised to a trade':s=>{s.account.ext.value.liabilities.selling=1n;},
    'a sponsored reserve':s=>{s.account.ext.value.ext.value.numSponsoring=1;},
    'storage that ends early':s=>{s.storedUntil=4999;},
    'a closed payday':s=>{s.exposure.at.ledger=5001;},
  };
  for(const [reason,edit] of Object.entries(edits)){
    const state=ledgerState();
    edit(state);
    assert.equal(assess(sdk,state).guaranteed,false,reason);
  }
  const edge=ledgerState();
  edge.account.balance=515n*unit/10n;
  edge.exposure.at.ledger=5000;
  edge.exposure.allowance=50n*unit;
  assert.equal(assess(sdk,edge).guaranteed,true);
  for(const edit of [s=>{s.batch.reserved--;},s=>{s.batch.paid=5;}]){
    const state=ledgerState();
    edit(state);
    assert.throws(()=>assess(sdk,state));
  }
});
