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
  window.signingCalls=0;
  if(location.pathname==='/demo'||location.pathname==='/demo/'){
    for(const method of ['generateKey','sign']){
      const original=crypto.subtle[method].bind(crypto.subtle);
      crypto.subtle[method]=(...args)=>{
        window.signingCalls++;
        return original(...args);
      };
    }
  }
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

function wrongNetwork(address){
  window.freighter=true;
  addEventListener('message',({data})=>{
    if(data?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:data.messageId,publicKey:address,
      networkDetails:{networkPassphrase:'Public Global Stellar Network ; September 2015'}},location.origin);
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
  async function ready(path){
    await waitFor('location.href==='+JSON.stringify(origin+path)+'&&document.readyState==="complete"&&!!document.querySelector("h1")');
    await js('document.fonts.ready.then(()=>true)');
  }
  async function open(path){
    await send('Page.navigate',{url:origin+path});
    await ready(path);
  }
  async function layout(path,width,mobile=false){
    await send('Emulation.setDeviceMetricsOverride',{width,height:850,mobile,deviceScaleFactor:1});
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),path+' overflows at '+width);
  }
  async function untouched(path){
    assert.equal(await js('readCount'),0,'Unexpected outbound request from '+path);
    assert.equal(await js('signingCalls'),0,'WebCrypto used for key generation or signing before consent');
    assert.equal(await js('typeof StellarSdk'),'undefined','Signing SDK loaded before consent');
    assert.equal(await js('localStorage.length+sessionStorage.length'),0,'Unexpected storage on '+path);
  }
  async function rescueReady(){
    await waitFor('document.querySelector("#beginRescue:enabled")?.checkVisibility()');
    assert.ok(await js('document.getElementById("continueRescue").hidden'));
    assert.equal(await js('document.querySelectorAll("#rescueEvents li").length'),0);
    assert.ok(await js('!document.querySelector("#rescue:is([data-state=done],[data-state=failed])")'));
    await untouched('/demo#lifeboat');
  }
  // Never activate the live-run button or contact the testnet.
  async function follow(path,label,keyboard){
    const point=await js(`(()=>{
      const link=[...document.links].find(a=>a.href===location.origin+${JSON.stringify(path)}&&
        a.textContent.includes(${JSON.stringify(label)})&&a.checkVisibility());
      if(!link)return null;
      link.scrollIntoView({block:'center',behavior:'instant'});
      if(${keyboard}){
        link.focus();
        if(link.tabIndex<0||document.activeElement!==link)return null;
      }
      const box=link.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
      return link.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`);
    assert.ok(point,'Missing or obstructed link to '+path);
    if(keyboard){
      for(const type of ['keyDown','keyUp'])
        await send('Input.dispatchKeyEvent',{type,code:'Enter',key:'Enter',windowsVirtualKeyCode:13});
    }else{
      for(const type of ['mousePressed','mouseReleased'])
        await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    }
    await ready(path);
  }
  await client.attach();
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+intercept.toString()+')('+JSON.stringify(fixture)+')'});
  for(const width of [390,1440]){
    await layout('initial page',width,width===390);
    await open('/');
    assert.ok(await js('document.querySelectorAll(".evidence #ledgerRows a").length===11'),'Missing account transaction links');
    assert.ok(await js('document.querySelector("video").paused'));
    await js('document.querySelectorAll(".brands button")[2].click()');
    assert.equal(await text('toolName'),'Stellar Lab');
    await js('document.querySelector(".cinema").scrollIntoView({block:"center",behavior:"instant"})');
    await click('motion');
    await waitFor('document.querySelectorAll(".history .seen").length === 2');
    await click('recording');
    await waitFor('document.querySelector("video").currentTime > .3 && document.querySelector("video").videoWidth > 0');
    assert.ok(await js('document.querySelector("video").currentSrc.endsWith("console-tour'+(width===390?'-phone':'')+'.webm")'));
    await click('motion');
    assert.ok(await js('document.querySelector("video").paused'));
    await click('motion');
    await waitFor('document.querySelector("video").currentTime > .8');
    await click('motion');
    // Force a second codec on the same page and require decoded frames.
    await js('document.querySelector("video").canPlayType = type => type.endsWith("mp4") ? "probably" : ""');
    await click('recording');
    await waitFor('document.querySelector("video").currentTime > .35 && document.querySelector("video").videoWidth > 0');
    assert.ok(await js('document.querySelector("video").currentSrc.endsWith(".mp4")'));
    await click('story');
    await js('document.querySelector("video").play = () => Promise.reject(new DOMException("blocked","NotAllowedError"))');
    await click('recording');
    await waitFor('document.querySelector("#clipStatus").textContent.includes("blocked")');
    await js('delete document.querySelector("video").play');
    await click('motion');
    await waitFor('!document.querySelector("video").paused && document.querySelector("video").currentTime > .2');
    await js('document.querySelector("video").canPlayType = () => ""');
    await click('recording');
    await waitFor('document.querySelector("#clipStatus").textContent.includes("unavailable")');
    assert.ok(await js('document.querySelector(".replay").checkVisibility()'));
    await js(`document.querySelector(".mast .${width===390?'hamburger':'resources'}").click()`);
    assert.ok(await js('document.getElementById("resources").matches(":popover-open")'));
    await js('document.getElementById("resources").hidePopover()');
    await untouched('/');
    await follow('/demo','Try the live demo',width===1440);
    assert.ok(await js('!!document.querySelector("#advance:enabled")?.checkVisibility()'));
    assert.match(await text('advance'),/Start a live run/);
    assert.ok(await js('!!document.querySelector("#proof #events:empty")'),'Expected an empty receipt before starting');
    await untouched('/demo');
    await follow('/demo#challenge','Your challenge',width===1440);
    await waitFor('document.querySelector("input#amount:enabled")?.checkVisibility()');
    await js('document.getElementById("amount").focus()');
    assert.equal(await js('document.activeElement.id'),'amount');
    await js('document.getElementById("amount").select()');
    await send('Input.insertText',{text:'2.75'});
    assert.equal(await js('document.getElementById("amount").value'),'2.75');
    await untouched('/demo#challenge');
    await follow('/demo#lifeboat','',width===1440);
    await rescueReady();
  }
  for(const path of ['/','/incident','/wallet','/payday','/protect','/demo','/demo/#challenge','/demo/#lifeboat','/review/','/dashboard','/drill','/docs/','/support']){
    await open(path);
    assert.ok(await js('document.fonts.load("16px Inter").then(faces=>faces.length>0)'),path+' missing fallback webfont');
    for(const width of [320,390,768,1024,1440])await layout(path,width);
    await untouched(path);
    if(path==='/'){
      assert.equal(await js('document.querySelector(".hero .primary").getAttribute("href")'),'/incident');
      await js('document.querySelector("#traceSteps button").click()');
      await waitFor('document.getElementById("traceTx").textContent.includes("6,389,581")');
      assert.match(await text('traceTitle'),/First payment/);
      await js('document.getElementById("address").value="bad-address";document.getElementById("lookup").requestSubmit()');
      await waitFor('document.getElementById("answer").textContent.trim().length>0');
      assert.match(await text('answer'),/Nothing was sent/);
      assert.equal(await js('document.getElementById("address").value'),'');
      await untouched('/#inspect');
    }
    if(path==='/incident'){
      await waitFor('document.querySelector("#advance:enabled")');
      await js('document.getElementById("advance").click()');
      await waitFor('document.getElementById("flex").textContent==="0 XLM"');
      assert.equal(await text('reserve'),'150 XLM');
      await js('document.getElementById("failure").value="network";document.getElementById("failure").dispatchEvent(new Event("change"))');
      assert.equal(await js('Array.from(document.querySelectorAll("#matrix b")).every(b=>b.textContent==="Unavailable")'),true);
      await js('document.getElementById("advance").click()');
      await waitFor('document.getElementById("ben").textContent==="Paid"');
      assert.equal(await text('balance'),'689');
      await untouched(path);
    }
    if(path==='/wallet'){
      assert.deepEqual(await js('[...document.querySelectorAll("#getWallet a")].map(a=>a.hostname)'),['chromewebstore.google.com','addons.mozilla.org','help.varialwallet.com']);
      assert.equal(await js('document.querySelector("#consentCount").checked'),false);
      assert.ok(await js('document.querySelector("#connect").checkVisibility()'));
    }
    if(path==='/payday'){
      await waitFor('document.querySelector("#create")?.checkVisibility()');
      const rows=value=>js('document.querySelector("#people").value='+JSON.stringify(value)+';document.querySelector("#people").dispatchEvent(new Event("input"))');
      assert.equal(await js('document.querySelector("#lock").disabled'),true);
      assert.ok(await js('document.querySelector("#leftover").checkVisibility()'),'The locked balance warning is hidden');
      await js('document.querySelector("#exit").value="G";document.querySelector("#exit").dispatchEvent(new Event("input"))');
      assert.equal(await js('document.querySelector("#leftover").checkVisibility()'),false);
      await js('document.querySelector("#exit").value="";document.querySelector("#exit").dispatchEvent(new Event("input"))');
      await click('sample');
      await waitFor('document.querySelector("#problems").children.length===1');
      assert.equal(await text('problems'),'3 people, 450.5 XLM in total.');
      assert.equal(await js('document.querySelector("#lock").disabled'),false);
      await rows('<img src=x onerror=alert(1)>, not-an-address, 5');
      assert.match(await text('problems'),/^Line 1\. /);
      assert.equal(await js('document.querySelector("#lock").disabled||document.querySelector("#problems img")!==null'),true);
      for(const width of [320,390,768,1440])await layout(path,width);
      await click('wallet');
      await waitFor('document.querySelector("#wallet:enabled")');
      assert.match(await text('progress'),/No compatible wallet responded/);
      await js('('+wrongNetwork.toString()+')('+JSON.stringify(Keypair.random().publicKey())+')');
      await click('wallet');
      await waitFor('document.querySelector("#wallet:enabled")');
      assert.match(await text('progress'),/This page uses Testnet/);
      assert.equal(await js('document.querySelector("#exit").value'),'');
      await js('location.hash="#broken"');
      await waitFor('document.querySelector("#progress")?.textContent.includes("link is incomplete")');
      assert.equal(await js('readCount'),0,'A broken payday link reached the network');
      await open('/payday?race=1');
      await waitFor('document.querySelector("#raceStart:enabled")?.checkVisibility() && document.querySelector("#raceRead:enabled")?.checkVisibility()');
      for(const width of [320,390,1440])await layout('relay race',width);
      await untouched('/payday?race=1');
    }
    if(path==='/protect'){
      await waitFor('document.querySelector("#go:enabled")?.checkVisibility()');
      assert.equal(await js('document.querySelector("#activity").children.length'),0);
      assert.equal(await js('document.querySelector("#branches").dataset.grants'),'0');
      for(const width of [320,390,768,1024,1440]){
        await layout(path,width);
        assert.equal(await js('document.querySelector(".path").scrollWidth <= document.querySelector(".path").clientWidth'),true);
      }
      await js('document.querySelector("#go").focus()');
      assert.equal(await js('document.activeElement.id'),'go');
      await click('guardMode');
      assert.match(await text('title'),/Disconnect one app/);
      await click('guardMode');
      assert.match(await text('title'),/stolen key/);
      await js(`import('/permissions.mjs').then(({drawPermissions})=>{
        const canvas=document.querySelector('#branches');
        drawPermissions(canvas,1000,false,true);
        canvas.focus();
        canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'End'}));
      })`);
      assert.match(await text('keyInfo'),/1,000/);
      await untouched(path);
      for(const part of [1,2,'payroll']){
        await open('/protect?jury='+part);
        await waitFor('document.querySelector("#jury")?.checkVisibility()');
        assert.match(await text('title'),part==='payroll'?/payroll survive/:part===1?/Disconnect one app/:/stolen key/);
        assert.equal(await js('document.querySelector("#steps").value'),0);
        assert.equal(await js('document.querySelector("#juryGuide").getAttribute("href")'),part==='payroll'?'/docs#payroll':'/docs#part-'+part);
        for(const width of [320,390,1440])await layout(path,width);
        // These panels open only during a live run. Check that their longest contents fit.
        await js(`for(const [id,text] of [['cheat'],['proofFacts'],['due','Plus 300 XLM of approved payroll that can still go out'],['role','You are the payroll worker'],
          ['refusals','Unused key 1,000 refused'],['proofShare','91% of Stellar’s limit (363 of 400 million instructions)']]){
          const node=document.getElementById(id);
          node.hidden=false;
          if(text)node.textContent=text;
        }`);
        for(const width of [320,390,1440])await layout(path+' live panels',width);
        await untouched(path);
        if(part==='payroll'){
          await js('document.querySelector("#payrollSetup details").open=true;document.getElementById("staffA").value="G"');
          await click('go');
          await waitFor('document.querySelector("#staffMessage").textContent.length>0');
          assert.match(await text('staffMessage'),/different public Stellar/);
          assert.equal(await js('document.getElementById("go").disabled'),false);
          await js('document.querySelector("#payrollSetup details").open=false');
        }
      }
    }
    if(path==='/demo/#challenge'){
      await waitFor('document.querySelector("input#amount:enabled")?.checkVisibility()');
    }
    if(path==='/demo/#lifeboat')await rescueReady();
    if(path==='/dashboard'){
      const upload=body=>js(`(async() => {
        const data = new DataTransfer();
        data.items.add(new File([${body}], 'receipt.json'));
        document.querySelector('#receiptFile').files = data.files;
        document.querySelector('#receiptForm').requestSubmit();
      })()`);
      await upload(`'{"complete":false}'`);
      await waitFor('document.querySelector("#receiptResult").textContent.includes("No hashes were sent")');
      await untouched(path);
      // The published sample passes the size and shape checks. Blocked requests then stop it, never a success message.
      await upload('await (await fetch("/payroll.receipt.json")).text()');
      await waitFor('document.querySelector("#receiptResult").textContent.startsWith("Could not reach Stellar.")');
      assert.match(await js('document.querySelector("#receiptResult").textContent'),/says nothing about your receipt/);
      for(const width of [320,390,1440])await layout(path+' receipt verdict',width);
    }
    if(path==='/docs/'){
      assert.ok(await js('document.querySelector(".book .actions a[href=\\"https://github.com/Andrew-Kevin-007/afterlight\\"]").checkVisibility()'),'Docs page lacks its source link');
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
    if(path==='/dashboard'||path==='/'){await click('rescueLog');await waitFor('document.querySelector("#ledgerRows").textContent.includes("10 XLM")');await click('switchLog');}
    if(path==='/review/'){
      await click('hideNav');
      assert.ok(await js('document.getElementById("navigation").hidden'));
      await click('menu');
      assert.ok(await js('!document.getElementById("navigation").hidden'));
    }
  }
  await open('/review#check');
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
    await open('/dashboard');
    await open(path);
    if(changed)await js(drift);
    await js('document.getElementById("address").value=accountFixture.account_id');
    await click('read');
    await waitFor('document.querySelectorAll("#tallies strong").length===3');
  }
  await readCheck('/review#check',false);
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
  await open('/wallet');
  await js(`import('/onboard.js').then(({rotation})=>{
    const address='GD5IXRHGX2QYU3KNJEBZT6SIIFUFMCVWLR7KQB372YAO3LFWPD3BF5VC';
    window.settings={format:'afterlight-settings-v1',address,network:'public',other:0,ledger:123,
      keys:[{key:address,weight:1,type:'ed25519_public_key'}],limits:{low_threshold:1,med_threshold:1,high_threshold:1}};
    rotation(settings);
    window.chooseFile=fields=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File([JSON.stringify({...settings,...fields})],'settings.json'));
      const input=document.querySelector('#previousReview');
      input.files=transfer.files;
      return input.onchange();
    };
  })`);
  assert.match(await text('remaining'),/Payments possible/);
  await js('document.querySelector("#devices input").click()');
  assert.match(await text('remaining'),/Signer changes blocked/);
  await js('chooseFile({network:"test"})');
  assert.match(await text('difference'),/earlier settings/);
  await js('chooseFile({limits:{...settings.limits,high_threshold:2}})');
  assert.match(await text('difference'),/changes threshold from 2 to 1/);
  await layout('/wallet',320);
  for(const mode of ['relay','exit']){
    await open('/protect?jury='+mode);
    await waitFor('document.querySelector("#go:enabled")?.checkVisibility()');
    assert.equal(await js('document.querySelector("#chooseStandby").checkVisibility()'),mode==='exit');
    assert.equal(await js('document.querySelector("#relayAddress").checkVisibility()'),mode==='relay');
    await layout('/protect?jury='+mode,320);
    await click('go');
    await waitFor('document.querySelector("#go:enabled")?.checkVisibility()');
    assert.match(await text('progress'),/address/);
    assert.equal(await js('readCount'),0);
  }
  const linked=[Keypair.random().publicKey(),Keypair.random().publicKey()+'.123456.789'];
  for(const [hash,filled] of [[linked.join('.'),linked],[linked[0]+'.%3Cimg%20src=x%3E',['','']]]){
    await open('/protect?jury=relay#'+hash);
    // The second link opens in the same tab, so the page has to reload itself.
    await waitFor('document.querySelector("#go:enabled")?.checkVisibility()&&document.querySelector("#relayAddress").value==='+JSON.stringify(filled[0]));
    assert.deepEqual(await js('[document.querySelector("#relayAddress").value,document.querySelector("#exitInput").value]'),filled);
    assert.equal(await js('document.querySelector("#activity").children.length'),0,'A link alone submitted something');
  }
  await open('/protect?jury=receiver');
  await waitFor('document.querySelector("#go:enabled")?.checkVisibility()');
  assert.equal(await js('document.querySelector("#rememberKey").checked'),false);
  assert.equal(await js(`import('/continuity.mjs').then(async m=>{
    if(await m.savedRequest())return false;
    const sdk=await import('/sdk.mjs');
    await sdk.loadSdk();
    const a=await m.receiver(window.StellarSdk,'save');
    try{await m.receiver(window.StellarSdk,'save');return false;}catch{}
    try{await m.forgetRequest('wrong');return false;}catch{}
    const b=await m.receiver(window.StellarSdk,'resume');
    await m.forgetRequest(a.request.key);
    return a.request.key===b.request.key&&!(await m.savedRequest());
  })`),true);
  assert.deepEqual(errors,[],'Uncaught browser or network errors');
  console.log('Passed responsive page checks, wallet consent, permission inspection, app isolation selection, film playback, review tools and receipt checks.');
}

await withPreview(exercise);
