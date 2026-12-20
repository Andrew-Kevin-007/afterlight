// The attestation panel. Every value reaches the page through textContent or a
// property, never as markup. State lives with the caller: render again after each change.
const short=key=>key.slice(0,7)+'…'+key.slice(-6);
const count=(n,noun)=>n+' '+noun+(n===1?'':'s');
const maxFile=1e6;
const tone={fresh:'met',stale:'short',claimed:'short',missing:'danger'};

function make(tag,text,className,attrs={}){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(className)el.className=className;
  for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value);
  return el;
}
function button(text,className,onclick){
  const el=make('button',text,className,{type:'button'});
  el.addEventListener('click',onclick);
  return el;
}
function download(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=make('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),0);
}
const label={fresh:'Fresh',stale:'Stale',claimed:'Claimed, not verified'};
const when=f=>f.status==='missing'?'Not attested':label[f.status]+' · signed '+
  (f.ageDays===0?'today':count(f.ageDays,'day')+' ago');

/**
 * @param {HTMLElement} container
 * @param {{rows:Array<{signer:string,weight:number,status:'fresh'|'stale'|'claimed'|'missing',ageDays:number|null,origin:'local'|'imported'|null}>,
 *   other:number, challenge:{signer:string,text:string}|null, notice?:string}} view
 *   rows come from attest.freshness(), other from assess(snapshot).other, challenge.text from attest.message().
 * @param {{start(signer:string):void, submit(signature:string):void, import(text:string):void, export():string, wallet?():void}} on
 */
export function renderAttest(container,view,on){
  const {rows,other,challenge,notice=''}=view;
  const feedback=make('p','','small',{role:'status'});
  const table=make('div',undefined,'matrix',{role:'table','aria-label':'Signer attestations'});
  const head=make('div',undefined,'matrix-row',{role:'row'});
  head.append(make('span','Signer'),make('span','Status'),make('span','Action'));
  table.append(head);
  for(const f of rows){
    const row=make('div',undefined,'matrix-row',{role:'row'});
    const state=make('span',when(f),tone[f.status]);
    if(f.origin==='imported')state.append(make('small','Imported. The signer chose this date, so it is not treated as fresh. Request an attestation on this device.'));
    row.append(make('span',short(f.signer)+' · weight '+f.weight),state,
      button(f.status==='missing'?'Request attestation':'Request new attestation','secondary',()=>on.start(f.signer)));
    table.append(row);
  }
  const parts=[
    make('h3','Signer attestations'),
    make('p','Each signer proves it still holds its key by signing a fixed message made on this device. It cannot move funds or change this account, '+
      'and it does not show who signed, that no one else has a copy, or that the device is safe. A signature 90 days old or older counts as stale.','small'),
    table,
  ];
  if(other)parts.push(make('p',count(other,'signer')+' of other kinds (hash, pre-authorized transaction or signed payload) cannot sign messages, so they cannot attest.','small'));
  if(challenge){
    const message=make('textarea',undefined,undefined,{readonly:'',rows:8,'aria-label':'Message to sign'});
    message.value=challenge.text;
    const pasted=make('textarea',undefined,undefined,{rows:3,'aria-label':'Base64 signature'});
    const tools=make('div',undefined,'tools'),actions=make('div',undefined,'actions');
    tools.append(
      button('Copy message','secondary',()=>navigator.clipboard.writeText(challenge.text)
        .then(()=>{feedback.textContent='Copied.';},()=>{feedback.textContent='Copy failed. Select the text and copy it.';})),
      button('Download message','secondary',()=>download('afterlight-attestation-'+challenge.signer.slice(0,8)+'.txt',challenge.text,'text/plain')));
    if(on.wallet)tools.append(button('Sign with wallet','primary',()=>on.wallet()));
    actions.append(button('Record attestation','primary',()=>on.submit(pasted.value.trim())));
    const box=make('div',undefined,'study');
    box.append(make('h4','Sign this message with '+short(challenge.signer)),
      make('p','Sign this exact text as a SEP-53 message with that signer key, offline if you like, then paste the base64 signature. '+
        'The challenge works once and expires after 7 days.','small'),message,tools,pasted,actions);
    parts.push(box);
  }
  const file=make('input',undefined,undefined,{type:'file',accept:'application/json,.json','aria-label':'Import attestations from a teammate'});
  file.addEventListener('change',()=>{
    const chosen=file.files?.[0];
    if(!chosen)return;
    if(chosen.size>maxFile){feedback.textContent='That file is too large.';return;}
    chosen.text().then(text=>on.import(text),()=>{feedback.textContent='Could not read that file.';});
  });
  const share=make('div',undefined,'tools');
  share.append(button('Export attestations','secondary',()=>download('afterlight-attestations.json',on.export(),'application/json')),file);
  parts.push(share,make('p',notice,'small',{role:'status'}),feedback);
  container.replaceChildren(...parts);
}
