import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {Worker,parentPort,workerData} from 'node:worker_threads';
import * as sdk from '@stellar/stellar-sdk';
import {archives,archiveReader,runArchive} from '../web/archive-checks.mjs';
import {records} from '../web/archive-data.mjs';

if(parentPort&&workerData?.archiveTest){
  const receipts=Object.fromEntries(archives.map(([id,,file])=>[
    id,JSON.parse(readFileSync(new URL('../web/'+file+'.receipt.json',import.meta.url))),
  ]));
  if(workerData.corrupt){
    receipts.payroll.transactions[6].paid=false;
    receipts.standalone.ledger++;
    receipts.agent.events[6].outcome=receipts.agent.events[4].outcome;
    receipts.registry.transactions[3].feeStroops='0';
    receipts.race.attempts.pop();
  }
  if(workerData.alterTime)records.at(-1).created_at='2025-12-01T00:00:00Z';
  globalThis.fetch=archiveReader(records);
  parentPort.postMessage(await runArchive(sdk,records,receipts));
}else{
  async function check(options){
    const worker=new Worker(new URL(import.meta.url),{workerData:{archiveTest:true,...options}});
    try{return (await once(worker,'message'))[0];}
    finally{await worker.terminate();}
  }
  test('saved_records_match_all_five_receipts_without_live_rpc',async()=>{
    const original=globalThis.fetch;
    const results=await check();
    assert.equal(globalThis.fetch,original);
    assert.deepEqual(results.map(r=>r.rows.length),[14,1,8,7,2]);
    assert.ok(results.every(r=>r.matched&&r.count===r.rows.length&&r.hash===r.rows.at(-1).hash));
    assert.equal(new Set(results.flatMap(r=>r.rows.map(t=>t.hash))).size,32);
    assert.equal(results[0].rows.filter(r=>!r.success).length,2);
    assert.equal(results[0].rows.reduce((sum,r)=>sum+BigInt(r.feeStroops),0n),1067678n);
  });
  test('each_verifier_rejects_an_altered_receipt',async()=>{
    const results=await check({corrupt:true});
    assert.ok(results.every(r=>!r.matched&&!r.hash&&!r.rows.length));
  });
  test('a_changed_archive_timestamp_affects_only_that_recording',async()=>{
    const results=await check({alterTime:true});
    assert.deepEqual(results.map(r=>r.matched),[true,true,true,true,false]);
  });
  test('archive_reader_has_no_live_fallback',async()=>{
    const read=archiveReader(records);
    for(const url of ['https://example.invalid/','https://horizon-testnet.stellar.org/transactions/'+'0'.repeat(64),
      'https://horizon.stellar.org/transactions/'+records[0].hash]){
      assert.equal((await read(url)).status,404);
    }
  });
}
