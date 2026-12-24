import {publicAddress} from './scenarios.mjs';
import {ask,passphrases,selectWallet,WalletError} from './wallet.mjs';

// The only transaction Afterlight ever asks a wallet to sign: one Testnet XLM payment
// from a recovered account to the connected wallet itself. The caller's transaction is
// checked here, so a mistake elsewhere cannot turn this into a general signing request.
export async function signReturn(tx,address,signal,{Keypair,TransactionBuilder}){
  const [op]=tx.operations;
  if(!publicAddress(address)||tx.networkPassphrase!==passphrases.test||tx.operations.length!==1||
    op.type!=='payment'||!op.asset.isNative()||op.destination!==address||op.source||
    !publicAddress(tx.source)||tx.source===address||tx.memo.type!=='none'||tx.fee!=='1000'||
    tx.ledgerBounds||tx.minAccountSequence||tx.extraSigners?.length||tx.signatures.length)
    throw new WalletError('This payment does not return test XLM to your wallet. Nothing was signed.');
  const wallet=await selectWallet('test',signal);
  if(wallet.address!==address)
    throw new WalletError('Select the backup account '+address.slice(0,6)+'…'+address.slice(-6)+' in your wallet. Then try again.');
  const result=await ask({type:'SUBMIT_TRANSACTION',transactionXdr:tx.toXDR(),
    networkPassphrase:passphrases.test,accountToSign:address},signal,90000);
  let signed;
  try{signed=TransactionBuilder.fromXDR(result.signedTransaction,passphrases.test);}
  catch{throw new WalletError('The wallet did not sign the payment. Nothing was sent.');}
  const hash=tx.hash();
  if(signed.signatures?.length!==1||signed.hash().toString()!==hash.toString()||
    !Keypair.fromPublicKey(address).verify(hash,signed.signatures[0].signature))
    throw new WalletError('The wallet returned a different payment. Nothing was sent.');
  signal.throwIfAborted();
  return signed;
}
