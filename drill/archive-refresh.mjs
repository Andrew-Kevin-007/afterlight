// Rebuild the fixed public archive only when replacing a published recording.
// No private inputs or mutable endpoint. Do not keep the full Horizon response.
import {readFileSync,writeFileSync} from 'node:fs';
import {horizonRecord} from '../web/testnet-read.mjs';

if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Use --testnet to fetch the public Testnet archive.');
const archive=[];
for(const name of ['independent','standalone','commitments','service','race']){
  const receipt=JSON.parse(readFileSync(new URL('../web/'+name+'.receipt.json',import.meta.url)));
  const rows=[...(receipt.events??receipt.transactions??receipt.attempts??[receipt]),...(receipt.independentSettlements??[])]
    .filter(row=>row.hash);
  for(let i=0;i<rows.length;i+=3){
    archive.push(...await Promise.all(rows.slice(i,i+3).map(async row=>{
      if(!/^[a-f0-9]{64}$/.test(row.hash))throw Error('Invalid transaction hash');
      const {hash,ledger,created_at,successful,envelope_xdr,result_xdr}=await horizonRecord(row.hash);
      if(hash!==row.hash||ledger!==row.ledger||successful!==(row.result!=='failed on ledger')||
        !Number.isFinite(Date.parse(created_at))||![envelope_xdr,result_xdr].every(s=>typeof s==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(s)))
        throw Error('Missing or changed transaction');
      return {hash,ledger,created_at,successful,envelope_xdr,result_xdr};
    })));
  }
  console.log(name,rows.length);
}
if(archive.length!==32||new Set(archive.map(r=>r.hash)).size!==32)throw Error('Expected 32 distinct records');
writeFileSync(new URL('../web/archive-data.mjs',import.meta.url),
  '// Public Stellar Testnet Horizon records. Reproduce with node drill/archive-refresh.mjs --testnet.\n'+
  'export const records='+JSON.stringify(archive,null,2)+';\n');
