// A frame's still is the default when scripting or its film format is unavailable.
const phone=matchMedia('(max-width: 650px)');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const allowAutoplay=()=>!reduced.matches&&!navigator.connection?.saveData;

for(const tour of document.querySelectorAll('[data-tour]')){
  const video=tour.querySelector('video');
  if(!video?.canPlayType(video.dataset.type))continue;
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
      video.src=phone.matches&&video.dataset.phone||video.dataset.src;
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

const scene=document.querySelector('.mapping');
const toggle=scene.querySelector('.playback');
let playing=allowAutoplay();
let onscreen=false;
function syncScene(){
  scene.classList.toggle('paused',!playing||!onscreen||document.hidden);
  if(playing)scene.classList.add('motion-enabled');
  toggle.querySelector('use').setAttribute('href',playing?'/icons.svg#pause':'/icons.svg#play');
  toggle.setAttribute('aria-label',(playing?'Pause':'Play')+' device example');
  toggle.hidden=reduced.matches;
}
toggle.onclick=()=>{playing=!playing;syncScene();};
new IntersectionObserver(entries=>{
  onscreen=entries.at(-1).isIntersecting;
  syncScene();
},{threshold:0.2}).observe(scene);
document.addEventListener('visibilitychange',syncScene);
reduced.addEventListener('change',()=>{playing=allowAutoplay();syncScene();});
syncScene();

// Recorded drill figures come from the published report, so they never drift from it.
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
}
addEventListener('load',()=>{
  fetch(document.getElementById('report').href).then(response=>response.ok?response.json():Promise.reject(Error(response.status)))
    .then(showReport).catch(()=>{});
},{once:true});
