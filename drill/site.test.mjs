import {createHash} from 'node:crypto';
import {integrity} from '../web/sdk.mjs';
import {sdk} from './site.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {files,page,policy,routes,vendor,web} from './site.mjs';
import {frames} from './frames.mjs';

test('hosted pages use only published assets, routes and anchors',()=>{
  for(const file of files)assert.ok(existsSync(new URL(file,web)),file);
  for(const path of routes.keys()){
    const html=page(path,true);
    assert.match(html,/data-mode="static"/);
    assert.doesNotMatch(html,/@@|<iframe|\/api\/|<script[^>]*>[^<]+/);
    for(const [,href] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)){
      const url=new URL(href,'https://afterlight.invalid'+path);
      if(url.host!=='afterlight.invalid')continue;
      const dest=url.pathname;
      const name=dest.slice(1);
      if(routes.has(dest)){
        if(url.hash&&!['#example','#start-drill','#rejected','#practice-000'].includes(url.hash))
          assert.ok(page(dest,true).includes('id="'+url.hash.slice(1)+'"'),href);
      } else assert.ok(files.includes(name)||vendor.has(name)||name==='report.json',href);
    }
  }
  assert.ok(policy.includes("frame-ancestors 'none'"));
});
test('hosted code has no wallet connection, mainnet signing or storage of drill seeds',()=>{
  const network=readFileSync(new URL('network.mjs',web),'utf8');
  assert.doesNotMatch(network,/Networks\.PUBLIC|\.secret\(|\.rawSecretKey\(|localStorage|sessionStorage/);
  assert.match(network,/networkPassphrase:Networks.TESTNET/);
});

test('public reads and sample pages avoid signing code and the lazy loader pins its exact bytes',()=>{
  const hash=createHash('sha384').update(readFileSync(new URL(vendor.get('stellar-sdk.js'),sdk))).digest('base64');
  assert.equal(integrity,'sha384-'+hash);
  for(const path of routes.keys())assert.doesNotMatch(page(path,true),/<script[^>]+src="\/stellar-sdk\.js"/);
  for(const file of ['network.mjs','rehearsal.mjs','policy.mjs']){
    const code=readFileSync(new URL(file,web),'utf8');
    assert.doesNotMatch(code,/Networks\.PUBLIC|\.secret\(|\.rawSecretKey\(|localStorage|sessionStorage/);
  }
});

test('landing page fills every frame and publishes the films it plays',()=>{
  const home=page('/',true);
  assert.doesNotMatch(home,/<iframe|<script[^>]+(?:desk|review)\.js|@@/);
  for(const id of frames.keys())
    assert.ok(home.includes('data-frame="'+id+'"')||home.includes('"/frames/'+id)||frames.get(id).fallback&&home.includes('"/'+frames.get(id).fallback.still+'"'),id+' is not on the page');
  for(const [,src] of home.matchAll(/<img src="\/([^"]+)"/g))assert.ok(files.includes(src),src+' is not published');
  for(const [,src] of home.matchAll(/data-(?:src|phone)="\/([^"]+)"/g)){
    assert.ok(files.includes(src),src+' is not published');
    const video=readFileSync(new URL(src,web));
    if(src.endsWith('.webm'))assert.equal(video.readUInt32BE(0),0x1a45dfa3);
  }
});

test('wallet checks are message-only and independent from testnet signing',()=>{
  const bridge=readFileSync(new URL('wallet.mjs',web),'utf8');
  assert.doesNotMatch(bridge,/SUBMIT_TRANSACTION|AUTH_ENTRY|localStorage|sessionStorage|fetch\(|signTransaction|\.secret\(/);
  assert.ok(bridge.includes('verifyMessage(message,bytes)'));
  assert.ok(bridge.includes('event.origin!==location.origin'));
  assert.ok(bridge.includes('window.top!==window'));
  for(const name of ['network.mjs','rehearsal.mjs']){
    const code=readFileSync(new URL(name,web),'utf8');
    assert.doesNotMatch(code,/wallet\.mjs|window\.postMessage|signedBlob/);
  }
});

test('every module and worker a page script loads is published',()=>{
  const seen=new Set(),queue=['review.js','desk.js','tour.js','site.js'];
  while(queue.length){
    const name=queue.pop();
    if(seen.has(name))continue;
    seen.add(name);
    assert.ok(files.includes(name),name+' is not published');
    const code=readFileSync(new URL(name,web),'utf8');
    for(const [,dep] of code.matchAll(/(?:from\s*|import\s*\(\s*|new Worker\(\s*new URL\(\s*)'\.\/([\w.-]+\.m?js)'/g))queue.push(dep);
  }
  assert.ok(seen.has('compiler-worker.mjs')&&seen.has('remedy.mjs')&&seen.has('drills.mjs'));
});

test('compiler worker answers each request by id with compile, fixes and firewall results',async()=>{
  const {sample}=await import('../web/policy.mjs');
  const {compile}=await import('../web/compiler.mjs');
  const replies=[];
  globalThis.postMessage=reply=>replies.push(reply);
  globalThis.onmessage=null;
  try{
    await import('../web/compiler-worker.mjs');
    const snapshot=sample(),held=snapshot.keys.map(k=>k.key);
    const ask=(id,type,input)=>{globalThis.onmessage({data:{id,type,input}});return replies.at(-1);};
    const {id,result}=ask(7,'review',{snapshot,devices:[0,1,2],held});
    assert.equal(id,7);
    assert.deepEqual(result.report,compile(snapshot,[0,1,2]));
    assert.ok(result.fixes.length>=1&&result.fixes.length<=3);
    const after={...snapshot,limits:{...snapshot.limits,high_threshold:4}};
    assert.equal(ask(8,'check',{before:snapshot,after,devices:undefined,held}).result.verdict,'block');
    assert.deepEqual(ask(9,'check',{before:snapshot,after,devices:undefined,held:['GUNKNOWN']}),{id:9,error:'Unknown available signer.'});
    assert.deepEqual(ask(10,'sign',{}),{id:10,error:'Unknown request.'});
  }finally{
    delete globalThis.postMessage;
    delete globalThis.onmessage;
  }
});
