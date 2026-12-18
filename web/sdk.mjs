// The public review and recorded evidence need no signing library. Load
// the pinned same-origin SDK only after a user chooses wallet verification or a live test.
export const integrity='sha384-XFLlFedMV0w1RG+x1e/VrR49BGtuDQzvn5/guUY+sDYOP/+yiKIVgBn8OuTH/eye';
let loading;
export function loadSdk(){
  if(!loading){
    loading=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/stellar-sdk.js';
      script.integrity=integrity;
      script.crossOrigin='anonymous';
      function fail(){
        script.remove();
        loading=undefined;
        reject(Error('The verified Stellar library could not load. Check your connection or use the recorded example.'));
      }
      script.onload=()=>globalThis.StellarSdk?.Networks?.TESTNET==='Test SDF Network ; September 2015'?resolve():fail();
      script.onerror=fail;
      document.head.append(script);
    });
  }
  return loading;
}
