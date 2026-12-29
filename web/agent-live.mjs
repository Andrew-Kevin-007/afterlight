import {accountTransport,outcomeOf} from './account-transport.mjs';
import {check,dailyKey,digests,hex,network,random32,unit} from './account-keys.mjs';
import {browserProof} from './account-proof.mjs';
import {readPayday,relay} from './payday.mjs';
import {transport} from './lifeboat-transport.mjs';
import {verifyService} from './verify-service.mjs';
import {purchase,quote} from './agent-meter.mjs';

// The service worker API is deliberately unused. This worker has no persistent
// registration, cannot intercept page traffic and receives no signing material.
function workerService(identity){
  const worker=new Worker(new URL('./agent-meter.mjs',import.meta.url),{type:'module'});
  return {
    request(row){
      return new Promise((resolve,reject)=>{
        const fail=()=>{clearTimeout(timer);reject(Error('Report service unavailable.'));};
        const timer=setTimeout(fail,60000);
        worker.onerror=worker.onmessageerror=fail;
        worker.onmessage=({data})=>{clearTimeout(timer);resolve(data);};
        worker.postMessage({identity,row});
      });
    },
    close:()=>worker.terminate(),
  };
}

export async function runAgent(sdk,{progress=()=>{},onEvent=()=>{},onReport=()=>{},
  prove=browserProof,serve=workerService}={}){
  const events=[];
  const record=(step,{hash,ledger,result,feeStroops,outcome})=>{
    events.push({step,result,hash,ledger,feeStroops,outcome});
    onEvent({...events.at(-1)});
  };
  const chain=accountTransport(sdk,record);
  const {bytes,call,transaction}=chain;
  const merchants=[sdk.Keypair.random(),sdk.Keypair.random()];
  const fresh=merchants.map(k=>k.publicKey());
  const lines=fresh.map(to=>({to,amount:unit}));
  progress('Setting up a fresh treasury with two approved 1 XLM invoices…');
  const controller=await dailyKey();
  const identity=await chain.open(controller.key,sdk.hash(random32()),60,false,true,
    sdk.Keypair.random().publicKey(),{lines,fresh,limit:25n*unit,balance:40n*unit,window:10000});
  progress('Disabling the original signer and checking its refusal…');
  await chain.freeze();
  const initial=await chain.snapshot();
  check(initial.managed===25n*unit&&initial.payroll.reserved===2n*unit);
  const service=await serve(identity,()=>readPayday(sdk,identity));
  let request=service.request;
  async function buy(row){
    const approval=quote(identity,row);
    progress('Agent '+(row+1)+' is requesting a treasury report…');
    const send=relay(sdk);
    const result=await purchase(approval,request,(contract,index)=>{
      progress('402 · Agent '+(row+1)+' is settling its fixed 1 XLM invoice…');
      return send(contract,index);
    });
    check(result.statuses.join(',')==='402,200'&&result.settlement.paid===true&&
      result.report.ledger>=result.settlement.ledger);
    const tx=await transport(sdk).server.getTransaction(result.settlement.hash);
    check(tx.status==='SUCCESS'&&tx.txHash===result.settlement.hash);
    record('Agent '+(row+1)+' paid for report '+(row+1),{...result.settlement,result:'success',
      outcome:outcomeOf(sdk,tx).toXdr('base64')});
    onReport(structuredClone(result.report));
    return result;
  }
  try{
    const first=await buy(0);
    check(first.report.recovery==='On'&&first.report.flexibleStroops===String(25n*unit)&&
      first.report.unpaidStroops===String(unit));

    // The owner alone generates the proof. Neither client agent receives any owner key.
    const replacement=await dailyKey();
    const context=digests(sdk,identity.contract,identity.owner,initial.account.label).context(replacement.key);
    check(hex(await chain.inspect(call('context',bytes(replacement.key))))===hex(context));
    progress('Generating the recovery proof locally…');
    const proof=await prove(chain.proofInput(),context);
    progress('Waiting for Stellar to confirm the freeze…');
    const possession=await replacement.sign('RECOVER',context);
    await transaction('Recover with one proof',call('recover',bytes(proof),bytes(replacement.key),bytes(possession)));
    const frozen=await chain.snapshot();
    check(frozen.pending&&frozen.managed===0n&&frozen.epoch===1&&frozen.payroll.paid===1);
    let policy;
    if(service.replace){
      const retired=request;
      request=await service.replace();
      const retiredStatus=(await retired(1)).status;
      check(retiredStatus===403);
      policy={method:'afterlight',limitStroops:String(2n*unit),perRequestStroops:String(unit),
        inheritedStroops:String(frozen.payroll.reserved),retiredStatus};
      check(frozen.payroll.reserved===unit);
      progress('Old HTTP credential refused. Replacement inherits one approved 1 XLM invoice.');
    }
    const second=await buy(1);
    check(second.report.recovery==='Pending'&&second.report.flexibleStroops==='0'&&
      second.report.unpaidStroops==='0'&&second.report.epoch===1);
    const replay=await purchase(quote(identity,1),request,()=>{throw Error('Unexpected payment');});
    check(replay.statuses.join(',')==='200'&&replay.report.ledger===second.report.ledger);
    const pending=frozen.account.recovery[1];
    // Retry only the release-time read, never a payment or activation.
    for(let attempt=0;;attempt++){
      try{
        await chain.waitFor(pending.ready_time,pending.ready_ledger,seconds=>
          progress(seconds?'Replacement available in '+seconds+' s…':'Activating the replacement…'));
        break;
      }catch(error){
        if(!(error instanceof TypeError)||attempt>=2)throw error;
        progress('Stellar read interrupted. Checking activation time again…');
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
    }
    await transaction('Activate replacement key',call('finish'));
    const final=await chain.snapshot();
    check(!final.pending&&hex(final.account.key)===hex(replacement.key)&&final.managed===25n*unit&&
      final.payroll.paid===3&&final.payroll.reserved===0n&&initial.balance-final.balance===2n*unit);
    const receipt={format:'afterlight-agent-v1',network,identity,events,...(policy?{policy}:{}),reports:[first.report,second.report],
      retryStatus:replay.statuses[0],restoredStroops:String(final.managed)};
    progress('Checking all seven included transactions with Stellar…');
    const verified=await verifyService(sdk,receipt);
    return {receipt,verified};
  }finally{
    await service.close();
  }
}
