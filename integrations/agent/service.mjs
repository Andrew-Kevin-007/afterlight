// MPP HTTP charge transport. "afterlight" is a private method for fixed
// obligations. A standard Stellar SAC transfer cannot replace settle(row).
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID,randomBytes,createHmac} from 'node:crypto';
import {check,hex,network,unit} from '../../web/account-keys.mjs';
import {quote,reading} from '../../web/agent-meter.mjs';
import {included} from '../../web/verify-account.mjs';

const encode=data=>Buffer.from(JSON.stringify(data)).toString('base64url');
const decode=data=>JSON.parse(Buffer.from(data,'base64url').toString());
const denied={status:403,body:{error:'No active entitlement.'}};
const unavailable={status:503,body:{error:'Unable to confirm this payment on Stellar.'}};

// Alphabetical order for every JSON object in the encoded charge request.
// Values here are ASCII identifiers, fixed strings and safe integer counters.
function details(identity,row){
  const {contract,expires,owner,recipient,service,stroops}=quote(identity,row);
  return encode({amount:stroops,currency:identity.asset,
    methodDetails:{contract,expires,network,owner,row,service},recipient});
}
function challengeFor(identity,row,realm,key){
  const method='afterlight',intent='charge',request=details(identity,row);
  const id=createHmac('sha256',key).update([realm,method,intent,request,'','',''].join('|')).digest('base64url');
  return {id,realm,method,intent,request};
}
const header=c=>'Payment '+Object.entries(c).map(([k,v])=>k+'="'+v+'"').join(', ');

// A client-supplied hash only locates evidence. Verify the committed outcome,
// exact settle call and sole native transfer before releasing the report.
export function ledgerVerifier(sdk,identity){
  const server=new sdk.rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000});
  return async(row,{hash,ledger})=>{
    check((await server.getNetwork()).passphrase===network&&identity.asset===sdk.Asset.native().contractId(network));
    const {tx,returnValue,logs}=await included(sdk,server,{hash,ledger,result:'success'});
    const wrapper=sdk.TransactionBuilder.fromXDR(tx.envelopeXdr,network);
    const inner=wrapper.innerTransaction??wrapper;
    const [op]=inner.operations;
    check(hex(wrapper.hash())===hash&&inner.operations.length===1&&op.type==='invokeHostFunction'&&!op.source);
    const call=op.func.value,parse=sdk.scValToNative;
    check(sdk.Address.fromScAddress(call.contractAddress).toString()===identity.contract&&
      call.functionName.toString()==='settle'&&call.args.length===1&&parse(call.args[0])===row&&parse(returnValue)===true);
    const events=logs.filter(e=>e.body.value.topics[0]?.value?.toString()==='transfer');
    check(events.length===1&&sdk.StrKey.encodeContract(events[0].contractId.value)===identity.asset);
    const {topics,data}=events[0].body.value;
    check(parse(topics[1])===identity.owner&&parse(topics[2])===identity.staff[row]&&parse(data)===unit);
    return inner.source;
  };
}

// The two client handles have no authority to rotate credentials. Only the
// owner-side orchestrator gets replace(). Neither handle can read the other row.
export async function serveCharge(identity,read,verify){
  const key=randomBytes(32),receipts=new Map();
  let generation=0,access=randomUUID(),realm;
  const server=createServer(async(req,res)=>{
    function send({status,body,headers}){
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});
      res.end(JSON.stringify(body));
    }
    const route=/^\/v1\/reports\/([01])$/.exec(req.url);
    if(!route||req.method!=='GET')return send({status:404,body:{}});
    const row=Number(route[1]);
    const active=()=>row===generation&&req.headers['afterlight-access']===access;
    if(!active())return send(denied);
    try{
      const challenge=challengeFor(identity,row,realm,key);
      const cached=receipts.get(row);
      if(cached)return send(req.headers.authorization?denied:cached);
      if(req.headers.authorization===undefined){
        const view=await read();
        const price=reading(identity,row,view);
        if(!active()||price.status!==402||view.owed!==BigInt(2-row)*unit||
           view.ledger>=identity.expires||view.epoch!==row||
           view.recovery!==(row?'Pending':'On'))return send(denied);
        return send({...price,headers:{'WWW-Authenticate':header(challenge)}});
      }
      const wire=/^Payment ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization);
      if(!wire)return send(denied);
      let credential;
      try{credential=decode(wire[1]);}catch{return send(denied);}
      const {payload,source,challenge:echo}=credential??{};
      if(!echo||Object.keys(echo).length!==5||Object.entries(challenge).some(([k,v])=>echo[k]!==v)||
        source!==identity.owner||payload?.type!=='settlement'||typeof payload.hash!=='string'||
        !/^[0-9a-f]{64}$/.test(payload.hash)||!Number.isSafeInteger(payload.ledger)||
        payload.ledger<=0||payload.ledger>identity.expires)return send(denied);
      const payer=await verify(row,payload);
      const view=await read(),report=reading(identity,row,view);
      if(!active()||!payer||payer===identity.owner||payer===receipts.get(0)?.payer||receipts.has(row)||
        report.status!==200||view.ledger<payload.ledger||view.ledger>=identity.expires||
        view.owed!==BigInt(1-row)*unit||view.epoch!==row||view.recovery!==(row?'Pending':'On'))return send(denied);
      const receipt={method:'afterlight',reference:payload.hash,status:'success',timestamp:new Date().toISOString()};
      const response={...report,payer,headers:{'Payment-Receipt':encode(receipt)}};
      receipts.set(row,response);
      send(response);
    }catch{return send(unavailable);}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  realm='127.0.0.1:'+server.address().port;
  function client(token){
    let challenge,reference;
    return async(row,settlement)=>{
      check(row===0||row===1);
      const headers={'Afterlight-Access':token};
      if(settlement){
        check(challenge?.request===details(identity,row));
        const {hash,ledger}=settlement;
        headers.Authorization='Payment '+encode({challenge,source:identity.owner,payload:{type:'settlement',hash,ledger}});
        reference=hash;
      }
      const res=await fetch('http://'+realm+'/v1/reports/'+row,{headers,redirect:'error',signal:AbortSignal.timeout(60000)});
      const body=await res.json();
      if(res.status===402){
        const wire=res.headers.get('www-authenticate');
        const id=/^Payment id="([A-Za-z0-9_-]{43})", /.exec(wire)?.[1];
        challenge={id,realm,method:'afterlight',intent:'charge',request:details(identity,row)};
        check(id&&wire===header(challenge));
      }
      if(res.status===200){
        const receipt=decode(res.headers.get('payment-receipt'));
        check(reference&&receipt.reference===reference&&receipt.status==='success'&&receipt.method==='afterlight');
        body.paymentReceipt=receipt;
      }
      return {status:res.status,body};
    };
  }
  return {
    request:client(access),
    async replace(){
      check(generation===0&&receipts.has(0));
      const view=await read();
      check(generation===0&&reading(identity,1,view).status===402&&view.rows[0].paid&&
        view.owed===unit&&view.epoch===1&&view.recovery==='Pending'&&view.flexible===0n&&
        view.ledger>receipts.get(0).body.ledger&&view.ledger<identity.expires);
      generation=1;
      access=randomUUID();
      return client(access);
    },
    close:()=>new Promise(resolve=>server.close(resolve)),
  };
}
