import './stellar-sdk.js';
import {records} from './archive-data.mjs';
import {archives,archiveReader,runArchive} from './archive-checks.mjs';

// Never install the history adapter in a browser tab or a shared worker.
if(typeof DedicatedWorkerGlobalScope==='undefined'||!(self instanceof DedicatedWorkerGlobalScope))
  throw Error('Use a dedicated worker for the archive.');
try{
  const receipts={};
  await Promise.all(archives.map(async([id,,file])=>{
    try{
      const response=await fetch('./'+file+'.receipt.json',{redirect:'error',credentials:'omit'});
      if(response.ok)receipts[id]=await response.json();
    }catch{ /* This receipt alone will show as unavailable. */ }
  }));
  self.fetch=archiveReader(records);
  self.postMessage(await runArchive(self.StellarSdk,records,receipts));
}catch{
  self.postMessage(null);
}finally{
  self.close();
}
