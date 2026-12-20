import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderPicker,renderFit,renderPq,renderAgent,renderAgentEditor} from '../web/plan-ui.mjs';
import {list,get,fit,evaluate} from '../web/presets.mjs';
import {plan} from '../web/pq.mjs';
import {simulate,scenarios,parse} from '../web/agent-guard.mjs';
import {customPolicy} from '../web/policy.mjs';

class Node {
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.className='';this.ownerDocument={createElement:t=>new Node(t)};}
  append(...i){this.children.push(...i);}
  replaceChildren(...i){this.children=i;}
  set textContent(v){this.children=[String(v)];}
}
const text=n=>typeof n==='string'?n:n.children.map(text).join('');
const find=(n,tag)=>typeof n==='string'?[]:[...(n.tag===tag?[n]:[]),...n.children.flatMap(c=>find(c,tag))];
const s=customPolicy([1,1,1,1],1,2,3);
const k=s.keys.map(x=>x.key);

test('the picker has one button per preset and reports the choice',()=>{
  const c=new Node('div'),picked=[];
  renderPicker(c,list(),id=>picked.push(id));
  const b=find(c,'button');
  assert.deepEqual(b.map(x=>x.dataset.preset),list().map(p=>p.id));
  b[1].onclick();
  assert.deepEqual(picked,['grant-program']);
});
test('fit shows the template gaps and the preset risks',()=>{
  const c=new Node('div'),p=get('grant-program');
  const weak={...evaluate('grant-program').snapshot,limits:{low_threshold:1,med_threshold:1,high_threshold:2}};
  renderFit(c,p,fit('grant-program',weak,[0,1,2,3]));
  assert.match(text(c.children[0]),/differences? from the Grant program template/);
  assert.match(c.children[0].className,/at-risk/);
  assert.equal(find(c,'li').length>=p.risks.length+1,true);
  const ok=new Node('div');
  renderFit(ok,p,[]);
  assert.match(ok.children[0].className,/both/);
  assert.match(text(ok.children[0]),/No difference/);
  assert.match(text(ok),/rubric points are unchanged/);
});
test('fit counts only real gaps, and says so when nothing was compared or assumed',()=>{
  const p=get('grant-program'),note=code=>[{code,severity:'info',text:code}];
  const big=new Node('div');
  renderFit(big,p,note('gap-too-large'));
  assert.match(text(big.children[0]),/Not compared with the Grant program template/);
  assert.doesNotMatch(text(big.children[0]),/difference/);
  const info=new Node('div');
  renderFit(info,p,note('gap-unmodelled'));
  assert.match(text(info.children[0]),/No difference/);
  const assumed=new Node('div');
  renderFit(assumed,p,note('devices-assumed'));
  assert.match(text(assumed),/each key was counted as its own device/);
  const issuer=new Node('div'),a=get('anchor-issuer'),snap=evaluate('anchor-issuer').snapshot;
  renderFit(issuer,a,[],{...snap,flags:undefined});
  assert.match(text(issuer),/issuer flags/);
  const read=new Node('div');
  renderFit(read,a,[],{...snap,flags:{auth_revocable:false}});
  assert.doesNotMatch(text(read),/did not run/);
});
test('the agent panel says when a run was cut short',()=>{
  const c=new Node('div'),rules={agent:k[0],asset:'native',perTx:'0.0000001',daily:'1000.0000000',cosignAbove:'100.0000000',allowlist:[k[1]],revoked:false};
  renderAgent(c,[simulate(rules,'drip')]);
  assert.match(text(c),/10000000001 payments in all; the first 50/);
  assert.match(text(c),/maximum for the full run/);
  const rows=find(c.children[2],'tr');
  assert.equal(text(rows[1].children[1]),'10000000001');
});
test('the post-quantum panel lists every step with its source and claims no safety',()=>{
  const c=new Node('div');
  renderPq(c,plan(s,{devices:[0,1,2,3]}));
  assert.equal(find(c,'li').filter(l=>l.dataset.status).length,5);
  assert.match(text(c),/not a score and does not say any account is quantum-safe/);
  assert.match(text(c),/\(facts sections 4 and 5\)/);
  assert.throws(()=>renderPq(new Node('div'),{}));
});
test('the agent panel shows the label and assumptions above the table',()=>{
  const c=new Node('div'),rules={agent:k[0],asset:'native',perTx:'10.0000000',daily:'30.0000000',cosignAbove:'20.0000000',allowlist:[k[1]],revoked:false};
  renderAgent(c,scenarios.map(x=>simulate(rules,x)));
  assert.equal(c.children[0].children[0],'[SIMULATED CAPABILITY]');
  assert.match(text(c.children[1]),/enforces nothing/);
  assert.equal(c.children[2].tag,'table');
  assert.equal(find(c.children[2],'tr').length,7);
});
test('hostile text stays text',()=>{
  const c=new Node('div'),hostile='<img src=x onerror=alert(1)>';
  renderFit(c,{label:hostile,emphasis:[],risks:[]},[{code:'gap-single-point',severity:'high',text:hostile}]);
  assert.ok(text(c).includes(hostile));
  assert.ok(!find(c,'img').length);
});
test('the editor reports raw rules on every change',()=>{
  const c=new Node('div'),seen=[];
  const rules={agent:k[0],asset:'native',perTx:'10.0000000',daily:'30.0000000',cosignAbove:'20.0000000',allowlist:[k[1],k[2]],revoked:false};
  renderAgentEditor(c,rules,r=>seen.push(r));
  const inputs=find(c,'input'),area=find(c,'textarea')[0];
  assert.equal(inputs.length,6);
  area.value=k[1]+'\n\n '+k[3]+' ';
  area.oninput();
  assert.deepEqual(seen[0].allowlist,[k[1],k[3]]);
  assert.doesNotThrow(()=>parse(seen[0]));
  const revoked=inputs.find(i=>i.type==='checkbox');
  revoked.checked=true;revoked.onchange();
  assert.equal(seen[1].revoked,true);
  assert.equal(seen[1].perTx,'10.0000000');
});
