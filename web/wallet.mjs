import {publicAddress} from './scenarios.mjs';
import {loginMessage} from './login-message.mjs';

export async function signLogin(address,{nonce,expires},consent,signal){
  if(window.top!==window||!window.isSecureContext||expires<=Date.now()||expires>Date.now()+120000)throw new WalletError(changed);
  await checkNetwork('public',signal);
  const blob=loginMessage(location.origin,address,nonce,expires,consent);
  const result=await ask({type:'SUBMIT_BLOB',blob,apiVersion:'6.0.2',accountToSign:address,networkPassphrase:passphrases.public},signal,90000);
  if(result.signerAddress!==address||typeof result.signedBlob!=='string'||(await ask({type:'REQUEST_PUBLIC_KEY'},signal,5000)).publicKey!==address)throw new WalletError(changed);
  await checkNetwork('public',signal);
  return result.signedBlob;
}
import {check,message,passphrases} from './attest.mjs';

export {passphrases};

// Freighter 6 / Varial extension bridge. Pages see no transaction,
// authorization-entry, network-change, secret or arbitrary-message API here. The one
// Testnet payment a wallet may sign is checked in wallet-return.mjs.
export class WalletError extends Error {name='WalletError';}
const unavailable='No compatible wallet responded. Unlock Varial (Freighter) in this browser or use a public address.';
const changed='Wallet address or network changed. Start a new check.';
const rejected='Wallet verification was cancelled or unavailable. No account was verified.';

export function ask(request,signal,timeout=60000){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const id=crypto.getRandomValues(new Uint32Array(2));
    const messageId=(id[0]&0x1fffff)*4294967296+id[1];
    const timer=setTimeout(()=>finish(new WalletError(timeout<10000?unavailable:'No reply from the wallet. Its window may be behind this one. Unlock it and start a new check.')),timeout);
    function finish(error,data){
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      signal.removeEventListener('abort',cancel);
      if(error)reject(error);
      else resolve(data);
    }
    function cancel(){finish(signal.reason);}
    function receive(event){
      const data=event.data;
      // The extension spells its response field "messagedId".
      if(event.source!==window||event.origin!==location.origin||
        data?.source!=='FREIGHTER_EXTERNAL_MSG_RESPONSE'||data.messagedId!==messageId)return;
      finish(data.apiError?new WalletError(rejected):null,data);
    }
    window.addEventListener('message',receive);
    signal.addEventListener('abort',cancel,{once:true});
    window.postMessage({...request,source:'FREIGHTER_EXTERNAL_MSG_REQUEST',messageId},location.origin);
  });
}

export async function selectWallet(network,signal){
  if(!window.isSecureContext||window.top!==window||!Object.hasOwn(passphrases,network))
    throw new WalletError('Open Afterlight directly over HTTPS or on loopback to use a wallet.');
  if(window.freighter!==true){
    const runtime=await ask({type:'REQUEST_CONNECTION_STATUS'},signal,3000);
    if(!runtime.isConnected)throw new WalletError(unavailable);
  }
  const {publicKey}=await ask({type:'REQUEST_ACCESS'},signal);
  if(!publicAddress(publicKey))throw new WalletError(rejected);
  await checkNetwork(network,signal);
  return Object.freeze({address:publicKey,network});
}

async function checkNetwork(network,signal){
  const {networkDetails}=await ask({type:'REQUEST_NETWORK_DETAILS'},signal,5000);
  if(networkDetails?.networkPassphrase!==passphrases[network])
    throw new WalletError('Select the same network in your wallet and Afterlight. This page uses '+(network==='test'?'Testnet':'Mainnet')+'. Then reconnect.');
}

// This is a one-use local proof of possession, never a login token. No caller
// supplies the message. Nothing is stored or accepted from the URL.
export async function verifyWallet(account,signal,keypair){
  const {address,network}=account;
  if(!publicAddress(address)||!Object.hasOwn(passphrases,network))throw new WalletError(changed);
  await checkNetwork(network,signal);
  const issued=Date.now();
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const message=[
    'Afterlight wallet check',location.origin,
    'Prove control of this public key for a read-only review.',
    'This message cannot authorize a payment or change account settings.',
    'Address '+address,'Network '+passphrases[network],
    'Issued '+new Date(issued).toISOString(),'Expires '+new Date(issued+90000).toISOString(),
    'Nonce '+nonce,
  ].join('\n');
  const result=await ask({type:'SUBMIT_BLOB',blob:message,apiVersion:'6.0.2',
    accountToSign:address,networkPassphrase:passphrases[network]},signal,90000);
  const signature=result.signedBlob;
  if(result.signerAddress!==address||typeof signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(signature))
    throw new WalletError(rejected);
  const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
  if(!keypair.fromPublicKey(address).verifyMessage(message,bytes))
    throw new WalletError('Invalid wallet signature. The account has not been verified.');
  if((await ask({type:'REQUEST_PUBLIC_KEY'},signal,5000)).publicKey!==address)throw new WalletError(changed);
  await checkNetwork(network,signal);
  signal.throwIfAborted();
  const now=Date.now();
  if(now<issued||now-issued>=90000)throw new WalletError('Signature expired. Start a new check.');
  return Object.freeze({address,network,verifiedAt:now});
}

// Signs only attest.message(challenge) for the signer key: the caller passes a
// challenge object, never text, and the wallet must be that signer on that network.
// Call after selectWallet. Returns the base64 signature for attest.accept().
export async function attestWallet(challenge,signal,keypair){
  let text;
  try{text=message(challenge);}
  catch{throw new WalletError('Invalid attestation challenge. Start a new one.');}
  const {signer,network}=challenge;
  await checkNetwork(network,signal);
  if((await ask({type:'REQUEST_PUBLIC_KEY'},signal,5000)).publicKey!==signer)
    throw new WalletError('Select the signer account in your wallet. Then reconnect.');
  const result=await ask({type:'SUBMIT_BLOB',blob:text,apiVersion:'6.0.2',
    accountToSign:signer,networkPassphrase:passphrases[network]},signal,90000);
  const signature=result.signedBlob;
  if(result.signerAddress!==signer||typeof signature!=='string')throw new WalletError(rejected);
  if(!check(challenge,signature,keypair))throw new WalletError('Invalid wallet signature. No attestation was recorded.');
  if((await ask({type:'REQUEST_PUBLIC_KEY'},signal,5000)).publicKey!==signer)throw new WalletError(changed);
  await checkNetwork(network,signal);
  signal.throwIfAborted();
  return signature;
}

export function walletError(error){
  return error instanceof WalletError?error.message:rejected;
}
