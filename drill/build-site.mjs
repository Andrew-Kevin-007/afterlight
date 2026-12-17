import {mkdirSync,copyFileSync,writeFileSync} from 'node:fs';
import {web,routes,files,page,policy,vendor,sdk} from './site.mjs';

// Only publish the explicit browser assets and the bundled public report.
const out=new URL('dist/',web);
mkdirSync(out,{recursive:true});
for(const [path] of routes){
  const dir=new URL(path==='/'?'./':path.slice(1)+'/',out);
  mkdirSync(dir,{recursive:true});
  writeFileSync(new URL('index.html',dir),page(path,true));
}
for(const name of files) copyFileSync(new URL(name,web),new URL(name,out));
for(const [name,src] of vendor) copyFileSync(new URL(src,sdk),new URL(name,out));
copyFileSync(new URL('../out/example/report.json',web),new URL('report.json',out));
writeFileSync(new URL('_headers',out),'/*\n  Content-Security-Policy: '+policy+'\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n');
console.log('Static site ready in web/dist');
