import {verifyAccountReceipt,verifyRecordedRace} from './verify-account.mjs';
import {verifyCommitments} from './verify-commitments.mjs';
import {verifyTransfer} from './standalone.mjs';
import {verifyService} from './verify-service.mjs';
import {check,hex,network,unit} from './account-keys.mjs';

// Digest the complete saved rows, including Horizon timestamps and result fees.
// These pins catch local changes. They cannot establish independent provenance.
export const archives=[
  ['payroll','Interrupted payroll','independent',14,'0684a8d026908150e1d5fd4ba52e3700a521c0f9b9afd15121a3eb88abc8b052'],
  ['standalone','Standalone relay','standalone',1,'959dee639e047c6436a25f9f1ec44a4dd855019cc513aa5ac0d6035bc96ba666'],
  ['registry','Batch reimport','commitments',8,'1d69e304ce5e6da1404979ee7e6c6555a3f278ad324a9d3b1560eb6e37431a63'],
  ['agent','Agent replacement','service',7,'b499a12f553daeb288bcae44619ba80ec0c666dda8d2b074e140f562f770bbbb'],
  ['race','Two relays','race',2,'8b0918300cab957fd56a4ac36879f595ee3f0021983f630955e8ef25884cf0a2'],
];

// Invoke the normal Horizon path with a closed set of historical records.
// A missing record always fails. Nothing falls through to the public network.
export function archiveReader(records){
  const byHash=new Map(records.map(r=>[r.hash,r]));
  return async url=>{
    const match=/^https:\/\/horizon-testnet\.stellar\.org\/transactions\/([a-f0-9]{64})$/.exec(url);
    const row=match&&byHash.get(match[1]);
    return row?Response.json(row):new Response(null,{status:404});
  };
}

class HistoryOnly {
  async getNetwork(){return {passphrase:network};}
  async getTransaction(){return {status:'NOT_FOUND'};}
}

export const verify={
  async payroll(sdk,receipt){
    const {payroll}=await verifyAccountReceipt(receipt,sdk);
    check(payroll.complete&&payroll.external.includes(1)&&payroll.duringRecovery.includes(1));
    return ['Both invoices paid once. A separate relay delivered B during recovery.',payroll.timeline.map(r=>r.hash)];
  },
  async standalone(sdk,receipt){
    const payment=await verifyTransfer(sdk,receipt);
    check(payment.row===1&&payment.amount===150n*unit);
    return ['One transfer of 150 test XLM to the second recipient.',[payment.hash]];
  },
  async registry(sdk,receipt){
    const {results,totalXlm}=await verifyCommitments(sdk,receipt);
    check(totalXlm===450&&results.at(-1).xlm===0);
    return ['450 test XLM delivered. No extra principal on final reimport.',receipt.transactions.map(r=>r.hash)];
  },
  async agent(sdk,receipt){
    const {count}=await verifyService(sdk,receipt);
    check(count===7);
    return ['Two fee accounts delivered one approved payment each.',receipt.events.filter(r=>r.hash).map(r=>r.hash)];
  },
  async race(sdk,receipt){
    const results=await verifyRecordedRace(sdk,receipt);
    return ['Two calls to one row. One native transfer.',results.map(r=>r.hash)];
  },
};

export async function runArchive(sdk,records,receipts){
  const local={...sdk,rpc:{...sdk.rpc,Server:HistoryOnly}};
  const summaries=[];
  let offset=0;
  for(const [id,label,,count,pin] of archives){
    const group=records.slice(offset,offset+count);
    offset+=count;
    try{
      check(hex(sdk.hash(new TextEncoder().encode(JSON.stringify(group))))===pin);
      const [summary,hashes]=await verify[id](local,receipts[id]);
      check(new Set(hashes).size===count&&hashes.length===count&&group.every(r=>hashes.includes(r.hash)));
      const rows=group.map(r=>({
        hash:r.hash,ledger:r.ledger,createdAt:r.created_at,success:r.successful,
        feeStroops:String(sdk.xdr.TransactionResult.fromXDR(r.result_xdr,'base64').feeCharged),
      })).sort((a,b)=>a.ledger-b.ledger);
      const {hash,ledger}=rows.at(-1);
      summaries.push({id,label,count,matched:true,summary,hash,ledger,rows});
    }catch{
      summaries.push({id,label,count,matched:false,summary:'Saved records missing or inconsistent.',rows:[]});
    }
  }
  return summaries;
}
