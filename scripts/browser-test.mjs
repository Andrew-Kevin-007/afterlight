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
      // Every frame without a file shows its placeholder at the frame's own size.
      for(const id of ['hero','backdrop'])
        assert.ok(await js('(s=>!!s&&s.getBoundingClientRect().height>40)(document.querySelector(\'[data-frame="'+id+'"]\'))'),'Frame '+id+' missing or collapsed');
      await js('document.querySelector(".cases").scrollIntoView()');
      await waitFor('[...document.querySelectorAll(".cases img")].every(i=>i.complete&&i.naturalWidth===588)&&document.querySelectorAll(".cases img").length===4');
      assert.deepEqual(await js('[document.querySelectorAll(".matrix tbody tr").length,document.querySelectorAll(".matrix .us [data-v=yes]").length,document.querySelectorAll(".loop").length]'),[8,4,0]);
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
      await waitFor('!document.getElementById("receipts").hidden');
      assert.deepEqual(await js('Array.from(document.querySelectorAll(".stats dd"),d=>d.textContent)'),['3,000','1,000','11']);
      await click('dismiss');
      assert.equal(await js('document.getElementById("notice").hidden'),true);
      await js('document.querySelector("#drill [data-tour]").scrollIntoView()');
      await js('document.querySelector("#drill [data-tour] button").click()');
      await waitFor('document.getElementById("drillMovie").currentTime>0');
    }
    if(path==='/docs/'){
      assert.equal(await js('[...document.querySelectorAll(\'a[href^="#"]\')].filter(a=>!document.getElementById(a.hash.slice(1))).length'),0,'Docs link to a missing anchor');
      for(const id of ['concepts','compiler','fix-rules','firewall','transactions','drills','drift','attestation','organisation','evidence','sdk','smart-accounts','sep30-recovery','key-assurance','post-quantum','presets','agent-guardrails','key-ceremony','incident-runbooks','training-mode','guardian-templates','import-multisig','recovery','limits','standards'])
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
  // The guided tour drives the real controls on the practice account and stores nothing.
  await open('/review');
  assert.equal(await js('document.getElementById("tourPanel").hidden'),true);
  await click('tour');
  assert.equal(await js('document.getElementById("tourPanel").hidden'),false);
  assert.equal(await js('document.activeElement.id'),'tourNext');
  assert.equal(await js('document.getElementById("tourBack").disabled'),true);
  assert.equal(await text('tourCount'),'Step 1 of 6');
  assert.match(await text('headline'),/Both actions/);
  await click('tourNext');
  await waitFor('document.getElementById("tourCount").textContent==="Step 2 of 6"&&/Neither/.test(document.getElementById("headline").textContent)');
  assert.match(await text('tourCaption'),/Result: Neither action/);
  assert.match(await text('deviceSummary'),/2 devices/);
  await click('tourNext');
  await waitFor('/Exposed keys meet/.test(document.getElementById("headline").textContent)');
  await click('tourNext');
  await waitFor('document.querySelectorAll("#fixes button").length>=1&&document.getElementById("headline").textContent.includes("Both")');
  assert.match(await text('paths'),/Single points/);
  await click('tourNext');
  await waitFor('!document.getElementById("remedy").hidden&&document.querySelector("#fixes [aria-current]")');
  assert.equal(await js('document.getElementById("buildTx").hidden'),true,'Practice builds no transaction');
  await click('tourNext');
  await waitFor('document.getElementById("tourNext").textContent==="Finish"');
  assert.equal(await js('document.getElementById("nextChange").value'),'4');
  assert.equal(await js('document.getElementById("gate").hidden'),true,'The tour must not submit the check');
  await js('document.getElementById("tourNext").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowLeft",bubbles:true}))');
  await waitFor('document.getElementById("tourCount").textContent==="Step 5 of 6"');
  await js('document.getElementById("tourNext").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))');
  await waitFor('document.getElementById("tourCount").textContent==="Step 6 of 6"');
  await click('checkChange');
  await waitFor('document.getElementById("gate").dataset.verdict==="block"');
  assert.ok(await js('document.getElementById("tourCaption").getAttribute("aria-live")==="polite"&&!!document.getElementById("tourPanel").getAttribute("aria-label")'));
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
  assert.equal(await js('document.getElementById("tourPanel").hidden'),true);
  assert.equal(await js('document.querySelectorAll(".tour-focus").length'),0);
  assert.equal(await js('localStorage.length+sessionStorage.length'),0);
  assert.equal(await js('readCount'),0);
  // The tour describes the equal-weight example only.
  await click('weighted');
  assert.equal(await js('document.getElementById("tour").hidden'),true);
  await click('weighted');
  assert.equal(await js('document.getElementById("tour").hidden'),false);
  // The tour disappears with the practice account.
  await click('tour');
  await click('own');
  assert.equal(await js('document.getElementById("tourPanel").hidden'),true);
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
  // Tier B on the public read fixture: drift from a saved baseline, signer
  // attestation, key holders and the evidence report. Each new page starts from
  // the original fixture, so the drift is applied again after every navigation.
  const added=Keypair.fromRawEd25519Seed(Buffer.alloc(32,77)),stranger=Keypair.fromRawEd25519Seed(Buffer.alloc(32,78));
  const drift=`accountFixture.last_modified_ledger=200;accountFixture.home_domain='example.org';
    accountFixture.thresholds={low_threshold:1,med_threshold:1,high_threshold:1};
    accountFixture.signers.push({key:${JSON.stringify(added.publicKey())},weight:1,type:'ed25519_public_key'});
    accountFixture.balances.push({asset_type:'credit_alphanum4',asset_code:'EURC',asset_issuer:${JSON.stringify(stranger.publicKey())},
      balance:'0.0000000',limit:'10.0000000',is_authorized:true,is_authorized_to_maintain_liabilities:true,is_clawback_enabled:false})`;
  const row=`[...document.querySelectorAll("#attestPanel .matrix-row")].find(r=>r.textContent.startsWith(${JSON.stringify(added.publicKey().slice(0,7))}))`;
  const button=(scope,name)=>`[...document.querySelectorAll(${JSON.stringify(scope+' button')})].find(b=>b.textContent===${JSON.stringify(name)})`;
  // Each call opens a new document: the wallet console first, then the review.
  async function readCheck(path,changed){
    await open(path);
    if(changed)await js(drift);
    await js('document.getElementById("address").value=accountFixture.account_id');
    await click('read');
    await waitFor('document.querySelectorAll("#tallies strong").length===3');
  }
  await readCheck('/dashboard',false);
  assert.ok(await js('["attest","org","evidence"].every(id=>!document.getElementById(id).hidden)'));
  // Tier C models on the same read. They must label simulations, show hostile text as text and make no request.
  const modelReads=await js('readCount');
  assert.equal(await js('document.getElementById("models").hidden'),false);
  await click('sorobanLoad');
  assert.match(await js('document.getElementById("sorobanPolicy").value'),/afterlight-smart-policy/);
  await click('sorobanRun');
  await waitFor('!!document.querySelector("#sorobanOut [data-model=soroban]")');
  assert.match(await text('sorobanOut'),/\[SIMULATED CAPABILITY\]/);
  await js('document.getElementById("sorobanPolicy").value="{"');
  await click('sorobanRun');
  assert.match(await text('sorobanOut'),/not valid JSON/);
  // A ticked server needs a name, and a date outside 2000 to 9999 names the field instead of "Invalid time value".
  await js(`{const rows=document.querySelectorAll("#serverRows .model-row"),last=rows[rows.length-1];
    last.querySelector("input[type=checkbox]").checked=true;last.querySelector("input[type=text]").value=" "}`);
  await click('recoveryRun');
  assert.match(await text('recoveryOut'),/Name each recovery server you ticked\./);
  await js(`{const last=[...document.querySelectorAll("#serverRows .model-row")].pop();
    last.querySelector("input[type=text]").value="Named";last.querySelector("input[type=date]").value="10000-01-01"}`);
  await click('recoveryRun');
  assert.match(await text('recoveryOut'),/Use a date from 2000 to 9999\./);
  await js(`const rows=document.querySelectorAll("#serverRows .model-row"),last=rows[rows.length-1];
    last.querySelector("input[type=checkbox]").checked=true;last.querySelector("input[type=text]").value="<img src=x onerror=alert(1)>";
    last.querySelector("input[type=date]").value="2025-01-01"`);
  await click('recoveryRun');
  await waitFor('!!document.querySelector("#recoveryOut [data-model=sep30]")');
  assert.match(await text('recoveryOut'),/\[SIMULATED CAPABILITY\]/);
  assert.equal(await js('document.querySelectorAll("#recoveryOut img,#serverRows img").length'),0);
  await click('custodyRun');
  assert.match(await text('custodyOut'),/at least one signer/);
  await js('document.querySelector("#custodyRows input[type=text]").value="Laptop"');
  await click('custodyRun');
  await waitFor('!!document.querySelector("#custodyOut [data-model=keys]")');
  assert.match(await text('custodyOut'),/Self-reported key custody/);
  // A confirmation dated in the future is flagged, not read as fresh.
  await js('document.querySelector("#custodyRows input[type=date]").value="2999-01-01"');
  await click('custodyRun');
  await waitFor('document.getElementById("custodyOut").textContent.includes("has not happened yet")');
  assert.doesNotMatch(await text('custodyOut'),/Nothing to flag/);
  await click('pqRun');
  await waitFor('!!document.querySelector("#pqOut li[data-status]")');
  assert.match(await text('pqOut'),/not a score/);
  await js('document.querySelector("#presetPicker [data-preset=anchor-issuer]").click()');
  await waitFor('!!document.querySelector("#presetOut .decision")');
  assert.match(await text('presetOut'),/template/);
  assert.match(await text('agentOut'),/\[SIMULATED CAPABILITY\]/);
  assert.equal(await js('document.querySelectorAll("#agentOut tr").length'),7,'Six abuse scenarios and a header');
  await js('const perTx=document.getElementById("agent-perTx");perTx.value="0";perTx.dispatchEvent(new Event("input"))');
  assert.match(await text('agentOut'),/Invalid amount/);
  // Tier D on the same read: ceremony, runbook, training, templates and imports. Simulations are labelled, hostile text stays text, nothing is requested.
  assert.equal(await js('document.getElementById("tierd").hidden'),false);
  await click('ceremonyRun');
  assert.match(await text('ceremonyOut'),/Record who holds each key first/);
  await click('runbookRun');
  await waitFor('!!document.querySelector("#runbookOut li[data-step]")');
  assert.match(await text('runbookOut'),/\[SIMULATED CAPABILITY\]/);
  assert.match(await text('runbookOut'),/Do not/);
  await js('document.querySelector("#runbookOut input[type=checkbox]").click()');
  const ticks=JSON.parse(await js('localStorage.getItem("afterlight.checklist.v1")'));
  assert.deepEqual([ticks.length,ticks[0].kind,ticks[0].done.length],[1,'runbook',1]);
  assert.doesNotMatch(JSON.stringify(ticks),/Remove|Do not|compile/,'A checklist keeps step ids only');
  await js('document.getElementById("incidentKind").value="departed-signer";document.getElementById("incidentKind").dispatchEvent(new Event("change"))');
  await click('runbookRun');
  assert.match(await text('runbookOut'),/Record a key holder first/);
  await click('trainingRun');
  await waitFor('!!document.querySelector("#trainingOut [data-choice]")');
  assert.match(await text('trainingOut'),/\[SIMULATED CAPABILITY\]/);
  await js('document.querySelector("#trainingOut [data-choice]").click()');
  await waitFor('document.getElementById("trainingOut").textContent.includes("Saved here: ")');
  assert.equal(JSON.parse(await js('localStorage.getItem("afterlight.training.v1")')).attempts.length,1);
  await js('document.getElementById("trainingSeed").value="-1"');
  await click('trainingRun');
  assert.match(await text('trainingOut'),/whole-number seed/);
  await js('document.querySelector("#presetPicker [data-preset=family-office-succession]").click()');
  await waitFor('document.getElementById("presetOut").textContent.includes("Succession drill")');
  assert.match(await text('presetOut'),/not your account/);
  assert.match(await text('presetOut'),/\[SIMULATED CAPABILITY\]/);
  for(const id of ['social-recovery','inheritance-delay','sep30-recovery','classic-preauth-inheritance']){
    await js('document.querySelector("#presetPicker [data-preset='+id+']").click()');
    await waitFor('!!document.querySelector("#presetOut li[data-step]")');
    assert.match(await text('presetOut'),/\[SIMULATED CAPABILITY\]/,id);
  }
  assert.match(await text('presetOut'),/lower time bound/);
  const importIn=(source,value)=>js('document.getElementById("importSource").value='+JSON.stringify(source)+';document.getElementById("importText").value='+JSON.stringify(value));
  const owner=n=>'0x'+String(n).padStart(40,'a');
  await importIn('safe',JSON.stringify({owners:[owner(1),owner(2),owner(3)],threshold:2}));
  await click('importRun');
  await waitFor('!!document.querySelector("#importOut [data-model=import]")');
  assert.match(await text('importOut'),/imported for reading only\. Not equivalent to the original/);
  assert.match(await text('importOut'),/\[SIMULATED CAPABILITY\]/);
  await importIn('safe',JSON.stringify({owners:[owner(1)],threshold:1,modules:[owner(9)]}));
  await click('importRun');
  await waitFor('document.getElementById("importOut").textContent.includes("Critical")');
  await importIn('squads',JSON.stringify({members:[{key:'11111111111111111111111111111111',permissions:{mask:7}}],threshold:1,timeLock:7200}));
  await click('importRun');
  await waitFor('document.getElementById("importOut").textContent.includes("Squads account imported")');
  // Hostile pastes are refused with a fixed sentence and never become markup.
  for(const [source,value] of [['safe','{"__proto__":{"owners":1},"owners":[],"threshold":1}'],['safe','<img src=x onerror=alert(1)>'],
    ['safe',JSON.stringify({owners:['<img src=x onerror=alert(1)>'],threshold:1})],['safe',' '.repeat(65537)],['squads','[[[[[[[[[[]]]]]]]]]]'],
    ['squads',JSON.stringify({members:[{key:'<b>x</b>',permissions:{mask:1.5}}],threshold:0,'<img src=x onerror=alert(1)>':1})]]){
    await importIn(source,value);
    await click('importRun');
    assert.equal(await js('document.querySelectorAll("#importOut .warn").length'),1,'Hostile import was accepted: '+value.slice(0,40));
    assert.equal(await js('document.querySelectorAll("#importOut img,#importOut b,#tierd img").length'),0);
  }
  await click('forgetPractice');
  assert.deepEqual(await js('[localStorage.getItem("afterlight.checklist.v1"),localStorage.getItem("afterlight.training.v1")]'),[null,null]);
  assert.equal(await js('readCount'),modelReads,'The models made a request');
  assert.equal(await js('typeof StellarSdk'),'undefined','Signing SDK loaded before attestations were opened');
  await click('save');
  await click('keep');
  const saved=JSON.parse(await js('localStorage.getItem("afterlight.public-baseline.v2")'));
  assert.deepEqual([saved.format,saved.version,saved.assets.length],['afterlight-baseline',2,1]);
  assert.doesNotMatch(JSON.stringify(saved),/125\.5|40\.0000000|1000\.0000000|balance/,'A baseline keeps settings, never amounts');
  assert.match(await text('difference'),/No drift from the saved baseline/);
  await js(drift);
  await click('refresh');
  await waitFor('document.getElementById("difference").textContent.includes("Worst: Critical")');
  assert.ok(await js('document.querySelector("#difference .decision").classList.contains("at-risk")'));
  for(const pattern of [/was added with weight 1/,/payments threshold fell from 2 to 1/,/Trustline to EURC/,/Home domain changed from none to example\.org/])
    assert.match(await text('difference'),pattern);
  assert.ok(await js('document.querySelectorAll("#difference li").length>=5&&[...document.querySelectorAll("#difference li details")].every(d=>!d.open)'));
  assert.equal(await js('document.querySelector("#difference li").dataset.severity'),'critical');
  // A signer proves it still holds its key by signing the challenge made here.
  await click('openAttest');
  await waitFor('document.querySelectorAll("#attestPanel .matrix-row").length===5');
  assert.match(await js(row+'.textContent'),/Not attested/);
  await js(row+'.querySelector("button").click()');
  await waitFor('!!document.querySelector("#attestPanel textarea[readonly]")');
  const challenge=await js('document.querySelector("#attestPanel textarea[readonly]").value');
  assert.equal(challenge.split('\n').length,7);
  assert.ok(challenge.startsWith('Afterlight signer attestation v1\nAccount '+fixture.account_id+'\nSigner '+added.publicKey()+'\nNetwork Public Global'));
  const paste=signature=>js(`document.querySelectorAll("#attestPanel textarea")[1].value=${JSON.stringify(signature)};${button('#attestPanel','Record attestation')}.click()`);
  await paste(Buffer.from(stranger.signMessage(challenge)).toString('base64'));
  await waitFor('document.getElementById("attestPanel").textContent.includes("Invalid signature for this challenge")');
  await paste(Buffer.from(added.signMessage(challenge)).toString('base64'));
  await waitFor(row+'?.textContent.includes("Fresh · signed today")');
  assert.equal(await js('document.querySelector("#attestPanel textarea")'),null,'The challenge is used once');
  const reads=await js('readCount');
  await click('refresh');
  await waitFor('readCount>'+reads+'&&document.getElementById("message").textContent===""&&!!document.querySelector("#attestPanel .matrix-row")');
  assert.ok(await js('document.getElementById("openAttest").hidden'),'A new read of the same account keeps the attestations open');
  assert.match(await js(row+'.textContent'),/Fresh · signed today/);
  // Key holders: the new signer sits with someone who has left.
  await js(button('#orgPanel','Add person')+'.click()');
  await waitFor('!!document.querySelector("#orgPanel select")');
  await js('(s=>{s.value="departed";s.dispatchEvent(new Event("change"))})(document.querySelector("#orgPanel select"))');
  await js(`(()=>{const holder=[...document.querySelectorAll("#orgPanel .tools")].find(r=>r.textContent.startsWith(${JSON.stringify(added.publicKey().slice(0,7))}));
    const [person,device,place]=holder.querySelectorAll("select,input");person.value="p1";device.value="Laptop";place.value="Office";
    place.dispatchEvent(new Event("change"));})()`);
  await waitFor('document.getElementById("orgPanel").textContent.includes("Held by departed people")');
  assert.match(await js('localStorage.getItem("afterlight.org.v1")'),/"departed"/);
  // The evidence report scores what was gathered and hashes it.
  await click('buildEvidence');
  await waitFor('!!document.querySelector("#evidenceReport .evidence-score")');
  assert.match(await js('document.querySelector("#evidenceReport .evidence-score").textContent'),/^\d{1,3} \/ 100$/);
  assert.equal(await js('document.querySelectorAll("#evidenceReport .evidence-criterion").length'),9);
  // Nobody grouped the devices and the key-holder map covers one key, so no structure is credited (B-2, B-3).
  assert.deepEqual(await js('Array.from(document.querySelectorAll("#evidenceReport .evidence-criterion"),c=>c.dataset.status)'),
    ['not-provided','not-provided','missing','met','not-provided','partial','missing','missing','missing']);
  // Once the team groups the devices, the structure criteria read that map.
  await js('(s=>{s.value="0";s.dispatchEvent(new Event("change"))})(document.querySelectorAll("#locations select")[1])');
  await click('buildEvidence');
  await waitFor('document.querySelector("#evidenceReport .evidence-criterion")?.dataset.status!=="not-provided"');
  assert.match(await text('evidenceReport'),/Device map: which signer keys share a device/);
  await waitFor('document.querySelector("#evidenceReport [data-ok]")?.textContent==="The hash matches this content."');
  assert.doesNotMatch(await text('evidenceReport'),/G[A-D][A-Z2-7]{54}|Laptop|Office|example\.org|EURC/,'Keys, labels and free text stay out of the report');
  for(const width of [320,390,768,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile:false,deviceScaleFactor:1});
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'Tier B panels overflow at '+width);
  }
  await js('window.downloads=[];URL.createObjectURL=blob=>{downloads.push(blob);return "blob:afterlight"};HTMLAnchorElement.prototype.click=function(){downloads.push(this.download)}');
  await js(button('#evidenceReport','Download badge (SVG)')+'.click()');
  assert.equal(await js('downloads[1]'),'afterlight-readiness.svg');
  assert.match(await js('downloads[0].text()'),/^<svg[^>]*>.*Self-assessed.*<\/svg>$/s);
  await js(button('#attestPanel','Export attestations')+'.click()');
  const exported=await js('downloads[2].text()');
  assert.equal(JSON.parse(exported).length,1);
  // Saved attestations survive a reload because each signature verifies again.
  await readCheck('/review#check',true);
  await click('openAttest');
  await waitFor(row+'?.textContent.includes("Fresh · signed today")');
  await waitFor('document.getElementById("orgPanel").textContent.includes("Held by departed people")');
  // A teammate's export is shown as claimed: the signer chose its date.
  await click('forgetAttest');
  await waitFor(row+'?.textContent.includes("Not attested")');
  await js(`(()=>{const input=document.querySelector("#attestPanel input[type=file]"),files=new DataTransfer();
    files.items.add(new File([${JSON.stringify(exported)}],"team.json",{type:"application/json"}));input.files=files.files;input.dispatchEvent(new Event("change"));})()`);
  await waitFor(row+'?.textContent.includes("Claimed, not verified")');
  assert.match(await js(row+'.textContent'),/The signer chose this date/);
  await click('forgetAttest');
  await click('forgetOrg');
  await click('forget');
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
  // A fresh landing with motion: the drill film plays only in view and keeps a manual pause.
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await open('/');
  const movie='document.getElementById("drillMovie")',tour='document.querySelector("#drill [data-tour]")';
  assert.equal(await js(movie+'.hasAttribute("src")'),false);
  await js(tour+'.scrollIntoView({block:"center"})');
  await waitFor(movie+'.currentTime>0.15');
  assert.ok(await js(movie+'.autoplay&&'+movie+'.muted&&'+movie+'.playsInline&&'+movie+'.loop'));
  await js('scrollTo(0,0)');
  await waitFor(movie+'.paused');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:850,mobile:false,deviceScaleFactor:1});
  await js(tour+'.scrollIntoView({block:"center"})');
  await waitFor(movie+'.currentSrc.endsWith('+movie+'.dataset.phone??'+movie+'.dataset.src)&&'+movie+'.currentTime>0.15');
  await js('document.querySelector("#drill [data-tour] button").click()');
  await js('scrollTo(0,0)');
  await delay(150);
  await js(tour+'.scrollIntoView({block:"center"})');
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
  await js(tour+'.scrollIntoView({block:"center"})');
  await waitFor('!!document.querySelector("#drill [data-tour] button[data-blocked]")');
  assert.ok(await js(movie+'.paused'));
  await js('window.allowPlay=true;document.querySelector("#drill [data-tour] button").click()');
  await waitFor(movie+'.currentTime>0.1');
  assert.ok(await js('!document.querySelector("#drill [data-tour] button[data-blocked]")'));
  assert.deepEqual(errors,[],'Uncaught browser or network errors');
  console.log('Passed six responsive pages, landing frames, landing engine examples, docs anchors, compiler worker, firewall block, unsigned fix preview, account assurance, drift alerts, signer attestation, key holders, Tier C models, Tier D rehearsal and imports, evidence report, drill schedule, wallet signature verification, muted autoplay, manual playback, event inspection, scenario changes, public read fixture, consent, comparison, erase and console.');
}

await withPreview(exercise);
