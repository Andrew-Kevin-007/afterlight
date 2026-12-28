// Local consistency checks only. Never mark a live verification as successful here.
export function checkArchive(){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./archive-worker.mjs',import.meta.url),{type:'module'});
    const finish=data=>{
      worker.terminate();
      clearTimeout(timer);
      if(Array.isArray(data)&&data.length===5)resolve(data);
      else reject(Error('The saved Testnet records could not be checked.'));
    };
    const timer=setTimeout(()=>finish(null),30000);
    worker.onmessage=event=>finish(event.data);
    worker.onerror=worker.onmessageerror=()=>finish(null);
  });
}
