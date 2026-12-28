// Two isolated profiles, one public link. Close the original process and
// preview server completely before opening the standalone file.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
import {withPreview} from '../scripts/browser.mjs';
import * as sdk from '@stellar/stellar-sdk';
import {continuity} from '../portable/continuity.mjs';

const mode=process.argv.slice(2).join(' ');
if(!['--testnet','--smoke','--verify'].includes(mode))throw Error('Use --smoke, --verify or --testnet for a disposable live run.');
const live=mode==='--testnet';
const file=new URL('../out/afterlight-relay.html',import.meta.url).href;
let reference,receipt;

async function until(c,condition,seconds=90){
  const end=Date.now()+1000*seconds;
  while(Date.now()<end){
    if(await c.js(condition))return;
    assert.ok(!c.errors.includes('script exception'));
    if(await c.js('!!document.querySelector("#progress[role=alert],#status[role=alert]")'))
      throw Error('The live exercise did not confirm this step.');
    await pause(450);
  }
  throw Error('Timed out at '+condition);
}

if(live)await withPreview(async(c,url)=>{
  await c.attach();
  await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await c.send('Page.navigate',{url:url+'/protect?jury=payroll'});
  for(let n=0;n<6;n++){
    await until(c,'document.querySelector("#go:enabled")?.checkVisibility()',150);
    console.log('Operator step',n+1);
    await c.js('document.querySelector("#go").click()');
  }
  await until(c,'document.querySelector("#collectB")?.checkVisibility()',180);
  reference=await c.js('document.querySelector("#collectB").href');
  assert.match(reference,/^http:\/\/127\.0\.0\.1:\d+\/payday#C[A-Z2-7]{55}\.G[A-Z2-7]{55}\.2$/);
  console.log('Invoice B reference',reference.split('#')[1]);
},480000);

await withPreview(async c=>{
  await c.attach();
  if(live){
    console.log('Operator closed. Opening the independent HTML with local HTTP blocked.');
    await c.send('Network.setBlockedURLs',{urls:['http://*','https://*.workers.dev/*','https://horizon.stellar.org/*']});
  }else if(mode==='--verify'){
    await c.send('Network.setBlockedURLs',{urls:['http://*','https://*.workers.dev/*','https://horizon.stellar.org/*',
      'https://soroban-testnet.stellar.org/*','https://friendbot.stellar.org/*']});
  }
  await c.send('Page.navigate',{url:file});
  await until(c,'!!document.querySelector("#check:enabled")',20);
  assert.equal(await c.js("location.protocol"),'file:');
  assert.equal(await c.js("performance.getEntriesByType('resource').some(r=>r.name.startsWith('http'))"),false);
  for(const width of [320,390,1440]){
    await c.send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1});
    assert.equal(await c.js('document.documentElement.scrollWidth<=innerWidth'),true);
  }
  const enter=link=>c.js('document.querySelector("#link").value='+JSON.stringify(link)+';document.querySelector("#check").click()');
  if(mode==='--verify'){
    const saved=readFileSync(new URL('../web/standalone.receipt.json',import.meta.url),'utf8');
    await c.js(`(()=>{
      const file=document.getElementById("file"),data=new DataTransfer();
      data.items.add(new File([${JSON.stringify(saved)}],"receipt.json",{type:"application/json"}));
      file.files=data.files;
      file.dispatchEvent(new Event("change"));
    })()`);
    await until(c,'document.querySelector("#proof")?.checkVisibility()');
    assert.match(await c.js('document.querySelector("#proof").innerText'),/150 test XLM transferred/);
    assert.equal(await c.js('performance.getEntriesByType("resource").filter(r=>r.name.startsWith("http")).every(r=>new URL(r.name).hostname==="horizon-testnet.stellar.org")'),true);
    assert.deepEqual(c.errors,[]);
    console.log('Standalone receipt verified using Testnet Horizon only.');
    return;
  }
  if(!live){
    await enter('https://invalid.example/');
    assert.equal(await c.js('document.querySelector("#status").role'),'alert');
    assert.deepEqual(c.errors,[]);
    console.log('Standalone HTML loaded without network access and rejected an invalid link.');
    return;
  }
  await enter(reference);
  await until(c,'document.querySelector("#result button")?.checkVisibility()');
  assert.match(await c.js('document.querySelector("#result").innerText'),/Recovery in progress/);
  await c.js('document.querySelector("#result button").click()');
  await until(c,'document.querySelector("#proof button")?.checkVisibility()',160);
  receipt=await c.js(`(async()=>{
    const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
    let blob;
    try{
      URL.createObjectURL=b=>{blob=b;return create.call(URL,b)};
      HTMLAnchorElement.prototype.click=()=>{};
      document.querySelector('#proof button').click();
      return JSON.parse(await blob.text());
    }finally{URL.createObjectURL=create;HTMLAnchorElement.prototype.click=click}
  })()`);
  await enter(reference);
  await until(c,'document.querySelector("#result:not([hidden])")?.innerText.includes("Paid · no further transfer")');
  assert.equal(await c.js('!!document.querySelector("#result button")'),false);
  assert.equal(await c.js('performance.getEntriesByType("resource").filter(r=>r.name.startsWith("http")).every(r=>["soroban-testnet.stellar.org","friendbot.stellar.org"].includes(new URL(r.name).hostname))'),true);
},300000);

if(live){
  const check=continuity(sdk);
  const payment=await check.verify(receipt);
  const view=await check.read(reference,payment.ledger);
  assert.equal(view.rows[0].paid,true);
  assert.equal(view.rows[0].to,payment.to);
  assert.equal(view.contract,payment.contract);
  assert.equal(view.owner,payment.owner);
  assert.equal(payment.row,1);
  assert.equal(payment.amount,1500000000n);
  writeFileSync('out/portable-transfer.json',JSON.stringify(receipt,null,2)+'\n');
  console.log('Confirmed 150 test XLM to B on ledger',payment.ledger,payment.hash);
}
