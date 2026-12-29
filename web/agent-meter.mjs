import {check,network,unit} from './account-keys.mjs';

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

// Cache one paid reading per obligation in this ephemeral demo only.
export function meter(identity,read){
  const receipts=new Map();
  return async row=>{
    if(row!==0&&row!==1)return {status:404,body:{error:'Unavailable'}};
    try{
      if(!receipts.has(row)){
        const reply=reading(identity,row,await read());
        if(reply.status!==200)return reply;
        if(!receipts.has(row))receipts.set(row,reply);
      }
      return receipts.get(row);
    }catch{
      return {status:503,body:{error:'Cannot confirm the payment on Testnet.'}};
    }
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
    response=await request(row,settlement);
    statuses.push(response.status);
  }
  check(response.status===200,'No confirmed report. Check the contract before retrying.');
  checkQuote(approval,response.body.terms);
  check(Number.isSafeInteger(response.body.ledger)&&response.body.ledger>0);
  return {statuses,settlement,report:response.body};
}

// A dedicated browser worker reads the public contract independently.
// Its 402 and 200 are local messages. The CLI carries them over HTTP.
if(typeof DedicatedWorkerGlobalScope!=='undefined'&&globalThis instanceof DedicatedWorkerGlobalScope){
  let service;
  self.onmessage=async({data:{identity,row}})=>{
    try{
      if(!service){
        await import('./stellar-sdk.js');
        const {readPayday}=await import('./payday.mjs');
        service=meter(identity,()=>readPayday(self.StellarSdk,identity));
      }
      self.postMessage(await service(row));
    }catch{
      self.postMessage({status:503,body:{error:'Cannot start the meter.'}});
    }
  };
}
