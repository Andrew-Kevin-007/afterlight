// Read-only questions about a recovery proof, answered by the deployed Testnet verifier.
// Nothing here signs or submits a transaction.
import {check,network} from './account-keys.mjs';
import {verifier} from './account-deployment.mjs';

// Magic, seed commitment, public key, context and length. The STARK itself follows.
const header=144;

// Flip the lowest bit of one byte inside the STARK. The caller's proof is left alone.
export function changeByte(proof,random=crypto.getRandomValues(new Uint32Array(1))[0]){
  check(proof.length>header);
  const at=header+random%(proof.length-header),copy=proof.slice();
  copy[at]^=1;
  return {copy,at,from:proof[at],to:copy[at]};
}

// True or false is the contract's own verdict. Every other failure throws, because an outage
// or an exhausted budget says nothing about the proof.
export async function verifyProof(sdk,server,proof,owner,context){
  const {Account,Contract,Keypair,TransactionBuilder,nativeToScVal,rpc}=sdk;
  const args=[proof,owner,context].map(value=>nativeToScVal(Uint8Array.from(value)));
  const tx=new TransactionBuilder(new Account(Keypair.random().publicKey(),'0'),{fee:'1000',networkPassphrase:network})
    .addOperation(new Contract(verifier).call('verify',...args)).setTimeout(180).build();
  const result=await server.simulateTransaction(tx);
  if(rpc.Api.isSimulationSuccess(result)&&!rpc.Api.isSimulationRestore(result))return true;
  check(/^HostError: Error\(Contract, #[1-8]\)/.test(result.error??''),'The verifier did not answer.');
  return false;
}

// The most instructions Testnet lets one transaction reserve.
export async function instructionLimit({xdr},server){
  const {entries:[entry]}=await server.getLedgerEntries(xdr.LedgerKey.configSetting(
    new xdr.LedgerKeyConfigSetting({configSettingId:xdr.ConfigSettingId.configSettingContractComputeV0})));
  const limit=Number(entry?.val.value.value.txMaxInstructions);
  check(Number.isSafeInteger(limit)&&limit>0);
  return limit;
}
