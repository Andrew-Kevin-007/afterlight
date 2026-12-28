import {unit,check,network} from './account-keys.mjs';

export const phases=[
  ['First payment cleared','Freeze the copied key','An app spent 1 XLM after the operator spent 10. The same shared budget covers all 1,000 grants. Alice has received her 150.'],
  ['New spending is frozen','Collect Ben’s payment','Recovery changed the epoch. Old permissions were revoked. A separate fee account can deliver Ben’s approved payment without choosing an amount or destination.'],
  ['Ben received 150 XLM','Retry both invoices','Both rows are marked paid. A retry should transfer zero, even while the replacement key waits.'],
  ['Both retries skipped','Activate replacement','Each call returned false. Both payments stayed final. Activation can proceed once the ledger and time conditions are met.'],
  ['Control restored','Try both old keys','The replacement has 89 XLM available. Try a prepared daily payment and the unused grant number 1,000.'],
  ['Old requests refused','Pay 1 with the new key','Stellar included both requests and refused them. Now check whether the original address can still pay.'],
  ['Same address. Both paid.','Replay from the start','The new key paid 1 XLM. The two invoices used 300 XLM and flexible payments used 12. The account kept 688.'],
];

// The guided protocol fixes the starting balance, invoices and discretionary debits.
// Never infer these amounts for arbitrary wallets or custom payroll batches.
export function incidentState(snapshot) {
  const {owner,contract,ledger,epoch,paid,recovery}=snapshot;
  const balance=BigInt(snapshot.balance),reserve=BigInt(snapshot.reserved),flex=BigInt(snapshot.atRisk);
  check([1,3].includes(paid)&&Number.isSafeInteger(ledger)&&ledger>0);
  check(['On','Pending'].includes(recovery)&&[0,1].includes(epoch));
  check(reserve===(paid===3?0n:150n*unit));
  const debited=700n*unit+reserve-balance;
  check([11n*unit,12n*unit].includes(debited));
  check(flex===(recovery==='Pending'?0n:100n*unit-debited));
  return {owner,contract,ledger,epoch,paid,recovery,balance:Number(balance/unit),reserve:Number(reserve/unit),flex:Number(flex/unit)};
}

export function recording(receipt) {
  check(receipt.network===network&&receipt.complete&&receipt.independentSettlements.length===1);
  const rows=[...receipt.transactions.filter(t=>t.ledger),...receipt.independentSettlements].sort((a,b)=>a.ledger-b.ledger);
  check(rows.length===14&&rows[7].invoice===1&&rows.every((r,i)=>!i||r.ledger>rows[i-1].ledger));
  const snapshots=['firstInvoice','recover','resumeBatch','finish','retry','restore'].map(action=>{
    const s=receipt.snapshots.find(r=>r.action===action);
    check(s.owner===receipt.owner&&s.contract===receipt.contract);
    return incidentState(s);
  });
  // The separate payment has no operator snapshot. Derive this intermediate
  // frame from the next refresh, which followed two zero-transfer retries.
  snapshots.splice(2,0,{...snapshots[2],ledger:rows[7].ledger});
  const indices=[5,6,7,9,10,12,13];
  return snapshots.map((s,i)=>{
    check(s.ledger===rows[indices[i]].ledger&&s.paid===(i<2?1:3)&&s.epoch===Number(i>0));
    check(s.recovery===(i>=1&&i<=3?'Pending':'On')&&s.flex===[89,0,0,0,89,89,88][i]);
    return {...s,rows:rows.slice(0,indices[i]+1)};
  });
}

export function report(state,failure,source){
  check(['lost','secret','expiry','storage','network','site'].includes(failure));
  const pending=state.recovery==='Pending';
  const down=failure==='storage'||failure==='network';
  const lost=failure==='lost';
  const spending=down?'Unavailable':failure==='expiry'?'Expired':pending?'Frozen':lost?'Key lost':'Conditional';
  const invoices=!state.reserve?'Already paid':down?'Unavailable':failure==='expiry'?'Expired':'Relay possible';
  const controller=down?'Unavailable':lost?'Keys lost':pending?'Can finish':failure==='secret'?'No new proof':'Conditional';
  return {format:'afterlight-continuity-model-v1',network,source,failure,
    snapshot:{owner:state.owner,contract:state.contract,ledger:state.ledger,epoch:state.epoch,
      balance:state.balance,unpaid:state.reserve,flexible:state.flex,paidMask:state.paid},
    predictions:[
      ['New spending',spending,down?'Requires a reachable network and live contract.':failure==='expiry'?'The allowance must be renewed.':pending?'Recovery paused new orders.':lost?'This session holds the controller key.':'Requires a working signer and client.'],
      ['Approved invoices',invoices,!state.reserve?'There is nothing left to collect.':down?'Restore access before expiry.':failure==='expiry'?'Unpaid rows can no longer settle.':'A saved public reference, independent client and fee account can deliver '+state.reserve+' test XLM.'],
      ['Controller recovery',controller,down?'Restore access before submitting.':lost?'Closing this demo loses unsaved keys. Activation alone cannot recreate them.':pending?'Anyone can finish after the wait. Keep the replacement key.':failure==='secret'?'A fresh ownership proof requires the original secret.':'Requires the secret, compatible client and available verifier contracts.'],
    ],limits:'Scenario only. Assumes no competing approvals and sufficient funds. This does not certify present custody or future availability.'};
}
