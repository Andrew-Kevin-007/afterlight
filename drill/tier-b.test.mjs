// Tier B end to end on real module outputs: a Horizon record goes through
// drift, attestation, the organisation map, the firewall and the compiler into
// one evidence report. Each track's own tests use typedef fixtures; this file
// checks that the shapes really meet. No network: the record is local.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {review,holdings} from '../web/network.mjs';
import {assess} from '../web/scenarios.mjs';
import {check} from '../web/firewall.mjs';
import {fixes} from '../web/compiler.mjs';
import {empty as emptyLog} from '../web/drills.mjs';
import {snapshot as settings,diff} from '../web/drift.mjs';
import {accept,begin,challenge,empty as noAttestations,freshness,message} from '../web/attest.mjs';
import * as orgs from '../web/org.mjs';
import {score} from '../web/readiness.mjs';
import {build,verifyReport,badge,indexEntry} from '../web/evidence.mjs';

const T=Date.parse('2026-12-20T12:00:00.000Z'),day=86400000;
const pairs=Array.from({length:4},(_,i)=>Keypair.fromRawEd25519Seed(Buffer.alloc(32,40+i)));
const [k0,k1,k2,k3]=pairs.map(p=>p.publicKey());
const issuer=Keypair.fromRawEd25519Seed(Buffer.alloc(32,99)).publicKey();
const off={auth_required:false,auth_revocable:false,auth_immutable:false,auth_clawback_enabled:false};
const signer=(key,weight)=>({key,weight,type:'ed25519_public_key'});
const record=(over={})=>({account_id:k0,last_modified_ledger:100,sequence:'1',num_sponsoring:0,num_sponsored:0,flags:off,
  thresholds:{low_threshold:1,med_threshold:2,high_threshold:2},signers:[signer(k0,1),signer(k1,1),signer(k2,1)],
  balances:[{asset_type:'native',balance:'500.0000000'}],...over});
const read=(account,observed='2026-12-20T00:00:00.000Z')=>
  ({...review(account),holdings:holdings(account),network:'test',ledger:account.last_modified_ledger,observed});
const core=s=>({address:s.address,network:s.network,ledger:s.ledger,observed:s.observed,other:s.other,limits:s.limits,keys:s.keys});
const random=seed=>n=>Uint8Array.from({length:n},(_,i)=>(seed*53+i*7+1)&255);
function attestAll(snap,at,indices,state=noAttestations()){
  for(const i of indices){
    const c=challenge(snap,pairs[i].publicKey(),'test',at,random(i+1));
    const signature=Buffer.from(pairs[i].signMessage(message(c))).toString('base64');
    state=accept(begin(state,c,at),{...c,signature},at,Keypair);
  }
  return state;
}
const keysIn=v=>JSON.stringify(v).match(/G[A-D][A-Z2-7]{54}/g)??[];

test('a drifted account, real attestations and a key-holder map make one consistent evidence report',async()=>{
  const before=read(record());
  // The account changes: a fourth signer joins, payments need less weight and a trustline appears.
  const after=read(record({last_modified_ledger:140,thresholds:{low_threshold:1,med_threshold:1,high_threshold:2},
    signers:[signer(k0,1),signer(k1,1),signer(k2,1),signer(k3,1)],
    balances:[{asset_type:'native',balance:'500.0000000'},{asset_type:'credit_alphanum4',asset_code:'USDC',asset_issuer:issuer,
      balance:'1.0000000',limit:'10.0000000',is_authorized:true,is_authorized_to_maintain_liabilities:true,is_clawback_enabled:false}]}),
  '2026-12-20T06:00:00.000Z');
  const baseline=settings(before);
  assert.doesNotMatch(JSON.stringify(baseline),/500\.0000000|balance/,'the baseline keeps settings, never amounts');
  const drift=diff(JSON.parse(JSON.stringify(baseline)),settings(after),[0,1,2]);
  assert.ok(['high','critical'].includes(drift.severity));
  assert.ok(drift.alerts.some(a=>a.code==='signer-added'&&a.subject===k3));
  assert.ok(drift.alerts.some(a=>a.code==='trustline-added'&&a.severity==='medium'));

  // Two of four signers attest on this device; one more attested 100 days ago.
  const state=attestAll(after,T-2*day,[0,1],attestAll(after,T-100*day,[2]));
  const rows=freshness(state,after,T);
  assert.deepEqual(rows.map(r=>r.status).sort(),['fresh','fresh','missing','stale']);

  // k0 and k1 share a laptop; the person holding k2 has left; k3 has no recorded holder.
  const org=orgs.parse({format:'afterlight-org',version:1,account:k0,network:'test',
    people:[{id:'a',label:'Ana',role:'Finance',status:'active'},{id:'b',label:'Ben',role:'Ops',status:'departed'}],
    holdings:[{key:k0,person:'a',device:'Laptop',location:'Office'},{key:k1,person:'a',device:'Laptop',location:'Office'},
      {key:k2,person:'b',device:'Phone',location:'Home',backup:'Office'}]});
  const summary=orgs.summary(org,after,rows);
  assert.deepEqual(summary.unmapped,[k3]);
  assert.deepEqual(summary.departedActive,[k2]);
  assert.deepEqual(summary.scenarios.map(s=>s.kind),['departed','stale']);

  const devices=assess(after).signers.map((_,i)=>i);
  const held=assess(after).signers.map(s=>s.key);
  const decision=check(core(after),{...core(after),limits:{...after.limits,high_threshold:5}},devices,held);
  const found=fixes(core(after),devices,held);
  const input={baseline:core(after),devices,org:summary,fixes:found,firewall:[decision],drills:emptyLog(),attestations:rows,drift,now:T};

  const readiness=score(input);
  const byId=Object.fromEntries(readiness.criteria.map(c=>[c.id,c]));
  assert.equal(byId['drift-clear'].status,'missing','a high or critical drift earns nothing');
  assert.equal(byId['no-departed'].status,'missing');
  assert.equal(byId['org-mapped'].status,'missing');
  assert.equal(byId.attested.status,'partial');
  assert.equal(byId['drill-current'].status,'missing');
  assert.equal(readiness.score,readiness.criteria.reduce((n,c)=>n+c.earned,0));

  const report=await build(input);
  assert.equal(await verifyReport(report),true);
  assert.deepEqual(report.readiness,readiness,'the report scores exactly what score() reads');
  assert.equal(report.sections.drift.severity,drift.severity);
  assert.equal(report.sections.firewall[0].verdict,decision.verdict);
  // k3 has no recorded holder, so the incomplete organisation map does not replace the review's device map.
  assert.equal(report.sections.structure.basis,'review device map');
  assert.equal(report.sections.org.departedActive,1);
  assert.deepEqual(keysIn(report),[],'no signer key or account address without the opt-in');
  assert.doesNotMatch(JSON.stringify(report),/Ana|Ben|Laptop|Office|Phone|Home|500\.0000000|USDC/,'labels, amounts and asset names stay out');
  assert.ok(report.labels.some(l=>l.startsWith('[SIMULATED CAPABILITY] Device map')));
  assert.ok(report.labels.some(l=>/1 signer key has no recorded holder/.test(l)));
  assert.match(badge(report),/Self-assessed/);
  assert.equal(indexEntry(report).reportHash,report.hash);

  const named=await build({...input,options:{account:true}});
  assert.deepEqual(keysIn(named),[k0]);
  assert.match(badge(named,{account:true}),new RegExp(k0.slice(0,4)+'…'+k0.slice(-4)));
});

test('an unchanged account, full attestations and a passed drill earn every point the map allows',async()=>{
  const now=read(record());
  // A baseline saved a month ago, unchanged since: a fresh one would only be compared with itself.
  const drift=diff({...settings(now),observed:'2026-11-20T00:00:00.000Z'},settings(now));
  assert.equal(drift.severity,null);
  const state=attestAll(now,T-day,[0,1,2]);
  const rows=freshness(state,now,T);
  const org=orgs.parse({format:'afterlight-org',version:1,account:k0,network:'test',
    people:[1,2,3].map(n=>({id:'p'+n,label:'Person '+n,role:'',status:'active'})),
    holdings:[k0,k1,k2].map((key,i)=>({key,person:'p'+(i+1),device:'Device '+i,location:'Place '+i}))});
  const drills={...emptyLog(),entries:[{run:'00000000-0000-4000-8000-000000000001',at:new Date(T-5*day).toISOString(),
    status:'complete',refused:1,receipts:[{hash:'ab'.repeat(32),ledger:5}]}]};
  const report=await build({baseline:core(now),org:orgs.summary(org,now,rows),drills,attestations:rows,drift,now:T});
  assert.equal(report.readiness.score,100);
  assert.ok(report.readiness.criteria.every(c=>c.status==='met'));
  assert.ok(report.labels.some(l=>l.startsWith('[DRILL KEY]')));
});
