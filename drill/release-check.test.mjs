import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkDeployment,deploymentOrigin} from './release-check.mjs';
import {headers,manifest} from './build-site.mjs';

test('release targets must be bare HTTPS origins',()=>{
  assert.equal(deploymentOrigin('https://example.org/'),'https://example.org');
  for(const url of ['http://example.org','https://name@example.org','https://example.org/docs',
    'https://example.org/?key=example','https://example.org/#part']){
    assert.throws(()=>deploymentOrigin(url));
  }
});

const origin='https://example.org';
const pages=manifest();
const html=(body,extra={})=>new Response(body,{headers:{...headers,'Content-Type':'text/html',...extra}});
const servePage=url=>{
  const path=new URL(url).pathname.replace(/\/$/,'');
  const bytes=pages.get(path.slice(1)+(path?'/':'')+'index.html');
  assert.ok(bytes,'Unexpected page '+path);
  return html(bytes);
};

test('release checks fail on substituted HTML, lost headers or the wrong media type',async()=>{
  const home=pages.get('index.html');
  for(const [body,extra,error] of [
    ['changed',{},/Content mismatch/],
    [home.subarray(0,-1),{},/Truncated/],
    [home,{'Content-Security-Policy':"default-src *"},/Content-Security-Policy/],
    [home,{'Content-Type':'text/plain'},/media type/],
  ])await assert.rejects(checkDeployment(origin,async()=>html(body,extra)),error);
});

test('the verifier only follows a same-origin trailing slash change',async()=>{
  for(const location of ['https://other.example/review/','/dashboard/','/review/?code=value','/review/']){
    let followed=false;
    const serve=async(url,options)=>{
      assert.equal(options.redirect,'manual');
      assert.equal(options.credentials,'omit');
      if(url===origin+'/review')return new Response(null,{status:308,headers:{Location:location}});
      if(url!==origin+'/review/')return servePage(url);
      followed=true;
      return new Response(null,{status:503});
    };
    const safe=location==='/review/';
    await assert.rejects(checkDeployment(origin,serve),safe?/503/:/Unexpected redirect/);
    assert.equal(followed,safe);
  }
});

test('the release check rejects a home-page fallback on either demo URL',async()=>{
  for(const path of ['/demo','/demo/']){
    const serve=async url=>servePage(url===origin+path?origin+'/':url);
    await assert.rejects(checkDeployment(origin,serve),error=>error.message==='Content mismatch on '+path);
  }
});

// Streams bytes in chunks with a pause between them; stalls forever after `stop` chunks.
const drip=(bytes,size,pause,stop=Infinity)=>{
  let offset=0,sent=0;
  return new ReadableStream({async pull(controller){
    if(sent++>=stop)return new Promise(()=>{});
    await new Promise(resolve=>setTimeout(resolve,pause));
    if(offset>=bytes.length)return controller.close();
    controller.enqueue(bytes.subarray(offset,offset+=size));
  }});
};

test('a slow body passes while it keeps sending, and a stalled one names its path',async()=>{
  const home=pages.get('index.html');
  const size=Math.ceil(home.length/6);
  const slow=async url=>url===origin+'/'?html(drip(home,size,15)):
    url===origin+'/review'?new Response(null,{status:503}):servePage(url);
  // Six chunks 15 ms apart outlast the 40 ms idle limit in total, but never between chunks.
  await assert.rejects(checkDeployment(origin,slow,{idle:40}),/Expected HTTP 200 on \/review, got 503/);
  const stalled=async()=>html(drip(home,size,1,2));
  await assert.rejects(checkDeployment(origin,stalled,{idle:40}),/^Error: No data for 40 ms on \/$/);
  await assert.rejects(checkDeployment(origin,()=>new Promise(()=>{}),{idle:40}),/^Error: No data for 40 ms on \/$/);
});

test('network failures name the path',async()=>{
  await assert.rejects(checkDeployment(origin,async()=>{throw TypeError('fetch failed');}),
    error=>error.message==='Request failed on /'&&error.cause.message==='fetch failed');
});

test('a host that trickles under the minimum rate fails even without an idle gap',async()=>{
  const home=pages.get('index.html');
  // One byte every 5 ms never trips the 40 ms idle limit but stays far below 16 kB/s.
  const trickle=async()=>html(drip(home,1,5));
  await assert.rejects(checkDeployment(origin,trickle,{idle:40}),/^Error: Below 16 kB\/s on \/$/);
});

test('a synchronous failure in the request function still names the path',async()=>{
  await assert.rejects(checkDeployment(origin,()=>{throw TypeError('bad');},{idle:40}),
    error=>error.message==='Request failed on /'&&error.cause.message==='bad');
});
