// Two isolated browser profiles. Exchange only the public request and bound proof in memory.
import {withPreview} from './browser.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Requires --testnet');
async function wait(c,expression){
  console.log('Waiting for',expression);
  for(let i=0;i<500;i++){
    await delay(400);
    if(await c.js(expression))return;
    if(i===30)console.log(await c.js('document.getElementById("title")?.innerText'));
    if(await c.js('/Could not|Use a browser|Select the matching|failed to/i.test(document.querySelector("#progress")?.textContent)'))throw Error('Failed at '+expression);
  }
  throw Error('Timeout at '+expression);
}
async function setup(c,url,mode){
  if(mode!=='resume')await c.attach();
  else mode='receiver';
  await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await c.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
  await c.send('Page.navigate',{url:url+'/protect?jury='+mode});
  await wait(c,'!!document.querySelector("#go:enabled")');
  await c.js(`window.publicFile=null;
    const make=URL.createObjectURL.bind(URL);
    URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(t=>window.publicFile=t);return make(blob)};
    HTMLAnchorElement.prototype.click=function(){};`);
}
async function transfer(c,data){
  const d=JSON.parse(data);
  assert.equal(d.format,'afterlight-payroll-pair-v1');
  assert.ok(Object.keys(d).every(k=>['format','network','key','owner','contract','proof'].includes(k)));
  await c.js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(data)}],"pair.json"));
    const input=document.querySelector("#pairFile");input.files=dt.files;input.dispatchEvent(new Event("change"))})()`);
  await wait(c,'document.querySelector("#pairAction").checkVisibility()');
}
await withPreview(async(b,url)=>{
  await setup(b,url,'receiver');
  await b.js('document.querySelector("#rememberKey").click();document.querySelector("#go").click()');
  await wait(b,'!!window.publicFile');
  const request=await b.js('window.publicFile');
  await b.send('Page.navigate',{url:'about:blank'});
  await delay(400);
  await setup(b,url,'resume');
  await wait(b,'document.querySelector("#go").textContent==="Resume saved request"');
  await b.js('document.querySelector("#go").click()');
  await wait(b,'!!window.publicFile');
  assert.equal(await b.js('window.publicFile'),request);
  console.log('Restored the saved request after navigation.');
  let packet;
  await withPreview(async(a,u)=>{
    await setup(a,u,'payroll');
    for(let i=0;i<5;i++){
      await wait(a,'!!document.querySelector("#go:enabled")');
      await a.js('document.querySelector("#go").click()');
    }
    await wait(a,'document.querySelector("#transfer").checkVisibility()');
    assert.equal(await a.js('document.querySelector("#go").textContent'),'Recover the account');
    await transfer(a,await b.js('window.publicFile'));
    const code='document.querySelector("#pairFingerprint").textContent';
    assert.equal(await a.js(code),await b.js(code));
    await a.js('document.querySelector("#confirmPair").click();document.querySelector("#pairAction").click()');
    await wait(a,'!!window.publicFile');
    packet=await a.js('window.publicFile');
  },280000);
  console.log('Original browser closed.');
  await transfer(b,packet);
  await b.js('document.querySelector("#pairAction").click()');
  await wait(b,'document.getElementById("title").textContent==="Control restored."');
  assert.equal(await b.js('document.querySelectorAll("#activity a").length'),5);
  assert.ok(await b.js('document.documentElement.scrollWidth<=innerWidth'));
  console.log('Second browser completed recovery with five confirmed transactions.');
},500000);
