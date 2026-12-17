import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { fork, execFile } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = new URL('../out/', import.meta.url);
const web = new URL('../web/', import.meta.url);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const assets = new Map([
  ['/hands.png','hands.png'], ['/valley.png','valley.png'],
  ['/', 'index.html'], ['/dashboard','dashboard.html'], ['/style.css','style.css'],
  ['/orbit.js','orbit.js'], ['/desk.js','desk.js'], ['/mark.svg','mark.svg'],
]);
const mime = {html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};
function read(id) {
  if (id !== 'example' && !uuid.test(id)) return;
  const dir = new URL(id+'/',root);
  const file = new URL('report.json',dir);
  if (!existsSync(file) || lstatSync(dir).isSymbolicLink() || !lstatSync(file).isFile()) return;
  const data = JSON.parse(readFileSync(file,'utf8'));
  if (id !== 'example' && data.run !== id) return;
  return data;
}
function history() {
  const list = [];
  for (const id of readdirSync(root)) {
    if (!uuid.test(id)) continue;
    try {
      const r = read(id);
      if (r) list.push({id,started:r.started,status:r.status});
    } catch { /* Incomplete writes are picked up on the next poll. */ }
  }
  return list.sort((a,b)=>Date.parse(b.started)-Date.parse(a.started));
}
function launch() {
  return fork(new URL('run.mjs',import.meta.url),[],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:['ignore','ignore','ignore','ipc'],
    timeout:900000, windowsHide:true,
  });
}
export function dashboard(start=launch) {
  let active, last, next=0, verifying=false;
  const runnable = () => existsSync(process.env.AFTERLIGHT_BIN ?? new URL('../target/release/afterlight'+
    (process.platform==='win32'?'.exe':''),import.meta.url)) &&
    existsSync(new URL('node_modules/@stellar/stellar-sdk/package.json',import.meta.url));
  const server = createServer((req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control','no-store');
    function send(code,data,type='application/json') {
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});
      res.end(typeof data==='string'?data:JSON.stringify(data));
    }
    const host = '127.0.0.1:'+server.address().port;
    if (req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))
      return send(403,{error:'Local requests only'});
    const path=req.url;
    try {
      if (req.method==='POST' && (path==='/api/run'||path.startsWith('/api/verify/'))) {
        if (req.headers.origin!=='http://'+host || req.headers['x-afterlight']!=='drill'
          || req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0)
          return send(403,{error:'Use the local console'});
        if (verifying) return send(409,{error:'Report verification in progress'});
        if (path.startsWith('/api/verify/')) {
          const id=path.slice('/api/verify/'.length);
          const r=read(id);
          if (!r || !['complete','enrolled successor confirmed'].includes(r.status))
            return send(404,{error:'Select a finished report'});
          if (!runnable()) return send(503,{error:'Complete local setup first'});
          const report=new URL(id+'/report.json',root);
          const archive=existsSync(new URL('transactions.json',report));
          execFile(process.execPath,[fileURLToPath(new URL('verify.mjs',import.meta.url)),fileURLToPath(report)],
            {timeout:60000,windowsHide:true},error=>{
              verifying=false;
              if(error) return send(422,{error:'Verification failed. Check the report and local CLI.'});
              send(200,{archive});
            });
          verifying=true;
          return;
        }
        if (active) return send(409,{error:'A drill is already running'});
        if (Date.now()<next) return send(429,{error:'Wait one minute between starts'});
        if (!runnable() && start===launch) return send(503,{error:'Build the release CLI and install drill dependencies first'});
        const child=start();
        active={started:new Date().toISOString(),transactions:[]};
        last=null;
        next=Date.now()+60000;
        child.on('message',msg=>{
          if (msg.run && uuid.test(msg.run)) active.id=msg.run;
          if (msg.event) active.transactions.push(msg.event);
        });
        child.on('error',()=>{ /* close reports the failed launch */ });
        child.once('close',code=>{
          last={id:active.id,failed:code!==0};
          active=null;
        });
        return send(202,{started:true});
      }
      if (req.method!=='GET') return send(405,{error:'Method unavailable'});
      if (assets.has(path)) {
        const file=assets.get(path);
        if (file.endsWith('.png')) {
          res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'private, max-age=3600'});
          return res.end(readFileSync(new URL(file,web)));
        }
        return send(200,readFileSync(new URL(file,web),'utf8'),mime[file.split('.').pop()]);
      }
      if (path==='/api/state') return send(200,{active,last,runnable:runnable(),runs:history()});
      if (path.startsWith('/api/report/')) {
        const data=read(path.slice(12));
        if (data) return send(200,data);
      }
      return send(404,{error:'Unavailable'});
    } catch {return send(500,{error:'Unable to load local data'});}
  });
  return server;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  dashboard().listen(4180,'127.0.0.1',()=>console.log('Afterlight at http://127.0.0.1:4180'));
}
