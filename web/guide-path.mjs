// Guided tour of the practice review. The step list and state machine are pure; mountGuide drives
// the page only through controls that already exist, so every number on screen comes from the real
// engine. It stores nothing, sends nothing and never submits a form.
export const steps=Object.freeze([
  {id:'keys',title:'Three keys',targets:['#signers','.decision'],live:'headline',
    caption:'Three keys. Two must sign a payment and all three must sign a signer change. With every key available, read the result on the right.'},
  {id:'lost',title:'The laptop is lost',targets:['#signers fieldset:first-of-type','.decision'],live:'headline',
    caption:'The first two keys share one laptop. It is marked lost for both keys, so the team can no longer count them.'},
  {id:'exposed',title:'The laptop is stolen',targets:['#signers fieldset:first-of-type','.decision'],live:'headline',
    caption:'Now the same laptop is exposed instead of lost. Its weight moves to the other side, so a thief signs with it.'},
  {id:'paths',title:'Attack paths',targets:['#tallies','#paths'],
    caption:'The compiler tries every lost or stolen set of devices and names the single points. All keys are marked available again.'},
  {id:'fix',title:'Top ranked fix',targets:['#fixes li:first-child','#remedy'],
    caption:'The first ranked fix is applied. On the practice account the Fix plan lists its steps only. Building an unsigned transaction needs a real account.'},
  {id:'firewall',title:'The firewall',targets:['#checkChange','#proposal'],
    caption:'A risky change is filled in: the signer threshold rises to 4, above the total weight of 3. Nothing is checked or sent until you press Check change.'},
]);
export const last=steps.length-1;
export const idle=Object.freeze({open:false,index:0});
const clamp=n=>Math.min(last,Math.max(0,n));
// Pure transition. Next on the last step closes the tour.
export function move(state,action){
  switch(action){
    case 'start':return {open:true,index:0};
    case 'next':return !state.open?state:state.index>=last?idle:{open:true,index:clamp(state.index+1)};
    case 'back':return !state.open?state:{open:true,index:clamp(state.index-1)};
    case 'skip':return idle;
    default:return state;
  }
}
export const progress=state=>'Step '+(state.index+1)+' of '+steps.length;
// Arrow keys also drive radio buttons and number fields, so they only count inside the tour panel.
export function keyAction(key,inPanel){
  if(key==='Escape')return 'skip';
  if(!inPanel)return null;
  return key==='ArrowRight'?'next':key==='ArrowLeft'?'back':null;
}

export function mountGuide({$=id=>document.getElementById(id)}={}){
  const panel=$('tourPanel');
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  let state=idle,turn=0;
  const clearRings=()=>document.querySelectorAll('.tour-focus').forEach(el=>el.classList.remove('tour-focus'));
  const click=id=>$(id).click();
  const radio=(index,status)=>{const box=$('state-'+index+'-'+status);if(box&&!box.checked)box.click();};
  const grouped=()=>/^Separate/.test($('pair').textContent);
  const settle=()=>{
    if(grouped())click('pair');
    click('reset');
    click('resetProposal');
  };
  const waitFor=async(find,turnNow)=>{
    for(let i=0;i<100;i++){
      const found=find();
      if(found||turnNow!==turn)return found;
      await new Promise(r=>setTimeout(r,50));
    }
    return null;
  };
  const setup={
    keys:settle,
    lost(){settle();click('pair');radio(0,'lost');},
    exposed(){if(!grouped()){settle();click('pair');}radio(0,'exposed');},
    paths(){if(!grouped()){click('pair');}click('reset');click('resetProposal');},
    async fix(now){
      const button=await waitFor(()=>document.querySelector('#fixes button'),now);
      if(button&&now===turn)button.click();
      return !!button;
    },
    firewall(){
      click('resetProposal');
      $('nextChange').value='4';
    },
  };
  async function show(){
    const now=++turn;
    clearRings();
    const step=steps[state.index];
    $('tourCount').textContent=progress(state);
    $('tourTitle').textContent=step.title;
    $('tourCaption').textContent=step.caption;
    $('tourBack').disabled=state.index===0;
    $('tourNext').textContent=state.index===last?'Finish':'Next';
    panel.hidden=false;
    document.body.classList.add('tour-on');
    const ok=await setup[step.id](now);
    if(now!==turn)return;
    if(step.live)$('tourCaption').textContent=step.caption+' Result: '+$(step.live).textContent;
    if(ok===false)$('tourCaption').textContent='No fix is available for this layout, so there is nothing to apply here.';
    const found=step.targets.map(s=>document.querySelector(s)).filter(Boolean);
    found.forEach(el=>el.classList.add('tour-focus'));
    found[0]?.scrollIntoView({block:'center',behavior:reduced()?'auto':'smooth'});
  }
  function apply(action){
    const before=state;
    state=move(state,action);
    if(!state.open){
      turn++;
      clearRings();
      panel.hidden=true;
      document.body.classList.remove('tour-on');
      if(before.open)$('tour').focus({preventScroll:true});
      return;
    }
    if(state!==before)show();
  }
  $('tour').onclick=()=>{
    if(state.open)return;
    apply('start');
    $('tourNext').focus({preventScroll:true});
  };
  $('tourNext').onclick=()=>apply('next');
  $('tourBack').onclick=()=>apply('back');
  $('tourSkip').onclick=()=>apply('skip');
  document.addEventListener('keydown',e=>{
    if(!state.open||e.defaultPrevented||document.querySelector('dialog[open]'))return;
    const action=keyAction(e.key,panel.contains(e.target));
    if(!action)return;
    e.preventDefault();
    apply(action);
  });
  return {stop:()=>{if(state.open)apply('skip');},get open(){return state.open;}};
}
