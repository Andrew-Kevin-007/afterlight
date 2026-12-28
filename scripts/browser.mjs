// Isolated local preview. Control Chromium over pipes and block external HTTPS requests.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {preview} from '../drill/preview.mjs';

const browser=[
  process.env.AFTERLIGHT_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium','/usr/bin/google-chrome',
].find(path=>path&&existsSync(path));
if(!browser)throw Error('Set AFTERLIGHT_BROWSER to a local Chromium, Chrome or Edge executable.');
if(!existsSync(new URL('../web/dist/review/index.html',import.meta.url)))throw Error('Build the static site first.');

// Chromium DevTools Protocol over anonymous pipes, without a debugging port.
function protocol(child){
  let id=0,buffer='',sessionId;
  const pending=new Map();
  const errors=[],httpFailures=[];
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const request={id:++id,method,params,sessionId};
      pending.set(id,{resolve,reject});
      child.stdio[3].write(JSON.stringify(request)+'\0');
    });
  }
  child.stdio[4].setEncoding('utf8').on('data',chunk=>{
    buffer+=chunk;
    let end;
    while((end=buffer.indexOf('\0'))!==-1){
      const message=JSON.parse(buffer.slice(0,end));
      buffer=buffer.slice(end+1);
      if(message.method==='Network.responseReceived'&&message.params.response.status>=400){
        const {status,url}=message.params.response;
        httpFailures.push({status,submission:url==='https://horizon-testnet.stellar.org/transactions'});
      }
      if(message.method==='Runtime.exceptionThrown')errors.push('script exception');
      if(message.method==='Log.entryAdded'&&message.params.entry.level==='error')
        errors.push(message.params.entry.source+' error');
      const waiter=pending.get(message.id);
      if(!waiter)continue;
      pending.delete(message.id);
      if(message.error)waiter.reject(Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  child.once('exit',()=>{
    for(const waiter of pending.values())waiter.reject(Error('Browser closed during test.'));
    pending.clear();
  });
  async function attach(){
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    ({sessionId}=await send('Target.attachToTarget',{targetId,flatten:true}));
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['https://*']});
    await send('Emulation.setScrollbarsHidden',{hidden:true});
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  }
  async function js(expression){
    const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error('Page evaluation failed: '+result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  return {send,attach,js,errors,httpFailures};
}

export async function withPreview(exercise,timeoutMs=90000){
  const server=preview().listen(0,'127.0.0.1');
  await once(server,'listening');
  const profile=mkdtempDisposableSync(join(tmpdir(),'afterlight-browser-'));
  const child=spawn(browser,['--headless=new','--disable-gpu','--disable-lcd-text','--no-first-run','--disable-background-networking',
    '--remote-debugging-pipe','--user-data-dir='+profile.path],{stdio:['ignore','ignore','ignore','pipe','pipe'],windowsHide:true});
  const exit=once(child,'exit');
  const timeout=setTimeout(()=>child.kill(),timeoutMs);
  const client=protocol(child);
  try{
    await exercise(client,'http://127.0.0.1:'+server.address().port);
  }finally{
    server.close();
    if(child.exitCode===null&&child.signalCode===null)await client.send('Browser.close').catch(()=>{});
    await exit;
    clearTimeout(timeout);
    profile.remove();
  }
}
