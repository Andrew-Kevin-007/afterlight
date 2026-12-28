// End-to-end check of the public agent modules in a fresh Chromium profile.
import assert from 'node:assert/strict';
import {withPreview} from '../scripts/browser.mjs';

if(process.argv.length!==3||process.argv[2]!=='--testnet'){
  throw Error('Use node drill/agent-live-browser.mjs --testnet to create a disposable treasury.');
}

await withPreview(async(c,origin)=>{
  await c.attach();
  await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await c.send('Page.navigate',{url:origin+'/incident'});
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<100;i++){
    if(await c.js('location.pathname==="/incident"&&document.readyState==="complete"'))break;
    await pause(200);
  }
  assert.equal(await c.js('location.pathname'),'/incident');
  await c.js(`(async()=>{
    const {loadSdk}=await import('/sdk.mjs');
    await loadSdk();
    const {runAgent}=await import('/agent-live.mjs');
    const state=window.agentTest={events:[],reports:[]};
    runAgent(StellarSdk,{
      progress:message=>state.progress=message,
      onEvent:({step,ledger,hash})=>state.events.push({step,ledger,hash}),
      onReport:report=>state.reports.push(report.flexibleStroops),
    }).then(({receipt,verified})=>{
      state.completed={count:verified.count,paid:verified.first.source!==verified.second.source,
        retry:receipt.retryStatus,restored:receipt.restoredStroops};
    }).catch(error=>{
      state.failed=error.stack?.match(/agent-live.mjs:[0-9]+:[0-9]+/)?.[0]??'unconfirmed';
    });
  })()`);
  let last='',printed=0;
  for(let i=0;i<390;i++){
    await pause(1000);
    const {progress,events,completed,reports,failed}=await c.js('window.agentTest');
    if(progress!==last)console.log(last=progress);
    for(const row of events.slice(printed))console.log(row.step,row.ledger??'',row.hash??'');
    printed=events.length;
    assert.ok(!failed,'Agent flow stopped at '+failed);
    if(!completed)continue;
    assert.deepEqual(reports,['250000000','0']);
    assert.deepEqual(completed,{count:7,paid:true,retry:200,restored:'250000000'});
    console.log('Two paid readings and seven Testnet records verified.');
    return;
  }
  throw Error('Browser test timed out.');
},420000);
