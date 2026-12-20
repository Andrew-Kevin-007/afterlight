import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {frames,published,render,resolve} from './frames.mjs';

function site(names){
  const dir=mkdtempSync(join(tmpdir(),'frames-'));
  mkdirSync(join(dir,'frames'));
  for(const name of names)writeFileSync(join(dir,'frames',name),'x');
  return {web:pathToFileURL(dir+'/'),done:()=>rmSync(dir,{recursive:true})};
}

test('an empty frame folder shows placeholders and keeps the recorded product media',()=>{
  const {web,done}=site([]);
  try{
    const media=resolve(web);
    for(const id of frames.keys()){
      const html=render(id,media.get(id));
      if(id==='drill')assert.match(html,/data-src="\/freeze\.webm" data-phone="\/freeze-phone\.webm" data-type="video\/webm"/);
      else if(id.startsWith('case-'))assert.match(html,/^<img src="\/(?:laptop|rejected|firewall|successor)\.webp" alt="[^"]+" width="588" height="1044" loading="lazy">$/);
      else assert.match(html,new RegExp('^<div class="slot" data-frame="'+id+'"'));
    }
    assert.deepEqual(published(media),['freeze.webp','freeze-phone.webp','freeze.webm','freeze-phone.webm','laptop.webp','rejected.webp','firewall.webp','successor.webp']);
  }finally{done()}
});

test('a dropped file replaces its placeholder and is published',()=>{
  const {web,done}=site(['hero.png','hero-phone.webp','hero.mp4','case-proof.jpg','backdrop.webp','drill.webp','drill.webm']);
  try{
    const media=resolve(web);
    const hero=render('hero',media.get('hero'));
    assert.match(hero,/srcset="\/frames\/hero-phone\.webp"><img src="\/frames\/hero\.png"[^>]+fetchpriority="high"/);
    assert.match(hero,/data-src="\/frames\/hero\.mp4" data-type="video\/mp4"/);
    assert.doesNotMatch(hero,/data-phone/);
    assert.match(render('case-proof',media.get('case-proof')),/^<img src="\/frames\/case-proof\.jpg" alt="[^"]+" width="588" height="1044" loading="lazy">$/);
    assert.match(render('backdrop',media.get('backdrop')),/^<img class="backdrop" src="\/frames\/backdrop\.webp" alt=""/);
    // A new film replaces the recorded drill entirely, phone version included.
    const drill=render('drill',media.get('drill'));
    assert.match(drill,/^<picture><img src="\/frames\/drill\.webp"/);
    assert.match(drill,/data-src="\/frames\/drill\.webm" data-type="video\/webm"/);
    assert.doesNotMatch(drill,/\/freeze/);
    assert.deepEqual(published(media).sort(),['firewall.webp','frames/backdrop.webp','frames/case-proof.jpg','frames/drill.webm','frames/drill.webp','frames/hero-phone.webp','frames/hero.mp4','frames/hero.png','laptop.webp','rejected.webp']);
  }finally{done()}
});

test('a film is optional for the hero',()=>{
  const {web,done}=site(['hero.webp']);
  try{assert.match(render('hero',resolve(web).get('hero')),/^<picture><img src="\/frames\/hero\.webp"[^>]+><\/picture>$/)}finally{done()}
});

test('ambiguous or incomplete frames are refused',()=>{
  for(const [names,message] of [
    [['hero.png','hero.webp'],/F1 has more than one file/],
    [['hero.webm'],/F1 needs frames\/hero\.webp/],
    [['case-theft-phone.webp','case-theft.webp','hero-phone.png'],/F1 needs/],
    [['hero.webp','hero-phone.webm'],/F1 has a phone film but no desktop film/],
    [['drill.png'],/F3 needs a film as well/],
  ]){
    const {web,done}=site(names);
    try{assert.throws(()=>resolve(web),message)}finally{done()}
  }
  const {web,done}=site(['hero.webp','hero.webm','hero-phone.mp4']);
  try{assert.throws(()=>render('hero',resolve(web).get('hero')),/F1 films must share one format/)}finally{done()}
  assert.throws(()=>render('missing',null),/Unknown frame/);
});
