// Every active point represents an issued, signed permission. The single centre is the account.
export function drawPermissions(canvas, count, disabled = false) {
  const changed = !Number(canvas.dataset.grants) || String(disabled) !== canvas.dataset.revoked;
  canvas.dataset.grants = String(count);
  canvas.dataset.revoked = String(disabled);
  const ratio = Math.min(2, devicePixelRatio || 1);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  const x = width/2, y = height * .8, radius = Math.min(width * .48, height * .73);
  const ink = disabled ? '#b2b2af' : '#191918';
  const branches = count ? 40 : 19;
  for (let i=0;i<branches;i++) {
    const angle = (i/(branches-1)-.5)*Math.PI*.96;
    const cx = x + Math.sin(angle)*radius*1.18;
    const cy = y - Math.cos(angle)*radius;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.bezierCurveTo(x,y-radius*.3,cx,cy+radius*.26,cx,cy);
    const daily = count === 0 && i === 9;
    ctx.strokeStyle = daily ? ink : disabled ? '#efeeeb' : '#dbdcd7';
    ctx.lineWidth = daily ? 1.6 : .85;
    ctx.stroke();
    if (daily) {
      ctx.beginPath();
      ctx.arc(cx,cy,4,0,Math.PI*2);
      ctx.fillStyle = ink;
      ctx.fill();
    }
    for (let j=i;j<count;j+=branches) {
      const t = Math.sqrt((Math.floor(j/branches)+1)/Math.ceil(count/branches));
      const a = angle + .05*Math.sin(4*t+i);
      ctx.beginPath();
      ctx.arc(x+Math.sin(a)*radius*t*1.18, y-Math.cos(a)*radius*t, .48+1.04*t, 0,Math.PI*2);
      ctx.fillStyle = disabled ? ink : j%3 ? '#27775c' : '#103d31';
      ctx.fill();
    }
  }
  ctx.beginPath();
  ctx.arc(x,y,14,0,Math.PI*2);
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x,y,6,0,Math.PI*2);
  ctx.stroke();
  if (changed && count && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    canvas.animate([{opacity:.3,clipPath:'inset(82% 0 0)'},{opacity:1,clipPath:'inset(0 0 0)'}],
      {duration:500,easing:'cubic-bezier(.2,.65,.25,1)'});
  }
}
