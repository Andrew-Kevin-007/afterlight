import {assess,compare} from './scenarios.mjs';

// Fictional account roles. Public identifiers only, never queried or signed for.
const ids=[
  'GCI4GXRAGVBXTZ5OELCGTUXCHAS5S2HKNUSTFO45FB3B66K5V2JEJQLH',
  'GBHD5MEKF4KK5FWGCEQZCB6VUJ5ZQ7GU3SMC34OKPLXHXBYGRZV5SG75',
  'GBHT3CTLAGML4SNI75YMJRB3IWFSTNCDZTP5LIPO7KDXPCZ5DZRRBN3X',
  'GB4XS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XS6LZPF4XTTZB',
  'GB5HU6T2PJ5HU6T2PJ5HU6T2PJ5HU6T2PJ5HU6T2PJ5HU6T2PJ5HUDRG',
  'GB5XW633PN5XW633PN5XW633PN5XW633PN5XW633PN5XW633PN5XXMJE',
  'GB6HY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HY7D4PR6HZDBJ',
  'GB6X27L5PV6X27L5PV6X27L5PV6X27L5PV6X27L5PV6X27L5PV6X2MZL',
];
export function sample(){
  return {address:ids[0],network:'sample',other:0,limits:{low_threshold:1,med_threshold:2,high_threshold:3},
    keys:ids.slice(0,3).map(key=>({key,type:'ed25519_public_key',weight:1}))};
}

export function customPolicy(weights,low,medium,high){
  if(!Array.isArray(weights)||weights.length<1||weights.length>ids.length||
     !Array.from(weights).every(w=>Number.isInteger(w)&&w>=1&&w<=255))
    throw Error('Use one to eight positive signer weights up to 255.');
  const model={address:ids[0],network:'sample',custom:true,other:0,
    limits:{low_threshold:low,med_threshold:medium,high_threshold:high},
    keys:weights.map((weight,i)=>({weight,key:ids[i],type:'ed25519_public_key'}))};
  assess(model);
  return model;
}

// Device numbers are local, never sent to the rehearsal or saved. They are
// ordered by assess().signers, just like the status controls.
function byDevice(entries,devices){
  if(devices===undefined)devices=entries.map((_,i)=>i);
  if(!Array.isArray(devices)||devices.length!==entries.length||
     !Array.from(devices).every(d=>Number.isInteger(d)&&d>=0&&d<entries.length))
    throw Error('Assign every key to one device.');
  const groups=new Map();
  devices.forEach((d,i)=>{
    if(!groups.has(d))groups.set(d,[]);
    groups.get(d).push(i);
  });
  return groups;
}

// Smallest threshold excluding every individual device, largest threshold
// reachable after losing any one. Apply Stellar's 20-signature limit to each
// side separately, including the case where all 21 keys share one device.
export function windowFor(snapshot,devices){
  const entries=assess(snapshot).signers;
  const groups=byDevice(entries,devices);
  if(!entries.length)return null;
  const weight=keys=>keys.slice(0,20).reduce((sum,key)=>sum+key.weight,0);
  let min=1,max=255;
  for(const indices of groups.values()){
    min=Math.max(min,weight(indices.map(i=>entries[i]))+1);
    max=Math.min(max,weight(entries.filter((_,i)=>!indices.includes(i))));
  }
  return {min,max,possible:min<=max};
}

export function evaluate(snapshot,states,trial,devices){
  const entries=assess(snapshot).signers;
  if(!Array.isArray(states)||states.length!==entries.length||
     !Array.from(states).every(s=>['available','lost','exposed'].includes(s)))
    throw Error('Each key needs a status.');
  for(const indices of byDevice(entries,devices).values()){
    if(indices.some(i=>states[i]!==states[indices[0]]))
      throw Error('A shared device must have one status.');
  }
  const limits={...snapshot.limits};
  if(trial!==undefined){
    if(!Number.isInteger(trial)||trial<1||trial>255) throw Error('Invalid trial threshold.');
    limits.med_threshold=limits.high_threshold=trial;
  }
  const model={...snapshot,limits};
  const excluding=state=>entries.filter((s,i)=>states[i]!==state).map(s=>s.key);
  const team=assess(model,excluding('available'));
  const exposed=assess(model,excluding('exposed'));
  const forGroup=state=>({
    weights:entries.map(s=>s.weight),
    available:entries.flatMap((s,i)=>states[i]===state?[i]:[]),
    medium:limits.med_threshold,high:limits.high_threshold
  });
  return {team,exposed,trial,policy:forGroup('available'),exposedPolicy:forGroup('exposed')};
}

// Each row models one failure from the original public policy. Removing a
// device leaves the same available group whether it is lost or stolen.
export function deviceRisks(snapshot,devices){
  const entries=assess(snapshot).signers;
  const actions=side=>({pay:side.payments.canAuthorize,change:side.changes.canAuthorize});
  return Array.from(byDevice(entries,devices),([device,keys])=>{
    const statuses=entries.map((_,i)=>keys.includes(i)?'exposed':'available');
    const {team,exposed}=evaluate(snapshot,statuses,undefined,devices);
    return {device,count:keys.length,remaining:actions(team),stolen:actions(exposed)};
  });
}

// Only persist a deliberately selected, public, unmodified baseline.
// Never save contingency choices, secret inputs, observations of balances or a drill.
export function baseline(snapshot){
  assess(snapshot);
  if(!['public','test'].includes(snapshot.network) ||
     !Number.isSafeInteger(snapshot.ledger)||snapshot.ledger<1 ||
     typeof snapshot.observed!=='string'||new Date(snapshot.observed).toISOString()!==snapshot.observed)
    throw Error('Invalid baseline metadata.');
  const {address,network,other,ledger,observed}=snapshot;
  const {low_threshold,med_threshold,high_threshold}=snapshot.limits;
  return {address,network,ledger,observed,other,limits:{low_threshold,med_threshold,high_threshold},
    keys:snapshot.keys.map(({key,type,weight})=>({key,type,weight}))};
}

export function changes(previous,now){
  if(now.ledger<previous.ledger) throw Error('Horizon returned an older account version. Try again later.');
  return compare(previous,now);
}
