import {readFileSync} from 'node:fs';

export const web=new URL('../web/',import.meta.url);
export const routes=new Map([['/','index.html'],['/dashboard','dashboard.html'],['/docs','docs.html'],['/support','support.html']]);
export const files=['style.css','orbit.js','desk.js','site.js','network.mjs','scenarios.mjs','mark.svg','hands.png','valley.png','objects.png','keeper.png',
  'stellar.svg','rust.svg','node.svg','manrope.ttf','newsreader.ttf','newsreader-OFL.txt','manrope-OFL.txt'];
export const sdk=new URL('node_modules/@stellar/stellar-sdk/',import.meta.url);
export const vendor=new Map([['stellar-sdk.js','dist/stellar-sdk.min.js'],['stellar-license.txt','LICENSE']]);
export const policy="default-src 'self'; connect-src 'self' https://horizon-testnet.stellar.org https://friendbot.stellar.org https://horizon.stellar.org; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'";
const load=file=>readFileSync(new URL(file,web),'utf8');
export function page(path,hosted=false){
  const name=routes.get(path);
  const template=load('shell.html');
  const [title,body]=load(name).trim().split(/\r?\n([\s\S]*)/);
  return template.replace('@@title@@',()=>title).replace('@@mode@@',hosted?'static':'local')
    .replace('@@class@@',name.split('.')[0]).replace('@@body@@',()=>body)
    .replace('@@script@@',path==='/'?'<script defer src="/orbit.js"></script>':path==='/dashboard'?'<script defer src="/stellar-sdk.js"></script><script type="module" src="/desk.js"></script>':'')
    .replaceAll('@@report@@',hosted?'/report.json':'/api/report/example');
}
