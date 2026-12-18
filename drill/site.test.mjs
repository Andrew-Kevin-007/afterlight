import {createHash} from 'node:crypto';
import {integrity} from '../web/sdk.mjs';
import {sdk} from './site.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {files,page,policy,routes,vendor,web} from './site.mjs';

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
        if(url.hash&&!['#example','#start-drill','#rejected'].includes(url.hash))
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

test('landing page contains responsive recordings of both example workflows only',()=>{
  const home=page('/',true);
  assert.doesNotMatch(home,/<iframe|<script[^>]+(?:desk|review)\.js/);
  assert.deepEqual([...home.matchAll(/data-tour="([^"]+)"/g)].map(m=>m[1]),['access','freeze']);
  for(const tour of ['access','freeze']){
    for(const variant of ['','-phone']){
      const name=tour+variant;
      assert.ok(files.includes(name+'.webm'));
      const video=readFileSync(new URL(name+'.webm',web));
      assert.equal(video.readUInt32BE(0),0x1a45dfa3);
      assert.ok(video.includes('V_VP9'));
      assert.ok(home.includes('/'+name+'.webp'));
    }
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
