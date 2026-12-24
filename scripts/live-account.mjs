// Drives the published UI in an isolated browser. Never collect secrets or request bodies.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

import {writeFileSync,mkdirSync} from 'node:fs';
const film=process.env.AFTERLIGHT_CAPTURE==='payroll';
const args=process.argv.slice(2).join(' ');
if (!['--testnet','--testnet --guard','--testnet --payroll'].includes(args)) throw Error('Pass --testnet for a disposable live challenge.');
const payroll=args.endsWith('--payroll');
if(film){assert.ok(payroll);mkdirSync('out/film',{recursive:true});}
const guard=args.endsWith('--guard');
await withPreview(async (client,url)=>{
  await client.attach();
  const {js,send,errors}=client;
  await send('Emulation.setDeviceMetricsOverride',{width:film?1440:390,height:film?940:844,mobile:!film,deviceScaleFactor:1});
  await send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await send('Page.navigate',{url:url+'/protect?jury='+(payroll?'payroll':guard?'1':'2')});
  async function capture(n){
    if(!film)return;
    await pause(950);
    assert.ok(!await js('/\\bS[A-Z2-7]{55}\\b/.test(document.body.innerText)'));
    const {data}=await send('Page.captureScreenshot',{format:'png'});
    writeFileSync('out/film/'+n+'.png',Buffer.from(data,'base64'));
  }
  const deadline=Date.now()+360000;
  let steps=0,cheated=false;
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
      assert.equal(steps,payroll?10:guard?6:9);
      assert.equal(state.links,payroll?13:guard?7:11);
      assert.equal(state.balance,'88');
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
      if(!guard)assert.ok(cheated);
      if(!guard)assert.match(await js("document.querySelector('#proofData').textContent"),/One writable ledger entry/);
      assert.ok(await js("document.querySelector('#checkRun').checkVisibility()"));
      await js("document.querySelector('#checkRun').click()");
      while(await js("document.querySelector('#checkRun').disabled")&&Date.now()<deadline)await pause(400);
      assert.ok(await js("document.querySelector('#checkResult').textContent.startsWith('"+state.links+" transactions verified')"));
      await capture(10);
      if(film){
        await js('document.getElementById("evidence").scrollIntoView()');
        await capture(11);
        console.log(await js('Array.from(document.querySelectorAll("#activity a"),a=>a.href)'));
      }
      console.log('Jury chapter complete. Verified transactions',state.links);
      return;
    }
    // The verifier accepts the visitor's proof and refuses a changed copy during the activation wait.
    if(!guard&&!cheated&&await js("document.querySelector('#cheat').checkVisibility()")){
      cheated=true;
      await js("document.querySelector('#forge').click()");
      while(await js("document.querySelector('#forge').disabled")&&Date.now()<deadline)await pause(400);
      const verdicts=await js("Array.from(document.querySelectorAll('#verdicts li'),li=>li.textContent)");
      assert.equal(verdicts[0],'Your proof: accepted');
      assert.match(verdicts[1],/^Byte [\d,]+ changed from [0-9a-f]{2} to [0-9a-f]{2}: refused$/);
      assert.match(await js("document.querySelector('#proofFacts').innerText"),/bytes[^]*seconds[^]*% of Stellar’s limit/);
      continue;
    }
    if(!guard&&await js("document.querySelector('#refusals').checkVisibility()"))
      assert.equal(await js("document.querySelectorAll('#refusals a[href*=\"/tx/\"]').length"),2);
    if(state.ready) {
      await capture(steps);
      console.log('Step',++steps,'displayed',state.balance,'receipts',state.links);
      await js("document.getElementById('go').click()");
    }
  }
  throw Error('Testnet challenge timed out.');
},375000);
