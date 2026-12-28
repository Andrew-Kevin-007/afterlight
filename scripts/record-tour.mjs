// Recreate the site clips from the built example pages. Use Chromium's own VP9
// encoder and an isolated profile. No installed browser extensions or live data.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {withPreview} from './browser.mjs';

const consoleOnly=process.argv.includes('--console');
const incident=process.argv.includes('--incident');
const pitch=incident||process.argv.includes('--pitch');
const fps=pitch?12:consoleOnly?30:60;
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
// after a click. Frame the control and its outcome together as the pointer moves.
async function encode(width,height,scale,fps,subtitles=false){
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
  encoder.configure({codec:'vp09.00.41.08',width:canvas.width,height:canvas.height,
    framerate:fps,bitrate:width>600?5100000:2400000,latencyMode:'quality',hardwareAcceleration:'prefer-software'});
  let index=0,image,previous;
  ctx.imageSmoothingQuality='high';
  window.addFrames=async(data,points,caption)=>{
    if(data){
      const png=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      previous?.close();
      previous=image;
      image=await createImageBitmap(new Blob([png],{type:'image/png'}));
    }
    for(const [x,y,click,zoom,left,top,blend] of points){
      if(error)throw error;
      ctx.save();
      ctx.translate(-left*width,-top*height);
      ctx.scale(zoom,zoom);
      if(blend<1&&previous){
        ctx.drawImage(previous,0,0,width,height);
        ctx.globalAlpha=blend;
      }
      ctx.drawImage(image,0,0,width,subtitles?940:height);
      ctx.globalAlpha=1;
      if(subtitles){
        ctx.restore();
        ctx.save();
        ctx.fillStyle='#102e25';
        ctx.fillRect(0,940,width,140);
        ctx.fillStyle='#afdbc8';
        ctx.font='bold 18px Inter, sans-serif';
        ctx.fillText('AFTERLIGHT    /    STELLAR TESTNET                                      RECORDED RUN    /    WAIT TIMES SHORTENED',48,987);
        ctx.font='600 32px Inter, sans-serif';
        ctx.fillStyle='white';
        ctx.fillText(caption,48,1041,width-96);
        ctx.fillStyle='#ed9b47';
        ctx.fillRect(0,1075,Math.ceil(width*(index+1)/(fps*60)),5);
      }
      ctx.translate(x,y);
      if(click<1){
        ctx.strokeStyle='rgba(22,111,228,'+(.45*(1-click))+')';
        ctx.lineWidth=2;
        ctx.beginPath();
        ctx.arc(0,0,5+16*click,0,2*Math.PI);
        ctx.stroke();
        const press=1-.17*Math.sin(Math.PI*click);
        ctx.scale(press,press);
      }
      ctx.shadowColor='#0004';
      ctx.shadowBlur=4;
      ctx.lineWidth=2.5;
      ctx.lineJoin='round';
      ctx.strokeStyle='white';
      ctx.stroke(cursor);
      ctx.fillStyle='#121212';
      ctx.fill(cursor);
      ctx.restore();
      const frame=new VideoFrame(canvas,{timestamp:Math.round(index*1e6/fps)});
      encoder.encode(frame,{keyFrame:index%(fps*3)===0});
      frame.close();
      index++;
      if(encoder.encodeQueueSize>10)await new Promise(resolve=>encoder.addEventListener('dequeue',resolve,{once:true}));
    }
  };
  window.finishClip=async()=>{
    await encoder.flush();
    encoder.close();
    previous?.close();
    image.close();
    if(frames.length!==index)throw Error('Encoder lost frames');
    return frames;
  };
}

// Drive the built app with real pointer events. Step its animation clock at the
// output rate so capture time never affects scroll, focus or playback speed.
async function record({send,attach,js,errors},origin){
  await attach();
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await send('Animation.enable');
  await send('Animation.setPlaybackRate',{playbackRate:0});
  for(const phone of [false,true]){
    const [width,height,scale]=phone?[392,696,1.5]:[1104,656,1.5];
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
    for(const [page,name] of consoleOnly?[['/dashboard/','console-tour']]:[['/review/','access'],['/drill/#example','freeze']]){
      const file=name+(phone?'-phone':'');
      const signer=name==='access';
      const startTop=consoleOnly?0:phone?(signer?175:258):0;
      await send('Page.navigate',{url:origin+page});
      for(let i=0;i<100;i++){
        await delay(50);
        if(await js('document.readyState==="complete"&&!!document.querySelector("#signers input,#steps button,#ledgerRows tr")'))break;
      }
      await js('document.fonts.ready.then(()=>true)');
      await js('window.scrollTo(0,'+startTop+')');
      await js('('+encode.toString()+')('+[width,height,scale,fps].join(',')+')');
      const initial=[width*.68,height*.56];
      let point=initial;
      const ease=t=>t*t*t*(10+t*(6*t-15));
      const wide=[1,0,0];
      let framing=wide;
      // Interpolate offsets as well as magnification to keep pans continuous.
      const focus=(amount,x,y)=>{
        const extra=phone?amount*.14:amount;
        return [1+extra,extra*x,extra*y];
      };
      const shot=async(points,refresh=false,to=framing,fade=false)=>{
        const start=framing;
        points=points.map((item,i)=>{
          const t=ease((i+1)/points.length);
          const camera=start.map((v,j)=>v+(to[j]-v)*t);
          return [...item,...camera,fade?ease(Math.min(1,(i+1)/12)):1];
        });
        framing=to;
        const data=refresh?(await send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true})).data:'';
        await js('addFrames("'+data+'",'+JSON.stringify(points)+')');
      };
      async function settle(){
        await js('document.getAnimations().forEach(a=>a.finish())');
      }
      function hold(duration,to=framing){
        return shot(Array.from({length:Math.round(duration*fps)},()=>[...point,1]),true,to);
      }
      async function travel(to,duration,frame=wide){
        const [x,y]=point;
        const n=Math.round(fps*duration);
        await shot(Array.from({length:n},(_,i)=>{
          const t=ease((i+1)/n);
          return [x+(to[0]-x)*t,y+(to[1]-y)*t-14*Math.sin(Math.PI*t),1];
        }),false,frame);
        point=to;
      }
      async function scroll(top,seconds){
        const from=await js('scrollY');
        const start=framing;
        const n=Math.round(fps*seconds);
        for(let i=1;i<=n;i++){
          const pos=Math.round(from+(top-from)*ease(i/n));
          await js('scrollTo(0,'+pos+')');
          await shot([[...point,1]],true,start.map((v,j)=>v+(wide[j]-v)*ease(i/n)));
        }
      }
      async function click(selector,wait,approach=wide,reading=approach){
        const target=await js('document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect().toJSON()');
        const x=Math.round(target.x+target.width*.53),y=Math.round(target.y+target.height*.55);
        assert.ok(x>0&&x<width&&y>35&&y<height,file+' offscreen '+selector+' '+x+' '+y);
        await travel([x,y],.88,approach);
        for(const type of ['mouseMoved','mousePressed','mouseReleased']){
          await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
        }
        if(selector.startsWith('#steps'))assert.equal(await js('document.querySelector('+JSON.stringify(selector)+').getAttribute("aria-pressed")'),'true');
        if(selector.startsWith('label'))assert.ok(await js('document.querySelector('+JSON.stringify(selector)+').control.checked'));
        const closing=selector==='#cancel'||selector==='#closeDetail';
        const animated=!closing&&await js('document.getAnimations().length');
        if(closing){
          await shot(Array.from({length:12},(_,j)=>[x,y,j/12]),true,framing,true);
        }else for(let i=0;i<24;i++){
          if(animated)await js('document.getAnimations().forEach(a=>{a.currentTime='+Math.round(1000*i/fps)+'})');
          await shot([[x,y,Math.min(1,i/17)]],!!animated||i===0);
        }
        await settle();
        await hold(wait,reading);
      }
      await settle();
      const poster=await send('Page.captureScreenshot',{format:'webp',quality:97});
      save(file+'.webp',Buffer.from(poster.data,'base64'));
      if(consoleOnly){
        await hold(1.3);
        await travel([width*.61,height*.61],1.2,focus(.16,.7,.62));
        await hold(1.2);
        await click('#rescueLog',1.8,wide,focus(.15,.6,.58));
        await travel([width*.59,height*.74],1.2,wide);
        await click('#switchLog',1);
        await travel(initial,.8);
        const frames=await js('finishClip()');
        save(file+'.webm',webm(width*scale,height*scale,frames));
        console.log(file,frames.length);
        continue;
      }
      if(signer){
        await js('document.getElementById("reset").click()');
        await settle();
      }
      await hold(.05);
      if(signer){
        // Keep both signer labels and the rightmost balances inside the frame.
        const keys=focus(.17,.93,.48),result=focus(.245,.95,.53);
        await click('label[for=state-0-lost]',1.12,keys,result);
        await click('label[for=state-1-lost]',.88,keys,result);
        await click('label[for=state-1-available]',.72,keys,focus(.2,.95,.54));
        const bottom=await js('document.documentElement.scrollHeight-innerHeight');
        await scroll(bottom,phone?1.55:1);
        await click('#test',1.45,focus(.1,.94,.91),focus(.22,.5,.5));
        assert.ok(await js('document.querySelector("#confirm").open'));
        await click('#cancel',.15,focus(.16,.5,.5));
        await scroll(startTop,phone?1.45:1);
        await click('#reset',.36,focus(.12,.92,.6));
      }else{
        const steps=focus(.15,.94,.45),finding=focus(.24,.95,.54);
        await click('#steps button:nth-child(3)',.95,steps,finding);
        await click('#steps button:nth-child(4)',1.05,steps,finding);
        await click('#steps button:nth-child(5)',.8,steps,finding);
        await click('#inspectStep',1.6,focus(.12,.94,.64),focus(.15,.5,.5));
        assert.ok(await js('document.querySelector("#detail").open'));
        await click('#closeDetail',.13,focus(.1,.5,.5));
        await click('#steps button:nth-child(4)',.55,steps,finding);
      }
      await travel(initial,.78);
      assert.deepEqual(errors,[]);
      const frames=await js('finishClip()');
      const video=webm(width*scale,height*scale,frames);
      save(file+'.webm',video);
      console.log(file,frames.length,'frames',video.length,'bytes');
    }
  }
  await send('Animation.setPlaybackRate',{playbackRate:1});

  if(consoleOnly)return;
  // Phone stills use the same example pages. Account lookup stays empty.
  for(const [name,path,target] of [
    ['laptop','/review/#laptop','.keys'],
    ['lookup','/dashboard/','#lookup'],
    ['rejected','/drill/#rejected','#detail'],
    ['successor','/drill/#proof','#proof'],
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
    await delay(400);
    assert.equal(await js('!!document.querySelector("dialog[open]")'),name==='rejected',name);
    const {data}=await send('Page.captureScreenshot',{format:'webp',quality:94});
    save(name+'.webp',Buffer.from(data,'base64'));
  }
  assert.deepEqual(errors,[]);
}

// Produce an H.264 alternative for browsers without VP9. Capture a single
// pass, at normal speed, from the built WebM using the local browser codecs.
async function transcode(src) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.src = src;
  document.body.replaceChildren(video);
  await new Promise((resolve,reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(Error('Cannot read ' + src));
  });
  const stream = video.captureStream();
  const recorder = new MediaRecorder(stream, {
    mimeType:'video/mp4;codecs=avc1.42002a', videoBitsPerSecond:3600000,
  });
  const chunks = [];
  recorder.ondataavailable = e => chunks.push(e.data);
  const done = new Promise((resolve,reject) => {
    recorder.onstop = resolve;
    recorder.onerror = e => reject(e.error);
  });
  recorder.start();
  await video.play();
  await done;
  if (!video.ended || video.getVideoPlaybackQuality().droppedVideoFrames > 10)
    throw Error('Incomplete capture of ' + src);
  const reader = new FileReader();
  return new Promise(resolve => {
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(new Blob(chunks));
  });
}

async function mp4({attach,send,js},origin) {
  await attach();
  await send('Page.navigate',{url:origin+'/404.html'});
  await delay(500);
  for (const name of ['console-tour','console-tour-phone']) {
    const data = await js('('+transcode.toString()+')("/'+name+'.webm")');
    const file = Buffer.from(data,'base64');
    assert.equal(file.toString('ascii',4,8),'ftyp');
    save(name+'.mp4',file);
    console.log(name,file.length,'bytes');
  }
}

async function pitchFilm({attach,send,js},url){
  const incidentShots=['0','1','2','3','4','5','6','standalone','registry','agent'];
  const captions=incident?[
    'A payroll key leaks. Alice was paid. Ben is waiting. Can the operator stop new spending?',
    'One ownership proof retires the old permissions. Ben’s approved 150 XLM stays payable.',
    'Another fee account delivers Ben’s payment while discretionary spending is zero.',
    'The operator retries both invoices. Both calls succeed. Neither transfers money.',
    'The replacement takes over with 89 XLM left to spend. The limit never reset.',
    'The old daily key and an unused app permission both fail on Stellar.',
    'The new key pays from the original address. Check all 14 transactions yourself.',
    'Separate test. The operator closed the browser. A saved file paid B without Afterlight.',
    'Separate registry. Three imports, three invoice IDs. The final import adds no debt.',
    'Two automated clients bought reports across a key change. Try it at /incident.',
  ]:[
    'Your payroll key is stolen halfway through payday. Who still gets paid?',
    'The owner approved two 150 XLM invoices and a separate 100 XLM spending limit.',
    'The daily key spent 10 XLM. Can a thousand new keys multiply the remaining 90?',
    'Each app has its own permission. All 1,000 draw from the same budget.',
    'One app spent 1 XLM. The entire group now has 89 XLM left.',
    'Invoice A has settled. The owner starts recovery before invoice B goes out.',
    'One proof closes the old permissions. The two fixed invoices survive.',
    'Retry both invoices. Stellar skips A and pays B while discretionary spending is frozen.',
    'The replacement key is active. Now try a request from the old permissions.',
    'The old request failed. Can the new key pay from the original account?',
    'Yes. The replacement spent 1 XLM. The account kept its address and its spending history.',
    '13 transactions verified. Try the same run at afterlight-stellar.afterlight-stellar.workers.dev'
  ];
  await attach();
  await send('Page.navigate',{url:url+'/'});
  await delay(800);
  await js('document.fonts.ready.then(()=>true)');
  await js('('+encode.toString()+')(1440,1080,1,'+fps+',true)');
  for(const [i,caption] of captions.entries()){
    const png=readFileSync(incident?'out/incident/'+incidentShots[i]+'.png':'out/film/'+i+'.png').toString('base64');
    const points=Array.from({length:(incident?6:5)*fps},()=>[-100,-100,1,1,0,0,1]);
    await js('addFrames('+JSON.stringify(png)+','+JSON.stringify(points)+','+JSON.stringify(caption)+')');
  }
  const frames=await js('finishClip()');
  assert.equal(frames.length,60*fps);
  save(incident?'afterlight-incident.webm':'afterlight-payroll.webm',webm(1440,1080,frames));
}

await withPreview(pitch?pitchFilm:process.argv.includes('--mp4') ? mp4 : record,900000);
