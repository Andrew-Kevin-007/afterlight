// Same public pages as a judge sees. Check archived results with HTTPS blocked
// locally, then optionally fetch public Stellar transactions without signing.
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';
const published=process.argv.includes('--production');
const live=process.argv.includes('--verify');
const write=process.argv.includes('--testnet');
if(write&&published)throw Error('Use the local build for fresh payments.');
await withPreview(async({attach,send,js,errors,httpFailures},origin)=>{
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
  await open('/incident?live=1#registryRun');
  await wait('document.querySelector(".incident.live:not([hidden]) #registryRun[open]")');
  assert.equal(await js('document.querySelectorAll("#model,#jump,#reimport,.check,#review").length'),0);
  assert.equal(await js('performance.getEntriesByType("resource").some(r=>/receipt[.]json|reimport[.]mjs|archive-data/.test(r.name))'),false);
  assert.equal(await js('document.querySelector(".vault").hidden'),true);
  for(const w of [320,390,768,1440])await layout('live review',w);
  const change=async(id,value)=>js('(()=>{const input=document.getElementById("'+id+'");input.value='+JSON.stringify(value)+';input.dispatchEvent(new Event("input",{bubbles:true}));return true})()');
  await wait('document.querySelector("#linked:not([hidden])")');
  await change('linkedIds','A,B,A');
  assert.equal(await js('document.getElementById("linkedStart").disabled'),true);
  await change('linkedIds','A,B,C');
  assert.match(await js('document.getElementById("linkedStart").textContent'),/6 test XLM/);
  await change('registryB','A');
  assert.equal(await js('document.getElementById("newRegistry").disabled'),true);
  await change('registryB','OPS-02');
  await change('registryAmount','2');
  assert.match(await js('document.getElementById("newRegistry").textContent'),/send 6 test XLM/);
  await change('payrollLink','invalid');
  await js('document.getElementById("readPayroll").click()');
  await wait('document.getElementById("auditStatus").textContent.includes("No verdict")');
  await change('payrollLink','');
  if(write){
    await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
    const click=id=>js('document.getElementById("'+id+'").click()');
    await click('newRegistry');
    await wait('document.querySelector("#registryRun output[data-matched=true]")||document.querySelector("#registryRun output")?.textContent.includes("Could not")',200000);
    const verdict=await js('document.querySelector("#registryRun output").textContent');
    console.log(verdict);
    assert.match(verdict,/6 XLM delivered/);
    await click('begin');
    await wait('document.getElementById("payrollLink").value.startsWith("http")||document.getElementById("stage").textContent.includes("No verdict")',200000);
    await click('readPayroll');
    await wait('!document.getElementById("readPayroll").disabled',60000);
    console.log(await js('document.getElementById("auditStatus").textContent'));
    assert.equal(await js('document.getElementById("auditFile").hidden'),false);
    assert.match(await js('document.getElementById("conditions").textContent'),/Invoice 2 · Unpaid/);
    for(const i of [2,4,5,6,7]){
      await click('advance');
      await wait('document.getElementById("chapter").textContent.startsWith("0'+i+'")&&!document.getElementById("advance").disabled',220000);
      console.log(await js('document.getElementById("stage").textContent'));
    }
    await click('advance');
    await wait('document.getElementById("status").textContent.includes("records matched")',100000);
    console.log(await js('document.getElementById("status").textContent'));
    // The disabled original signer must be refused before inclusion (tx_bad_auth).
    assert.deepEqual(httpFailures,[{status:400,submission:true}]);
    assert.ok(errors.length<=1&&errors.every(e=>e==='network error'));
    assert.ok(await js('document.getElementById("log").textContent.includes("refused before inclusion")'));
    return;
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
},write?1100000:live?660000:120000);
