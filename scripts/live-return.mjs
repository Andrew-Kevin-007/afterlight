// Recover a disposable account and send its balance to the backup wallet through the
// real pages. The wallet is a stand-in that signs in Node, so no extension is tested here.
import {withPreview} from './browser.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Requires --testnet');
const {Keypair,TransactionBuilder,Networks}=createRequire(new URL('../drill/package.json',import.meta.url))('@stellar/stellar-sdk');
const horizon='https://horizon-testnet.stellar.org/accounts/';
const wallet=Keypair.random(),id=wallet.publicKey();
const balance=async()=>Number((await (await fetch(horizon+id)).json()).balances[0].balance);
assert.ok((await fetch('https://friendbot.stellar.org/?addr='+id)).ok);

function bridge(address,passphrase){
  window.freighter=true;
  window.toSign=[];
  window.reply=(messageId,body)=>window.postMessage({source:'FREIGHTER_EXTERNAL_MSG_RESPONSE',messagedId:messageId,...body},location.origin);
  addEventListener('message',({data})=>{
    if(data?.source!=='FREIGHTER_EXTERNAL_MSG_REQUEST')return;
    if(data.type==='REQUEST_ACCESS')reply(data.messageId,{publicKey:address});
    else if(data.type==='REQUEST_NETWORK_DETAILS')reply(data.messageId,{networkDetails:{networkPassphrase:passphrase}});
    else if(data.type==='SUBMIT_TRANSACTION')toSign.push(data);
  });
}

await withPreview(async(c,url)=>{
  const text=selector=>c.js('document.querySelector('+JSON.stringify(selector)+').textContent');
  const open=async path=>{await c.send('Page.navigate',{url:'about:blank'});await c.send('Page.navigate',{url:url+path});await delay(900);};
  const until=async(expression,seconds)=>{
    for(let n=0;n<seconds*2;n++){if(await c.js(expression))return;await delay(500);}
    throw Error('Timed out. '+await text('#progress'));
  };
  await c.attach();
  await c.send('Network.setBlockedURLs',{urls:['https://horizon.stellar.org/*']});
  await open('/protect?jury=exit');
  await c.js('document.querySelector("#exitInput").value='+JSON.stringify(id)+';document.querySelector("#go").click()');
  await until('document.querySelector("#backupAddress").textContent',90);
  const code=await text('#backupAddress');
  await open('/protect?jury=relay#'+id+'.'+code);
  assert.deepEqual(await c.js('[document.querySelector("#relayAddress").value,document.querySelector("#exitInput").value]'),[id,code]);
  await c.js('document.querySelector("#go").click()');
  await until('document.querySelector("#title").textContent==="Backup active."&&!document.querySelector("#go").disabled',240);
  const offer=(await text('#go')).match(/^Send ([\d.,]+) test XLM to my wallet$/);
  assert.ok(offer,await text('#go'));
  const before=await balance();
  await c.js('('+bridge+')('+JSON.stringify(id)+','+JSON.stringify(Networks.TESTNET)+');document.querySelector("#go").click()');
  await until('toSign.length',30);
  const request=await c.js('toSign.shift()');
  const tx=TransactionBuilder.fromXDR(request.transactionXdr,Networks.TESTNET);
  assert.equal(tx.source,code.split('.')[0]);
  assert.equal(tx.operations.length,1);
  assert.equal(tx.operations[0].destination,id);
  tx.sign(wallet);
  await c.js('reply('+request.messageId+','+JSON.stringify({signedTransaction:tx.toXDR(),signerAddress:id})+')');
  await until('document.querySelector("#title").textContent==="Your test XLM is back."',60);
  const gained=await balance()-before;
  assert.ok(Math.abs(gained-Number(offer[1].replaceAll(',','')))<1e-6,'Received '+gained);
  const left=(await (await fetch(horizon+tx.source)).json()).balances[0].balance;
  assert.deepEqual(c.errors.filter(e=>e!=='network error'),[]);
  console.log('Returned '+gained.toFixed(7)+' test XLM to the backup wallet. '+left+' stays as the reserve.');
  console.log(await c.js('[...document.querySelectorAll("#activity a")].map(a=>a.href)'));
},480000);
