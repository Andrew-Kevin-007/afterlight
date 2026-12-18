// Orthographic projection of a minted cylinder. Draw the milled rim
// between two projected circles and relight the relief as it turns.
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const tau=Math.PI*2;
function metal(c,stops) {
  const g=c.createLinearGradient(-1,-.6,1,.6);
  stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));
  return g;
}
function disk(c,r,paint) {
  c.fillStyle=paint;
  c.beginPath();
  c.arc(0,0,r,0,tau);
  c.fill();
}
function mint(symbol) {
  const face=document.createElement('canvas');
  face.width=face.height=480;
  const c=face.getContext('2d');
  c.translate(240,240);
  c.scale(238,238);
  const polished=metal(c,['#52300f','#ffdd84','#a06a21','#ffe396','#be802e','#57330d']);
  const gold=metal(c,['#fbda86','#995811','#d99b34','#ffda78','#b87322']);
  disk(c,1,polished);
  disk(c,.965,'#805118');
  disk(c,.945,gold);
  for(let i=0;i<90;i++) {
    c.rotate(tau/90);
    c.fillStyle='#835214';
    c.fillRect(-.014,.853,.035,.068);
    c.fillStyle='#ffdf88';
    c.fillRect(-.023,.843,.031,.064);
  }
  disk(c,.823,polished);
  disk(c,.802,gold);
  disk(c,.77,'#c5913e');
  disk(c,.756,metal(c,['#98601e','#da9b3a','#ba7826','#f1bd5c']));
  c.textAlign='center';
  c.textBaseline='middle';
  c.font='bold 1.13px Georgia, serif';
  for(let j=14;j>=0;j--){
    c.fillStyle=j===0?polished:j<4?'#ffde90':'#714012';
    c.fillText(symbol,-.025+j*.004,.025+j*.004);
  }
  // Fine surface stipple is baked into each face only once.
  let seed=229;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<32000;i++){
    const x=random()*2-1,y=random()*2-1;
    if(x*x+y*y>.98) continue;
    c.fillStyle=i%2?'#ffffff30':'#42170130';
    c.fillRect(x,y,.006,.007);
  }
  return face;
}
let faces;
function coin(c,x,y,r,yaw,tilt,index) {
  c.save();
  c.translate(x,y);
  c.rotate(tilt);
  c.scale(r,r);
  const width=Math.max(.008,Math.abs(Math.cos(yaw)));
  const shift=.105*Math.sin(yaw);
  const side=shift<0?1:-1;
  for(let i=0;i<120;i++) {
    const a=Math.PI*(i/120-.5);
    const b=a+Math.PI/120+.003;
    const left=side*width*Math.cos(a),right=side*width*Math.cos(b);
    const v=Math.sin(a),w=Math.sin(b);
    const light=38+Math.cos(a*4+.4)*12+(i%2?5:-7);
    c.fillStyle='hsl(36,72%,'+light+'%)';
    c.beginPath();
    c.moveTo(left-shift,v);
    c.lineTo(left+shift,v);
    c.lineTo(right+shift,w);
    c.lineTo(right-shift,w);
    c.fill();
  }
  c.translate(shift,0);
  c.scale(width,1);
  c.drawImage(faces[index],-1,-1,2,2);
  disk(c,1,'rgba(76,37,0,'+(.37*(1-width))+')');
  const shine=c.createLinearGradient(-1,-.5,1,.5);
  const p=(Math.sin(yaw)+1)/2;
  shine.addColorStop(Math.max(0,p-.27),'#fff0');
  shine.addColorStop(p,'#fff9d85e');
  shine.addColorStop(Math.min(1,p+.27),'#fff0');
  disk(c,.99,shine);
  c.restore();
}
const surfaces=Array.from(document.querySelectorAll('.painting canvas'),el=>{
  const ctx=el.getContext('2d');
  const resize=()=>{
    const scale=Math.min(2,devicePixelRatio);
    el.width=Math.round(el.clientWidth*scale);
    el.height=Math.round(el.clientHeight*scale);
  };
  new ResizeObserver(resize).observe(el);
  resize();
  return {el,ctx};
});
let last=0,mouse=0,offset=0,rotation=0,velocity=0,grab=null;
const grip=document.querySelector('.spin');
const trail=[];
const words='STELLAR   TESTNET    TRUSTLINE    FREEZE    LFUND    SIGNER    ML-DSA-65    LEDGER    QUORUM    AFTERLIGHT    '.repeat(10);
function move(e){
  mouse=(e.clientX/innerWidth-.5)*.55;
  if(!grip) return;
  const box=grip.parentElement.getBoundingClientRect();
  const x=e.clientX-box.left,y=e.clientY-box.top;
  const prev=trail.at(-1);
  if(!reduced.matches && (!prev||Math.hypot(x-prev.x,y-prev.y)>14)){
    trail.push({x,y,time:performance.now()});
    if(trail.length>14) trail.shift();
  }
  if(grab?.id!==e.pointerId) return;
  const delta=(e.clientX-grab.x)*12/box.width;
  rotation+=delta;
  velocity=Math.max(-9,Math.min(9,delta*1000/Math.max(8,e.timeStamp-grab.time)));
  grab.x=e.clientX;
  grab.time=e.timeStamp;
}
grip?.parentElement.addEventListener('pointermove',move,{passive:true});
grip?.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0) return;
  grip.setPointerCapture(e.pointerId);
  grab={id:e.pointerId,x:e.clientX,time:e.timeStamp};
  velocity=0;
});
grip?.addEventListener('lostpointercapture',()=>{grab=null;});
grip?.addEventListener('click',()=>{if(Math.abs(velocity)<.3) velocity=6;});
grip?.addEventListener('keydown',e=>{
  if(!['ArrowRight','ArrowLeft'].includes(e.key)) return;
  e.preventDefault();
  velocity=e.key==='ArrowLeft'?-7:7;
});
function lettering(c,ms,scale) {
  while(trail.length&&ms-trail[0].time>850) trail.shift();
  if(!trail.length) return;
  c.save();
  c.scale(scale,scale);
  c.font='9px Consolas, monospace';
  const unit=c.measureText('M').width;
  for(const {x,y,time} of trail) {
    const fade=Math.max(0,1-(ms-time)/850);
    const g=c.createRadialGradient(x,y,0,x,y,135);
    g.addColorStop(0,'rgba(66,44,26,'+fade*.085+')');
    g.addColorStop(1,'rgba(66,44,26,0)');
    c.fillStyle=g;
    const col=Math.floor(x/unit)-28,row=Math.floor(y/12);
    for(let n=row-10;n<=row+10;n++){
      const start=((n*47+col)%110+110)%110;
      c.fillText(words.slice(start,start+58),col*unit,n*12);
    }
  }
  c.restore();
}
function animate(ms) {
  if(!onscreen)return;
  requestAnimationFrame(animate);
  if(document.hidden || ms-last < (reduced.matches?180:32))return;
  faces??=['✦','A'].map(mint);
  const dt=Math.min(.05,(ms-last)/1000);
  last=ms;
  if(!grab){
    rotation+=velocity*dt;
    velocity*=Math.exp(-3.4*dt);
  }
  const t=reduced.matches?0:ms*.001;
  offset=reduced.matches?0:offset+(mouse-offset)*.07;
  for(const {el,ctx:c} of surfaces) {
    const box=el.getBoundingClientRect();
    if(box.bottom<0||box.top>innerHeight) continue;
    const w=el.width,h=el.height;
    c.clearRect(0,0,w,h);
    if(!reduced.matches) lettering(c,ms,w/box.width);
    for(let j=0;j<5;j++){
      const p=j/4;
      const x=w*(.26+.48*p);
      const y=h*(.40-.245*Math.sin(Math.PI*p)+.012*Math.sin(t*1.7+j));
      coin(c,x,y,w*.031,t*.88+j*1.18+.3+offset+rotation,(p-.5)*1.3+.16*Math.sin(t+j),j%2);
    }
  }
}
let onscreen=false;
const visibleCanvas=new IntersectionObserver(entries=>{
  const visible=entries.some(e=>e.isIntersecting);
  if(visible&&!onscreen)requestAnimationFrame(animate);
  onscreen=visible;
});
if(grip)visibleCanvas.observe(grip);
function count(el,delay){
  const target=Number(el.textContent.replaceAll(',',''));
  const start=performance.now()+delay;
  const label=el.textContent;
  el.setAttribute('aria-label',label);
  const digits=document.createElement('span');
  digits.setAttribute('aria-hidden','true');
  el.replaceChildren(digits);
  function frame(ms){
    const p=Math.min(1,Math.max(0,(ms-start)/1250));
    digits.textContent=Math.floor(target*(1-(1-p)**3)).toLocaleString('en-US');
    if(p<1&&!reduced.matches) requestAnimationFrame(frame);
    else el.textContent=label;
  }
  requestAnimationFrame(frame);
}
const observer=new IntersectionObserver(entries=>{
  for(const e of entries) if(e.isIntersecting) {
    e.target.classList.add('visible');
    if(!reduced.matches) e.target.querySelectorAll('dd').forEach((el,i)=>count(el,120*i));
    observer.unobserve(e.target);
  }
});
document.querySelectorAll('.spread,.freeze,.results').forEach(el=>observer.observe(el));

const mover=document.querySelector('#moveKey');
mover.addEventListener('click',()=>{
  const shared=document.querySelector('#experiment').classList.toggle('shared');
  mover.setAttribute('aria-pressed',String(shared));
  mover.textContent=shared?'Separate the keys':'Move backup to laptop';
  document.querySelector('#leftKeys').textContent=shared?'One key remains.':'Two keys remain.';
  document.querySelector('#effect').textContent=shared?
    'Losing one laptop now blocks both payments and signer changes.':
    'The team can still pay. It can’t replace the lost key.';
});
const stories=[...document.querySelectorAll('.story details')];
const artifact=document.querySelector('.relic .object');
stories.forEach((detail,i)=>{
  detail.addEventListener('toggle',()=>{
    if(!detail.open)return;
    for(const other of stories)if(other!==detail)other.open=false;
    artifact.className='object '+['','lock','broken'][i];
    if(!reduced.matches)artifact.animate([
      {opacity:.1,transform:'translateY(16px) rotate(-10deg) scale(.93)'},
      {opacity:1,transform:'none'}
    ],{duration:550,easing:'cubic-bezier(.21,.73,.24,1)'});
  });
});
