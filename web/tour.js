// A static poster is the default when scripting or VP9 playback is unavailable.
const phone=matchMedia('(max-width: 650px)');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const allowAutoplay=()=>!reduced.matches&&!navigator.connection?.saveData;

for(const tour of document.querySelectorAll('[data-tour]')){
  const video=tour.querySelector('video');
  if(!video.canPlayType('video/webm; codecs="vp9"'))continue;
  const control=tour.querySelector('.playback');
  const icon=control.querySelector('use');
  const title=control.getAttribute('aria-label').slice(5);
  let visible=false,manual=null;
  // Set the live media properties before assigning a source. Some browsers
  // check the muted property synchronously when deciding whether to start.
  video.defaultMuted=true;
  video.muted=true;
  video.playsInline=true;

  function update(playing){
    icon.setAttribute('href','/icons.svg#'+(playing?'pause':'play'));
    control.setAttribute('aria-label',(playing?'Pause ':'Play ')+title);
    control.hidden=false;
  }
  function sync(){
    video.autoplay=visible&&!document.hidden&&(manual??allowAutoplay());
    if(!video.autoplay){
      video.pause();
      return;
    }
    if(!video.hasAttribute('src')){
      video.src='/'+tour.dataset.tour+(phone.matches?'-phone':'')+'.webm';
    }
    if(!video.paused)return;
    video.play().catch(error=>{
      if(video.error||!video.paused||error.name==='AbortError')return;
      video.autoplay=false;
      control.toggleAttribute('data-blocked',error.name==='NotAllowedError');
      update(false);
    });
  }
  video.onplaying=()=>{
    control.removeAttribute('data-blocked');
    video.classList.add('ready');
    update(true);
  };
  video.onpause=()=>update(false);
  video.onerror=()=>{
    video.classList.remove('ready');
    control.hidden=true;
  };
  control.onclick=()=>{
    manual=video.paused;
    control.removeAttribute('data-blocked');
    visible=true;
    sync();
  };
  reduced.addEventListener('change',()=>{
    manual=null;
    sync();
  });
  phone.addEventListener('change',()=>{
    video.autoplay=false;
    video.classList.remove('ready');
    video.removeAttribute('src');
    video.load();
    sync();
  });
  document.addEventListener('visibilitychange',sync);
  const observer=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting;
    sync();
  });
  observer.observe(tour);
  update(false);
  // Start on the first render, even before the observer's first delivery.
  const rect=tour.getBoundingClientRect();
  visible=rect.bottom>0&&rect.top<innerHeight;
  sync();
}

// The product film mounts itself; the hero button scrolls to it and plays it from the start.
const film=document.getElementById('film');
const player=import('./film.mjs')
  .then(module=>typeof module.mount==='function'?module.mount(film):undefined)
  .catch(()=>undefined);
document.getElementById('watch').onclick=event=>{
  event.preventDefault();
  if(!film.hasAttribute('tabindex'))film.tabIndex=-1;
  film.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});
  film.focus({preventScroll:true});
  player.then(controls=>controls?.play?.());
};

// The engine examples load as their section approaches.
const bench=document.getElementById('experiment');
new IntersectionObserver((entries,observer)=>{
  if(!entries.some(entry=>entry.isIntersecting))return;
  observer.disconnect();
  import('./showcase.mjs').catch(()=>{
    document.getElementById('verdict').textContent='The compiler could not load in this browser.';
  });
},{rootMargin:'100% 0px'}).observe(bench);

// Recorded drill figures and receipts come from the published report.
const sum=accounts=>accounts.reduce((total,account)=>total+Number(account.LFUND),0);
function showReport(report){
  const confirmed=report.transactions.filter(t=>t.result==='success'&&/^[a-f0-9]{64}$/.test(t.hash)&&Number.isSafeInteger(t.ledger));
  const started=new Date(report.started);
  const values={issued:sum(report.before),retained:sum(report.after),confirmed:confirmed.length};
  if(!Object.values(values).every(Number.isFinite)||Number.isNaN(started.getTime()))return;
  const text={...Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.toLocaleString('en-US')])),
    date:started.toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})};
  for(const node of document.querySelectorAll('[data-report]')){
    if(Object.hasOwn(text,node.dataset.report))node.textContent=text[node.dataset.report];
  }
  const receipts=document.getElementById('receipts');
  receipts.querySelector('ol').replaceChildren(...confirmed.map(t=>{
    const item=document.createElement('li');
    const step=document.createElement('span');
    const link=document.createElement('a');
    const ledger=document.createElement('small');
    step.textContent=t.step;
    link.href='https://stellar.expert/explorer/testnet/tx/'+t.hash;
    link.rel='noopener noreferrer';
    link.textContent=t.hash.slice(0,8)+'…'+t.hash.slice(-8);
    ledger.textContent='Ledger '+t.ledger.toLocaleString('en-US');
    item.append(step,ledger,link);
    return item;
  }));
  receipts.querySelector('summary').textContent=confirmed.length+' confirmed transactions';
  receipts.hidden=!confirmed.length;
}
addEventListener('load',()=>{
  fetch(film.dataset.report).then(response=>response.ok?response.json():Promise.reject(Error(response.status)))
    .then(showReport).catch(()=>{});
},{once:true});
