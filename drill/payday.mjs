// A real payday on disposable Testnet accounts, through the same module as the page.
import assert from 'node:assert/strict';
import * as sdk from '@stellar/stellar-sdk';
import {openPayday,parsePeople,readPayday,relay} from '../web/payday.mjs';
import {transport} from '../web/lifeboat-transport.mjs';
import {unit} from '../web/account-keys.mjs';

if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Pass --testnet to create a disposable payday.');
// The shared transport reads the library from the page global.
globalThis.StellarSdk=sdk;
const say=text=>console.log(text);
const keys=['150','90.5','210'].map(amount=>({key:sdk.Keypair.random(),amount}));
const {lines,errors}=parsePeople(keys.map((p,i)=>`Person ${i+1}, ${p.key.publicKey()}, ${p.amount}`).join('\n'),sdk);
assert.deepEqual(errors,[]);
const exit=sdk.Keypair.random().publicKey();
const ref=await openPayday(sdk,{lines,exit,progress:say,record:(step,e)=>say([step,e.code??e.result,e.ledger,e.hash].filter(Boolean).join(' · '))});
const before=await readPayday(sdk,ref);
assert.ok(before.guaranteed&&before.rows.every(r=>!r.paid));
assert.equal((await readPayday(sdk,{...ref,exit:sdk.Keypair.random().publicKey()})).guaranteed,false);
// Neither relay holds a company key.
const collect=relay(sdk),again=relay(sdk);
const first=await collect(ref.contract,1),repeat=await again(ref.contract,1);
assert.deepEqual([first.paid,repeat.paid],[true,false]);
for(const row of [0,2])assert.equal((await collect(ref.contract,row)).paid,true);
const after=await readPayday(sdk,ref);
assert.ok(after.rows.every(r=>r.paid)&&after.owed===0n);
const {values}=await transport(sdk).entries(keys.map(p=>p.key),after.ledger);
// Each new address was opened with 1 XLM.
assert.deepEqual(values.map(a=>a.balance),lines.map(l=>l.amount+unit));
say(`Payday ${ref.contract}: 3 people paid once without a company key. A repeat paid nothing. A wrong exit wallet was not confirmed.`);
say(`First payment ${first.hash}`);
