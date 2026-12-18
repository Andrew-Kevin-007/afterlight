import {assess,compare} from './scenarios.mjs';

// Fictional account roles. Public identifiers only, never queried or signed for.
const ids=[
  'GCI4GXRAGVBXTZ5OELCGTUXCHAS5S2HKNUSTFO45FB3B66K5V2JEJQLH',
  'GBHD5MEKF4KK5FWGCEQZCB6VUJ5ZQ7GU3SMC34OKPLXHXBYGRZV5SG75',
  'GBHT3CTLAGML4SNI75YMJRB3IWFSTNCDZTP5LIPO7KDXPCZ5DZRRBN3X',
];
export function sample(){
  return {address:ids[0],network:'sample',other:0,limits:{low_threshold:1,med_threshold:2,high_threshold:3},
    keys:ids.map(key=>({key,type:'ed25519_public_key',weight:1}))};
}

// With positive weights, the heaviest signer is the strongest single
// adversary. Losing that same signer leaves the smallest remaining quorum.
export function windowFor(snapshot){
  const base=assess(snapshot);
  if(!base.signers.length) return null;
  const largest=base.signers[0];
  const min=largest.weight+1;
  const max=Math.min(255,assess(snapshot,[largest.key]).usableWeight);
  return {min,max,possible:min<=max};
}

export function evaluate(snapshot,states,trial){
  const entries=assess(snapshot).signers;
  if(!Array.isArray(states)||states.length!==entries.length||
     !Array.from(states).every(s=>['available','lost','exposed'].includes(s)))
    throw Error('Each key needs a status.');
  const limits={...snapshot.limits};
  if(trial!==undefined){
    if(!Number.isInteger(trial)||trial<1||trial>255) throw Error('Invalid trial threshold.');
    limits.med_threshold=limits.high_threshold=trial;
  }
  const model={...snapshot,limits};
  const excluding=state=>entries.filter((s,i)=>states[i]!==state).map(s=>s.key);
  const team=assess(model,excluding('available'));
  const exposed=assess(model,excluding('exposed'));
  return {team,exposed,trial,policy:{
    weights:entries.map(s=>s.weight),
    available:entries.flatMap((s,i)=>states[i]==='available'?[i]:[]),
    medium:limits.med_threshold,high:limits.high_threshold
  }};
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
