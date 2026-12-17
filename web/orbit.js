// Render the corona once in polar coordinates. Only the compositing layers
// move per frame. No WebGL, external textures or third-party scripts.
const canvas = document.querySelector('canvas');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
if (canvas) {
  const ctx = canvas.getContext('2d');
  let seed = 78231;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const noise = Float32Array.from({length:8192},rand);
  function sample(x) {
    const n = Math.floor(x);
    const f = x-n;
    return noise[n&8191]+(noise[(n+1)&8191]-noise[n&8191])*f*f*(3-2*f);
  }
  const size = document.body.classList.contains('home') ? 1500 : 780;
  canvas.width = canvas.height = size;
  const image = ctx.createImageData(size,size);
  const pixels = image.data;
  const radius = size*.219;
  for (let y=0,i=0;y<size;y++) {
    for (let x=0;x<size;x++,i+=4) {
      const u = (x-size/2)/radius, v = (y-size/2)/radius;
      const r = Math.sqrt(u*u+v*v);
      if (r>2.28) continue;
      const a = Math.atan2(v,u);
      const d = Math.abs(r-1);
      const grain = rand()-.5;
      const edge = .5+.5*Math.cos(a-2.39);
      const point = Math.pow(edge,115);
      const base = .21+edge*.6+.55*Math.pow(1-edge,6);
      const warp = Math.cos(a*9+r*4)*.012+Math.sin(a*15-r*8)*.007;
      const s = (a+warp*d*3+Math.sin(2*a)*d*.13)*1303;
      const f = .31*sample(s/160)+.27*sample(s/31)+.23*sample(s/9)+.13*sample(s/2)+.06*sample(s);
      const rays = Math.pow(.27+f*1.36,3);
      let flux = base*(.38*Math.exp(-d*3.7)+.63*Math.exp(-d*14)+1.65*Math.exp(-d*100));
      if (r>=1) {
        flux += base*rays*(.65*Math.exp(-d*7)+.24*Math.exp(-d*2.6));
        flux += .36*Math.exp(-d*50)*sample(220*a);
      } else {
        flux *= .024+.88*Math.exp(-d*165);
      }
      flux += point*(1.6*Math.exp(-d*8)+1.45*Math.exp(-d*48));
      flux += .7*Math.exp(-Math.abs(v-.68)*230-Math.abs(u+.73)*3);
      const grainLevel = grain*Math.min(34,flux*180);
      const fade = Math.min(1,(2.28-r)*2.4);
      pixels[i]   = (255*(1-Math.exp(-flux*1.65))+grainLevel)*fade;
      pixels[i+1] = (255*(1-Math.exp(-flux*flux*.40))+grainLevel*.7)*fade;
      pixels[i+2] = (255*(1-Math.exp(-flux*flux*.16))+grainLevel*.5)*fade;
      pixels[i+3] = 255*fade;
    }
  }
  ctx.putImageData(image,0,0);
  canvas.classList.add('ready');
  const stars = document.createElement('canvas');
  stars.width=1600;
  stars.height=1000;
  const sky=stars.getContext('2d');
  for(let i=0;i<1050;i++){
    const x=rand()*1600,y=rand()*1000;
    sky.fillStyle='rgba(255,235,207,'+rand()*.75+')';
    sky.fillRect(x,y,rand()*1.6,1.3);
  }
  stars.className='stars';
  stars.setAttribute('aria-hidden','true');
  canvas.before(stars);
  if (!reduced.matches && matchMedia('(pointer:fine)').matches) {
    canvas.parentElement.addEventListener('pointermove',e=>{
      canvas.style.translate = (e.clientX/innerWidth-.5)*22+'px '+(e.clientY/innerHeight-.5)*16+'px';
    });
  }
}
if (!reduced.matches) {
  const observer = new IntersectionObserver(entries=>{
    for (const entry of entries) if(entry.isIntersecting) {
      entry.target.classList.add('visible');
      observer.unobserve(entry.target);
    }
  });
  document.querySelectorAll('.paper h2,.scenario,.limits h2').forEach(el=>observer.observe(el));
}
