// Independent Testnet client. A link is data, never a service URL to fetch.
import {parseLink,formatLink,readPayday} from '../web/payday.mjs';
import {check,network,unit} from '../web/account-keys.mjs';
import {transport} from '../web/lifeboat-transport.mjs';
import {submitContract} from '../web/account-fees.mjs';
import {outcomeOf} from '../web/account-transport.mjs';
import {inspectTransfer,verifyTransfer} from '../web/standalone.mjs';

export function reference(sdk,text){
  const value=String(text).trim();
  const match=/^(?:(?:https?:\/\/[^\s/?#@]+)?\/payday\/?)?(#[A-Z2-7]+\.[A-Z2-7]+(?:\.\d{1,2})?)$/.exec(value);
  const ref=match&&parseLink(match[1],sdk);
  check(ref,'Paste a public payday link, including the part after #.');
  return ref;
}

export function continuity(sdk){
  check(sdk.Networks.TESTNET===network);
  async function read(text,minLedger=0){
    const ref=reference(sdk,text);
    const view=await readPayday(sdk,ref,minLedger);
    check(ref.row===undefined||view.rows[ref.row],'This row does not exist.');
    return {...view,contract:ref.contract,rows:view.rows.map((line,row)=>({...line,row,
      link:formatLink({...ref,row})})).filter(r=>ref.row===undefined||ref.row===r.row)};
  }
  async function collect(text,{to,amount}){
    const ref=reference(sdk,text);
    check(ref.row!==undefined,'Choose one invoice.');
    const before=await read(text);
    const [line]=before.rows;
    check(line.to===to&&line.amount===amount,'The terms changed. Check the link again.');
    if(line.paid)return {status:'already-paid',view:before};
    check(before.confirmed,'The payroll checks are incomplete.');
    const chain=transport(sdk),payer=sdk.Keypair.random();
    await chain.fund(payer);
    const tx=await submitContract(sdk,chain,payer,payer,
      new sdk.Contract(ref.contract).call('settle',chain.u32(ref.row)),{limit:5n*unit});
    const after=await read(text,tx.ledger);
    check(after.owner===before.owner&&after.rows[0].paid&&after.rows[0].to===to&&after.rows[0].amount===amount);
    if(sdk.scValToNative(tx.returnValue)===false)return {status:'already-paid',view:after};
    const receipt={format:'afterlight-transfer-v1',network,hash:tx.txHash,ledger:tx.ledger,
      outcome:outcomeOf(sdk,tx).toXdr('base64')};
    const payment=inspectTransfer(sdk,receipt,{hash:tx.txHash,ledger:tx.ledger,successful:tx.status==='SUCCESS',
      result_xdr:tx.resultXdr.toXdr('base64'),envelope_xdr:tx.envelopeXdr.toXdr('base64')});
    check(payment.source===payer.publicKey()&&payment.owner===before.owner&&payment.contract===ref.contract&&
      payment.row===ref.row&&payment.to===to&&payment.amount===amount);
    return {status:'paid',payment,receipt,view:after};
  }
  return {read,collect,verify:receipt=>verifyTransfer(sdk,receipt)};
}
