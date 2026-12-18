// Recreate the site clips from the built example pages. Use Chromium's own VP9
// encoder and an isolated profile. No installed browser extensions or live data.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

const fps=24;
const save=(name,data)=>writeFileSync(new URL('../web/'+name,import.meta.url),data);
const bytes=n=>Buffer.from(n.toString(16).padStart(Math.ceil(n.toString(16).length/2)*2,'0'),'hex');
function element(id,...children){
  const payload=Buffer.concat(children.map(c=>typeof c==='number'?bytes(c):Buffer.from(c)));
  // Four-byte EBML size field. Our short clips use one video track.
  if(payload.length>=0x0fffffff)throw Error('Recording is too large');
  return Buffer.concat([bytes(id),bytes(0x10000000+payload.length),payload]);
}

function webm(width,height,frames){
  const el=element;
  const header=el(0x1a45dfa3,el(0x4286,1),el(0x42f7,1),el(0x42f2,4),el(0x42f3,8),
    el(0x4282,'webm'),el(0x4287,2),el(0x4285,2));
  const duration=Buffer.alloc(8);
  duration.writeDoubleBE(frames.length*1000/fps);
  const info=el(0x1549a966,el(0x2ad7b1,1000000),el(0x4d80,'Afterlight'),el(0x5741,'Afterlight'),el(0x4489,duration));
  const tracks=el(0x1654ae6b,el(0xae,el(0xd7,1),el(0x73c5,1),el(0x83,1),el(0x86,'V_VP9'),
    el(0x23e383,Math.round(1e9/fps)),el(0xe0,el(0xb0,width),el(0xba,height))));
  let pos=info.length+tracks.length;
  const cues=[],clusters=[];
  for(const frame of frames){
    if(frame.key)clusters.push({time:frame.time,blocks:[]});
    const cluster=clusters.at(-1);
    const prefix=Buffer.from([129,0,0,frame.key?128:0]);
    prefix.writeInt16BE(frame.time-cluster.time,1);
    cluster.blocks.push(el(0xa3,prefix,Buffer.from(frame.data,'base64')));
  }
  const body=clusters.map(({time,blocks})=>{
    const cluster=el(0x1f43b675,el(0xe7,time),...blocks);
    cues.push(el(0xbb,el(0xb3,time),el(0xb7,el(0xf7,1),el(0xf1,pos))));
    pos+=cluster.length;
    return cluster;
  });
  return Buffer.concat([header,el(0x18538067,info,tracks,...body,el(0x1c53bb6b,...cues))]);
}

// This function runs in the local browser. Every scene is a real page capture
// after a click. Only the pointer and click feedback are composited separately.
async function encode(scenes,width,height,scale,fps){
  const canvas=document.createElement('canvas');
  canvas.width=width*scale;
  canvas.height=height*scale;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.scale(scale,scale);
  const cursor=new Path2D('M0 0 1 22 7 16 12 26 16 24 11 14 20 14Z');
  const frames=[];
  let error;
  const encoder=new VideoEncoder({
    output:chunk=>{
      const bytes=new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      let value='';
      for(let i=0;i<bytes.length;i+=0x4000)value+=String.fromCharCode(...bytes.subarray(i,i+0x4000));
      frames.push({key:chunk.type==='key',time:Math.round(chunk.timestamp/1000),data:btoa(value)});
    },
    error:e=>{error=e;},
  });
  encoder.configure({codec:'vp09.00.10.08',width:canvas.width,height:canvas.height,
    framerate:fps,bitrate:1700000,latencyMode:'quality',hardwareAcceleration:'prefer-software'});
  let index=0;
  for(const [s,scene] of scenes.entries()){
    const png=Uint8Array.from(atob(scene.data),c=>c.charCodeAt(0));
    const image=await createImageBitmap(new Blob([png],{type:'image/png'}));
    const start=scenes.at(s-1);
    const length=Math.round(scene.seconds*fps);
    for(let i=0;i<length;i++){
      if(error)throw error;
      ctx.drawImage(image,0,0,width,height);
      const t=Math.max(0,1-(length-i-1)/(fps*.85));
      const progress=t*t*(3-2*t);
      const x=start.x+(scene.x-start.x)*progress;
      const y=start.y+(scene.y-start.y)*progress-12*Math.sin(Math.PI*progress);
      ctx.save();
      ctx.translate(x,y);
      if(i<10){
        ctx.strokeStyle='rgba(22,111,228,'+(.6-i*.06)+')';
        ctx.lineWidth=2;
        ctx.beginPath();
        ctx.arc(0,0,6+i*1.8,0,2*Math.PI);
        ctx.stroke();
      }
      ctx.shadowColor='#0005';
      ctx.shadowBlur=3;
      ctx.lineWidth=2.5;
      ctx.lineJoin='round';
      ctx.strokeStyle='white';
      ctx.stroke(cursor);
      ctx.fillStyle='#121212';
      ctx.fill(cursor);
      ctx.restore();
      const frame=new VideoFrame(canvas,{timestamp:Math.round(index*1e6/fps)});
      encoder.encode(frame,{keyFrame:i===0});
      frame.close();
      index++;
      if(encoder.encodeQueueSize>8)await new Promise(resolve=>encoder.addEventListener('dequeue',resolve,{once:true}));
    }
    image.close();
  }
  await encoder.flush();
  encoder.close();
  return frames;
}

const review=[
  ['label[for=state-1-lost]',3],['label[for=state-0-exposed]',2.6],
  ['label[for=state-1-exposed]',2],['#reset',3],['label[for=state-0-lost]',2.6],
];
const freeze=[
  ['#steps button:nth-child(3)',2.8],['#steps button:nth-child(4)',3.2],
  ['#steps button:nth-child(5)',2.8],['#inspectStep',3],['#closeDetail',3.8],
  ['#steps button:nth-child(4)',2],
];

async function record({send,attach,js,errors},origin){
  await attach();
  for(const phone of [false,true]){
    const [width,height,scale]=phone?[392,696,1.5]:[1104,656,1.25];
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
    for(const [page,tour,name] of [['/review/',review,'access'],['/dashboard/#example',freeze,'freeze']]){
      const file=name+(phone?'-phone':'');
      await send('Page.navigate',{url:origin+page});
      for(let i=0;i<100;i++){
        await delay(50);
        if(await js('document.readyState==="complete"&&!!document.querySelector('+JSON.stringify(tour[0][0])+')'))break;
      }
      await js('document.fonts.ready.then(()=>true)');
      if(phone)await js('window.scrollTo(0,'+(name==='freeze'?310:230)+')');
      const scenes=[];
      for(const [selector,seconds] of tour){
        await delay(100);
        const target=await js('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()');
        const x=Math.round(target.x+target.width*.53),y=Math.round(target.y+target.height*.56);
        assert.ok(x>0&&x<width&&y>45&&y<height,file+' offscreen '+selector+' '+x+' '+y);
        const {data}=await send('Page.captureScreenshot',{format:'png'});
        if(!scenes.length){
          const poster=await send('Page.captureScreenshot',{format:'webp',quality:96});
          save(file+'.webp',Buffer.from(poster.data,'base64'));
        }
        scenes.push({x,y,seconds,data});
        for(const type of ['mouseMoved','mousePressed','mouseReleased']){
          await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
        }
        if(selector.startsWith('#steps'))assert.equal(await js('document.querySelector('+JSON.stringify(selector)+').getAttribute("aria-pressed")'),'true');
        if(selector.startsWith('label'))assert.ok(await js('document.querySelector('+JSON.stringify(selector)+').control.checked'));
        if(selector==='#inspectStep')assert.ok(await js('document.querySelector("#detail").open'));
      }
      assert.deepEqual(errors,[]);
      const args=[scenes,width,height,scale,fps].map(v=>JSON.stringify(v)).join(',');
      const frames=await js('('+encode.toString()+')('+args+')');
      assert.equal(frames.length,scenes.reduce((n,scene)=>n+Math.round(scene.seconds*fps),0));
      const video=webm(width*scale,height*scale,frames);
      save(file+'.webm',video);
      console.log(file,frames.length,'frames',video.length,'bytes');
    }
  }

  // Phone stills use the same example pages. Account lookup stays empty.
  for(const [name,path,target] of [
    ['laptop','/review/#laptop','.keys'],
    ['lookup','/review/#check','#lookup'],
    ['rejected','/dashboard/#rejected','#detail'],
    ['successor','/dashboard/#proof','#proof'],
  ]){
    await send('Page.navigate',{url:origin+path});
    for(let i=0;i<100;i++){
      await delay(50);
      if(await js('document.readyState==="complete"&&!!document.querySelector('+JSON.stringify(target)+')?.offsetHeight'))break;
    }
    await js('document.fonts.ready.then(()=>true)');
    if(name==='rejected'){
      await js('document.activeElement.blur()');
    }else{
      await js('document.querySelector('+JSON.stringify(target)+').scrollIntoView()');
    }
    await delay(100);
    assert.equal(await js('!!document.querySelector("dialog[open]")'),name==='rejected',name);
    const {data}=await send('Page.captureScreenshot',{format:'webp',quality:94});
    save(name+'.webp',Buffer.from(data,'base64'));
  }
  assert.deepEqual(errors,[]);
}

await withPreview(record,240000);
