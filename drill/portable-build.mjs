import {readFileSync,mkdirSync,writeFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {integrity} from '../web/sdk.mjs';

const modules=['account-keys','account-deployment','account-fees','account-transport','exposure',
  'handover','lifeboat-transport','payday','proof-check','sdk','registry-run','verify-commitments','standalone','testnet-read','verify-account'];
const digest=body=>'sha384-'+createHash('sha384').update(body).digest('base64');
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Every byte comes from the public build allowlist or one of three named sources.
// Embed ES modules as data URLs, keeping browser module semantics on file://.
export function portableRelay(entries,source){
  const file=name=>readFileSync(source(new URL('../portable/'+name,import.meta.url)),'utf8').replaceAll('\r\n','\n');
  const publicText=name=>entries.get(name).toString('utf8');
  const sdk=publicText('stellar-sdk.js');
  if(digest(sdk)!==integrity||/<\/script/i.test(sdk))throw Error('Unexpected Stellar SDK');
  const imports={};
  for(const name of [...modules,'continuity','relay']){
    const js=(modules.includes(name)?publicText(name+'.mjs'):file(name+'.mjs'))
      .replace(/(from\s+|import\()'(?:(?:\.\.\/web|\.)\/)([a-z-]+\.mjs)'/g,"$1'relay/$2'");
    imports['relay/'+name+'.mjs']='data:text/javascript;base64,'+Buffer.from(js).toString('base64');
  }
  const map=JSON.stringify({imports}),boot="import 'relay/relay.mjs';";
  const scripts=[sdk,map,boot].map(body=>"'"+digest(body)+"'").join(' ');
  const licenses=['license.txt','notice.txt','stellar-license.txt'].map(publicText).join('\n');
  return file('relay.html').replace('@@hashes@@',scripts).replace('@@licenses@@',()=>escape(licenses))
    .replace('@@modules@@',()=>map).replace('@@sdk@@',()=>sdk).replace('@@boot@@',boot);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}

async function main(){
  const {manifest}=await import('./build-site.mjs');
  const bytes=manifest().get('afterlight-relay.txt');
  if(!bytes)throw Error('The public build did not include the portable relay.');
  mkdirSync('out',{recursive:true});
  const path='out/afterlight-relay.html';
  const current=lstatSync(path,{throwIfNoEntry:false});
  if(!lstatSync('out').isDirectory()||current&&(!current.isFile()||current.nlink!==1))
    throw Error('Expected a regular output file.');
  writeFileSync(path,bytes);
  console.log(path,'SHA-256',createHash('sha256').update(bytes).digest('hex'));
}
