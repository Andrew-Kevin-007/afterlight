// Each issued permission occupies one permanent position, including during partial issuance.
const maps = new WeakMap();
const TAU = 2*Math.PI;
const ease = t=>1-(1-Math.min(1,Math.max(0,t)))**3;
const positions = [];
for (let ring=0;ring<20;ring++) {
  const size = 12+ring*4;
  for (let i=0;i<size;i++) {
    const angle = ((i+.5)/size-.5)*Math.PI*.97;
    const r = .17+ring*.043;
    positions.push({x:Math.sin(angle)*r,y:Math.cos(angle)*r,angle,r});
  }
}

export function drawPermissions(canvas, count, revoked=false, paid=false,isolated=false,second=false) {
  if (!maps.has(canvas)) maps.set(canvas,createMap(canvas));
  maps.get(canvas)(count,revoked,paid,isolated,second);
}
function createMap(canvas) {
  const ctx=canvas.getContext('2d');
  const inspect=canvas.id==='branches';
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let count=0,revoked=false,paid=false,frame,selected=-1,transition=-2000;
  const born=new Float64Array(1000);
  const note=inspect && document.getElementById('keyInfo');
  let isolated=false,second=false;
  const pointAt=i=>count===3?{x:(i-1)*.68,y:i===1 ? .92 : .6,r:.9}:positions[i];
  function describe(){
    if(!note)return;
    const label=selected<0 ? count ? 'Explore the keys · tap or use arrows' : 'One daily key' :
      'Key '+(selected+1).toLocaleString('en-US')+' · '+(revoked||isolated&&selected===0?'Revoked':selected===0&&paid||selected===1&&second?'1 XLM spent of 5':'5 XLM cap');
    note.textContent=label;
    canvas.setAttribute('aria-valuetext',label);
    canvas.setAttribute('aria-valuenow',String(selected+1));
  }
  function geometry(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    return {w,h,x:w/2,y:h-19,rx:w*.474,ry:h-28};
  }
  function highlight(i){
    if(selected===i)return;
    selected=i;
    describe();
    paint(performance.now());
  }
  if(inspect){
    function point(e){
      if(!count)return;
      const g=geometry(), rect=canvas.getBoundingClientRect();
      const x=e.clientX-rect.left-g.x,y=g.y-(e.clientY-rect.top);
      let best=250,index=-1;
      for(let i=0;i<count;i++){
        const p=pointAt(i),d=(x-p.x*g.rx)**2+(y-p.y*g.ry)**2;
        if(d<best){best=d;index=i;}
      }
      highlight(index);
    }
    canvas.onpointermove=point;
    canvas.onpointerdown=point;
    canvas.onpointerleave=e=>{if(e.pointerType==='mouse')highlight(-1);};
    canvas.onblur=()=>highlight(-1);
    canvas.onkeydown=e=>{
      const options={ArrowLeft:selected-1,ArrowDown:selected-1,ArrowRight:selected+1,ArrowUp:selected+1,Home:0,End:count-1,Escape:-1};
      if(!Object.hasOwn(options,e.key))return;
      e.preventDefault();
      highlight(Math.min(count-1,Math.max(-1,options[e.key])));
    };
  }
  function paint(now){
    cancelAnimationFrame(frame);
    const {w,h,x,y,rx,ry}=geometry();
    if(!w||!h)return;
    const ratio=Math.min(2,devicePixelRatio||1);
    if(canvas.width!==Math.floor(w*ratio)||canvas.height!==Math.floor(h*ratio)){
      canvas.width=w*ratio;canvas.height=h*ratio;
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,w,h);
    const elapsed=reduce.matches?2000:now-transition;
    const disk=(a,b,r,color)=>{
      ctx.beginPath();ctx.arc(a,b,r,0,TAU);ctx.fillStyle=color;ctx.fill();
    };
    const ink=revoked?'#727974':'#113f32';
    const shade=ctx.createRadialGradient(x,y,6,x,y,ry);
    shade.addColorStop(0,revoked?'#e7e9e8':'#d6f4e6');
    shade.addColorStop(1,'#ffffff00');
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
    for(let j=0;j<5;j++){
      ctx.beginPath();
      ctx.ellipse(x,y,rx*(.2+j*.19),ry*(.2+j*.19),0,Math.PI+.045,TAU-.045);
      ctx.strokeStyle=revoked?'#ededeb':'#e0eee8';ctx.lineWidth=.8;ctx.stroke();
    }
    let moving=false;
    for(let i=0;i<count;i++){
      const p=pointAt(i);
      const progress=reduce.matches?1:ease((now-born[i])/470);
      const close=revoked?ease((elapsed-p.r*290)/420):0;
      if(progress<1 || revoked&&close<1)moving=true;
      if(!progress)continue;
      const f=.75+.25*progress-.035*close;
      const a=x+rx*p.x*f,b=y-ry*p.y*f;
      const focus=i===selected || (i===0&&paid&&selected<0);
      const size=Math.min(1.7,Math.max(.78,ry/88))*(.85+.2*p.r);
      ctx.globalAlpha=progress*(selected>=0&&!focus ? .36 : 1);
      if(count===3){
        const color=isolated&&i===0?'#ad452c':'#116447';
        ctx.strokeStyle=color;ctx.lineWidth=1.6;
        ctx.setLineDash(isolated&&i===0?[3,5]:[]);
        ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x,b,a,b);ctx.stroke();
        ctx.setLineDash([]);
        disk(a,b,10,color);
        ctx.fillStyle='white';ctx.font='bold 12px system-ui';ctx.textAlign='center';
        ctx.fillText(String(i+1),a,b+4);
        continue;
      }
      disk(a,b,size,close>.5?'#bcc6c1':p.r>.73?'#145740':p.r>.45?'#2c9776':'#62b996');
    }
    ctx.globalAlpha=1;
    const active=selected>=0?selected:paid?0:-1;
    if(active>=0&&count!==3||!count){
      const p=positions[active]??{x:0,y:.96};
      const a=x+p.x*rx*(revoked ? .965 : 1),b=y-p.y*ry*(revoked ? .965 : 1);
      ctx.beginPath();ctx.moveTo(x,y);ctx.quadraticCurveTo(x,b,a,b);
      ctx.lineWidth=1.5;ctx.strokeStyle=ink;ctx.stroke();
      disk(a,b,6,'white');disk(a,b,4,revoked?ink:paid&&active===0?'#e77a28':'#117858');
    }
    if(elapsed<800){
      moving=true;ctx.globalAlpha=1-elapsed/800;
      disk(x,y,15+ease(elapsed/800)*17,revoked?'#bdc6c1':'#8addb9');ctx.globalAlpha=1;
    }
    disk(x,y,17,'white');disk(x,y,14,'#181a19');
    disk(x,y,7,'white');disk(x,y,4,ink);
    if(moving)frame=requestAnimationFrame(paint);
  }
  return (n,closed,used,cut,other)=>{
    if(isolated!==cut||second!==other)transition=performance.now();
    isolated=cut;second=other;
    const now=performance.now();
    for(let i=count;i<n;i++)born[i]=now+(n-count>100?positions[i].r*370:0);
    if(closed!==revoked||used!==paid||!count&&n)transition=now;
    count=n;revoked=closed;paid=used;
    if(selected>=n)selected=-1;
    canvas.dataset.grants=String(n);
    canvas.dataset.revoked=String(closed);
    if(inspect){
      canvas.tabIndex=n?0:-1;
      canvas.setAttribute('aria-valuemax',String(n));
      describe();
    }
    paint(now);
  };
}
