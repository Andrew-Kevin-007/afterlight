// Use the build-output helpers shipped with the installed cf CLI. Only copy the listed modules.
import {resolve,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {buildSite} from '../drill/build-site.mjs';
const globalModules=process.env.CF_MODULES;
if(!globalModules)throw Error('Set CF_MODULES to the output of npm root -g.');
const lib=name=>import(pathToFileURL(resolve(globalModules,'cf/node_modules/@cloudflare',name,'dist/index.mjs')));
const {loadAndParseConfig}=await lib('config');
const {getWorkerBundleDir,getWorkerAssetsDir,writeRootConfig,writeWorkerConfig}=await lib('build-output-utils');
const root=process.cwd(),buildContext={isPreview:false,mode:'production'};
const {config}=await loadAndParseConfig(resolve('cloudflare.config.ts'),buildContext);
const mainModule='worker.mjs', modules={};
for(const name of ['service/worker.mjs','web/login-message.mjs','web/scenarios.mjs','web/horizon-read.mjs']){
  const dest=resolve(getWorkerBundleDir(root),basename(name));
  await mkdir(dirname(dest),{recursive:true});
  const source=await readFile(name,'utf8');
  await writeFile(dest,source.replaceAll("from '../web/","from './"));
  modules[basename(name)]={type:'esm'};
}
await writeRootConfig({root,buildContext,settings:config.settings});
await writeWorkerConfig({root,config:config.worker,manifest:{type:'complete',mainModule,modules}});
// The CLI copy helper skips existing files. Rebuild the allowlisted assets on every invocation.
buildSite(getWorkerAssetsDir(root));
