// Compare a local contract build with the code deployed on Testnet. contracts/account/README.md lists the build commands.
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {payrollHash,proofDependencies,verifierHash} from '../web/account-deployment.mjs';
import {check,hex} from '../web/account-keys.mjs';

const sha256=data=>createHash('sha256').update(data).digest('hex');

function reader(bytes){
  let at=0;
  function byte(){
    check(at<bytes.length,'Truncated module.');
    return bytes[at++];
  }
  function number(){
    let value=0,scale=1,next;
    do{
      next=byte();
      value+=(next&127)*scale;
      scale*=128;
    }while(next>127);
    return value;
  }
  function take(length){
    check(length<=bytes.length-at,'Truncated module.');
    return bytes.subarray(at,at+=length);
  }
  return {byte,number,take,at:()=>at,more:()=>at<bytes.length,since:from=>hex(bytes.subarray(from,at))};
}

// The raw bytes between a function's calls, and the numbers of the functions it calls.
function body(input){
  const code=[],calls=[];
  let from=0;
  const skip=count=>{while(count--)input.number();};
  for(let groups=input.number();groups;groups--){
    input.number();
    input.byte();
  }
  while(input.more()){
    const op=input.byte();
    if(op===0x10){ // call
      code.push(input.since(from));
      calls.push(input.number());
      from=input.at();
    }else if(op===0x0e)skip(input.number()+1); // br_table
    else if(op===0x11||op>=0x28&&op<=0x3e)skip(2); // call_indirect, load, store
    else if(op>=0x02&&op<=0x04||op===0x0c||op===0x0d||op>=0x20&&op<=0x24||op>=0x3f&&op<=0x42)skip(1);
    else check(op<0x02||[0x05,0x0b,0x0f,0x1a,0x1b].includes(op)||op>=0x45&&op<=0xc4,'Unsupported instruction.');
  }
  code.push(input.since(from));
  return {code,calls};
}

function parse(bytes){
  check(WebAssembly.validate(bytes),'Not a valid WebAssembly module.');
  const input=reader(bytes),sections=[];
  input.take(8);
  while(input.more())sections.push([input.byte(),input.take(input.number())]);
  function list(id,entry){
    const rows=reader(sections.find(s=>s[0]===id)?.[1]??[0]);
    return Array.from({length:rows.number()},()=>entry(rows));
  }
  check(!sections.some(([id])=>id===8),'Unsupported start function.');
  const imports=list(2,rows=>{
    rows.take(rows.number());
    rows.take(rows.number());
    check(rows.byte()===0,'Unsupported import.');
    return rows.number();
  }).length;
  const types=list(3,rows=>rows.number());
  const functions=list(10,rows=>body(reader(rows.take(rows.number())))).map((f,i)=>({type:types[i],...f}));
  const exports=list(7,rows=>[hex(rows.take(rows.number())),rows.byte(),rows.number()]);
  const tables=list(9,rows=>{
    const from=rows.at();
    check(rows.byte()===0&&rows.byte()===0x41,'Unsupported function table.');
    rows.number();
    check(rows.byte()===0x0b,'Unsupported function table.');
    return [rows.since(from),Array.from({length:rows.number()},()=>rows.number())];
  });
  // These four sections name functions by number. Every other section must be identical.
  const rest=sections.map(([id,data])=>[id,[3,7,9,10].includes(id)?'':hex(data)]);
  return {imports,functions,exports,tables,rest};
}

// Name each function after its own code and, round by round, the names of the functions it calls.
// The names are final once a round tells no further functions apart.
function identify({imports,functions}){
  const known=Array.from({length:imports},(_,i)=>'import '+i);
  let names=[...known,...functions.map(()=>'')];
  for(let distinct=0;;){
    names=[...known,...functions.map(f=>sha256(JSON.stringify([f.type,f.code,f.calls.map(n=>names[n])])))];
    const found=new Set(names).size;
    if(found===distinct)return names;
    distinct=found;
  }
}

// How many functions only changed their number. Any other difference is an error.
export function renumbered(built,deployed){
  const [a,b]=[built,deployed].map(parse),[x,y]=[a,b].map(identify);
  const same=(left,right,part)=>
    check(JSON.stringify(left)===JSON.stringify(right),'A different program. First difference: '+part+'.');
  const exported=(m,names)=>m.exports.map(([name,kind,n])=>[name,kind,kind?n:names[n]]);
  const table=(m,names)=>m.tables.map(([offset,list])=>[offset,list.map(n=>names[n])]);
  same(a.rest,b.rest,'a section without function numbers');
  same(x.toSorted(),y.toSorted(),'a function');
  same(exported(a,x),exported(b,y),'an export');
  same(table(a,x),table(b,y),'the function table');
  return x.filter((name,i)=>name!==y[i]).length;
}

function main(){
  const root=new URL('../',import.meta.url),read=path=>readFileSync(new URL(path,root));
  const [[,periodic],[,constraints]]=proofDependencies;
  for(const [name,path,pinned] of [
    ['account','contracts/account/dist/afterlight_account.wasm',payrollHash],
    ['periodic','contracts/stark-verifier/dist/pokos_periodic.wasm',periodic],
    ['constraints','contracts/stark-verifier/dist/pokos_constraints.wasm',constraints],
    ['verifier','contracts/stark-verifier/dist/pokos_verifier.wasm',verifierHash],
    ['prover','contracts/stark-prover/target/wasm32v1-none/release/pokos_web.wasm',sha256(read('web/pokos_web.wasm'))],
  ]){
    let result='same bytes';
    try{
      check(existsSync(new URL(path,root)),'Not built. See contracts/account/README.md.');
      const built=read(path);
      if(sha256(built)!==pinned){
        check(name==='verifier','Different bytes.');
        const deployed=read('drill/fixtures/pokos_verifier.wasm');
        check(sha256(deployed)===pinned,'The saved verifier is not the deployed one.');
        result='same program, '+renumbered(built,deployed)+' functions in another order';
      }
    }catch(error){
      result=error.message;
      process.exitCode=1;
    }
    console.log(name.padEnd(12)+pinned.slice(0,16)+'  '+result);
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
