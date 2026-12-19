// Run node drill/build-site.mjs first. All Horizon reads here are fixtures.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {sample} from '../web/policy.mjs';
import {withPreview} from './browser.mjs';

const {Keypair,Networks,TransactionBuilder}=createRequire(new URL('../drill/package.json',import.meta.url))('@stellar/stellar-sdk');
const example=sample();
const fixture={account_id:example.address,thresholds:example.limits,signers:example.keys,last_modified_ledger:100,
  sequence:'4294967296',num_sponsoring:0,num_sponsored:0,
  flags:{auth_required:false,auth_revocable:false,auth_immutable:false,auth_clawback_enabled:false},
  balances:[{asset_type:'native',balance:'125.5000000'},{asset_type:'credit_alphanum4',asset_code:'USDC',
    asset_issuer:Keypair.random().publicKey(),balance:'40.0000000',limit:'1000.0000000',is_authorized:true,
    is_authorized_to_maintain_liabilities:true,is_clawback_enabled:true}]};
function intercept(account){
  const real=window.fetch;
  window.readCount=0;
  window.accountFixture=account;
  window.fetch=(input,options={})=>{
    const url=new URL(input,location.href);
    if(url.origin===location.origin)return real(input,options);
    window.readCount++;
    if(url.href!=='https://horizon.stellar.org/accounts/'+account.account_id||
        options.credentials!=='omit'||options.redirect!=='error'||options.method)throw Error('Unexpected network request.');
    if(window.outage)return Promise.resolve(new Response(null,{status:503}));
    return Promise.resolve(Response.json(account));
  };
}

// Mimic only the extension message protocol in an isolated profile. The
// ephemeral signing key stays in Node, and all lookups use the local fixture.
function walletBridge(address){
  accountFixture.signers.find(s=>s.key===accountFixture.account_id).key=address;
  accountFixture.account_id=address;
  window.proofRequests=[];
  window.mode='valid';
  window.accountKey=address;
  window.replyToWallet=(messageId,body)=>window.postMessage({
    source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:messageId,...body,
  },location.origin);
  addEventListener('message',({data})=>{
    if(data?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    const respond=body=>replyToWallet(data.messageId,body);
    if(data.type==='REQUEST_CONNECTION_STATUS')respond({isConnected:true});
    else if(data.type==='REQUEST_ACCESS')respond({publicKey:address});
    else if(data.type==='REQUEST_PUBLIC_KEY')respond({publicKey:mode==='switch'?'':address});
    else if(data.type==='REQUEST_NETWORK_DETAILS')respond({networkDetails:{
      networkPassphrase:mode==='wrong'?'other':'Public Global Stellar Network ; September 2015',
    }});
    else if(data.type==='SUBMIT_BLOB')proofRequests.push(data);
    else throw Error('Unexpected wallet action');
  });
}

async function exercise(client,origin){
  const {send,js,errors}=client;
  async function waitFor(expression){
    for(let i=0;i<150;i++){
      if(await js(expression))return;
      await delay(50);
    }
    throw Error('Timed out waiting for '+expression);
  }
  const click=id=>js('document.getElementById('+JSON.stringify(id)+').click()');
  const text=id=>js('document.getElementById('+JSON.stringify(id)+').textContent');
  // The heading, breadcrumb and highlighted sidebar link must name the same page.
  const agree=async()=>assert.deepEqual(await js(`(()=>{
    const current=document.querySelectorAll('#navigation nav a[aria-current]');
    return [document.querySelector('h1').textContent,document.querySelector('.toolbar>span:not(.slash)').textContent,
      current.length,current[0]?.pathname.replace(/\\/$/,'')===location.pathname.replace(/\\/$/,'')];
  })()`).then(([h1,crumb,links,path])=>({same:h1===crumb,links,path})),{same:true,links:1,path:true},'Heading, breadcrumb and sidebar disagree');
  async function open(path){
    await send('Page.navigate',{url:origin+path});
    await waitFor('location.href==='+JSON.stringify(origin+path)+'&&document.readyState==="complete"&&!!document.querySelector("footer")');
    await js('document.fonts.ready.then(()=>true)');
  }
  await client.attach();
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+intercept.toString()+')('+JSON.stringify(fixture)+')'});
  for(const path of ['/','/review/','/dashboard','/drill','/docs/','/support']){
    await open(path);
    assert.ok(await js('document.fonts.load("16px Inter").then(faces=>faces.length>0)'),path+' missing fallback webfont');
    for(const width of [320,390,768,1024,1440]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1});
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),path+' overflows at '+width);
      if(path==='/'){
        const lines=await js('(()=>{const h=document.querySelector("h1");return Math.round(h.clientHeight/parseFloat(getComputedStyle(h).lineHeight))})()');
        assert.ok(lines<=(width<650?3:2),'Extra headline line at '+width);
      }
    }
    assert.equal(await js('readCount'),0,'Unexpected outbound request from '+path);
    assert.equal(await js('typeof StellarSdk'),'undefined','Signing SDK loaded before consent');
    if(path==='/'){
      assert.equal(await js('document.querySelectorAll("video").length'),1);
      assert.equal(await js('document.querySelectorAll("video[src]").length'),0,'Reduced motion should leave the poster still');
      assert.equal(await js('document.querySelectorAll("iframe,#runs,#signers").length'),0);
      // Reduced motion mounts the film as a still storyboard with no cursor.
      await waitFor('document.querySelectorAll("#film .fc-board>li").length===8');
      assert.equal(await js('document.querySelectorAll("#film .fc-cursor,#film .fc-stage").length'),0);
      assert.match(await js('document.querySelector("#film figcaption").textContent'),/Payments survive\. .*payments still go through/);
      await click('watch');
      assert.equal(await js('document.activeElement.id'),'film');
      // The landing examples are computed by the engine as their section nears.
      await js('document.getElementById("experiment").scrollIntoView()');
      await waitFor('document.querySelectorAll("#figures dd").length===3');
      assert.deepEqual(await js('Array.from(document.querySelectorAll("#figures dd"),d=>d.textContent)'),['0','1','1']);
      assert.equal(await js('document.getElementById("bench").dataset.verdict'),'broken');
      assert.deepEqual(await js('Array.from(document.querySelectorAll("#map li"),l=>l.dataset.tone??"")'),['bad','good','']);
      await js('document.querySelector("input[name=key1][value=\'2\']").click()');
      assert.equal(await js('document.getElementById("bench").dataset.verdict'),'holds');
      assert.match(await text('verdict'),/No single point of failure/);
      assert.ok(await js('document.querySelectorAll("#fix .ranked li").length>=1&&!!document.querySelector("#fix .tx dd")'));
      assert.deepEqual(await js('Array.from(document.querySelectorAll("#gate li"),l=>l.dataset.verdict)'),['block','warn','warn','allow']);
      assert.match(await text('caseGate'),/Key-change threshold 2 → 4Blocked/);
      await waitFor('!document.getElementById("receipts").hidden');
      assert.deepEqual(await js('Array.from(document.querySelectorAll(".stats dd"),d=>d.textContent)'),['3,000','1,000','11']);
      await click('dismiss');
      assert.equal(await js('document.getElementById("notice").hidden'),true);
      await js('document.querySelector("[data-tour=freeze]").scrollIntoView()');
      await js('document.querySelector("[data-tour=freeze] button").click()');
      await waitFor('document.getElementById("freezeMovie").currentTime>0');
    }
    if(path==='/docs/'){
      assert.equal(await js('[...document.querySelectorAll(\'a[href^="#"]\')].filter(a=>!document.getElementById(a.hash.slice(1))).length'),0,'Docs link to a missing anchor');
      for(const id of ['concepts','compiler','fix-rules','firewall','transactions','drills','recovery','limits','standards'])
        assert.ok(await js('!!document.getElementById('+JSON.stringify(id)+')'),'Docs section missing: '+id);
    }
    if(path==='/support'){
      await js('const search=document.getElementById("topics");search.value="zzzz";search.dispatchEvent(new Event("input"))');
      assert.ok(await js('!document.getElementById("noMatch").hidden'));
      await js('location.hash="privacy"');
      await waitFor('document.getElementById("privacy").open&&!document.getElementById("privacy").hidden');
    }
    if(path==='/dashboard'||path==='/review/'){
      await click('hideNav');
      assert.ok(await js('document.getElementById("navigation").hidden'));
      await click('menu');
      assert.ok(await js('!document.getElementById("navigation").hidden'));
    }
  }
  await open('/dashboard');
  const key=Keypair.random();
  await js('('+walletBridge.toString()+')('+JSON.stringify(key.publicKey())+')');
  let previous;
  const seen=new Set();
  for(const variant of ['wrong','cancel','switch','invalid','expired','replay','valid']){
    await js('window.mode='+JSON.stringify(variant));
    await click('connect');
    if(variant==='wrong'){
      await waitFor('!document.getElementById("walletDialog").open');
      assert.match(await text('message'),/same network/);
      continue;
    }
    await waitFor('!document.getElementById("verifyKey").hidden');
    await click('verifyKey');
    await waitFor('proofRequests.length===1');
    const request=await js('proofRequests.shift()');
    assert.equal(request.accountToSign,key.publicKey());
    assert.ok(request.blob.includes(origin)&&request.blob.includes(key.publicKey()));
    const nonce=request.blob.match(/Nonce ([a-f0-9]{64})$/)[1];
    assert.ok(!seen.has(nonce));
    seen.add(nonce);
    if(variant==='cancel')await click('abortWallet');
    if(variant==='expired')await js('window.realTime=Date.now;Date.now=()=>realTime()+91000');
    const signature=variant==='replay'?previous:Buffer.from((variant==='invalid'?Keypair.random():key).signMessage(request.blob)).toString('base64');
    previous=signature;
    await js('replyToWallet('+request.messageId+','+JSON.stringify({signedBlob:signature,signerAddress:key.publicKey()})+')');
    await waitFor('!document.getElementById("walletDialog").open');
    if(variant==='expired')await js('Date.now=realTime');
    if(variant!=='valid'){
      assert.equal(await js('readCount'),0);
      assert.equal(await js('document.getElementById("verified").hidden'),true);
      if(variant==='invalid'||variant==='replay')assert.match(await text('message'),/Invalid wallet signature/);
      if(variant==='expired')assert.match(await text('message'),/expired/);
    }
  }
  await waitFor('!document.getElementById("work").hidden');
  assert.equal(await js('readCount'),1);
  assert.match(await text('verified'),/Address key verified.*Master key weight 1/);
  assert.equal(await js('document.querySelectorAll("#riskRows tr").length'),3);
  await js('document.querySelector("#riskRows button").click()');
  assert.match(await text('headline'),/replace a key/);
  await js('document.querySelectorAll("#riskRows button")[1].click()');
  await click('test');
  assert.match(await text('numbers'),/Exposed keys · 1/);
  await click('cancel');
  assert.equal(await js('localStorage.length+sessionStorage.length'),0);
  await js('window.outage=true');
  await click('refresh');
  await waitFor('document.getElementById("message").textContent.includes("previous result")');
  assert.match(await text('verified'),/permissions are unconfirmed/);
  await js('window.outage=false;accountFixture.last_modified_ledger++;accountFixture.signers.find(s=>s.key===accountFixture.account_id).weight=0');
  await click('refresh');
  await waitFor('document.getElementById("verified").textContent.includes("disabled the master key")');
  assert.equal(await js('document.querySelectorAll("#riskRows tr").length'),2);
  await agree();
  await click('clear');
  await agree();
  assert.equal(await text('verified'),'');
  assert.equal(await js('document.getElementById("address").value'),'');
  await open('/review#laptop');
  assert.match(await text('deviceSummary'),/2 devices/);
  assert.match(await text('headline'),/Neither/);
  await open('/review');
  assert.match(await text('headline'),/replace a key/);
  assert.deepEqual(await js('Array.from(document.querySelectorAll("meter"),m=>[m.value,m.max])'),[[2,2],[0,2],[2,3],[0,3]]);
  await click('try');
  assert.match(await text('mode'),/Trial/);
  assert.match(await text('headline'),/Both actions/);
  await click('pair');
  assert.match(await text('deviceSummary'),/2 devices/);
  assert.match(await text('window'),/No single/);
  assert.match(await text('headline'),/Exposed/);
  await click('state-1-lost');
  assert.equal(await js('document.getElementById("state-0-lost").checked'),true);
  await click('state-0-exposed');
  await js('const side=document.getElementById("side");side.value="exposed";side.dispatchEvent(new Event("change"))');
  await click('test');
  assert.match(await text('numbers'),/Exposed keys · 1, 1/);
  await click('cancel');
  await click('build');
  await js('const count=document.getElementById("keyCount");count.value=8;count.dispatchEvent(new Event("change"));document.querySelector("#weights input").value=5;document.querySelector("#policyForm .primary").click()');
  assert.match(await text('deviceSummary'),/8 keys/);
  await click('own');
  await agree();
  await js('const input=document.getElementById("address");input.value="secret marker";input.dispatchEvent(new Event("input"))');
  assert.equal(await js('input.value'),'');
  await click('read');
  assert.equal(await js('readCount'),0);
  await js('input.value=accountFixture.account_id');
  await click('read');
  await waitFor('!document.getElementById("work").hidden');
  assert.equal(await js('readCount'),1);
  assert.equal(await js('localStorage.length'),0);
  await click('state-1-exposed');
  await click('save');
  await click('keep');
  assert.doesNotMatch(await js('JSON.stringify(localStorage)'),/exposed|available|lost|Device/);
  await click('clear');
  await click('loadSaved');
  assert.equal(await js('readCount'),1);
  await js('accountFixture.last_modified_ledger++;accountFixture.signers[2].weight=2');
  await click('read');
  await waitFor('!document.getElementById("work").hidden');
  assert.match(await text('difference'),/weight changed from 1 to 2/);
  await click('forget');
  await click('clear');
  assert.equal(await js('localStorage.length'),0);
  // Practice accounts get the compiler and plan, never a pasted or built transaction.
  await open('/review');
  await waitFor('document.querySelectorAll("#tallies strong").length===3');
  assert.ok(await js('document.getElementById("pasteBox").hidden&&document.getElementById("assurance").hidden'));
  assert.match(await text('fixes'),/No safe fix found\. The keys marked Available cannot approve one/);
  await click('reset');
  await waitFor('!!document.querySelector("#fixes button")');
  await js('document.querySelector("#fixes button").click()');
  await waitFor('document.getElementById("gate").dataset.verdict==="allow"');
  assert.ok(await js('!document.getElementById("remedy").hidden&&document.getElementById("buildTx").hidden'));
  // Compiler worker, firewall, unsigned fix and account assurance on the public fixture.
  await open('/review#check');
  await js('document.getElementById("address").value=accountFixture.account_id');
  await click('read');
  await waitFor('document.querySelectorAll("#tallies strong").length===3');
  assert.equal(await js('readCount'),1);
  assert.deepEqual(await js('Array.from(document.querySelectorAll("#tallies strong"),s=>s.textContent)'),['0','2','3']);
  assert.match(await text('paths'),/Device A \+ Device B/);
  assert.match(await text('paths'),/Losing Device A alone stops the team being able to change keys/);
  assert.equal(await js('document.querySelectorAll("#fixes button").length'),1);
  assert.match(await text('fixes'),/Add a new signer, supply a key\. Weight 1, kept on its own device \(Device D\)/);
  assert.equal(await js('document.querySelectorAll("#assetRows tr").length'),2);
  assert.match(await text('assetRows'),/XLM125\.5000000Native asset/);
  assert.match(await text('assetRows'),/USDC.*40\.0000000.*issuer can claw back/);
  assert.match(await text('risks'),/The issuer can claw back USDC/);
  await js('document.getElementById("nextChange").value=4');
  await click('checkChange');
  await waitFor('document.getElementById("gate").dataset.verdict==="block"');
  assert.match(await text('gateReasons'),/No set of keys could change keys/);
  assert.match(await text('gateDiff'),/Change signers threshold 3 → 4/);
  await js('document.querySelector("#fixes button").click()');
  await waitFor('document.getElementById("gate").dataset.verdict==="allow"&&!document.getElementById("remedy").hidden');
  assert.match(await text('gateReasons'),/The new signer is assumed to be on its own device, Device D/);
  assert.match(await text('remedy'),/Afterlight never signs or submits/);
  await js('document.querySelector("#newKeys input").value="SECRET";document.querySelector("#newKeys input").dispatchEvent(new Event("input"))');
  assert.equal(await js('document.querySelector("#newKeys input").value'),'');
  const signer=Keypair.random().publicKey();
  await js('document.querySelector("#newKeys input").value='+JSON.stringify(signer)+';document.querySelector("#newKeys button").click()');
  await waitFor('!document.getElementById("buildTx").hidden');
  assert.match(await text('planSteps'),new RegExp('Add signer '+signer+' with weight 1'));
  assert.equal(await js('typeof StellarSdk'),'undefined','Signing SDK loaded before the build request');
  await click('buildTx');
  await waitFor('!document.getElementById("preview").hidden');
  assert.equal(await js('readCount'),2);
  assert.match(await text('previewNotice'),/mainnet.*Review in your wallet/);
  assert.match(await text('previewFields'),/Sequence4294967297/);
  assert.match(await text('previewOps'),new RegExp('Add signer '+signer));
  assert.match(await js('document.getElementById("sep7").href'),/^web\+stellar:tx\?xdr=[^&]+&network_passphrase=Public%20Global/);
  for(const width of [320,390,768,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1});
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'Fix preview overflows at '+width);
  }
  const xdr=await js('document.getElementById("xdr").value');
  const built=TransactionBuilder.fromXDR(xdr,Networks.PUBLIC);
  assert.equal(built.signatures.length,0);
  assert.equal(built.source,fixture.account_id);
  assert.deepEqual(built.operations.map(o=>[o.type,o.signer?.ed25519PublicKey,o.signer?.weight]),[['setOptions',signer,1]]);
  // The same envelope pasted back decodes into the same allowed change.
  await js('document.getElementById("pasteBox").open=true;document.getElementById("envelope").value='+JSON.stringify(xdr));
  await click('decode');
  await waitFor('document.getElementById("gate").dataset.verdict==="allow"');
  assert.match(await text('decoded'),/Operation 1 · setOptions · judged/);
  assert.equal(await js('localStorage.length+sessionStorage.length'),0);
  await open('/drill#start-drill');
  await waitFor('document.querySelector("#newDrill").open');
  await click('cancel');
  assert.equal(await js('document.querySelectorAll("#steps button").length'),7);
  await click('playRun');
  assert.match(await text('balance'),/3,000/);
  await click('playRun');
  await js('document.querySelectorAll("#steps button")[4].click()');
  assert.match(await text('accounts'),/Old key refused/);
  assert.match(await text('ledger'),/tx_bad_auth/);
  assert.equal(await js('document.querySelectorAll("#ledger a").length'),0);
  await click('inspectStep');
  assert.match(await text('fields'),/Attempted hash/);
  assert.equal(await js('document.getElementById("explorer").hasAttribute("href")'),false);
  await click('closeDetail');
  await js('document.querySelectorAll("#steps button")[3].click()');
  assert.match(await text('balance'),/1,000/);
  assert.equal(await js('document.querySelectorAll("#ledger a").length'),1);
  await click('inspectStep');
  assert.match(await text('fields'),/Transaction hash/);
  assert.match(await js('document.getElementById("explorer").href'),/^https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[a-f0-9]{64}$/);
  await click('closeDetail');
  await js('const filter=document.getElementById("filter");filter.value="refused in simulation";filter.dispatchEvent(new Event("change"))');
  assert.equal(await js('document.querySelectorAll("tbody tr").length'),4);
  await js('document.querySelector("tbody button").click()');
  assert.equal(await js('document.getElementById("copyHash").hidden'),true);
  assert.equal(await js('document.getElementById("explorer").hasAttribute("href")'),false);
  await click('closeDetail');
  await js('document.querySelector("[data-panel=proof]").click()');
  assert.equal(await js('document.getElementById("proof").hidden'),false);
  await js('location.hash="rejected"');
  await waitFor('document.getElementById("detail").open');
  await js('location.hash="proof"');
  await waitFor('!document.getElementById("detail").open&&!document.getElementById("proof").hidden');
  assert.equal(await js('readCount'),0);
  await js('document.querySelector("[data-panel=schedule]").click()');
  assert.ok(await js('!document.getElementById("schedule").hidden&&document.getElementById("logRun").hidden'));
  assert.match(await text('due'),/No passed drill/);
  await js('document.getElementById("days").value=14;document.querySelector("#every button").click()');
  assert.equal(await js('JSON.parse(localStorage.getItem("afterlight.drill-log.v1")).every'),14);
  await click('clearLog');
  await click('clearLog');
  assert.equal(await js('localStorage.length'),0);
  // A fresh landing with motion: the film plays, and the hero button restarts it.
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await open('/');
  const stage='document.querySelector("#film .fc-stage")',toggle='document.querySelector("#film .fc-play")';
  await waitFor('document.querySelectorAll("#film .fc-chapter").length===8');
  await js('document.querySelectorAll("#film .fc-chapter")[3].click()');
  assert.equal(await js(stage+'.dataset.scene'),'4');
  await js(toggle+'.click()');
  assert.equal(await js(toggle+'.getAttribute("aria-label")'),'Play product film');
  await click('watch');
  await waitFor(stage+'.dataset.scene==="1"&&'+toggle+'.getAttribute("aria-label")==="Pause product film"');
  assert.equal(await js('document.activeElement.id'),'film');
  // The freeze recording plays only in view and keeps a manual pause.
  const movie='document.getElementById("freezeMovie")';
  assert.equal(await js(movie+'.hasAttribute("src")'),false);
  await js('document.querySelector("[data-tour=freeze]").scrollIntoView({block:"center"})');
  await waitFor(movie+'.currentTime>0.15');
  assert.ok(await js(movie+'.autoplay&&'+movie+'.muted&&'+movie+'.playsInline&&'+movie+'.loop'));
  await js('scrollTo(0,0)');
  await waitFor(movie+'.paused');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:850,mobile:false,deviceScaleFactor:1});
  await js('document.querySelector("[data-tour=freeze]").scrollIntoView({block:"center"})');
  await waitFor(movie+'.currentSrc.endsWith("/freeze-phone.webm")&&'+movie+'.currentTime>0.15');
  await js('document.querySelector("[data-tour=freeze] button").click()');
  await js('scrollTo(0,0)');
  await delay(150);
  await js('document.querySelector("[data-tour=freeze]").scrollIntoView({block:"center"})');
  await delay(150);
  assert.ok(await js(movie+'.paused'),'A manual pause must survive scrolling');
  // Refuse autoplay until the visitor chooses Play, as a strict browser would.
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const nativePlay=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(window.allowPlay)return nativePlay.call(this);
      this.autoplay=false;
      return Promise.reject(new DOMException('Autoplay disabled','NotAllowedError'));
    };
  `});
  await open('/');
  await js('document.querySelector("[data-tour=freeze]").scrollIntoView({block:"center"})');
  await waitFor('!!document.querySelector("[data-tour=freeze] button[data-blocked]")');
  assert.ok(await js(movie+'.paused'));
  await js('window.allowPlay=true;document.querySelector("[data-tour=freeze] button").click()');
  await waitFor(movie+'.currentTime>0.1');
  assert.ok(await js('!document.querySelector("[data-tour=freeze] button[data-blocked]")'));
  assert.deepEqual(errors,[],'Uncaught browser or network errors');
  console.log('Passed six responsive pages, product film, landing engine examples, docs anchors, compiler worker, firewall block, unsigned fix preview, account assurance, drill schedule, wallet signature verification, muted autoplay, manual playback, event inspection, scenario changes, public read fixture, consent, comparison, erase and console.');
}

await withPreview(exercise);
