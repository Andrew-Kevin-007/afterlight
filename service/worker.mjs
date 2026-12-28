import {publicAddress} from '../web/scenarios.mjs';
import {review} from '../web/horizon-read.mjs';
import {loginMessage} from '../web/login-message.mjs';

const encode=s=>new TextEncoder().encode(s);
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const digest=s=>crypto.subtle.digest('SHA-256',encode(s));
const hash=async s=>hex(await digest(s));
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const cookie='__Host-afterlight';
function reply(data,status=200,token){
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  if(token!==undefined)headers['Set-Cookie']=cookie+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(token?900:0);
  return Response.json(data,{headers,status});
}
function keyBytes(address){
  let buffer=0,bits=0;
  const bytes=[];
  for(const c of address){
    buffer=(buffer<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    bits+=5;
    if(bits>=8){ bits-=8; bytes.push((buffer>>>bits)&255); }
  }
  return Uint8Array.from(bytes.slice(1,33));
}
export async function validSignature(address,message,signature){
  if(!publicAddress(address)||typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature))return false;
  const key=await crypto.subtle.importKey('raw',keyBytes(address),'Ed25519',false,['verify']);
  return crypto.subtle.verify('Ed25519',key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),
    await digest('Stellar Signed Message:\n'+message));
}
async function api(request,env){
  const {origin,pathname}=new URL(request.url);
  const db=env.DB;
  const sql=(q,...args)=>args.length?db.prepare(q).bind(...args):db.prepare(q);
  if(pathname==='/api/usage'&&request.method==='GET'){
    return reply(await sql('SELECT count(*) AS wallets, coalesce(sum(reviews),0) AS reviews FROM usage').first());
  }
  if(!['/api/challenge','/api/login','/api/review','/api/logout'].includes(pathname))return reply({},404);
  if(request.method!=='POST'||request.headers.get('Origin')!==origin||
    request.headers.get('Content-Type')!=='application/json'||!origin.startsWith('https://'))return reply({},403);
  const size=request.headers.get('Content-Length');
  if(!size||!/^\d{1,4}$/.test(size)||Number(size)>1024||request.headers.has('Content-Encoding'))return reply({},413);
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return reply({},400);
  const now=Date.now();
  const token=request.headers.get('Cookie')?.match(/(?:^|; *)__Host-afterlight=([a-f0-9]{64})(?:;|$)/)?.[1];
  const id=token?await hash(token):'';
  if(pathname==='/api/logout'){
    if(id)await sql('DELETE FROM sessions WHERE id=?',id).run();
    return reply({},200,'');
  }
  const bucket=await hash((request.headers.get('CF-Connecting-IP')||'local')+' '+Math.floor(now/60000));
  const rate=await sql('INSERT INTO throttle VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts',bucket,now+120000).first();
  if(rate.attempts>40)return reply({},429);
  if(pathname==='/api/challenge'){
    if(!publicAddress(body.address)||typeof body.consent!=='boolean')return reply({},400);
    const secret=random(),nonce=await hash(secret),expires=now+90000;
    await db.batch([sql('DELETE FROM throttle WHERE expires<=?',now),sql('DELETE FROM sessions WHERE expires<=? OR id=?',now,id),
      sql('INSERT INTO sessions VALUES (?,?,?,0,?)',nonce,body.address,expires,Number(body.consent))]);
    return reply({nonce,expires},200,secret);
  }
  if(!id)return reply({},401);
  if(pathname==='/api/login'){
    const row=await sql('DELETE FROM sessions WHERE id=? AND verified=0 AND expires>? RETURNING *',id,now).first();
    if(!row||!await validSignature(row.address,loginMessage(origin,row.address,id,row.expires,!!row.consent),body.signature))return reply({},401,'');
    const secret=random();
    await sql('INSERT INTO sessions VALUES (?,?,?,1,?)',await hash(secret),row.address,now+900000,row.consent).run();
    return reply({address:row.address},200,secret);
  }
  const session=await sql('SELECT * FROM sessions WHERE id=? AND verified=1 AND expires>?',id,now).first();
  if(!session)return reply({},401);
  const address=session.address;
  const response=await fetch('https://horizon.stellar.org/accounts/'+address,{
    headers:{Accept:'application/hal+json','User-Agent':'Afterlight/1.0'},redirect:'manual',signal:AbortSignal.timeout(10000)
  }).catch(()=>null);
  if(!response?.ok)return reply({horizon:response?.status??'unreachable'},response?.status===404?404:503);
  const data=await response.json();
  if(data.account_id!==address||!Number.isSafeInteger(data.last_modified_ledger))return reply({},502);
  const result=review(data);
  // Login establishes possession of the address key. It can have zero weight.
  // Count only reviews with an active master and a still-valid session.
  const active=result.keys.some(k=>k.key===address&&k.weight>0);
  const completed=Date.now();
  const current=await sql('SELECT * FROM sessions WHERE id=? AND verified=1 AND expires>?',id,completed).first();
  if(!current||current.address!==address)return reply({},401);
  if(active&&current.consent){
    const day=new Date(completed).toISOString().slice(0,10);
    await sql('INSERT INTO usage VALUES (?,?,?,1) ON CONFLICT(wallet) DO UPDATE SET reviews=reviews+1,last_day=excluded.last_day',
      await hash('afterlight usage '+address),day,day).run();
  }
  return reply({...result,active,ledger:data.last_modified_ledger});
}
async function film(request,assets){
  const range=request.headers.get('Range');
  const source=await assets.fetch(request);
  if(!range||request.method!=='GET'||source.status!==200)return source;
  const parts=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(!parts||(!parts[1]&&!parts[2]))return source;
  const bytes=await source.arrayBuffer(),size=bytes.byteLength;
  const start=parts[1]?Number(parts[1]):Math.max(0,size-Number(parts[2]));
  const end=parts[1]&&parts[2]?Math.min(size-1,Number(parts[2])):size-1;
  if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  const headers=new Headers(source.headers);
  headers.delete('Content-Encoding');
  headers.set('Accept-Ranges','bytes');
  headers.set('Content-Length',String(end-start+1));
  headers.set('Content-Range',`bytes ${start}-${end}/${size}`);
  return new Response(bytes.slice(start,end+1),{status:206,headers});
}
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path.startsWith('/console-tour')||/^\/(freeze|access|afterlight-payroll|afterlight-incident)(-phone)?\.webm$/.test(path))return film(request,env.ASSETS);
  try{return await api(request,env);}catch{return reply({},503);}
}};
