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
  // Start the hero on the first render, even before the observer's first delivery.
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
