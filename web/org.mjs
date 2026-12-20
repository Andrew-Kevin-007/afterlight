import {assess,publicAddress} from './scenarios.mjs';

// Self-reported people, devices and places behind each signer. Labels are typed
// by the team, stay in this browser and are never checked against anything. This
// module groups keys into failure domains; compile() and assess() give every verdict.
export const storageKey='afterlight.org.v1';
const maxPeople=50,maxHoldings=21;
const shape=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join()===keys;
const label=(v,min=1)=>typeof v==='string'&&[...v].length>=min&&[...v].length<=64&&!/[\p{C}\p{Zl}\p{Zp}]/u.test(v)&&
  (min===0||v.trim()!=='');
// Names are compared without case or spacing differences. Matching too much is the safe direction.
const same=v=>v.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const holdingKeys=new Set(['key','person','device','location','backup']);

export const empty=(account,network)=>({format:'afterlight-org',version:1,account,network,people:[],holdings:[]});

/** Exact shapes only; every holding must name a listed person. Returns a copy. */
export function parse(value){
  const ok=shape(value,'account,format,holdings,network,people,version')&&value.format==='afterlight-org'&&
    value.version===1&&publicAddress(value.account)&&(value.network==='public'||value.network==='test')&&
    Array.isArray(value.people)&&value.people.length<=maxPeople&&Array.isArray(value.holdings)&&value.holdings.length<=maxHoldings&&
    value.people.every(p=>shape(p,'id,label,role,status')&&/^[A-Za-z0-9_-]{1,32}$/.test(p.id)&&label(p.label)&&label(p.role,0)&&
      ['active','departed','leave'].includes(p.status))&&
    new Set(value.people.map(p=>p.id)).size===value.people.length&&
    value.holdings.every(h=>h!==null&&typeof h==='object'&&!Array.isArray(h)&&Object.keys(h).every(k=>holdingKeys.has(k))&&
      publicAddress(h.key)&&value.people.some(p=>p.id===h.person)&&label(h.device)&&label(h.location)&&
      (!Object.hasOwn(h,'backup')||label(h.backup)))&&
    new Set(value.holdings.map(h=>h.key)).size===value.holdings.length;
  if(!ok)throw Error('The organisation details are invalid.');
  return structuredClone(value);
}

function modelled(org,snapshot){
  const o=parse(org),keys=assess(snapshot).signers.map(s=>s.key);
  if(o.account!==snapshot.address||o.network!==snapshot.network)
    throw Error('This organisation belongs to a different account or network.');
  return {o,keys,holder:new Map(o.holdings.map(h=>[h.key,h]))};
}

// Union-find over the active keys: two keys share a domain when they share any tag.
// Domains are numbered by first appearance, ordered like assess(snapshot).signers.
export function partition(keys,holder,tags){
  const parent=keys.map((_,i)=>i),first=new Map();
  const find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
  keys.forEach((key,i)=>{
    for(const tag of holder.has(key)?tags(holder.get(key)):[]){
      if(first.has(tag))parent[find(i)]=find(first.get(tag));
      else first.set(tag,i);
    }
  });
  const number=new Map();
  return keys.map((_,i)=>{
    const root=find(i);
    if(!number.has(root))number.set(root,number.size);
    return number.get(root);
  });
}

/**
 * Failure domains for compile(): `loss` merges keys that share a person, device or
 * primary location. `theft` also merges backup locations, since a copy stolen there
 * exposes the key. Keys with no holder stay alone.
 * @returns {{loss:number[],theft:number[]}}
 */
export function domains(org,snapshot){
  const {keys,holder}=modelled(org,snapshot);
  const base=h=>['p:'+h.person,'d:'+same(h.device),'l:'+same(h.location)];
  return {loss:partition(keys,holder,base),
    theft:partition(keys,holder,h=>[...base(h),...Object.hasOwn(h,'backup')?['l:'+same(h.backup)]:[]])};
}

function scenario(snapshot,kind,gone){
  const all=assess(snapshot).signers.map(s=>s.key);
  const team=assess(snapshot,gone),alone=assess(snapshot,all.filter(k=>!gone.includes(k)));
  return {id:kind,kind,keys:gone,
    team:{low:team.low.canAuthorize,payments:team.payments.canAuthorize,changes:team.changes.canAuthorize},
    alone:{payments:alone.payments.canAuthorize,changes:alone.changes.canAuthorize}};
}

/**
 * @param {Array<{signer:string,status:'fresh'|'stale'|'claimed'|'missing'}>} [freshness] From attest.freshness().
 * A stale key counts as possibly lost. A key never attested, or only claimed by an import, is reported by the readiness rubric instead.
 */
export function summary(org,snapshot,freshness=[]){
  const {o,keys,holder}=modelled(org,snapshot);
  if(!Array.isArray(freshness)||!freshness.every(f=>keys.includes(f?.signer)&&['fresh','stale','claimed','missing'].includes(f.status)))
    throw Error('Freshness does not match this account.');
  const status=new Map(o.people.map(p=>[p.id,p.status]));
  const departedActive=keys.filter(k=>holder.has(k)&&status.get(holder.get(k).person)==='departed');
  const old=new Set(freshness.filter(f=>f.status==='stale').map(f=>f.signer));
  const stale=keys.filter(k=>old.has(k));
  return {...domains(o,snapshot),unmapped:keys.filter(k=>!holder.has(k)),departedActive,
    scenarios:[['departed',departedActive],['stale',stale]].filter(([,gone])=>gone.length)
      .map(([kind,gone])=>scenario(snapshot,kind,gone))};
}

/** The saved organisation, or null when none is saved. */
export function load(storage=globalThis.localStorage){
  const saved=storage.getItem(storageKey);
  if(saved===null)return null;
  try{return parse(JSON.parse(saved));}
  catch{throw Error('The saved organisation details are invalid. Clear them to start again.');}
}

export function save(org,storage=globalThis.localStorage){
  storage.setItem(storageKey,JSON.stringify(parse(org)));
}
