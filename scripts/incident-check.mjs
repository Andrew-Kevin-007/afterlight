import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

const live=process.argv.includes('--testnet');
const verify=process.argv.includes('--verify');
const capture=process.argv.includes('--capture');
const production=process.argv.includes('--production');
if(production&&live)throw Error('Use a local build for fresh Testnet payments.');
if(capture)mkdirSync('out/incident',{recursive:true});
await withPreview(async({send,attach,js,errors,httpFailures},url)=>{
  if(production)url='https://afterlight-stellar.afterlight-stellar.workers.dev';
  await attach();
  if(verify||live||production)await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  const wait=async(condition,limit=30000)=>{
    const end=Date.now()+limit;
    while(Date.now()<end){
      if(await js(condition))return;
      await sleep(200);
    }
    throw Error('Timed out waiting for '+condition+' '+await js('document.querySelector("#status")?.textContent')+' '+errors.join(','));
  };
  const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
  const size=width=>send('Emulation.setDeviceMetricsOverride',{width,height:1080,mobile:false,deviceScaleFactor:1});
  async function shot(name){
    if(!capture)return;
    await sleep(320);
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    writeFileSync('out/incident/'+name+'.png',Buffer.from(data,'base64'));
  }
  await size(1440);
  await send('Page.navigate',{url:url+'/incident'});
  await wait('document.querySelector("#advance:enabled")?.checkVisibility()');
  await js('document.fonts.ready.then(()=>true)');
  assert.equal(await js('typeof StellarSdk'),'undefined');
  for(const w of [320,390,768,1024,1440]){
    await size(w);
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'Overflow at '+w);
    if(w===390)await shot('mobile');
  }
  if(verify){
    await click('verify');
    await wait('!document.getElementById("verify").disabled',100000);
    assert.match(await js('document.getElementById("status").textContent'),/14 records matched/);
    console.log('14 records matched on Testnet.');
  }
  if(live){
    await js('document.getElementById("consent").open=true');
    await click('begin');
    await wait('!document.getElementById("advance").disabled || document.getElementById("stage").textContent.includes("No verdict")',240000);
  }
  const steps=live?[0,1,3,4,5,6]:[0,1,2,3,4,5,6];
  for(const i of steps){
    await wait('document.getElementById("chapter").textContent.startsWith("0'+(i+1)+'") && !document.getElementById("advance").disabled',live?220000:1500);
    const current=await js('["stage","balance","flex","reserve","height"].map(id=>document.getElementById(id).textContent)');
    console.log(current.join(' · '));
    assert.deepEqual(current.slice(1,4),[String([839,839,689,689,689,689,688][i]),[89,0,0,0,89,89,88][i]+' XLM',(i<2?150:0)+' XLM']);
    await shot(i);
    if(i<6)await click('advance');
  }
  if(live){
    await click('advance');
    await wait('document.getElementById("status").textContent.includes("records matched")',100000);
    console.log(await js('document.getElementById("status").textContent'));
  }
  if(verify){
    for(const id of ['standalone','registry','agent']){
      const selector='#'+id+' .check';
      await js('document.querySelector("'+selector+' button").click()');
      await wait('!document.querySelector("'+selector+' button").disabled',90000);
      const [matched,summary]=await js('Array.from(document.querySelectorAll("'+selector+' output"),e=>[e.dataset.matched,e.firstChild.textContent])[0]');
      console.log(id,summary);
      assert.equal(matched,'true');
      await js('document.querySelector("#'+id+'").scrollIntoView()');
      await shot(id);
    }
  }
  if(live){
    // The deliberate old-key refusal is checked as tx_bad_auth by submitClassic.
    assert.deepEqual(httpFailures,[{status:400,submission:true}]);
    assert.ok(errors.length<=1&&errors.every(e=>e==='network error'));
    assert.ok(await js('document.getElementById("log").textContent.includes("refused before inclusion")'));
  }else assert.deepEqual(errors,[]);
},live?660000:400000);
