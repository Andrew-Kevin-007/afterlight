import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Keypair} from '@stellar/stellar-sdk';
import worker from '../service/worker.mjs';
import {loginMessage} from '../web/login-message.mjs';

test('video seeking works when the asset host ignores byte ranges',async()=>{
  const ASSETS={fetch:async()=>new Response('abcdef',{headers:{'Content-Type':'video/mp4'}})};
  for(const [range,status,contentRange,body] of [
    ['bytes=1-2',206,'bytes 1-2/6','bc'],['bytes=3-',206,'bytes 3-5/6','def'],
    ['bytes=-2',206,'bytes 4-5/6','ef'],['bytes=6-',416,'bytes */6','']
  ]){
    const response=await worker.fetch(new Request('https://example.org/console-tour.mp4',{headers:{range}}),{ASSETS});
    assert.equal(response.status,status);
    assert.equal(response.headers.get('Content-Range'),contentRange);
    assert.equal(await response.text(),body);
  }
});

test('wallet login binds origin and address, consumes challenges and counts only successful opt-in reviews',async t=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../service/schema.sql',import.meta.url),'utf8'));
  t.after(()=>db.close());
  const env={DB:{prepare(q){return {bind(...params){
    const statement=db.prepare(q);
    return {run:()=>statement.run(...params),first:()=>statement.get(...params)};
  },first:()=>db.prepare(q).get()};},batch:items=>items.map(i=>i.run())}};
  const origin='https://wallet.example',pair=Keypair.random(),address=pair.publicKey();
  let cookie='';
  const call=async(action,data={},site=origin)=>{
    const body=JSON.stringify(data);
    const response=await worker.fetch(new Request(origin+'/api/'+action,{method:'POST',
      headers:{Origin:site,Cookie:cookie,'Content-Type':'application/json','Content-Length':String(body.length)},body}),env);
    cookie=response.headers.get('Set-Cookie')?.split(';')[0]??cookie;
    return response;
  };
  const totals=async()=> (await worker.fetch(new Request(origin+'/api/usage'),env)).json();
  const sign=text=>Buffer.from(pair.signMessage(text)).toString('base64');
  assert.equal((await call('challenge',{address,consent:true},'https://other.example')).status,403);
  assert.equal((await call('review')).status,401);
  const challenge=async consent=>{
    const {nonce,expires}=await (await call('challenge',{address,consent})).json();
    return loginMessage(origin,address,nonce,expires,consent);
  };
  const msg=await challenge(true);
  assert.equal((await call('login',{signature:sign(msg+' ')})).status,401);
  let masterWeight=1;
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'https://horizon.stellar.org/accounts/'+address);
    return Response.json({account_id:address,signers:[{type:'ed25519_public_key',weight:masterWeight,key:address}],
      thresholds:{med_threshold:1,high_threshold:1,low_threshold:1},last_modified_ledger:100});
  });
  for(const consent of [false,true,true]){
    const signature=sign(await challenge(consent));
    const before=cookie;
    assert.equal((await call('login',{signature})).status,200);
    const session=cookie;
    assert.notEqual(before,session);
    cookie=before;
    assert.equal((await call('login',{signature})).status,401);
    cookie=session;
    assert.equal((await (await call('review')).json()).payments,1);
    if(!consent)assert.equal((await totals()).wallets,0);
    await call('logout');
    cookie=session;
    assert.equal((await call('review')).status,401);
  }
  masterWeight=0;
  const signature=sign(await challenge(true));
  assert.equal((await call('login',{signature})).status,200);
  const inactive=await (await call('review')).json();
  assert.equal(inactive.active,false);
  assert.equal(inactive.payments,null);
  assert.deepEqual(await totals(),{wallets:1,reviews:2});
});

test('every published clip goes through the Worker range handler',async()=>{
  const {default:config}=await import('../cloudflare.config.ts');
  const {files}=await import('./site.mjs');
  const routes=config.worker.assets.runWorkerFirst;
  const ASSETS={fetch:async()=>new Response('abcdef')};
  const clips=files.filter(name=>/\.(mp4|webm)$/.test(name));
  assert.ok(clips.includes('afterlight-payroll.webm'));
  for(const name of clips){
    const path='/'+name;
    assert.ok(routes.some(p=>p.endsWith('*')?path.startsWith(p.slice(0,-1)):path===p),path);
    const response=await worker.fetch(new Request('https://example.org'+path,{headers:{Range:'bytes=2-3'}}),{ASSETS});
    assert.equal(response.status,206,path);
    assert.equal(await response.text(),'cd');
  }
});
