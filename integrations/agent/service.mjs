import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {check,network,unit} from '../../web/account-keys.mjs';

// One approved, single-use row per reading. The two merchant deposit addresses
// distinguish the invoices even when the price is identical.
export function quote({contract,owner,staff,expires},row){
  check((row===0||row===1)&&staff.length===2&&staff[0]!==staff[1]);
  return {service:'continuity-report-v1',network,contract,owner,row,
    recipient:staff[row],expires,asset:'XLM',stroops:String(unit)};
}

export function checkQuote(expected,actual){
  check(actual&&Object.keys(actual).length===Object.keys(expected).length&&
    Object.entries(expected).every(([k,v])=>v===actual[k]),'Charge outside approval.');
}

// The server never accepts a client assertion of payment. Its own ledger reader
// checks the pinned contract, source, reserve, expiry and both invoice terms.
export function reading(identity,row,view){
  const terms=quote(identity,row);
  check(view.confirmed&&view.owner===identity.owner&&view.expires===identity.expires&&
    view.rows.length===2&&view.rows.every((r,i)=>r.to===identity.staff[i]&&
      r.amount===unit&&typeof r.paid==='boolean'));
  if(!view.rows[row].paid)return {status:402,body:terms};
  return {status:200,body:{terms,ledger:view.ledger,epoch:view.epoch,recovery:view.recovery,
    flexibleStroops:String(view.flexible),unpaidStroops:String(view.owed),
    remainingRows:view.rows.filter(r=>!r.paid).length}};
}

export async function serve(identity,read){
  const access='Bearer '+randomUUID();
  const receipts=new Map();
  const server=createServer(async(req,res)=>{
    const send=({status,body})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(body));
    };
    const route=/^\/v1\/reports\/([01])$/.exec(req.url);
    if(!route||req.method!=='GET'||req.headers.authorization!==access)
      return send({status:404,body:{error:'Unavailable'}});
    const row=Number(route[1]);
    try{
      if(!receipts.has(row)){
        const reply=reading(identity,row,await read());
        if(reply.status!==200)return send(reply);
        // Concurrent identical GETs must return the same first paid reading.
        if(!receipts.has(row))receipts.set(row,reply);
      }
      send(receipts.get(row));
    }catch{
      send({status:503,body:{error:'Cannot confirm the payment on Testnet.'}});
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  return {
    async request(row){
      const response=await fetch(base+'/v1/reports/'+row,{headers:{authorization:access},
        redirect:'error',signal:AbortSignal.timeout(60000)});
      return {status:response.status,body:await response.json()};
    },
    close:()=>new Promise(resolve=>server.close(resolve)),
  };
}

// The payment agent only receives a public invoice and a fee-paying relay.
// The server's reply cannot choose the contract or row sent to the relay.
export async function purchase(approval,request,settle){
  const {contract,row}=approval;
  let response=await request(row);
  const statuses=[response.status];
  let settlement;
  if(response.status===402){
    checkQuote(approval,response.body);
    settlement=await settle(contract,row);
    response=await request(row);
    statuses.push(response.status);
  }
  check(response.status===200,'No confirmed report. Check the contract before retrying.');
  checkQuote(approval,response.body.terms);
  check(Number.isSafeInteger(response.body.ledger)&&response.body.ledger>0);
  return {statuses,settlement,report:response.body};
}
