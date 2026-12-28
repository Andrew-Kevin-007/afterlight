import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import * as sdk from '@stellar/stellar-sdk';
import {reference,continuity} from '../portable/continuity.mjs';
import {inspectTransfer} from '../web/standalone.mjs';
import {network} from '../web/account-keys.mjs';
import {portableRelay} from './portable-build.mjs';
import {vendor,web} from './site.mjs';

const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const {contract,exit}=json('../web/independent.receipt.json');
const link='#'+contract+'.'+exit;
const race=json('../web/race.receipt.json');
const records=json('./fixtures/race-horizon.json');

test('portable_links_bind_the_row_and_ignore_the_host',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected request');});
  for(const origin of ['','/payday','http://127.0.0.1:4191/payday','https://example.invalid/payday/']){
    assert.deepEqual(reference(sdk,origin+link),{contract,exit});
    assert.deepEqual(reference(sdk,origin+link+'.32'),{contract,exit,row:31});
  }
  for(const input of [link+'.0',link+'.01',link+'.33',link+'.2.3','https://example.invalid/'+link,
    link+'?key=invalid',link.slice(1),link.replace(exit,contract)]){
    assert.throws(()=>reference(sdk,input));
  }
  await assert.rejects(continuity(sdk).collect(link,{}));
  assert.equal(fetch.mock.callCount(),0);
});

test('portable_transfer_checks_the_actual_payment_and_rejects_a_no_op',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'https://horizon-testnet.stellar.org/transactions/'+race.attempts[1].hash);
    return Response.json(records.find(r=>r.hash===race.attempts[1].hash));
  });
  const client=continuity(sdk);
  const receipt={format:'afterlight-transfer-v1',network,...race.attempts[1]};
  await assert.rejects(client.verify({...receipt,network:'wrong network'}));
  await assert.rejects(client.verify({...receipt,hash:'../not-a-transaction'}));
  assert.equal(fetch.mock.callCount(),0);
  const payment=await client.verify(receipt);
  assert.deepEqual([payment.contract,payment.owner,payment.row,payment.to,payment.amount],
    [race.identity.contract,race.identity.owner,0,race.identity.staff[0],1500000000n]);
  const skipped=race.attempts[0],other=records.find(r=>r.hash===skipped.hash);
  assert.throws(()=>inspectTransfer(sdk,skipped,other));
  assert.throws(()=>inspectTransfer(sdk,receipt,other));
  await assert.rejects(client.verify({...receipt,ledger:receipt.ledger+1}));
  await assert.rejects(client.verify({...receipt,outcome:skipped.outcome}));
});

test('standalone_recording_matches_row_two_of_the_saved_horizon_transaction',()=>{
  const receipt=json('../web/standalone.receipt.json'),record=json('portable-horizon.json');
  const payment=inspectTransfer(sdk,receipt,record);
  assert.equal(payment.contract,'CCT5XDBTAPWUKNOZ4ODBMX5I75D356VWKTEK3YSJDLLTMTVVI3PILTKX');
  assert.equal(payment.row,1);
  assert.equal(payment.ledger,6475336);
  assert.equal(payment.amount,1500000000n);
  assert.equal(payment.fee,12536n);
  assert.notEqual(payment.source,payment.owner);
  assert.throws(()=>inspectTransfer(sdk,receipt,{...record,successful:false}));
  assert.throws(()=>inspectTransfer(sdk,receipt,{...record,result_xdr:records[0].result_xdr}));
  assert.throws(()=>inspectTransfer(sdk,receipt,{...record,envelope_xdr:records[0].envelope_xdr}));
});

test('portable_build_embeds_every_local_module_and_refuses_changed_stellar_sdk',()=>{
  const get=name=>Buffer.from(readFileSync(vendor.get(name)??new URL(name,web),'utf8').replaceAll('\r\n','\n'));
  const html=portableRelay({get},url=>url);
  assert.doesNotMatch(html,/<script[^>]+src=|@@[a-z]+@@/i);
  assert.match(html,/connect-src https:\/\/soroban-testnet\.stellar\.org https:\/\/friendbot\.stellar\.org https:\/\/horizon-testnet\.stellar\.org;/);
  const {imports}=JSON.parse(html.split('<script type="importmap">')[1].split('</script>')[0]);
  assert.ok(imports['relay/relay.mjs']);
  for(const url of Object.values(imports)){
    assert.match(url,/^data:text\/javascript;base64,/);
    const module=Buffer.from(url.split(',')[1],'base64').toString();
    for(const [,name] of module.matchAll(/(?:from\s+|import\()['"]([^'"]+)['"]/g)){
      assert.ok(Object.hasOwn(imports,name),'Missing module '+name);
    }
  }
  assert.throws(()=>portableRelay({get:()=>Buffer.from('changed')},url=>url),/Stellar SDK/);
});
