import {test} from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter,once } from 'node:events';
import { dashboard } from './server.mjs';

test('only a same-origin console request can launch a single fixed drill',async t=>{
  const child = new EventEmitter();
  let launches=0;
  const server=dashboard(()=>{launches++;return child;}).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const get=path=>fetch(origin+path);
  const run=(headers,body)=>fetch(origin+'/api/run',{method:'POST',headers,body});
  const headers={origin,'x-afterlight':'drill'};
  for(const path of ['/','/docs','/support','/review','/review/','/review.js','/review.css','/rehearsal.mjs','/policy.mjs','/dashboard','/drill','/drill/','/wallet.mjs','/style.css','/mark.svg','/desk.js','/tour.js','/icons.svg','/wallpaper.webp','/workspace.css']) {
    const res=await get(path);
    assert.equal(res.status,200);
    assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }
  const range=value=>fetch(origin+'/access.webm',{headers:{Range:value}});
  const first=await range('bytes=0-3');
  assert.equal(first.status,206);
  assert.equal(first.headers.get('content-type'),'video/webm');
  assert.equal(Buffer.from(await first.arrayBuffer()).readUInt32BE(0),0x1a45dfa3);
  assert.match(first.headers.get('content-range'),/^bytes 0-3\/\d+$/);
  const last=await range('bytes=-8');
  assert.equal(last.headers.get('content-length'),'8');
  assert.equal((await range('bytes=5-1')).status,416);
  const verify=(id,headers)=>fetch(origin+'/api/verify/'+id,{method:'POST',headers});
  assert.equal((await verify('example',{origin})).status,403);
  assert.equal((await verify('..%2Fpackage.json',headers)).status,404);
  if ((await (await get('/api/state')).json()).runnable) {
    assert.deepEqual(await (await verify('example',headers)).json(),{archive:true});
  }
  const example=await (await get('/api/report/example')).json();
  const landing=await (await get('/')).text();
  const total=accounts=>accounts.reduce((sum,a)=>sum+Number(a.LFUND),0);
  const values=[total(example.before),total(example.after),example.transactions.filter(t=>t.result==='success').length];
  assert.deepEqual([...landing.matchAll(/<dd data-report="\w+">([\d,]+)<\/dd>/g)].map(m=>m[1]),values.map(n=>n.toLocaleString('en-US')));
  assert.ok(landing.includes('href="/dashboard"'));
  assert.doesNotMatch(landing,/desk\.js|<iframe|class="preview"/);
  assert.equal((await get('/api/report/..%2Fpackage.json')).status,404);
  assert.equal((await get('/.git/config')).status,404);
  assert.equal((await run({origin})).status,403);
  assert.equal((await run({...headers,origin:'https://example.org'})).status,403);
  assert.equal((await run(headers,'custom args')).status,403);
  assert.equal(launches,0);
  assert.equal((await run(headers)).status,202);
  assert.equal((await run(headers)).status,409);
  child.emit('message',{event:{step:'Setup',result:'success'}});
  assert.equal((await (await get('/api/state')).json()).active.transactions[0].step,'Setup');
  child.emit('close',1);
  assert.equal((await (await get('/api/state')).json()).last.failed,true);
  assert.equal((await run(headers)).status,429);
  assert.equal(launches,1);
});
