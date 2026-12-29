import {mkdtempDisposableSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {withPreview} from './browser.mjs';
if(process.argv[2]!=='--testnet')throw Error('Pass --testnet for fresh disposable transactions.');
await withPreview(async({attach,send,js,httpFailures,errors},origin)=>{
  await attach();
  await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  const url=origin+'/incident?live=1#linked';
  await send('Page.navigate',{url});
  const wait=async condition=>{
    for(let n=0;n<360;n++){
      if(await js(condition))return;
      await pause(1000);
    }
    throw Error('Timeout '+condition+' '+errors.join(','));
  };
  await wait('document.querySelector("#linked:not([hidden])")');
  const state=()=>js('document.getElementById("linkedState").textContent');
  async function act(selector){
    await js('document.querySelector('+JSON.stringify(selector)+').click()');
    await wait('!document.getElementById("linkedRefresh").disabled');
    const status=await js('document.getElementById("linkedStatus").textContent');
    console.log(status,(await state()).split('\n')[0]);
    if(status.startsWith('No verdict')){
      console.log(await js('[document.getElementById("linkedStatus").title,document.getElementById("linkedLog").innerText]'));
      throw Error('Unconfirmed');
    }
    return status;
  }
  await act('#linkedStart');
  assert.match(await act('#linkedRows button'),/One transfer/);
  await act('#linkedRecovery');
  assert.match(await state(),/Flexible spending 0 test/);
  using folder=mkdtempDisposableSync(join(tmpdir(),'afterlight-invoices-'));
  const path=join(folder.path,'afterlight-invoices.json');
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder.path});
  await js('document.getElementById("linkedDownload").click()');
  for(let i=0;i<100&&!existsSync(path);i++)await pause(100);
  const file=readFileSync(path,'utf8');
  assert.equal(JSON.parse(file).format,'afterlight-linked-v1');
  console.log('Invoice file size',file.length);
  const publicRef=JSON.parse(file);
  delete publicRef.events;
  console.log('Public invoice reference',JSON.stringify(publicRef));
  await withPreview(async c=>{
    await c.attach();
    await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
    await c.send('Page.navigate',{url});
    for(let i=0;i<120&&!await c.js('!!document.querySelector("#linked:not([hidden])")');i++)await pause(500);
    await c.js('(()=>{const transfer=new DataTransfer();transfer.items.add(new File(['+JSON.stringify(file)+'],"public.json"));const field=document.getElementById("linkedFile");field.files=transfer.files;field.dispatchEvent(new Event("change"));})()');
    async function result(){
      for(let i=0;i<180;i++){
        if(await c.js('!document.getElementById("linkedRefresh").disabled'))return c.js('document.getElementById("linkedStatus").textContent');
        await pause(1000);
      }
      throw Error('Relay timeout');
    }
    const verdict=await result();
    if(!verdict.includes('Public terms matched'))console.log(file.length,await c.js('document.getElementById("linkedStatus").title'),c.httpFailures,c.errors);
    assert.match(verdict,/Public terms matched/);
    assert.ok(await c.js('document.getElementById("linkedRecovery").hidden'));
    for(const [i,expected] of [[1,/One transfer/],[0,/Zero transfers/]]){
      await c.js('document.querySelectorAll("#linkedRows button")['+i+'].click()');
      const status=await result();
      console.log('Second browser',status);
      assert.match(status,expected);
    }
    assert.deepEqual(c.errors,[]);
  },450000);
  await act('#linkedRefresh');
  assert.equal(await js('document.querySelectorAll("#linkedRows button")[1].textContent.includes("Paid")'),true);
  await act('#linkedRecovery');
  assert.match(await state(),/Flexible spending 100 test/);
  assert.match(await act('#linkedRows button:last-child'),/One transfer/);
  assert.match(await act('#linkedReconcile'),/3 closed invoices matched/);
  assert.equal(await js('document.querySelectorAll("#linkedTransfers a").length'),3);
  assert.deepEqual(httpFailures,[{status:400,submission:true}]);
  assert.ok(errors.length<=1&&errors.every(e=>e==='network error'));
},1000000);
