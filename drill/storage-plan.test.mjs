import test from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '@stellar/stellar-sdk';
import {affordable,planBatches,storageLimits} from './storage-plan.mjs';

const testnet={bytes:132096,entries:200};
const rows=sizes=>sizes.map((bytes,key)=>({key,bytes}));

test('a dormant payroll account and its verifiers fit in three transactions, not one',()=>{
  // Entry sizes read from Testnet on 23 December 2026: account, code, then three verifier contracts.
  const sizes=[3260,37720,248,116196,104,80568,104,61852];
  assert.equal(sizes.reduce((a,b)=>a+b),300052);
  const plan=planBatches(rows(sizes),testnet);
  assert.equal(plan.length,3);
  assert.deepEqual(plan.flatMap(b=>b.keys).sort(),rows(sizes).map(r=>r.key));
  for(const b of plan)assert.equal(b.bytes,b.keys.reduce((n,key)=>n+sizes[key],0));
});

test('a batch may reach the limit exactly but never pass it',()=>{
  assert.equal(planBatches(rows([132095,1]),testnet).length,1);
  assert.equal(planBatches(rows([132095,2]),testnet).length,2);
  assert.equal(planBatches(rows([132096]),testnet).length,1);
  assert.throws(()=>planBatches(rows([132097]),testnet),/larger than a transaction/);
  assert.equal(planBatches(rows([1,1,1]),{bytes:10,entries:2}).length,2);
  for(const bytes of [0,-1,1.5,NaN,undefined])assert.throws(()=>planBatches(rows([bytes]),testnet));
  assert.deepEqual(planBatches([],testnet),[]);
});

test('every entry is restored exactly once for arbitrary sizes',()=>{
  // Fixed-seed generator, so a failure can be replayed.
  let seed=20261223;
  const random=n=>{seed=(seed*1103515245+12345)%2147483648;return seed%n;};
  for(let round=0;round<500;round++){
    const limit={bytes:1000+random(5000),entries:1+random(6)};
    const input=rows(Array.from({length:random(40)},()=>1+random(limit.bytes)));
    const before=structuredClone(input),plan=planBatches(input,limit);
    assert.deepEqual(input,before);
    assert.deepEqual(plan.flatMap(b=>b.keys).sort((a,b)=>a-b),input.map(r=>r.key));
    for(const b of plan){
      assert.ok(b.keys.length>0&&b.keys.length<=limit.entries&&b.bytes<=limit.bytes);
      assert.equal(b.bytes,b.keys.reduce((n,key)=>n+input[key].bytes,0));
    }
    // First fit leaves at most one batch half empty unless the entry count is the constraint.
    const roomy=plan.filter(b=>b.bytes*2<=limit.bytes&&b.keys.length<limit.entries);
    assert.ok(roomy.length<=1);
  }
});

test('an extension adds the most time whose fee fits in one transaction',async()=>{
  const day=17280,asked=[],rent=(perDay,held=0)=>async ledgers=>{
    asked.push(ledgers/day);
    return {ledgers,fee:BigInt(Math.ceil((ledgers-held)/day*perDay))};
  };
  // The verifier alone quoted 283.66 XLM for 90 days on 23 December 2026. The field ends at 429.4967295 XLM.
  const today=31517777;
  assert.equal((await affordable(rent(today),0,90*day,day)).ledgers,90*day);
  assert.equal((await affordable(rent(3*today),0,90*day,day)).ledgers,45*day);
  assert.deepEqual(asked.splice(0),[90,90,45]);
  assert.equal((await affordable(async()=>({fee:0xffffffffn}),0,day,day)).fee,0xffffffffn);
  await assert.rejects(affordable(async()=>({fee:0x100000000n}),0,day,day),/does not fit in one transaction/);
  await assert.rejects(affordable(rent(0xffffffff+1),0,90*day,day),/does not fit in one transaction/);
  assert.deepEqual(asked,[90,45,22.5,11.25,5.625,2.8125,1.40625,1]);
});

test('every paid extension adds time until the storage has 90 days',async()=>{
  const day=17280,wanted=90*day,today=31517777;
  for(const times of [1,2.9,3,10,40,100])for(const start of [0,1,7,45,60,88]){
    let held=start*day,runs=0;
    // The tool leaves storage alone once less than a day is missing.
    while(held<wanted-day){
      const quote=async ledgers=>({ledgers,fee:BigInt(Math.ceil((ledgers-held)/day*today*times))});
      const {ledgers}=await affordable(quote,held,wanted,day);
      assert.ok(ledgers>=held+day&&ledgers<=wanted,`${times} times the rent with ${held/day} days left`);
      held=ledgers;
      assert.ok(++runs<=90);
    }
  }
});

test('storage limits come from the network and use the smaller of read and write',async()=>{
  const cost={txMaxWriteBytes:132096,txMaxDiskReadBytes:200000,txMaxWriteLedgerEntries:200,txMaxDiskReadEntries:150};
  let asked;
  const server=value=>({getLedgerEntries:async key=>{asked=key;return {entries:value?[{val:{value:{value}}}]:[]};}});
  assert.deepEqual(await storageLimits(sdk,server(cost)),{bytes:132096,entries:150});
  assert.equal(asked.type,'configSetting');
  await assert.rejects(storageLimits(sdk,server(null)),/unavailable/);
  for(const field of Object.keys(cost)){
    await assert.rejects(storageLimits(sdk,server({...cost,[field]:0})),/unavailable/);
    await assert.rejects(storageLimits(sdk,server({...cost,[field]:undefined})),/unavailable/);
  }
});
