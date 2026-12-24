import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {renumbered} from './contracts-check.mjs';
import {verifierHash} from '../web/account-deployment.mjs';

const text=s=>[s.length,...Buffer.from(s)];
const section=(id,...data)=>[id,data.length,...data];
const vector=rows=>[rows.length,...rows.flat()];
const base=['leaf','middle','run'];

// Function 0 is an import. `order` numbers the others. Nothing uses the twin, a second leaf.
function build(order=base,{
  constant=7,type=1,callee='middle',exported='run',table=['leaf','middle'],offset=1,global=1,extra=[],
}={}){
  const number=name=>1+order.indexOf(name);
  const functions={
    leaf:[type,[0x41,constant,0x0b]],
    twin:[type,[0x41,constant,0x0b]],
    middle:[0,[0x10,number('leaf'),0x1a,0x10,0,0x0b]],
    run:[0,[0x02,0x40,0x0c,0,0x0b,0x10,number(callee),0x0b]],
  };
  const bytes=Uint8Array.from([0,0x61,0x73,0x6d,1,0,0,0,
    ...section(1,...vector([[0x60,0,0],[0x60,0,1,0x7f],[0x60,0,1,0x7f]])),
    ...section(2,...vector([[...text('e'),...text('f'),0,0]])),
    ...section(3,...vector(order.map(name=>functions[name][0]))),
    ...section(4,1,0x70,0,8),
    ...section(6,...vector([[0x7f,0,0x41,0,0x0b],[0x7f,0,0x41,1,0x0b]])),
    ...section(7,...vector([[...text('go'),0,number(exported)],[...text('end'),3,global]])),
    ...section(9,1,0,0x41,offset,0x0b,...vector(table.map(number))),
    ...section(10,...vector(order.map(name=>[functions[name][1].length+1,0,...functions[name][1]]))),
    ...extra]);
  assert.ok(WebAssembly.validate(bytes));
  return bytes;
}

test('a rebuild may only number its functions differently',()=>{
  const orders=base.flatMap(a=>base.flatMap(b=>base.map(c=>[a,b,c]))).filter(order=>new Set(order).size===3);
  assert.equal(orders.length,6);
  for(const order of orders){
    assert.equal(renumbered(build(order),build()),order.filter((name,i)=>name!==base[i]).length);
  }
  assert.equal(renumbered(build(['twin','leaf','middle','run']),build(['leaf','twin','middle','run'])),0);
  assert.equal(renumbered(build(['leaf','middle','run','twin']),build(['leaf','twin','middle','run'])),3);
});

test('any other difference is refused in every order',()=>{
  const changes=[
    {constant:8},{type:2},{callee:'run'},{exported:'middle'},{table:['middle','leaf']},{table:['leaf']},{offset:2},{global:0},
    {extra:section(0,...text('note'))},
  ];
  for(const order of [base,['run','leaf','middle']])for(const change of changes){
    assert.throws(()=>renumbered(build(order,change),build()),/A different program/,JSON.stringify(change));
  }
  const more=build([...base,'twin']);
  assert.throws(()=>renumbered(more,build()),/A different program/);
  assert.throws(()=>renumbered(build(),more),/A different program/);
  assert.throws(()=>renumbered(build().subarray(0,-1),build()),/Not a valid WebAssembly module/);
});

test('the saved verifier is the deployed one and no single byte of it can change',()=>{
  const deployed=readFileSync(new URL('fixtures/pokos_verifier.wasm',import.meta.url));
  assert.equal(createHash('sha256').update(deployed).digest('hex'),verifierHash);
  assert.equal(renumbered(deployed,deployed),0);
  for(let at=8;at<deployed.length;at+=2903){
    const changed=Uint8Array.from(deployed);
    changed[at]^=1;
    assert.throws(()=>renumbered(changed,deployed),undefined,'byte '+at);
  }
});
