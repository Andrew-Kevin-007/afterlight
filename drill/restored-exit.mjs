// A disposable external signer restored in a new Stellar CLI keystore. Testnet only.
import {spawnSync} from 'node:child_process';
import {cpSync,lstatSync,mkdirSync,mkdtempDisposableSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import * as sdk from '@stellar/stellar-sdk';
import {prepareExit,activateExit,parseExit} from '../web/continuity.mjs';
import {check,network,unit,hex} from '../web/account-keys.mjs';
import {transport} from '../web/lifeboat-transport.mjs';

if(process.argv.slice(2).join(' ')!=='--testnet')throw Error('Requires --testnet');
globalThis.StellarSdk=sdk;
const root=resolve('.afterlight');
mkdirSync(root,{recursive:true,mode:0o700});
check(lstatSync(root).isDirectory()&&!lstatSync(root).isSymbolicLink());
const temp=()=>mkdtempDisposableSync(join(root,'cli-'));
const alias='standby-'+randomUUID().slice(0,12);
function cli(dir,args,input=''){
  const result=spawnSync('stellar',['--quiet','--no-cache','--config-dir',dir,...args],{
    encoding:'utf8',input,timeout:30000,windowsHide:true});
  check(result.status===0,'Stellar CLI failed during '+args.slice(0,2).join(' '));
  return result.stdout.trim();
}
const record=({step,ledger,hash})=>{if(hash)console.log(step,ledger,hash);};
async function setup(backup){
  using first=temp();
  cli(first.path,['keys','generate',alias]);
  const address=cli(first.path,['keys','address',alias]);
  check(sdk.StrKey.isValidEd25519PublicKey(address));
  cpSync(first.path,backup,{recursive:true,force:false,errorOnExist:true});
  const code=await prepareExit(sdk,address,record);
  return {address,code};
}
async function run(){
  using storage=temp();
  const backup=join(storage.path,'backup');
  const {address,code}=await setup(backup);
  console.log('Original CLI store removed. Waiting for preauthorized activation.');
  const {owner,ledger}=await activateExit(sdk,address,code,record,()=>{});
  using restored=temp();
  const dir=join(restored.path,'restore');
  cpSync(backup,dir,{recursive:true,force:false,errorOnExist:true});
  check(cli(dir,['keys','address',alias])===address);
  const chain=transport(sdk),account=sdk.Keypair.fromPublicKey(owner);
  const {values:[a]}=await chain.entries([account],ledger);
  check(a.seqNum===parseExit(sdk,code).seq+1n);
  const recipient=sdk.Keypair.random();
  const tx=chain.build(account,a.seqNum,[sdk.Operation.createAccount({
    destination:recipient.publicKey(),startingBalance:'2'})]);
  const signed=sdk.TransactionBuilder.fromXDR(cli(dir,['tx','sign','--network','testnet',
    '--sign-with-key',alias],tx.toXDR()),network);
  check(hex(signed.hash())===hex(tx.hash())&&signed.signatures.length===1&&
    sdk.Keypair.fromPublicKey(address).verify(tx.hash(),signed.signatures[0].signature.value));
  const end=await chain.client(account,(step,r)=>record({step,...r})).submit('Restored external signer paid',signed);
  const {values:[after,dest]}=await chain.entries([account,recipient],end);
  check(after.seqNum===a.seqNum+1n&&dest.balance===2n*unit);
  console.log('Restored Testnet signature and original account payment confirmed.');
}
await run();
