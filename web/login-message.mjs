import {publicAddress} from './scenarios.mjs';
export function loginMessage(origin,address,nonce,expires,consent){
  if(!publicAddress(address)||!/^[a-f0-9]{64}$/.test(nonce)||!Number.isSafeInteger(expires)||
    new URL(origin).origin!==origin||typeof consent!=='boolean')throw Error('Invalid challenge');
  return ['Sign in to Afterlight',origin,'Stellar Mainnet',address,
    'Review public signer settings for 15 minutes. No payments or account changes.',
    consent?'Include completed reviews in public usage totals.':'Keep this review out of usage totals.',
    'Expires '+new Date(expires).toISOString(),'Nonce '+nonce].join('\n');
}
