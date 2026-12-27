import {accountTransport} from './account-transport.mjs';
import {browserProof} from './account-proof.mjs';
import {changeByte} from './proof-check.mjs';
import {dailyKey, digests, check, hex, issueGrants, network, random32, unit} from './account-keys.mjs';

// A relay can settle either row between any two owner actions. Recompute the
// outflow from the pinned contract's paid bits, separately from local spending.
export function reconcilePayroll(identity,fresh,spent,previousPaid,localPaid) {
  const batch=fresh.payroll;
  check(batch?.lines.length===2 && batch.expires===identity.expires &&
    batch.lines.every(([to,value],i)=>to===identity.staff[i]&&value===150n*unit));
  const {paid,reserved,remaining}=batch;
  check(Number.isInteger(paid)&&paid>=0&&paid<=3 && (paid|previousPaid|localPaid)===paid);
  const distributed=batch.lines.reduce((sum,[,value],i)=>sum+(paid&(1<<i)?value:0n),0n);
  check(reserved===300n*unit-distributed && remaining===100n*unit-spent);
  const settled=spent+distributed;
  check(fresh.balance===1000n*unit-settled,'The balance changed unexpectedly. Check the ledger before continuing.');
  return {paid,reserved,externalPaid:paid&~localPaid,settled};
}

// One disposable session. None of the returned data can sign a request.
export function createAccountRun({sdk, proof = browserProof, onProgress, onEvent, onGrants, guard=false, payroll=false, staff} = {}) {
  check(!(guard&&payroll));
  if(staff!==undefined){
    check(payroll && Array.isArray(staff) && staff.length===2 && new Set(staff).size===2 &&
      [...staff].every(id=>typeof id==='string'&&sdk.StrKey.isValidEd25519PublicKey(id)),
      'Use two different Testnet account addresses starting with G.');
    staff=[...staff];
  }
  const events = [];
  const independentSettlements=[];
  const lookups=new Map();
  const chain = accountTransport(sdk, (step,result) => {
    const event = Object.freeze({step,...result});
    events.push(event);
    onEvent?.(event);
  },staff);
  const {call,bytes,struct,to,asset,transaction,inspect} = chain;
  const stop = random32();
  let daily, replacement, grants = [], identity, state, waitingId, probes;
  let busy = false, next = 'start', spent = 0n, grantEpoch, initial, evidence, released = false;
  let localPaid=0;
  const snapshots = [];
  const digest = () => digests(sdk,identity.contract,identity.owner,state.account.label);
  const emit = (text) => onProgress?.(text);
  const mode = () => state.account.recovery[0];
  const order = (amount,nonce = state.account.nonce) =>
    ({epoch:state.epoch,asset,to,amount,nonce,valid_until:state.time + 1800n});
  const validate = async (op, local) => check(hex(await inspect(op)) === hex(local),
    'The contract and browser disagree on the signed request.');
  async function payRequest(value,signer = daily) {
    const o = order(value), data = struct(o), hash = digest().order(o);
    await validate(call('order',data),hash);
    return call('pay',data,bytes(await signer.sign('PAY',hash)));
  }
  async function spendRequest(grant,value=unit,nonce=0n) {
    const o = order(value,nonce), data = struct(o), hash = digest().order(o,grant.id);
    await Promise.all([validate(call('permission',struct(grant.permission)),grant.id),
      validate(call('delegated',bytes(grant.id),data),hash)]);
    return call('spend',struct(grant.permission),bytes(grant.permit),data,
      bytes(await grant.signer.sign('SPEND',hash)));
  }
  function view() {
    const pending = mode() === 'Pending' ? state.account.recovery[1] : null;
    return {next, ...identity, ledger:state.ledger, time:state.time, epoch:state.epoch,
      atRisk:state.managed, left:state.left, waiting:state.waiting, ready:state.ready, daily:state.daily,
      balance:state.balance, settled:spent, ...state.invoices, issued:grants.length, guard,
      active:state.epoch === grantEpoch ? grants.length - Number(next==='otherApp'||next==='isolated') : 0,
      releaseAt:state.payments[0]?.ready_time, released, recoveryAt:pending?.ready_time, recovery:mode()};
  }
  async function traceIndependent(invoice) {
    if(independentSettlements.some(s=>s.invoice===invoice))return;
    // History may lag a ledger or be unavailable. A paid bit still counts,
    // but never invent a transfer hash or include a skip as the original.
    // Optional history must not hold up owner recovery through an RPC outage.
    // Reuse an unfinished lookup at the next snapshot instead of starting more.
    if(!lookups.has(invoice)){
      lookups.set(invoice,chain.findSettlement(identity,invoice,events[1].ledger).catch(()=>null));
    }
    let timer;
    const row=await Promise.race([lookups.get(invoice),new Promise(resolve=>{
      timer=setTimeout(resolve,3000);
    })]);
    clearTimeout(timer);
    if(row===undefined)return;
    lookups.delete(invoice);
    if(!row)return;
    independentSettlements.push(row);
    onEvent?.({step:'Invoice '+(invoice===0?'A':'B')+' paid by a separate relay',
      ...row,result:'success',paid:true,independent:true});
  }
  async function refresh() {
    const fresh = await chain.snapshot();
    check(!state || fresh.ledger >= state.ledger && fresh.revision >= state.revision);
    if(payroll){
      const invoices=reconcilePayroll(identity,fresh,spent,state?.invoices.paid??0,localPaid);
      fresh.invoices=invoices;
      await Promise.all([0,1].filter(i=>invoices.externalPaid&(1<<i)).map(traceIndependent));
    }else{
      initial ??= fresh.balance;
      check(fresh.balance === initial - spent, 'The balance changed unexpectedly. Check the ledger before continuing.');
    }
    state = fresh;
    return view();
  }
  async function settle(invoice,name){
    const paid=await transaction(name,chain.settle(invoice),invoice);
    check(typeof paid==='boolean' && !(paid&&(state.invoices.paid&(1<<invoice))));
    if(paid)localPaid|=1<<invoice;
    return paid;
  }
  const actions = {
    async start() {
      daily = await dailyKey();
      emit('Creating a temporary account and setting the 100 XLM limit…');
      identity = await chain.open(daily.key,sdk.hash(stop),60,guard,payroll);
      if(payroll)Object.freeze(identity.staff);
      emit('Checking the signer change and trying the original key…');
      await chain.freeze();
      await refresh();
      check(state.managed === 100n * unit);
      next = 'pay';
    },
    async pay() {
      await transaction('Daily key paid 10 XLM',await payRequest(10n * unit));
      spent += 10n * unit;
      await refresh();
      check(state.managed === 90n * unit);
      next = 'grant';
    },
    async grant() {
      grantEpoch = state.epoch;
      const count=guard?3:1000;
      grants = await issueGrants({daily,asset,count,digest:digest(),epoch:grantEpoch,
        expires:state.time + 3600n,onProgress:n=>{
          onGrants?.(n);
          emit('Signed and checked ' + n + ' of '+count.toLocaleString('en-US')+' permissions…');
        }});
      await refresh();
      check(state.managed === 90n * unit && state.epoch === grantEpoch);
      next = 'spend';
    },
    async spend() {
      check(await transaction('App 1 paid 1 XLM',await spendRequest(grants[0]))===true);
      spent += unit;
      await refresh();
      const used = await inspect(call('used',bytes(grants[0].id)));
      check(used.nonce === 1n && used.spent === unit && state.managed === 89n * unit);
      next = guard?'overCap':payroll?'firstInvoice':'queue';
    },
    async firstInvoice(){
      await settle(0,'Pay invoice A');
      await refresh();
      check((state.invoices.paid&1)===1&&state.managed===89n*unit);
      next='recover';
    },
    async resumeBatch(){
      check(await settle(0,'Skip paid invoice A')===false);
      await settle(1,'Pay invoice B during recovery');
      await refresh();
      check(state.invoices.paid===3&&state.managed===0n&&mode()==='Pending');
      next='finish';
    },
    async overCap() {
      const paid=await transaction('App 1 disconnected · 0 XLM sent',await spendRequest(grants[0],6n*unit,1n));
      check(paid===false);
      await refresh();
      const used=await inspect(call('used',bytes(grants[0].id)));
      check(used.revoked && used.spent===unit && state.managed===89n*unit && state.epoch===grantEpoch);
      next='otherApp';
    },
    async otherApp() {
      check(await transaction('App 2 paid 1 XLM',await spendRequest(grants[1]))===true);
      spent+=unit;
      await refresh();
      check(state.managed===88n*unit && state.epoch===grantEpoch);
      next='isolated';
    },
    async queue() {
      waitingId = await transaction('Queue 300 XLM',await payRequest(300n * unit));
      await refresh();
      check(state.payments.length === 1 && state.payments[0].id === waitingId &&
        state.waiting + state.ready === 300n * unit);
      next = 'recover';
    },
    async release() {
      const payment = state.payments[0];
      check(!released && payment?.id === waitingId && payment.amount === 300n*unit);
      await chain.waitFor(payment.ready_time,payment.ready_ledger,n=>
        emit(n ? 'The 300 XLM payment can leave in ' + n + ' seconds.' : 'Checking the release ledger…'));
      await refresh();
      check(state.ready === 300n*unit && state.managed === 389n*unit);
      await transaction('Release 300 XLM',chain.release(waitingId));
      released = true;
      spent += payment.amount;
      await refresh();
      check(state.payments.length === 0 && state.managed === 89n*unit);
    },
    async recover() {
      // A valid unused grant and a daily payment, on separate fee accounts, before the epoch changes.
      emit('Checking two requests that the current keys can authorize…');
      probes = await Promise.all([payRequest(unit).then(op=>chain.reserve(op)),
        spendRequest(grants.at(-1)).then(op=>chain.reserve(op,true))]);
      replacement = await dailyKey();
      const context = digest().context(replacement.key);
      await validate(call('context',bytes(replacement.key)),context);
      emit('Making your recovery proof on this device…');
      const started = performance.now();
      const envelope = await proof(chain.proofInput(),context);
      const ms = performance.now() - started;
      check(hex(envelope.subarray(72,104)) === hex(sdk.StrKey.decodeEd25519PublicKey(identity.owner)));
      const possession = await replacement.sign('RECOVER',context);
      emit('Waiting for Stellar to verify the proof and close all old permissions…');
      const ready = await transaction('Recover with one proof',call('recover',bytes(envelope),
        bytes(replacement.key),bytes(possession)));
      await refresh();
      check(mode() === 'Pending' && state.account.recovery[1].ready_time === ready &&
        state.epoch === grantEpoch+1 && state.managed === 0n && state.payments.length === 0);
      evidence = {envelope,context,ms,valid:false};
      next = payroll?'resumeBatch':'finish';
    },
    async finish() {
      const p = state.account.recovery[1];
      await chain.waitFor(p.ready_time,p.ready_ledger,n=>emit(n ? 'Recovery opens in ' + n + ' seconds.' : 'Checking ledger time…'));
      emit('Activating the replacement key…');
      await transaction('Activate replacement key',call('finish'));
      await refresh();
      check(mode() === 'On' && hex(state.account.key) === hex(replacement.key) && state.left === 89n*unit);
      next = 'retry';
    },
    async refuse() {
      await transaction('Cancel recovery with the stop code',call('refuse',bytes(stop)));
      stop.fill(0);
      await refresh();
      check(mode() === 'Off' && hex(state.account.key) === hex(daily.key) &&
        state.epoch > grantEpoch && !state.payments.length);
      next = 'cancelled';
    },
    async retry() {
      await probes[0]('Old daily key refused');
      await probes[1]('Unused key 1,000 refused');
      await refresh();
      check(state.epoch > grantEpoch && !state.payments.length && state.left === 89n*unit);
      next = 'restore';
    },
    async restore() {
      await transaction('Replacement key paid 1 XLM',await payRequest(unit,replacement));
      spent += unit;
      await refresh();
      check(state.left === 88n*unit && state.account.owner === identity.owner);
      next = 'done';
      stop.fill(0);
    },
  };
  return {
    async pair(request){
      check(payroll&&!busy&&next==='recover');
      busy=true;
      try{
        const {readKey}=await import('./continuity.mjs');
        const key=readKey(request),context=digest().context(key);
        await validate(call('context',bytes(key)),context);
        const envelope=await proof(chain.proofInput(),context);
        return {format:request.format,network,key:request.key,contract:identity.contract,owner:identity.owner,proof:hex(envelope)};
      }finally{busy=false;}
    },
    // The proof is public once Stellar has accepted it. These two reads never sign or submit.
    async proofFacts() {
      check(evidence);
      const {proofBytes,instructions} = events.find(e=>e.proofBytes);
      return {bytes:proofBytes,ms:evidence.ms,instructions,limit:await chain.limit().catch(()=>null)};
    },
    async tamper() {
      check(evidence);
      const {envelope,context} = evidence, {copy,...change} = changeByte(envelope);
      const ask = proof => chain.verify(proof,envelope.subarray(72,104),context);
      const [original,altered] = await Promise.all([evidence.valid || ask(envelope),ask(copy)]);
      evidence.valid = original;
      return {...change,original,altered};
    },
    activationTime(progress) {
      check(next==='finish');
      const pending=state.account.recovery[1];
      return chain.waitFor(pending.ready_time,pending.ready_ledger,progress);
    },
    async run(action) {
      check(!busy && Object.hasOwn(actions,action) && (action === next ||
        action === 'refuse' && next === 'finish' || action === 'release' && next === 'recover' && !released));
      busy = true;
      try {
        await actions[action]();
        const snapshot = view();
        snapshots.push({action,...snapshot});
        return snapshot;
      } catch (error) {
        next = 'stopped';
        throw error;
      } finally {busy = false;}
    },
    async refresh() {
      check(!busy && state && next !== 'stopped');
      busy = true;
      try { return await refresh(); } finally { busy = false; }
    },
    receipt() {
      return JSON.parse(JSON.stringify({format:'afterlight-account-v1',network,...identity,
        ...(independentSettlements.length?{independentSettlements}:{}),
        complete:next === 'done'||next==='isolated',transactions:events,snapshots},(_,v)=>typeof v==='bigint'?String(v):v));
    },
  };
}
