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

  function update(playing){
    icon.setAttribute('href','/icons.svg#'+(playing?'pause':'play'));
    control.setAttribute('aria-label',(playing?'Pause ':'Play ')+title);
    control.hidden=false;
  }
  function sync(){
    if(document.hidden||!visible||!(manual??allowAutoplay())){
      video.pause();
      return;
    }
    if(!video.hasAttribute('src')){
      video.src='/'+tour.dataset.tour+(phone.matches?'-phone':'')+'.webm';
    }
    video.play().catch(()=>{
      if(!video.error)update(false);
    });
  }
  video.onplaying=()=>{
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
    visible=true;
    sync();
  };
  reduced.addEventListener('change',()=>{
    manual=null;
    sync();
  });
  phone.addEventListener('change',()=>{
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
}
