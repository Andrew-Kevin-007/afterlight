// A transaction can write far less than a dormant account and its verifiers occupy, so restoring them takes several.
import {check} from '../web/account-keys.mjs';

// Restored entries count as both read and written. The smaller network limit applies.
export async function storageLimits(sdk,server){
  const {xdr}=sdk,configSettingId=xdr.ConfigSettingId.configSettingContractLedgerCostV0;
  const {entries:[row]}=await server.getLedgerEntries(
    xdr.LedgerKey.configSetting(new xdr.LedgerKeyConfigSetting({configSettingId})));
  const cost=row?.val.value.value;
  const limit={bytes:Math.min(cost?.txMaxWriteBytes,cost?.txMaxDiskReadBytes),
    entries:Math.min(cost?.txMaxWriteLedgerEntries,cost?.txMaxDiskReadEntries)};
  check(Object.values(limit).every(n=>Number.isSafeInteger(n)&&n>0),'Network limits are unavailable.');
  return limit;
}

// Rent follows the size of the whole network, and an ordinary transaction's fee field ends at 2^32 stroops. When the
// missing time costs more, add half of it, but never less than `least`. Running the command again then adds the rest.
export async function affordable(quote,held,wanted,least){
  for(let more=wanted-held;;more=Math.max(least,Math.floor(more/2))){
    const offer=await quote(held+more);
    if(offer.fee<=0xffffffffn)return offer;
    check(more>least,'The storage fee does not fit in one transaction.');
  }
}

// Largest first, into the first batch with room. Batches are independent, so a failed run can resume from the ledger.
export function planBatches(rows,limit){
  const batches=[];
  for(const row of rows.toSorted((a,b)=>b.bytes-a.bytes)){
    check(Number.isSafeInteger(row.bytes)&&row.bytes>0);
    check(row.bytes<=limit.bytes,'One entry is larger than a transaction may write.');
    let batch=batches.find(b=>b.bytes+row.bytes<=limit.bytes&&b.keys.length<limit.entries);
    if(!batch)batches.push(batch={bytes:0,keys:[]});
    batch.bytes+=row.bytes;
    batch.keys.push(row.key);
  }
  return batches;
}
