import {readFileSync} from 'node:fs';
import {resolve, published, render} from './frames.mjs';

export const web=new URL('../web/',import.meta.url);
export const routes=new Map([['/','index.html'],['/demo','demo.html'],['/review','review.html'],['/dashboard','console-page.html'],['/drill','dashboard.html'],['/docs','docs.html'],['/support','support.html']]);
const licensed=process.env.AFTERLIGHT_DIE_GROTESK==='1';
routes.set('/protect','protect.html');
routes.set('/wallet','onboard.html');
routes.set('/payday','payday.html');
routes.set('/incident','incident.html');
routes.set('/testnet','testnet.html');
const media=resolve(web);
export const files=[...new Set([
  'archive.mjs','archive-worker.mjs','archive-checks.mjs','archive-data.mjs','reimport.mjs','reimport.css',
  'agent-live.mjs','agent-meter.mjs','testnet.css','testnet.js','experiments.mjs',
  'standalone.mjs','standalone.receipt.json','verify-service.mjs','service.receipt.json','verify-commitments.mjs','registry-run.mjs','commitments.receipt.json',
  'linked.mjs','linked-ui.mjs','continuity-audit.mjs','trials.mjs','incident.js','incident.css','incident.mjs','continuity.mjs','afterlight-payroll.webm','afterlight-incident.webm','payroll.receipt.json','independent.receipt.json','race.receipt.json','onboard.js','login-message.mjs',
  'payday.js','payday.css','payday.mjs','protect.js','protect.css','account.mjs','account-transport.mjs','account-fees.mjs','account-keys.mjs','account-run.mjs',
  'exposure.mjs','account-proof.mjs','account-proof-worker.mjs','proof-check.mjs','testnet-read.mjs','account-deployment.mjs','pokos_web.wasm','permissions.mjs','verify-account.mjs',
  'runs.mjs','navigation.js','console-tour.mp4','console-tour-phone.mp4',
  'pond.png','lab.png','varial.png','vault.ico','landing.js','landing.css','console-tour.webp','console-tour-phone.webp','console-tour.webm','console-tour-phone.webm',
  'demo.js','handover.mjs','lookup.js','receipt.mjs',
  'lifeboat.mjs','lifeboat-transport.mjs','rescue.js','verify-handover.mjs',
  'style.css','workspace.css','home.css','guide.css','console.css','review.css',
  'wallet.mjs','wallet-return.mjs','sdk.mjs','timeline.mjs','review.js','guide-path.mjs','policy.mjs','rehearsal.mjs','tour.js','desk.js',
  'site.js','network.mjs','horizon-read.mjs','scenarios.mjs','compiler.mjs','compiler-worker.mjs','firewall.mjs','remedy.mjs',
  'assurance.mjs','drills.mjs','showcase.mjs','shapes.mjs','drift.mjs','drift-ui.mjs','attest.mjs','org.mjs','attest-ui.mjs','org-ui.mjs',
  'readiness.mjs','evidence.mjs','evidence-ui.mjs',
  'soroban.mjs','recovery30.mjs','assurance-keys.mjs','models-ui.mjs','pq.mjs','presets.mjs','agent-guard.mjs','plan-ui.mjs','tierc.mjs','tierd.mjs','checklist.mjs','ceremony.mjs','runbook.mjs','training.mjs','steps-ui.mjs','guardian.mjs','family-office.mjs','import-core.mjs','import-safe.mjs','import-squads.mjs','import-ui.mjs','mark.svg','icons.svg','help.svg','dock.svg','freeze.webp','freeze-phone.webp',
  'stellar.svg','rust.svg','node.svg','inter.woff2','inter-OFL.txt',
  ...(licensed?['die-grotesk.woff2','die-grotesk.css']:[]),
  ...published(media),
])];
const sdk=new URL('node_modules/@stellar/stellar-sdk/',import.meta.url);
const repo=new URL('../',import.meta.url);
// Files served from outside web/. The prover module is Apache-2.0 work, so its license and notice travel with it.
export const vendor=new Map([
  ['stellar-sdk.js',new URL('dist/stellar-sdk.min.js',sdk)],['stellar-license.txt',new URL('LICENSE',sdk)],
  ['license.txt',new URL('LICENSE',repo)],['notice.txt',new URL('NOTICE',repo)],
]);
export const policy="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://horizon-testnet.stellar.org https://friendbot.stellar.org https://horizon.stellar.org https://soroban-testnet.stellar.org; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'";
const load=file=>readFileSync(new URL(file,web),'utf8');
export function page(path,hosted=false){
  const name=routes.get(path);
  const [title,source]=load(name).trim().split(/\r?\n([\s\S]*)/);
  if(['/','/demo','/dashboard','/protect','/wallet','/incident','/payday','/testnet'].includes(path)){
    return load('live.html').replace('@@mode@@',hosted?'static':'local')
      .replaceAll('@@title@@',()=>title).replace('@@body@@',()=>source)
      .replace('@@type@@',(path==='/'?'<script type="module" src="/landing.js"></script>':path==='/incident'?'<link rel="stylesheet" href="/reimport.css">':'')+(licensed?'<link rel="stylesheet" href="/die-grotesk.css">':'')+'<link rel="stylesheet" href="/landing.css">'+(['/protect','/incident','/payday','/testnet'].includes(path)?'<link rel="stylesheet" href="'+path+'.css">':''))
      .replace('@@class@@',path==='/'?'landing':path==='/dashboard'?'console-page':'public-page')
      .replace('@@console@@',()=>path==='/dashboard'?load('console.html').replace('<h2>Transaction log</h2>','<h1>Transaction log</h1>'):load('console.html'))
      .replace(/@@icon:([a-z-]+)@@/g,(_,id)=>'<svg aria-hidden="true"><use href="/icons.svg#'+id+'"/></svg>')
      .replace('@@script@@',path==='/wallet'?'onboard':path==='/'||path==='/dashboard'?'lookup':path.slice(1));
  }
  const workspace=path==='/drill'||path==='/review';
  const layout=load(workspace?'workspace.html':'public.html');
  const template=load('shell.html').replace('@@layout@@',()=>layout);
  const styles=path==='/drill'?'console':workspace?'review':'guide';
  const script=path==='/drill'?'desk':workspace?'review':null;
  return template.replaceAll('@@title@@',()=>title).replace('@@mode@@',hosted?'static':'local')
    .replace('@@class@@',name.split('.')[0]).replace('@@body@@',()=>source)
    .replace('@@font@@',licensed?'die-grotesk.woff2':'inter.woff2')
    .replace('@@styles@@',(licensed?'<link rel="stylesheet" href="/die-grotesk.css">\n':'')+
      (workspace?'<link rel="stylesheet" href="/workspace.css">\n':'')+
      '<link rel="stylesheet" href="/'+styles+'.css">')
    .replace('@@script@@',script?'<script type="module" src="/'+script+'.js"></script>':'')
    .replace(/@@frame:([a-z-]+)@@/g,(_,id)=>render(id,media.get(id)))
    .replace(/@@icon:([a-z-]+)@@/g,(_,icon)=>
      '<svg class="icon" aria-hidden="true"><use href="/icons.svg#'+icon+'"/></svg>')
    .replaceAll('@@report@@',hosted?'/report.json':'/api/report/example');
}

const mime={
  wasm:'application/wasm',
  ico:'image/x-icon',html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',
  json:'application/json',svg:'image/svg+xml',txt:'text/plain',webp:'image/webp',
  woff2:'font/woff2',webm:'video/webm',mp4:'video/mp4',png:'image/png',jpg:'image/jpeg',
};

// Only called after the local runner or the preview has resolved its allowlist.
export function serveAsset(req,res,name,body){
  const type=mime[name.split('.').pop()];
  res.setHeader('Content-Type',type);
  if(type?.startsWith('video/')){
    res.setHeader('Accept-Ranges','bytes');
    const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range??'');
    if(req.method==='GET'&&match&&(match[1]||match[2])){
      const start=match[1]?Number(match[1]):Math.max(0,body.length-Number(match[2]));
      const end=match[1]&&match[2]?Math.min(Number(match[2]),body.length-1):body.length-1;
      if(start>end||start>=body.length){
        return res.writeHead(416,{'Content-Range':'bytes */'+body.length}).end();
      }
      res.statusCode=206;
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+body.length);
      body=body.subarray(start,end+1);
    }
  }
  res.setHeader('Content-Length',body.length);
  res.end(body);
}
