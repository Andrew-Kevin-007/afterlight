// Drives the published UI in an isolated browser. Never collect secrets or request bodies.
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

import {writeFileSync,mkdirSync} from 'node:fs';
const film=process.env.AFTERLIGHT_CAPTURE==='payroll';
const args=process.argv.slice(2).join(' ');
if (!['--testnet','--testnet --guard','--testnet --payroll','--testnet --independent'].includes(args)) throw Error('Pass --testnet for a disposable live challenge.');
const independent=args.endsWith('--independent');
const payroll=independent||args.endsWith('--payroll');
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
  const deadline=Date.now()+440000;
  let steps=0,cheated=false,collected=false;
  async function collectIndependently(){
    const path=await js("document.getElementById('collectB').getAttribute('href')");
    assert.match(path,/^\/payday#C[A-Z2-7]{55}\.G[A-Z2-7]{55}\.2$/);
    await withPreview(async recipient=>{
      await recipient.attach();
      await recipient.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
      await recipient.send('Page.navigate',{url:url+path});
      const until=Date.now()+85000;
      async function expectPage(expression){
        while(Date.now()<until){
          if(await recipient.js(expression))return;
          await pause(450);
        }
        throw Error('Recipient check timed out at '+expression);
      }
      await expectPage('document.querySelector("#collect")?.checkVisibility()');
      assert.equal(await recipient.js('document.getElementById("authority").textContent'),'Recovery in progress');
      assert.equal(await recipient.js('document.getElementById("flexible").textContent'),'0 XLM');
      await recipient.js('document.getElementById("collect").click()');
      await expectPage('document.getElementById("title").textContent==="150 XLM paid."');
      assert.ok(!recipient.errors.includes('script exception'));
    },95000);
    await js('document.getElementById("refreshBatch").click()');
    while(await js('document.getElementById("refreshBatch").disabled')&&Date.now()<deadline)await pause(400);
    assert.equal(await js('document.getElementById("ready").textContent'),'Paid independently');
    collected=true;
    console.log('Second browser collected B during recovery. Owner confirmed it.');
  }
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
      if(independent){
        // Capture only the public JSON that the user can download from the page.
        const file=await js(`(async()=>{
          const create=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;
          let receipt;
          try{
            URL.createObjectURL=blob=>{receipt=blob;return create.call(URL,blob)};
            HTMLAnchorElement.prototype.click=()=>{};
            document.getElementById('download').click();
            return await receipt.text();
          }finally{
            URL.createObjectURL=create;
            HTMLAnchorElement.prototype.click=click;
          }
        })()`);
        assert.ok(file.length<=32768&&!/\bS[A-Z2-7]{55}\b/.test(file));
        assert.equal(JSON.parse(file).complete,true);
        mkdirSync('out',{recursive:true});
        writeFileSync('out/independent.receipt.json',file+'\n');
      }
      assert.equal(state.links,independent?14:payroll?13:guard?7:11);
      assert.equal(state.balance,'88');
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
      if(!guard)assert.ok(cheated);
      if(!guard)assert.match(await js("document.querySelector('#proofData').textContent"),/One writable ledger entry/);
      assert.ok(await js("document.querySelector('#checkRun').checkVisibility()"));
      await js("document.querySelector('#checkRun').click()");
      while(await js("document.querySelector('#checkRun').disabled")&&Date.now()<deadline)await pause(400);
      assert.ok(await js("document.querySelector('#checkResult').textContent.startsWith('"+state.links+" transactions verified')"));
      if(independent){
        assert.ok(collected);
        assert.match(await js('document.getElementById("checkResult").textContent'),/B settled during recovery.*separate relay/);
        console.log(await js('Array.from(document.querySelectorAll("#activity a"),a=>a.href)'));
      }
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
      if(independent&&steps===6&&!collected)await collectIndependently();
      if(independent&&steps===0){
        // Exercise the optional public-address inputs with two disposable destinations.
        await js(`(async()=>{
          const {loadSdk}=await import('/sdk.mjs');
          await loadSdk();
          for(const id of ['staffA','staffB'])document.getElementById(id).value=StellarSdk.Keypair.random().publicKey();
        })()`);
      }
      await capture(steps);
      console.log('Step',++steps,'displayed',state.balance,'receipts',state.links);
      await js("document.getElementById('go').click()");
    }
  }
  throw Error('Testnet challenge timed out.');
},455000);
