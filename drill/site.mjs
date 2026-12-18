import {readFileSync} from 'node:fs';

export const web=new URL('../web/',import.meta.url);
export const routes=new Map([['/','index.html'],['/review','review.html'],['/dashboard','dashboard.html'],['/docs','docs.html'],['/support','support.html']]);
export const files=['style.css','home.css','guide.css','console.css','sdk.mjs','timeline.mjs','review.css','review.js','policy.mjs','rehearsal.mjs','custodian.webp','orbit.js','desk.js','site.js','network.mjs','scenarios.mjs','mark.svg','hands.webp','valley.webp','objects.webp','keeper.webp',
  'stellar.svg','rust.svg','node.svg','dm-sans.woff2','instrument.woff2','instrument-italic.woff2','dm-sans-OFL.txt','instrument-OFL.txt'];
export const sdk=new URL('node_modules/@stellar/stellar-sdk/',import.meta.url);
export const vendor=new Map([['stellar-sdk.js','dist/stellar-sdk.min.js'],['stellar-license.txt','LICENSE']]);
export const policy="default-src 'self'; connect-src 'self' https://horizon-testnet.stellar.org https://friendbot.stellar.org https://horizon.stellar.org; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'";
const load=file=>readFileSync(new URL(file,web),'utf8');
export function page(path,hosted=false){
  const name=routes.get(path);
  const template=load('shell.html');
  const styles=path==='/'?'home':path==='/dashboard'?'console':path==='/review'?'review':'guide';
  const script=path==='/dashboard'?'desk':path==='/review'?'review':null;
  const [title,body]=load(name).trim().split(/\r?\n([\s\S]*)/);
  return template.replace('@@title@@',()=>title).replace('@@mode@@',hosted?'static':'local')
    .replace('@@class@@',name.split('.')[0]).replace('@@body@@',()=>body)
    .replace('@@styles@@','<link rel="stylesheet" href="/'+styles+'.css">')
    .replace('@@script@@',script?'<script type="module" src="/'+script+'.js"></script>':
      path==='/'?'<script defer src="/orbit.js"></script>':'')
    .replaceAll('@@report@@',hosted?'/report.json':'/api/report/example');
}
