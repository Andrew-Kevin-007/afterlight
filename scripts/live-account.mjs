// Drives the published UI in an isolated browser. Never collect secrets or request bodies.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

if (process.argv.slice(2).join(' ') !== '--testnet') throw Error('Pass --testnet for a disposable live challenge.');
await withPreview(async (client,url)=>{
  await client.attach();
  const {js,send,errors}=client;
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
  await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await send('Page.navigate',{url:url+'/protect'});
  const deadline=Date.now()+360000;
  let steps=0;
  while (Date.now()<deadline) {
    await pause(400);
    const state = await js(`(()=>{
      const byId=id=>document.getElementById(id);
      const b=byId('go');
      if(!b)return null;
      const message=byId('progress');
      return {ready:!b.disabled&&!b.hidden,stored:!!(localStorage.length||sessionStorage.length),
        exposed:/\\bS[A-Z2-7]{55}\\b/.test(document.body.innerText),
        status:message.getAttribute('role'),error:message.getAttribute('role')==='alert'?message.textContent.slice(0,120):'',
        balance:byId('value').innerText,done:b.hidden&&!byId('restart').hidden,
        links:document.querySelectorAll('#activity a').length};
    })()`);
    if(!state)continue;
    assert.ok(!state.stored&&!state.exposed);
    assert.ok(!errors.includes('script exception'));
    if(state.status==='alert')throw Error('Stopped after '+steps+' steps. '+state.error);
    if(state.done){
      assert.equal(steps,9);
      assert.equal(state.links,11);
      assert.equal(state.balance,'88');
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
      assert.match(await js("document.querySelector('#proofData').textContent"),/One writable ledger entry/);
      console.log('Same-address recovery complete. Confirmed transaction links',state.links);
      return;
    }
    if(state.ready) {
      console.log('Step',++steps,'displayed',state.balance,'receipts',state.links);
      await js("document.getElementById('go').click()");
    }
  }
  throw Error('Testnet challenge timed out.');
},375000);
