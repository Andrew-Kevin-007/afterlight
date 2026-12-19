import { landscape } from './landscape.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { modelDelegation } from './model.mjs';

const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const explorer = 'https://stellar.expert/explorer/testnet/';
function link(type, value) {
  if (!/^[a-zA-Z0-9]{32,64}$/.test(value)) throw Error('Invalid evidence ID');
  return '<a target="_blank" rel="noopener noreferrer" href="'+explorer+type+'/'+value+'">'+value.slice(0,9)+'…'+value.slice(-6)+' ↗</a>';
}

export function render(r) {
  const modeled = modelDelegation(r);
  const labels = ['Ordinary account','Protected account','Attacker moved first'];
  const outcomes = ['Drained','Frozen','Disarmed'];
  const icons = ['M4 5h16v14H4zM4 10h16m-5 4h2',
    'M12 2l9 4v6q-1 6-9 10-8-4-9-10V6zM8 11l3 3 5-5',
    'M12 3L2 20h20L12 3zm0 6v5m0 3v.1'];
  const ends = ['The compromised key sent all tokens back to the issuer.',
    'The old key failed to pay. The balance and authorized trustline stayed intact.',
    'The attacker removed the freeze signer, then emptied the account.'];
  const amount = a => Number(a.LFUND).toLocaleString('en-US');
  const cards = r.after.map((a,i)=>`
    <article class="case c${i}">
      <div class="row"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i]}"/></svg>
        <span class="badge start">${i ? 'Armed' : 'Unarmed'}</span>
        <span class="badge end">${outcomes[i]}</span></div>
      <h3>${labels[i]}</h3>${link('account',a.address)}
      <div class="amount"><span class="start">${amount(r.before[i])}</span><span class="end">${amount(a)}</span> <small>LFUND</small></div>
      <div class="track"><i></i></div>
      <p class="start">${i ? 'A preauthorized freeze is waiting for the trigger.' : 'The original key alone controls spending.'}</p>
      <p class="end">${ends[i]}</p>
    </article>`).join('');
  const groups = {success:'confirmed','rejected at submission':'rejected','refused in simulation':'simulated'};
  const rows = r.transactions.map(t=>`
    <tr class="${groups[t.result]}"><td>${escape(t.step)}</td>
    <td><span class="badge">${escape(t.result)}</span>${t.code ? ' '+escape(t.code) : ''}</td>
    <td>${t.hash ? escape(t.ledger) : '—'}</td>
    <td>${t.hash ? link('tx',t.hash) : '—'}</td></tr>`).join('');
  const counts = Object.fromEntries(Object.entries(groups).map(([result,key])=>
    [key,r.transactions.filter(t=>t.result===result).length]));
  const milestones = [
    ['Enroll post-quantum successor','Enroll successor'],
    ['Freeze protected account','Freeze spending'],
    ['Prove successor key control','Confirm new key'],
    ['Record ML-DSA quorum receipt','Record quorum'],
  ].map(([step,title])=>{
    const tx = r.transactions.find(t=>t.step===step);
    return `<li><strong>${title}</strong>${tx
      ? `<small>Ledger ${escape(tx.ledger)}</small>${link('tx',tx.hash)}`
      : '<small>[LIMITATION] Skipped</small>'}</li>`;
  }).join('');
  const template=readFileSync(new URL('template.html',import.meta.url),'utf8');
  const fields={cards,rows,milestones,...counts,all:r.transactions.length,landscape:landscape(),delegate:escape(modeled[1].successor),contract:link('contract',r.contract),issuer:link('account',r.issuer),
    date:escape(r.started.slice(0,10)),pin:escape(r.checkpoint.checkpoint),ledger:String(Number(r.checkpoint.ledger)),
    proof:r.status==='complete'?'[COMMITTEE] Two members under one operator verified a seed proof locally. The registry checked both ML-DSA signatures on testnet.':
    '[LIMITATION] The seed proof and committee path did not run. This exercise demonstrates pre-enrolled key control only.'};
  return template.replace(/@@(\w+)@@/g,(_,k)=>fields[k]);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const path=process.argv[2] ?? 'out/example/report.json';
  const data=JSON.parse(readFileSync(path));
  writeFileSync(join(dirname(path),'index.html'),render(data));
}
