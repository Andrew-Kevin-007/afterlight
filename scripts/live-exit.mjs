import {withPreview} from './browser.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Requires --testnet');
async function open(c,url,part){
  await c.attach();
  await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await c.send('Page.navigate',{url:url+'/protect?jury='+part});
  await delay(900);
}
async function click(c,value=''){
  await c.js('document.querySelector("#exitInput").value='+JSON.stringify(value)+';document.querySelector("#go").click()');
  for(let n=0;n<350;n++){
    await delay(1000);
    const [done,message]=await c.js('[!document.querySelector("#go").disabled,document.querySelector("#progress").textContent]');
    if(done||n%30===0)console.log(message);
    if(done){
      console.log(await c.js('[...document.querySelectorAll("#activity a")].map(a=>a.href)'));
      assert.doesNotMatch(message,/Could not|Enter the/);
      return c.js('document.querySelector("#backupAddress").textContent');
    }
  }
  throw Error('Timed out');
}
await withPreview(async(b,url)=>{
  await open(b,url,'standby');
  const id=await click(b);
  assert.match(id,/^G[A-Z2-7]{55}$/);
  let code;
  await withPreview(async(a,u)=>{
    await open(a,u,'exit');
    code=await click(a,id);
  },150000);
  console.log('First profile destroyed.');
  await withPreview(async(c,u)=>{
    await open(c,u,'relay');
    await c.js('document.querySelector("#relayAddress").value='+JSON.stringify(id));
    await click(c,code);
    assert.equal(await c.js('document.querySelector("#title").textContent'),'Backup active.');
    assert.equal(await c.js('document.querySelectorAll("#activity a").length'),1);
    assert.equal(await c.js('indexedDB.databases().then(d=>d.length)'),0);
  },365000);
  console.log('Fresh profile activated the signer without storing a key.');
  await b.send('Page.reload',{ignoreCache:true});
  await delay(1000);
  assert.equal(await click(b),id);
  await click(b,code);
  assert.equal(await b.js('document.querySelector("#title").textContent'),'Standby signer active.');
  assert.equal(await b.js('document.querySelectorAll("#activity a").length'),1);
},570000);
