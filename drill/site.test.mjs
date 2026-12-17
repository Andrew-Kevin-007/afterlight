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
    for(const [,href] of html.matchAll(/(?:href|src)="([^"]+)"/g)){
      const url=new URL(href,'https://afterlight.invalid'+path);
      if(url.host!=='afterlight.invalid')continue;
      const dest=url.pathname;
      const name=dest.slice(1);
      if(routes.has(dest)){
        if(url.hash&&!['#example','#start-drill'].includes(url.hash))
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
