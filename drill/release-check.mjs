// Read-only release check for the static preview or the operator's HTTPS site.
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {headers,manifest} from './build-site.mjs';
import {routes} from './site.mjs';
import {preview} from './preview.mjs';

export function deploymentOrigin(value){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.href!==url.origin+'/')
    throw Error('Provide an HTTPS origin without credentials, path, query or fragment.');
  return url.origin;
}

function checkHeaders(response,path){
  for(const [name,value] of Object.entries(headers)){
    if(response.headers.get(name)!==value)throw Error('Missing or changed '+name+' on '+path);
  }
}

const types={html:'text/html',css:'text/css',mjs:'javascript',js:'javascript',
  json:'application/json',webm:'video/webm',mp4:'video/mp4',woff2:'font/woff2',svg:'image/svg+xml',webp:'image/webp',
  png:'image/png',jpg:'image/jpeg',wasm:'application/wasm'};

// Below this rate (16 kB/s) a body fails even if every chunk beats the idle limit.
const minimumRate=16;

// Start one request. The idle deadline restarts on the response and on every
// body chunk, so large videos pass on slow links and only a stalled or
// trickling host fails. Every failure names the path. close() must run once
// the caller is done.
function open(request,origin,path,range,idle){
  const controller=new AbortController();
  const aborted=new Promise((_,reject)=>controller.signal.addEventListener('abort',
    ()=>reject(controller.signal.reason),{once:true}));
  aborted.catch(()=>{});
  let timer,cap;
  const arm=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(Error('No data for '+idle+' ms on '+path)),idle);
  };
  const wrap=(error,action)=>controller.signal.aborted?controller.signal.reason:
    Error(action+' failed on '+path,{cause:error});
  arm();
  const pending=Promise.race([Promise.try(request,origin+path,{
    redirect:'manual',credentials:'omit',cache:'no-store',signal:controller.signal,
    headers:range?{Range:range}:{},
  }),aborted]).then(response=>{
    arm();
    return {
      response,
      // Compare the body with the expected bytes as it streams.
      async read(expected){
        const reader=response.body?.getReader();
        if(!reader)throw Error('Empty response for '+path);
        cap=setTimeout(()=>controller.abort(Error('Below '+minimumRate+' kB/s on '+path)),
          idle+Math.ceil(expected.length/minimumRate));
        let offset=0;
        try{
          while(true){
            const {done,value}=await Promise.race([reader.read(),aborted]).catch(error=>{throw wrap(error,'Read');});
            if(done)break;
            arm();
            if(!expected.subarray(offset,offset+value.length).equals(value))throw Error('Content mismatch on '+path);
            offset+=value.length;
          }
          if(offset!==expected.length)throw Error('Truncated response for '+path);
        }finally{
          clearTimeout(cap);
          // Also settles a read still pending after a timeout.
          await reader.cancel().catch(()=>{});
        }
      },
      async close(){
        clearTimeout(timer);
        clearTimeout(cap);
        await response.body?.cancel().catch(()=>{});
      },
    };
  },error=>{
    clearTimeout(timer);
    throw wrap(error,'Request');
  });
  return pending;
}

export async function checkDeployment(origin,request=fetch,{idle=30000}={}){
  const assets=manifest();
  const get=(path,range)=>open(request,origin,path,range,idle);
  async function verify(path,file){
    let current=await get(path);
    try{
      // Static hosts may add or remove a trailing slash on directory pages.
      if(path!=='/'&&file.endsWith('/index.html')&&[301,302,307,308].includes(current.response.status)){
        const location=current.response.headers.get('Location');
        await current.close();
        const canonical=path.endsWith('/')?path.slice(0,-1):path+'/';
        if(!location||new URL(location,origin+path).href!==origin+canonical)
          throw Error('Unexpected redirect on '+path);
        current=await get(canonical);
      }
      const {response}=current;
      if(response.status!==200)throw Error('Expected HTTP 200 on '+path+', got '+response.status);
      const ext=file.split('.').at(-1);
      const type=response.headers.get('Content-Type')?.split(';')[0].toLowerCase();
      if(types[ext]&&!(types[ext]==='javascript'?['application/javascript','text/javascript'].includes(type):type===types[ext]))
        throw Error('Unexpected media type on '+path);
      if(ext==='html')checkHeaders(response,path);
      await current.read(assets.get(file));
    }finally{
      await current.close();
    }
  }
  for(const route of routes.keys()){
    const file=route==='/'?'index.html':route.slice(1)+'/index.html';
    await verify(route,file);
    if(route!=='/')await verify(route+'/',file);
  }
  let count=0;
  for(const [file,expected] of assets){
    if(file==='_headers'||file.endsWith('.html'))continue;
    const path='/'+file;
    await verify(path,file);
    count++;
    if(/\.(?:webm|mp4)$/.test(file)){
      const partial=await get(path,'bytes=0-63');
      try{
        const {response}=partial;
        if(response.status!==206||response.headers.get('Content-Range')!=='bytes 0-63/'+expected.length)
          throw Error('Missing video byte range support on '+path);
        await partial.read(expected.subarray(0,64));
      }finally{
        await partial.close();
      }
    }
  }
  const missing=await get('/afterlight-missing-route');
  await missing.close();
  if(missing.response.status!==404)throw Error('Missing paths must return HTTP 404');
  return {pages:routes.size,assets:count};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=process.argv[2]?null:preview().listen(0,'127.0.0.1');
  try{
    if(server)await once(server,'listening');
    const origin=server?'http://127.0.0.1:'+server.address().port:deploymentOrigin(process.argv[2]);
    const {pages,assets}=await checkDeployment(origin);
    console.log('Verified',pages,'routes and',assets,'assets on',origin,'including headers, video ranges and 404 handling.');
  }finally{
    server?.close();
  }
}
