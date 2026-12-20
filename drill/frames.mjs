import {existsSync} from 'node:fs';

// Replaceable landing visuals. Drop a file named after its frame into
// web/frames/ and rebuild: the page shows it in place of the placeholder.
// docs/frames.md describes what each frame should show.
export const folder = 'frames/';
const stills = ['webp','png','jpg'];
const videos = ['webm','mp4'];
const videoType = {webm:'video/webm',mp4:'video/mp4'};
const desktop = {width:1656,height:984}, portrait = {width:588,height:1044};

export const frames = new Map([
  ['hero',{code:'F1',name:'Signer review film',kind:'screen',...desktop,phone:portrait,video:true,eager:true,
    alt:'Afterlight’s signer review for a three-key Stellar treasury',
    caption:'Afterlight reviews a three-key Stellar treasury, simulates a lost and a stolen laptop, traces the attack path and shows the smallest fix as an unsigned transaction.'}],
  ['backdrop',{code:'F2',name:'Desktop backdrop',kind:'backdrop',width:2560,height:1600,eager:true}],
  ['drill',{code:'F3',name:'Freeze console film',kind:'screen',...desktop,phone:portrait,video:'required',
    // The recorded testnet freeze stands in until a new film replaces it.
    fallback:{still:'freeze.webp',phone:'freeze-phone.webp',video:'freeze.webm',phoneVideo:'freeze-phone.webm'},
    alt:'A recorded freeze with before and after balances for three accounts',
    caption:'In the recorded testnet example, only the protected account keeps its test tokens. The event inspector shows the old key’s rejected payment and explains why there is no confirmation ledger.'}],
  // Cards show real product screenshots until a frame replaces them.
  ['case-laptop',{code:'F4',name:'Missing laptop',kind:'card',...portrait,fallback:{still:'laptop.webp'},alt:'The backup key’s remaining access after a laptop goes missing'}],
  ['case-theft',{code:'F5',name:'Stolen key',kind:'card',...portrait,fallback:{still:'rejected.webp'},alt:'A testnet payment from a stolen key, rejected after the freeze'}],
  ['case-firewall',{code:'F6',name:'Blocked signer change',kind:'card',...portrait,fallback:{still:'firewall.webp'},alt:'A signer change blocked before signing'}],
  ['case-proof',{code:'F7',name:'Recovery evidence',kind:'card',...portrait,fallback:{still:'successor.webp'},alt:'Recovery evidence for the successor signer'}],
]);

// One file per slot. Two candidates for the same slot are refused rather than
// guessed between, and a film without its still is refused because the still
// is what visitors without video, or with reduced motion, see.
function pick(web, base, kinds, code){
  const found = kinds.map(ext => folder+base+'.'+ext).filter(name => existsSync(new URL(name, web)));
  if (found.length > 1) throw Error(`Frame ${code} has more than one file: ${found.join(', ')}`);
  return found[0];
}

export function resolve(web){
  const resolved = new Map();
  for (const [id,frame] of frames){
    const media = {
      still: pick(web, id, stills, frame.code),
      phone: frame.phone && pick(web, id+'-phone', stills, frame.code),
      video: frame.video && pick(web, id, videos, frame.code),
      phoneVideo: frame.video && pick(web, id+'-phone', videos, frame.code),
    };
    if (!media.still && (media.phone || media.video || media.phoneVideo))
      throw Error(`Frame ${frame.code} needs ${folder}${id}.webp, .png or .jpg before its other files can show`);
    if (media.still && frame.video === 'required' && !media.video)
      throw Error(`Frame ${frame.code} needs a film as well: ${folder}${id}.webm or .mp4`);
    if (!media.video && media.phoneVideo)
      throw Error(`Frame ${frame.code} has a phone film but no desktop film`);
    resolved.set(id, media.still ? media : frame.fallback ?? null);
  }
  return resolved;
}

export const published = resolved => [...resolved.values()].flatMap(media => media ? Object.values(media).filter(Boolean) : []);

const escape = text => text.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const load = frame => frame.eager ? ' fetchpriority="high"' : ' loading="lazy"';

function placeholder(id, frame){
  const size = `${frame.width} × ${frame.height}`+(frame.phone ? `, phone ${frame.phone.width} × ${frame.phone.height}` : '');
  const label = frame.kind === 'backdrop' ? ' aria-hidden="true"' : ` role="img" aria-label="${escape(frame.name)}: placeholder ${frame.code}"`;
  return `<div class="slot" data-frame="${id}"${label}><b>${frame.code}</b><span>${escape(frame.name)}</span><small>${size} · web/${folder}${id}</small></div>`;
}

export function render(id, media){
  const frame = frames.get(id);
  if (!frame) throw Error('Unknown frame: '+id);
  if (!media) return placeholder(id, frame);
  const size = ` width="${frame.width}" height="${frame.height}"`;
  if (frame.kind === 'backdrop') return `<img class="backdrop" src="/${media.still}" alt=""${size}${load(frame)}>`;
  const image = `<img src="/${media.still}" alt="${escape(frame.alt)}"${size}${load(frame)}>`;
  if (frame.kind === 'card') return image;
  const source = media.phone ? `<source media="(max-width: 650px)" srcset="/${media.phone}">` : '';
  if (!media.video) return `<picture>${source}${image}</picture>`;
  const ext = name => name.split('.').pop();
  // Both films share a container so one support check covers either source.
  if (media.phoneVideo && ext(media.phoneVideo) !== ext(media.video))
    throw Error(`Frame ${frame.code} films must share one format`);
  return `<picture>${source}${image}</picture>`+
    `<video id="${id}Movie" autoplay muted playsinline loop preload="none" aria-label="${escape(frame.name)}" aria-describedby="${id}Text"`+
    ` data-src="/${media.video}"${media.phoneVideo ? ` data-phone="/${media.phoneVideo}"` : ''} data-type="${videoType[ext(media.video)]}"></video>`+
    `<button class="playback icon-btn" hidden aria-controls="${id}Movie" aria-label="Play ${escape(frame.name.toLowerCase())}">@@icon:play@@</button>`+
    `<p id="${id}Text" class="sr-only">${escape(frame.caption)}</p>`;
}
