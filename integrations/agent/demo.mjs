import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {accountTransport,outcomeOf} from '../../web/account-transport.mjs';
import {check,dailyKey,digests,hex,network,random32,unit} from '../../web/account-keys.mjs';
import {prove} from '../../web/account-proof.mjs';
import {readPayday,relay} from '../../web/payday.mjs';
import {transport} from '../../web/lifeboat-transport.mjs';
import {verifyService} from '../../web/verify-service.mjs';
import {purchase,quote,serve} from './service.mjs';

const sdk=createRequire(new URL('../../drill/package.json',import.meta.url))('@stellar/stellar-sdk');
globalThis.StellarSdk=sdk;

async function run(){
  const events=[];
  const record=(step,{hash,ledger,result,feeStroops,outcome})=>{
    events.push({step,result,hash,ledger,feeStroops,outcome});
    console.error(step,result,ledger??'',hash??'');
  };
  const chain=accountTransport(sdk,record);
  const {bytes,call,transaction}=chain;
  const merchants=[sdk.Keypair.random(),sdk.Keypair.random()];
  const fresh=merchants.map(k=>k.publicKey());
  const lines=fresh.map(to=>({to,amount:unit}));
  const controller=await dailyKey();
  const identity=await chain.open(controller.key,sdk.hash(random32()),60,false,true,
    sdk.Keypair.random().publicKey(),{lines,fresh,limit:25n*unit,balance:40n*unit,window:10000});
  await chain.freeze();
  const initial=await chain.snapshot();
  check(initial.managed===25n*unit&&initial.payroll.reserved===2n*unit);
  const service=await serve(identity,()=>readPayday(sdk,identity));
  async function buy(row){
    const approval=quote(identity,row);
    const result=await purchase(approval,service.request,relay(sdk));
    check(result.statuses.join(',')==='402,200'&&result.settlement.paid===true&&
      result.report.ledger>=result.settlement.ledger);
    const tx=await transport(sdk).server.getTransaction(result.settlement.hash);
    check(tx.status==='SUCCESS'&&tx.txHash===result.settlement.hash);
    record('Agent '+(row+1)+' paid for report '+(row+1),{...result.settlement,result:'success',
      outcome:outcomeOf(sdk,tx).toXdr('base64')});
    console.error('HTTP 402 → 200',result.report.recovery,'flexible stroops',result.report.flexibleStroops);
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
    const wasm=readFileSync(new URL('../../web/pokos_web.wasm',import.meta.url));
    check(hex(sdk.hash(wasm))==='52446d4763af1c5be0a28e7c31c7844fc05d257fc5432465ff790678e7ea6a2c');
    const proof=await prove(wasm,chain.proofInput(),context);
    const possession=await replacement.sign('RECOVER',context);
    await transaction('Recover with one proof',call('recover',bytes(proof),bytes(replacement.key),bytes(possession)));
    const frozen=await chain.snapshot();
    check(frozen.pending&&frozen.managed===0n&&frozen.epoch===1&&frozen.payroll.paid===1);
    const second=await buy(1);
    check(second.report.recovery==='Pending'&&second.report.flexibleStroops==='0'&&
      second.report.unpaidStroops==='0'&&second.report.epoch===1);
    const replay=await purchase(quote(identity,1),service.request,()=>{throw Error('Unexpected payment');});
    check(replay.statuses.join(',')==='200'&&replay.report.ledger===second.report.ledger);
    const pending=frozen.account.recovery[1];
    await chain.waitFor(pending.ready_time,pending.ready_ledger);
    await transaction('Activate replacement key',call('finish'));
    const final=await chain.snapshot();
    check(!final.pending&&hex(final.account.key)===hex(replacement.key)&&final.managed===25n*unit&&
      final.payroll.paid===3&&final.payroll.reserved===0n&&initial.balance-final.balance===2n*unit);
    return {format:'afterlight-agent-v1',network,identity,events,reports:[first.report,second.report],
      retryStatus:replay.statuses[0],restoredStroops:String(final.managed)};
  }finally{
    await service.close();
  }
}

if(process.argv.length!==3||!['--testnet','--verify'].includes(process.argv[2])){
  console.error('Usage: node integrations/agent/demo.mjs --testnet | --verify');
  process.exitCode=1;
}else{
  try{
    const live=process.argv[2]==='--testnet';
    const receipt=live?await run():JSON.parse(readFileSync(new URL('../../web/service.receipt.json',import.meta.url)));
    const verified=await verifyService(sdk,receipt);
    console.error(verified.count+' Testnet transactions verified.');
    console.log(JSON.stringify(live?receipt:verified,null,2));
  }catch(error){
    // RPC exceptions may carry signed envelopes. Emit only the stage and error class.
    console.error('Unconfirmed run.',error.name,error.stack?.match(/demo\.mjs:\d+:\d+/)?.[0]??'');
    process.exitCode=1;
  }
}
