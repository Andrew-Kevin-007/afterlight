import {compile,fixes} from './compiler.mjs';
import {check} from './firewall.mjs';

// Runs the policy compiler off the page thread. Every verdict still comes from
// compile() and assess(); this file only routes messages. Each reply carries
// the request id so the page can drop answers to superseded requests.
const jobs={
  review:({snapshot,devices,held})=>{
    const report=compile(snapshot,devices);
    return {report,fixes:report.tooLarge?[]:fixes(snapshot,devices,held).slice(0,3)};
  },
  check:({before,after,devices,held})=>check(before,after,devices,held),
};
onmessage=({data:{id,type,input}})=>{
  try{
    if(!Object.hasOwn(jobs,type))throw Error('Unknown request.');
    postMessage({id,result:jobs[type](input)});
  }catch(error){
    postMessage({id,error:error instanceof Error?error.message:'The compiler failed.'});
  }
};
