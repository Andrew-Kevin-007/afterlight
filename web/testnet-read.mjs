// Say why a public record could not be read, so that an outage is never blamed on a receipt.
// Reasons: "unavailable" when Stellar did not answer, "missing" when it holds no such record.
export const failure=(reason,message,cause)=>Object.assign(Error(message,{cause}),{reason});

export async function answered(request,service='Stellar'){
  try{return await request;}
  catch(cause){throw failure('unavailable',service+' did not answer. Try again later.',cause);}
}

export async function horizonRecord(hash){
  const response=await answered(fetch('https://horizon-testnet.stellar.org/transactions/'+hash,{
    cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(20000)}),'Stellar Horizon');
  if(response.status===404)throw failure('missing','Stellar Testnet has no record of a transaction in this receipt.');
  if(!response.ok)throw failure('unavailable','Stellar Horizon did not answer. Try again later.');
  return answered(response.json(),'Stellar Horizon');
}
