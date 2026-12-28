import {archives,verify} from './archive-checks.mjs';

const experiments={
  payroll:{
    question:'Can Ben get paid during a freeze?',
    sequence:[['Before','89 XLM','Flexible budget'],['Frozen','0 XLM','New spending'],['Delivered','150 XLM','Ben received']],
    explanation:'A separate account paid Ben 15 seconds after recovery began. The old controller stayed frozen for another 55 seconds before the replacement took over.',
    scope:'The checker reconstructs the two fixed payments, retries and controller change. The 1,000 grants were signed locally. Two were exercised on Stellar.',
    primary:['Replay the freeze','/incident?step=2#exercise'],
    live:['Run fresh payroll','/incident#consent'],
    needs:'Replay starts immediately. A fresh run requires ML-DSA-65 and creates public Testnet transactions.',
    code:'contracts/account/src/lib.rs#L359',
  },
  standalone:{
    question:'Can a payment survive a site outage?',
    sequence:[['Operator','Closed','Original browser'],['Client','1 file','Saved before loss'],['Delivered','150 XLM','Invoice B']],
    explanation:'The operator started recovery and closed the browser. A saved HTML file in another profile read Stellar and paid invoice B with access to Afterlight blocked.',
    scope:'The record verifies a native transfer and settlement event. Browser isolation is a separate test. The file still needs a public invoice link, a fee account and Stellar access.',
    primary:['Save relay ↓','/afterlight-relay.txt'],
    live:['Get a new invoice','/incident#consent'],
    needs:'Save as afterlight-relay.html. Start a fresh payroll and freeze the key to get Ben’s link. Keep the original tab open if you want to activate the new key.',
    code:'drill/portable-live.mjs',
  },
  registry:{
    question:'What happens on the second import?',
    sequence:[['A · B','300 XLM','Fund two IDs'],['B · C · A','150 XLM','Only C is new'],['C · A · B','0 XLM','No new principal']],
    explanation:'The registry remembers paid and outstanding IDs across reordered imports. All three IDs used the same recipient and amount. Retrying A moved no money.',
    scope:'The checker validates deployment and seven calls to a separate escrow contract. IDs are scoped to one registry. A new ID can create a second obligation. Network fees still apply.',
    primary:['Edit a sample file','/incident#reimport'],
    live:['Run live imports','/incident#registryRun'],
    needs:'Editing uses a local model. The live exercise sends a fixed batch through a fresh Testnet registry.',
    code:'contracts/commitments/src/lib.rs',
  },
  agent:{
    question:'Can a replacement agent finish the job?',
    sequence:[['Agent 1','1 XLM','First report'],['Frozen','0 XLM','Flexible budget'],['Agent 2','1 XLM','Second report']],
    explanation:'Two different fee accounts delivered approved payments to a metered service. The second payment cleared while discretionary spending was frozen.',
    scope:'Stellar checks both payments, the fee sources and the recovery sequence. Report delivery is an application observation. The recorded service used local HTTP 402. The browser version uses worker messages.',
    primary:['Inspect service','/incident#agent'],
    live:['Run both agents','/incident#agentRun'],
    needs:'Fresh runs need ML-DSA-65. Both clients run on your device and use fixed recipients.',
    code:'integrations/agent',
  },
  race:{
    question:'Can two relays pay one invoice twice?',
    sequence:[['Relay A','0 XLM','Skipped'],['Relay B','150 XLM','Paid'],['Recipient','150 XLM','One transfer']],
    explanation:'Both requests landed in ledger 6,462,252. Both succeeded. The contract returned false for the duplicate and transferred the approved amount once.',
    scope:'Two disposable fee accounts in one browser called the same contract row. The verifier compares the return values, events and native transfer. New runs may land in different ledgers.',
    primary:['Explore the race','/payday?race=1'],
    live:['See both calls','#inspector'],
    needs:'The recorded check is read-only. Starting a fresh race publishes Testnet transactions.',
    code:'web/payday.mjs',
  },
};

export const cases=new Map(archives.map(([id,label,file,count])=>[id,{
  ...experiments[id],id,label,count,file:'/'+file+'.receipt.json',
}]));

export function rowsOf(id,receipt){
  const rows=id==='standalone'?[{...receipt,step:'Independent relay delivered invoice B'}]:
    id==='payroll'?[...receipt.transactions,...receipt.independentSettlements.map(t=>({...t,step:'A separate relay paid B'}))]:
    id==='race'?receipt.attempts.map((r,i)=>({...r,step:'Relay '+(i?'B':'A')+' submitted invoice 1'})):
    id==='agent'?receipt.events:receipt.transactions;
  const included=rows.filter(t=>t.ledger).sort((a,b)=>a.ledger-b.ledger);
  if(included.length!==cases.get(id).count||new Set(included.map(t=>t.hash)).size!==included.length||
    included.some(t=>typeof t.step!=='string'||!/^[a-f0-9]{64}$/.test(t.hash)||!Number.isSafeInteger(t.ledger)||t.ledger<1))
    throw Error('Unexpected receipt');
  return included;
}
export async function checkLive(id,sdk,receipt){
  const [summary,hashes]=await verify[id](sdk,receipt);
  const rows=rowsOf(id,receipt);
  if(hashes.length!==rows.length||!rows.every(r=>hashes.includes(r.hash)))throw Error('Incomplete history');
  return {summary,count:rows.length};
}
