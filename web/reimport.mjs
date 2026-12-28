// A local model of the fixed-window example. No RPC, wallet or browser storage.
// Quantities cross the JSON boundary as decimal strings. No floating-point math.
const opens=6475319,expires=6480319,unit=10_000_000n,max=0x7fff_ffff_ffff_ffffn;
const label=/^[A-Z0-9][A-Z0-9_-]{0,23}$/;
const original='A,150,PAYEE\nB,150,PAYEE';
const next='B,150,PAYEE\nC,150,PAYEE\nA,150,PAYEE';
const conflict='D,150,PAYEE\nA,151,PAYEE';

function xlm(value){
  const fraction=String(value%unit).padStart(7,'0').replace(/0+$/,'');
  return String(value/unit)+(fraction?'.'+fraction:'');
}

function readDraft(text){
  if(text.length>4096)throw Error('Use up to 4,096 characters.');
  const lines=text.trim().split(/\r?\n/);
  if(!text.trim()||lines.length>32)throw Error('Enter 1 to 32 rows.');
  return lines.map((line,i)=>{
    const fields=line.split(',').map(s=>s.trim());
    const [id,amount,recipient]=fields;
    if(fields.length!==3||!label.test(id)||!label.test(recipient))
      throw Error('Row '+(i+1)+' needs an ID, amount and recipient label. Use 1–24 uppercase letters or digits with optional dashes or underscores.');
    if(!/^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(amount))
      throw Error('Row '+(i+1)+' needs a positive XLM amount with at most seven decimals.');
    const [whole,fraction='']=amount.split('.');
    const value=BigInt(whole)*unit+BigInt(fraction.padEnd(7,'0'));
    if(value<=0n||value>max)throw Error('Amount outside the asset range on row '+(i+1)+'.');
    return {id,amount:xlm(value),recipient,value};
  });
}

export function createReimport(){
  const records=new Map(),history=[];
  let ledger=opens;
  function preview(text){
    const added=new Map(),ids=[];
    let debit=0n;
    for(const row of readDraft(text)){
      ids.push(row.id);
      const previous=records.get(row.id)??added.get(row.id);
      if(previous){
        if(previous.amount!==row.amount||previous.recipient!==row.recipient)
          throw Error('Conflict on '+row.id+'. Its amount or recipient changed. No rows imported.');
      }else{
        if(ledger>expires)throw Error('This payment window closed. Reset to begin again.');
        debit+=row.value;
        if(debit>max)throw Error('The new deposits exceed the asset range for one import.');
        added.set(row.id,row);
      }
    }
    return {added,ids,debit:xlm(debit)};
  }
  function fund(text){
    let batch;
    try{batch=preview(text);}
    catch(error){
      history.push({ledger,action:'refused',reason:error.message,debit:'0'});
      throw error;
    }
    for(const [id,row] of batch.added)records.set(id,{...row,status:'Funded'});
    const result={ledger,action:'fund',ids:batch.ids,added:[...batch.added.keys()],debit:batch.debit};
    history.push(result);
    return result;
  }
  function close(id,action='settle'){
    const row=records.get(id);
    if(!row||!['settle','refund'].includes(action))throw Error('Unknown obligation or operation.');
    const refund=action==='refund',funded=row.status==='Funded';
    if(funded&&refund!==(ledger>expires))throw Error(refund?'Refunds open after expiry.':'Expired. Refund this row to the treasury.');
    if(funded)row.status=refund?'Refunded':'Paid';
    const result={ledger,action,id,amount:funded?row.amount:'0',status:row.status};
    history.push(result);
    return result;
  }
  function expire(){
    if(ledger>expires)return;
    ledger=expires+1;
    history.push({ledger,action:'expire'});
  }
  function report(){
    const totals={Funded:0n,Paid:0n,Refunded:0n};
    const rows=Array.from(records.values(),({id,amount,value,recipient,status})=>{
      totals[status]+=value;
      return {id,recipient,amount,status};
    });
    return {format:'afterlight-reimport-model-v1',evidence:'Local simulation only',unit:'XLM',
      opens,expires,ledger,rows,escrow:xlm(totals.Funded),paid:xlm(totals.Paid),refunded:xlm(totals.Refunded),
      history:structuredClone(history)};
  }
  return {preview,fund,close,expire,report};
}

function node(tag,text,style){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(style)el.className=style;
  return el;
}
function button(label,fn,style){
  const el=node('button',label,style);
  el.type='button';
  el.onclick=fn;
  return el;
}

export function mountReimport(container){
  let model;
  container.classList.add('reimport');
  const details=node('details'),grid=node('div',null,'ri-grid');
  const edit=node('div'),book=node('div'),input=node('textarea');
  const hint=node('p',null,'ri-hint'),out=node('output'),list=node('div'),totals=node('div',null,'ri-totals');
  const label=node('label','ID, amount in XLM, recipient label');
  input.rows=4;
  input.maxLength=4096;
  input.autocomplete='off';
  input.spellcheck=false;
  label.append(input);
  hint.setAttribute('aria-live','polite');
  function preview(){
    try{
      const {added,debit}=model.preview(input.value);
      hint.textContent=added.size?'New IDs · '+[...added.keys()].join(', '):'Every ID is known. No new deposit.';
      apply.textContent='Import · '+debit+' XLM';
      apply.disabled=false;
      input.setAttribute('aria-invalid','false');
    }catch(error){
      hint.textContent=error.message;
      input.setAttribute('aria-invalid','true');
      apply.textContent='Import blocked';
      apply.disabled=true;
    }
  }
  function draw(message){
    const report=model.report(),expired=report.ledger>report.expires;
    out.textContent=message;
    totals.replaceChildren();
    for(const [key,title] of [['escrow','In escrow'],['paid','Paid'],['refunded','Refunded']]){
      const cell=node('div',title);
      cell.append(node('b',report[key]));
      totals.append(cell);
    }
    list.replaceChildren();
    for(const row of report.rows){
      const line=node('div',null,'ri-line');
      const id=node('span',row.id+' · '+row.recipient);
      id.append(node('small',row.amount+' XLM'));
      const done=row.status!=='Funded',refund=!done&&expired;
      const action=done?'Retry':refund?'Refund':'Pay';
      const move=button(action,()=>{
        const {amount}=model.close(row.id,refund?'refund':'settle');
        draw(row.id+' · '+(done?'Already closed. 0 XLM moved.':amount+' XLM '+(refund?'returned to treasury.':'paid to '+row.recipient+'.')));
        list.children[report.rows.indexOf(row)].querySelector('button').focus({preventScroll:true});
      },done?'ri-light':'');
      move.setAttribute('aria-label',action+' '+row.id);
      line.append(id,node('span',refund?'Expired':row.status),move);
      list.append(line);
    }
    clock.disabled=expired;
    clock.textContent=expired?'Window closed':'Advance past expiry';
    preview();
  }
  function draft(text){
    input.value=text;
    preview();
  }
  function reset(){
    model=createReimport();
    model.fund(original);
    model.close('A');
    input.value=next;
    draw('A is paid. B is waiting. Import the next file.');
  }
  const apply=button('Import',()=>{
    try{
      const {debit,added}=model.fund(input.value);
      draw('Deposited '+debit+' XLM. '+(added.length?'Funded '+added.join(', ')+'.':'No new IDs.'));
    }catch(error){draw(error.message);}
  });
  const clock=button('Advance past expiry',()=>{
    model.expire();
    draw('The payment window closed. Unpaid funds can return only to the treasury.');
  },'ri-light');
  const download=button('Download reconciliation ↓',()=>{
    const file=node('a');
    file.download='reimport-simulation.json';
    file.href=URL.createObjectURL(new Blob([JSON.stringify(model.report(),null,2)],{type:'application/json'}));
    file.click();
    setTimeout(()=>URL.revokeObjectURL(file.href),30000);
  },'ri-light');
  input.oninput=preview;
  details.append(node('summary','Edit and retry a batch · local simulation'),grid);
  edit.append(node('p','Edit up to 32 rows. All use one payment window. Use sample labels only. No keys, fees or network calls.'),label,
    button('Next file',()=>draft(next),'ri-light'),
    button('Reverse rows',()=>draft(input.value.trim().split('\n').reverse().join('\n')),'ri-light'),
    button('Change A',()=>draft(conflict),'ri-light'),hint,apply);
  book.append(node('b','Model balances · XLM'),totals,list,out,clock,button('Reset',reset,'ri-light'),download);
  grid.append(edit,book);
  container.replaceChildren(details);
  reset();
}
