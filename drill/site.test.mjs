import {createHash} from 'node:crypto';
import {integrity} from '../web/sdk.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {files,page,policy,routes,vendor,web} from './site.mjs';

test('hosted pages use only published assets, routes and anchors',()=>{
  for(const file of files)assert.ok(existsSync(new URL(file,web)),file);
  for(const file of files.filter(name=>name.endsWith('.css'))){
    const css=readFileSync(new URL(file,web),'utf8');
    for(const [,asset] of css.matchAll(/url\(\s*['"]?\/([^'")\s]+)['"]?\s*\)/g))
      assert.ok(files.includes(asset),file+' references unpublished '+asset);
  }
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
        if(dest==='/demo'&&['#challenge','#lifeboat'].includes(url.hash))continue; // Demo modes exercised in scripts/browser-test.mjs.
        if(url.hash&&!['#example','#start-drill','#rejected','#practice-000'].includes(url.hash))
          assert.ok(page(dest,true).includes('id="'+url.hash.slice(1)+'"'),href);
      } else assert.ok(files.includes(name)||vendor.has(name)||name==='report.json'||name==='afterlight-relay.txt',href);
    }
  }
  assert.ok(policy.includes("frame-ancestors 'none'"));
});
test('the freeze drill signs for testnet',()=>{
  const network=readFileSync(new URL('network.mjs',web),'utf8');
  assert.match(network,/networkPassphrase:Networks.TESTNET/);
});

test('public reads and sample pages avoid signing code and the lazy loader pins its exact bytes',()=>{
  const hash=createHash('sha384').update(readFileSync(vendor.get('stellar-sdk.js'))).digest('base64');
  assert.equal(integrity,'sha384-'+hash);
  for(const path of routes.keys())assert.doesNotMatch(page(path,true),/<script[^>]+src="\/stellar-sdk\.js"/);
  for(const file of ['network.mjs','rehearsal.mjs','policy.mjs','lookup.js','demo.js','handover.mjs','receipt.mjs']){
    const code=readFileSync(new URL(file,web),'utf8');
    assert.doesNotMatch(code,/Networks\.PUBLIC|\.secret\(|\.rawSecretKey\(|localStorage|sessionStorage/);
  }
});

test('the landing page opens a dedicated demo with a challenge and proof',()=>{
  const home=page('/',true);
  const demo=page('/demo',true);
  for(const html of [home,demo]){
    assert.equal([...html.matchAll(/<h1\b/g)].length,1);
    assert.doesNotMatch(html,/<iframe|<script[^>]+(?:desk|review|tour)\.js|@@/);
    assert.match(html,/testnet/i);
  }
  assert.match(home,/<a\b[^>]*href="\/demo"/);
  assert.match(demo,/<button\b[^>]*id="advance"/);
  assert.match(demo,/<a\b[^>]*href="\/demo#challenge"/);
  assert.match(demo,/<a\b[^>]*href="\/demo#lifeboat"/);
  assert.match(demo,/<button\b[^>]*id="beginRescue"/);
  assert.match(demo,/<input\b[^>]*id="amount"/);
  assert.match(demo,/id="proof"/);
  for(const [,src] of (home+demo).matchAll(/data-(?:src|phone)="\/([^"]+)"/g)){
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
  const users=files.filter(f=>/\.m?js$/.test(f)&&readFileSync(new URL(f,web),'utf8').includes('wallet-return.mjs')&&f!=='wallet.mjs');
  assert.deepEqual(users,['protect.js'],'Only the Testnet exercise may ask a wallet for a payment');
  for(const name of ['network.mjs','rehearsal.mjs','demo.js','handover.mjs']){
    const code=readFileSync(new URL(name,web),'utf8');
    assert.doesNotMatch(code,/wallet\.mjs|window\.postMessage|signedBlob/);
  }
});

test('every module and worker a page script loads is published',()=>{
  const seen=new Set(),queue=[];
  for(const path of routes.keys()){
    for(const [,name] of page(path,true).matchAll(/<script\b[^>]*\bsrc="\/([^"]+)"/g))queue.push(name);
  }
  while(queue.length){
    const name=queue.pop();
    if(seen.has(name))continue;
    seen.add(name);
    // Dedicated workers import the same pinned SDK that the lazy loader uses.
    if(vendor.has(name)){
      assert.ok(existsSync(vendor.get(name)),name+' is missing');
      continue;
    }
    assert.ok(files.includes(name),name+' is not published');
    const code=readFileSync(new URL(name,web),'utf8');
    for(const [,dep] of code.matchAll(/(?:from\s*|import\s*(?:\(\s*)?|new Worker\(\s*new URL\(\s*)['"]\.\/([\w.-]+\.m?js)['"]/g))queue.push(dep);
  }
  for(const name of ['lookup.js','demo.js','handover.mjs','receipt.mjs','compiler-worker.mjs','remedy.mjs','drills.mjs'])
    assert.ok(seen.has(name),name+' is unreachable');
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
