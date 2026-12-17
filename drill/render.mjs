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
  const ends = ['The simulated attacker transferred all tokens back to the issuer.',
    'The freeze disabled spending. The issuer-authorized trustline survived.',
    'The attacker removed the freeze authorization before the trigger.'];
  const cards = r.after.map((a,i)=>'<article class="case c'+i+'"><small>0'+(i+1)+' / '+link('account',a.address)+'</small>'+
    '<h3>'+labels[i]+'</h3><div class="amount"><span class="start">1,000</span><span class="end">'+
    Number(a.LFUND).toLocaleString('en-US')+'</span> <small>LFUND</small></div><div class="track"><i></i></div>'+
    '<p class="start">'+(i===0?'No freeze authorization installed.':'Preauthorized freeze installed. The trigger has not fired.')+
    '</p><p class="end">'+ends[i]+'</p></article>').join('');
  const rows=r.transactions.map(t=>'<tr><td>'+escape(t.step)+'</td><td>'+escape(t.result)+
    (t.code?' · '+escape(t.code):'')+'</td><td>'+(t.hash?link('tx',t.hash):'—')+'</td></tr>').join('');
  const template=readFileSync(new URL('template.html',import.meta.url),'utf8');
  const fields={cards,rows,delegate:escape(modeled[1].successor),contract:link('contract',r.contract),issuer:link('account',r.issuer),
    date:escape(r.started.slice(0,10)),pin:escape(r.checkpoint.checkpoint),ledger:String(Number(r.checkpoint.ledger)),
    proof:r.status==='complete'?'[COMMITTEE] Two local members verified a seed proof and attested on testnet. [REFERENCE IMPLEMENTATION] A local model applied delegation to the current balance.':
    '[LIMITATION] The seed proof and committee path did not run. This exercise demonstrates pre-enrolled key control only.'};
  return template.replace(/@@(\w+)@@/g,(_,k)=>fields[k]);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const path=process.argv[2] ?? 'out/example/report.json';
  const data=JSON.parse(readFileSync(path));
  writeFileSync(join(dirname(path),'index.html'),render(data));
}
