// No npm browser driver required. Use a temporary, isolated Chromium profile.
// Run node drill/build-site.mjs first. All Horizon reads here are fixtures.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {preview} from '../drill/preview.mjs';
import {sample} from '../web/policy.mjs';

const browser=[
  process.env.AFTERLIGHT_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium','/usr/bin/google-chrome',
].find(path=>path&&existsSync(path));
if(!browser)throw Error('Set AFTERLIGHT_BROWSER to a local Chromium, Chrome or Edge executable.');
if(!existsSync(new URL('../web/dist/review/index.html',import.meta.url)))throw Error('Build the static site first.');

// Chromium DevTools Protocol over anonymous pipes, without a debugging port.
function protocol(child){
  let id=0,buffer='',sessionId;
  const pending=new Map();
  const errors=[];
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const request={id:++id,method,params,sessionId};
      pending.set(id,{resolve,reject});
      child.stdio[3].write(JSON.stringify(request)+'\0');
    });
  }
  child.stdio[4].setEncoding('utf8').on('data',chunk=>{
    buffer+=chunk;
    let end;
    while((end=buffer.indexOf('\0'))!==-1){
      const message=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      if(message.method==='Runtime.exceptionThrown')errors.push('script exception');
      if(message.method==='Log.entryAdded'&&message.params.entry.level==='error')
        errors.push(message.params.entry.source+' error');
      const waiter=pending.get(message.id);
      if(!waiter)continue;
      pending.delete(message.id);
      if(message.error)waiter.reject(Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  child.once('exit',()=>{
    for(const waiter of pending.values())waiter.reject(Error('Browser closed during test.'));
    pending.clear();
  });
  async function attach(){
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true}));
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['https://*']});
    await send('Emulation.setScrollbarsHidden',{hidden:true});
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  }
  async function js(expression){
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error('Page evaluation failed: '+result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  return {send,attach,js,errors};
}

const example=sample();
const fixture={account_id:example.address,thresholds:example.limits,signers:example.keys,last_modified_ledger:100};
function intercept(account){
  const real=window.fetch;
  window.readCount=0;
  window.accountFixture=account;
  window.fetch=(input,options={})=>{
    const url=new URL(input,location.href);
    if(url.origin===location.origin)return real(input,options);
    window.readCount++;
    if(url.href!=='https://horizon.stellar.org/accounts/'+account.account_id||
        options.credentials!=='omit'||options.redirect!=='error'||options.method)throw Error('Unexpected network request.');
    return Promise.resolve(Response.json(account));
  };
}

async function exercise(client,origin){
  const {send,js,errors}=client;
  async function waitFor(expression){
    for(let i=0;i<150;i++){
      if(await js(expression))return;
      await delay(50);
    }
    throw Error('Timed out waiting for '+expression);
  }
  const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
  const text=id=>js('document.getElementById('+JSON.stringify(id)+').textContent');
  async function open(path){
    await send('Page.navigate',{url:origin+path});
    await waitFor('location.href==='+JSON.stringify(origin+path)+'&&document.readyState==="complete"&&!!document.querySelector("footer")');
    await js('document.fonts.ready.then(()=>true)');
  }
  await client.attach();
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+intercept.toString()+')('+JSON.stringify(fixture)+')'});
  for(const path of ['/','/review/','/dashboard','/docs/','/support']){
    await open(path);
    for(const width of [320,390,768,1024,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1});
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),path+' overflows at '+width);
    }
    assert.equal(await js('readCount'),0,'Unexpected outbound request from '+path);
    assert.equal(await js('typeof StellarSdk'),'undefined','Signing SDK loaded before consent');
    if(path==='/'){
      await click('moveKey');
      assert.match(await text('leftKeys'),/One key/);
      await click('moveKey');
      assert.match(await text('leftKeys'),/Two keys/);
    }
  }
  await open('/review#laptop');
  assert.match(await text('deviceSummary'),/2 devices/);
  assert.match(await text('headline'),/Neither/);
  await open('/review');
  assert.match(await text('headline'),/replace a key/);
  await click('try');
  assert.match(await text('mode'),/Trial/);
  assert.match(await text('headline'),/Both actions/);
  await click('pair');
  assert.match(await text('deviceSummary'),/2 devices/);
  assert.match(await text('window'),/No single/);
  assert.match(await text('headline'),/Exposed/);
  await click('state-1-lost');
  assert.equal(await js('document.getElementById("state-0-lost").checked'),true);
  await click('state-0-exposed');
  await js('const side=document.getElementById("side");side.value="exposed";side.dispatchEvent(new Event("change"))');
  await click('test');
  assert.match(await text('numbers'),/Exposed keys · 1, 1/);
  await click('cancel');
  await click('build');
  await js('const count=document.getElementById("keyCount");count.value=8;count.dispatchEvent(new Event("change"));document.querySelector("#weights input").value=5;document.querySelector("#policyForm .primary").click()');
  assert.match(await text('deviceSummary'),/8 keys/);
  await click('own');
  await js('const input=document.getElementById("address");input.value="secret marker";input.dispatchEvent(new Event("input"))');
  assert.equal(await js('input.value'),'');
  await click('read');
  assert.equal(await js('readCount'),0);
  await js('input.value=accountFixture.account_id');
  await click('read');
  await waitFor('!document.getElementById("work").hidden');
  assert.equal(await js('readCount'),1);
  assert.equal(await js('localStorage.length'),0);
  await click('state-1-exposed');
  await click('save');
  await click('keep');
  assert.doesNotMatch(await js('JSON.stringify(localStorage)'),/exposed|available|lost|Device/);
  await click('clear');
  await click('loadSaved');
  assert.equal(await js('readCount'),1);
  await js('accountFixture.last_modified_ledger++;accountFixture.signers[2].weight=2');
  await click('read');
  await waitFor('!document.getElementById("work").hidden');
  assert.match(await text('difference'),/weight changed from 1 to 2/);
  await click('forget');
  await click('clear');
  assert.equal(await js('localStorage.length'),0);
  await open('/dashboard#start-drill');
  await waitFor('document.querySelector("dialog").open');
  await click('cancel');
  assert.equal(await js('document.querySelectorAll("#steps button").length'),7);
  await js('document.querySelectorAll("#steps button")[4].click()');
  assert.match(await text('ledger'),/tx_bad_auth/);
  assert.equal(await js('document.querySelectorAll("#ledger a").length'),0);
  await js('document.querySelectorAll("#steps button")[3].click()');
  assert.match(await text('balance'),/1,000/);
  assert.equal(await js('document.querySelectorAll("#ledger a").length'),1);
  await js('document.querySelector("[data-panel=proof]").click()');
  assert.equal(await js('document.getElementById("proof").hidden'),false);
  assert.equal(await js('readCount'),0);
  assert.deepEqual(errors,[],'Uncaught browser or network errors');
  console.log('Passed five responsive pages, scenario changes, public read fixture, consent, comparison, erase and console.');
}

const server=preview().listen(0,'127.0.0.1');
await once(server,'listening');
const profile=mkdtempDisposableSync(join(tmpdir(),'afterlight-browser-'));
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
  '--remote-debugging-pipe','--user-data-dir='+profile.path],{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true});
const exit=once(child,'exit');
const timeout=setTimeout(()=>child.kill(),90000);
const client=protocol(child);
try{
  await exercise(client,'http://127.0.0.1:'+server.address().port);
}finally{
  server.close();
  if(child.exitCode===null&&child.signalCode===null)await client.send('Browser.close').catch(()=>{});
  await exit;
  clearTimeout(timeout);
  profile.remove();
}
