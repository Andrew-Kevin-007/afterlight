import assert from 'node:assert/strict';
import test from 'node:test';
import * as sdk from '@stellar/stellar-sdk';
import {reference} from '../web/linked.mjs';
import {prefund} from '../web/registry-run.mjs';
import {network,unit} from '../web/account-keys.mjs';
import {readFileSync} from 'node:fs';
import {registryWasm} from '../web/verify-commitments.mjs';

const r=JSON.parse(readFileSync(new URL('../web/commitments.receipt.json',import.meta.url)));
const account=JSON.parse(readFileSync(new URL('../web/independent.receipt.json',import.meta.url)));
const ref={format:'afterlight-linked-v1',network,owner:r.treasury,controller:account.contract,
  registry:r.contract,opens:r.opens,recipient:r.recipient,terms:{ids:['OPS-1','OPS-2','OPS-3'],amount:'2'}};

test('import accepts only public identifiers and ignores untrusted history and service fields',()=>{
  assert.deepEqual(reference(sdk,{...ref,events:[{result:'success'}],server:'untrusted',paid:true}),ref);
  for(const change of [{format:'wrong'},{network:sdk.Networks.PUBLIC},{owner:r.recipient},{registry:ref.controller},
    {opens:0},{opens:2**32-1},{controller:r.treasury},{recipient:'invalid'},
    {terms:{...ref.terms,amount:'-3'}},{terms:{...ref.terms,ids:['A','A','C']}}]){
    assert.throws(()=>reference(sdk,{...ref,...change}));
  }
});

test('linked deployment checks the Wasm before sending any treasury request',async()=>{
  let calls=0;
  await assert.rejects(prefund(sdk,ref,{getContractWasmByHash:async()=>new Uint8Array()},()=>calls++));
  assert.equal(calls,0);
});

test('two overlapping imports fund just three immutable IDs before the treasury is locked',async()=>{
  const wasm=Buffer.from(registryWasm,'hex');
  const fake={...sdk,hash:bytes=>bytes===wasm?wasm:sdk.hash(bytes)};
  const requests=[];
  const {deploymentAddress}=await import('../web/account-transport.mjs');
  const run=await prefund(fake,{...ref,asset:r.asset},{getContractWasmByHash:async()=>wasm},async(label,op)=>{
    requests.push(label);
    if(requests.length===1)return {returnValue:new sdk.Address(deploymentAddress(fake,op)).toScVal()};
    const call=op.body.value.hostFunction.value;
    const rows=sdk.scValToNative(call.args[0]);
    for(const [,terms] of rows){
      assert.equal(terms.recipient,ref.recipient);
      assert.equal(terms.amount,2n*unit);
    }
    assert.equal(call.functionName.toString(),'fund');
    return {returnValue:sdk.nativeToScVal([4n,2n,0n][requests.length-2]*unit,{type:'i128'})};
  });
  assert.equal(run.expires,ref.opens+5000);
  assert.equal(requests.length,4);
  assert.match(requests[3],/Reimport/);
});

test('linked transport repeats only interrupted reads and never repeats a submission',async()=>{
  const {transport}=await import('../web/lifeboat-transport.mjs');
  let reads=0,writes=0;
  const interrupted=()=>Object.assign(Error('interrupted'),{name:'AxiosError'});
  class TestServer extends sdk.rpc.Server{
    async getNetwork(){if(++reads===1)throw interrupted();return {passphrase:network};}
    async sendTransaction(){writes++;throw interrupted();}
  }
  const {server}=transport({...sdk,rpc:{...sdk.rpc,Server:TestServer}},true);
  assert.equal((await server.getNetwork()).passphrase,network);
  await assert.rejects(server.sendTransaction(),/interrupted/);
  assert.equal(reads,2);
  assert.equal(writes,1);
});
