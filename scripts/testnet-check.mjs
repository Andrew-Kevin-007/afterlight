// Same public pages as a judge sees. Check archived results with HTTPS blocked
// locally, then optionally fetch public Stellar transactions without signing.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';
const published=process.argv.includes('--production');
const live=process.argv.includes('--verify');
await withPreview(async({attach,send,js,errors},origin)=>{
  await attach();
  if(published){
    origin='https://afterlight-stellar.afterlight-stellar.workers.dev';
    await send('Network.setBlockedURLs',{urls:['https://*.stellar.org/*']});
  }
  async function wait(condition,ms=25000){
    const end=Date.now()+ms;
    do{
      if(await js(condition))return;
      await delay(100);
    }while(Date.now()<end);
    throw Error('Timed out at '+condition+' '+errors.join(', '));
  }
  const open=async path=>{
    await send('Page.navigate',{url:origin+path});
    // Cloudflare canonicalizes directory routes with a trailing slash.
    const directory=new URL(path,origin);
    directory.pathname+='/';
    await wait(JSON.stringify([origin+path,directory.href])+'.includes(location.href)&&document.readyState==="complete"');
  };
  async function layout(path,width){
    await send('Emulation.setDeviceMetricsOverride',{width,height:820,mobile:width<=390,deviceScaleFactor:1});
    await js('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>r(true))))');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),path+' overflow '+width);
  }
  await open('/testnet');
  await wait('document.querySelector("#saved:enabled")');
  await js('document.getElementById("saved").click()');
  await wait('document.querySelector("#localResult[data-matched=true]")',45000);
  assert.match(await js('document.getElementById("localResult").textContent'),/32 of 32/);
  assert.equal(await js('typeof StellarSdk'),'undefined');
  if(live)await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  for(const [id,count] of Object.entries({payroll:14,standalone:1,registry:8,agent:7,race:2})){
    await js('document.getElementById("'+id+'").click()');
    await wait('document.querySelectorAll("#txList li details").length==='+count);
    assert.equal(await js('document.querySelectorAll("#txList li dd").length>='+count*4),true);
    await js('document.querySelector("#txList details").open=true');
    for(const width of [320,390,768,1024,1440])await layout(id,width);
    if(live){
      await js('document.querySelector("#online").click()');
      await wait('!document.getElementById("online").disabled',120000);
      const status=await js('document.getElementById("onlineResult").textContent');
      assert.match(status,/Stellar matched/);
      console.log(id,status);
    }
  }
  await send('Network.setBlockedURLs',{urls:['https://*.stellar.org/*']});
  for(const id of ['agentRun','registryRun','reimport','consent','evidence']){
    await open('/incident#'+id);
    await wait('!!document.querySelector("#'+id+(id==='reimport'?' details':'')+'[open]")');
    for(const width of [320,390,768,1440])await layout(id,width);
    assert.equal(await js('typeof StellarSdk'),'undefined');
  }
  await open('/incident?step=2#exercise');
  await wait('document.getElementById("flex")?.textContent==="0 XLM"');
  await js('document.getElementById("jump").selectedIndex=6;document.getElementById("jump").dispatchEvent(new Event("change"))');
  assert.equal(await js('document.getElementById("balance").textContent'),'688');
  assert.equal(await js('typeof StellarSdk'),'undefined');
  assert.deepEqual(errors,[]);
  console.log('All five archived checks, proof inspector, direct links, step selection and screen sizes passed.');
},live?660000:120000);
