import {accountRun} from './account-run.mjs';
import {drawPermissions} from './permissions.mjs';
import {xlm} from './exposure.mjs';

const el = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const phone = matchMedia('(max-width:650px)');
const automatic = () => !reduce.matches && !navigator.connection?.saveData;
const stage = el('product');
const video = stage.querySelector('video');
const replay = stage.querySelector('.replay');
const overlay = stage.querySelector('.overlay');
const play = el('motion');
const heading = replay.querySelector('h2');
const plot = el('filmMap');
const money = n => xlm(BigInt(n)) + ' XLM';
const observations = accountRun.snapshots;
el('filmOwner').textContent = accountRun.owner.slice(0,6) + '…' + accountRun.owner.slice(-6);

function setControl(button, enabled, name) {
  button.setAttribute('aria-pressed', String(enabled));
  button.setAttribute('aria-label', (enabled ? 'Pause ' : 'Play ') + name);
}

// The first chapter reveals the same historical records as the console.
// Its clock is independent of network latency, video decoding and autoplay.
const timeline = [
  ['Daily key paid 10 XLM', 'pay'],
  ['1,000 app keys signed', 'grant'],
  ['App key paid 1 XLM', 'spend'],
  ['300 XLM requested', 'queue'],
  ['Proof accepted', 'recover'],
  ['New key paid 1 XLM', 'restore'],
].map(([action,name])=>[action, observations.find(s=>s.action === name)]);
const rows = timeline.map(([action, snapshot]) => {
  const row = document.createElement('div');
  const result = document.createElement('span');
  result.textContent = snapshot.action === 'grant' ? 'On device' : 'Ledger ' + snapshot.ledger;
  result.className = 'confirmed';
  row.append(action, result);
  replay.querySelector('.history').append(row);
  return row;
});
const cues = [700, 2100, 4900, 6700, 9300, 12700];
const duration = 15800;
let chapter = 'story', elapsed = 0, previous = 0, frame, step;
let playing = automatic(), visible = false, skipFilm = false;
let formats, watchdog, attempt = 0;
const active = () => playing && visible && !document.hidden;
function showStep(index) {
  if (index === step) return;
  step = index;
  rows.forEach((row, i) => {
    row.classList.toggle('seen', i <= index);
    row.classList.toggle('latest', i === index);
  });
  const s = timeline[index]?.[1] ?? observations[0];
  heading.textContent = money(s.atRisk);
  el('filmLedger').textContent = 'Ledger ' + s.ledger;
  el('filmGrants').textContent = s.active ? '1,000 active app keys' : s.issued ? '1,000 keys revoked' : 'One daily key';
  overlay.classList.toggle('shown', [1,3,4,5].includes(index));
  overlay.classList.toggle('declined', index === 3);
  el('clipTitle').textContent = index === 3 ? 'Waiting for release' : index === 4 ? 'Recovery confirmed' : index === 5 ? 'Payment confirmed' : 'Shared spending limit';
  el('filmResult').textContent = index === 3 ? money(s.waiting) : index === 5 ? '1 XLM' : money(s.atRisk);
  el('filmSent').textContent = money(s.settled);
  el('filmWaiting').textContent = money(s.waiting);
  el('signer').textContent = s.active ? '1,000 app keys' : s.issued ? 'Old keys revoked' : 'Daily key';
  el('clipCopy').textContent = index===3 ? 'The request exceeds the instant limit. Nothing has left yet for this payment.'
    : index===4 ? 'One proof cancelled the 300 XLM payment and closed all 1,000 permissions.'
    : index===5 ? 'Both old requests failed. The new key paid from the same address.'
    : 'Each key shares the remaining budget. Adding keys didn’t raise the limit.';
  replay.querySelector('.phoneNote').textContent = index===1 ? el('clipCopy').textContent : '';
  drawPermissions(plot,s.issued,s.issued > s.active,index>=2);
}
function tick(now) {
  if (previous) elapsed += Math.min(100, now - previous);
  previous = now;
  showStep(cues.findLastIndex(cue => elapsed >= cue));
  if (elapsed >= duration) return select(skipFilm ? 'story' : 'recording');
  frame = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(frame);
  clearTimeout(watchdog);
  previous = 0;
  attempt++;
  video.onplaying = video.ontimeupdate = video.onerror = null;
  video.pause();
}
function nextSource() {
  clearTimeout(watchdog);
  const format = formats.shift();
  if (!format) {
    skipFilm = true;
    select('story');
    el('clipStatus').textContent = 'Film unavailable. Showing the recorded challenge. Select Console film to retry.';
    return;
  }
  const path = '/console-tour' + (phone.matches ? '-phone' : '');
  video.poster = path + '.webp';
  video.src = path + '.' + format;
  sync();
}
function startFilm() {
  const id = ++attempt;
  const fallback = () => {
    if (attempt === id && active()) nextSource();
  };
  function watch() {
    if (id !== attempt) return;
    clearTimeout(watchdog);
    watchdog = setTimeout(fallback, 8000);
  }
  video.muted = true;
  video.onerror = fallback;
  video.ontimeupdate = watch;
  video.onplaying = () => {
    el('clipStatus').textContent = 'Classic handover and frozen account · Stellar Testnet';
    watch();
  };
  watch();
  video.play().catch(error => {
    if (attempt !== id) return;
    if (error.name !== 'NotAllowedError') return fallback();
    playing = false;
    sync();
    el('clipStatus').textContent = 'Autoplay blocked. Press play to watch the console film.';
  });
}
function sync() {
  stop();
  setControl(play, playing, 'walkthrough');
  stage.classList.toggle('running', active());
  if (!active()) return;
  if (chapter === 'story') frame = requestAnimationFrame(tick);
  else startFilm();
}
function select(name) {
  stop();
  chapter = name;
  const film = name === 'recording';
  replay.hidden = film;
  video.hidden = !film;
  overlay.classList.remove('shown');
  for (const id of ['recording','story']) el(id).setAttribute('aria-pressed', String(id === name));
  el('clipStatus').textContent = film ? 'Loading the console film…' : 'Recorded on Stellar Testnet';
  if (film) {
    formats = ['webm','mp4'].filter(ext => video.canPlayType('video/' + ext));
    nextSource();
  } else {
    elapsed = 0;
    step = undefined;
    showStep(-1);
    sync();
  }
}
video.onended = () => select('story');
for (const id of ['story','recording']) el(id).onclick = () => {
  playing = true;
  skipFilm = false;
  select(id);
};
play.onclick = () => {
  playing = !playing;
  if (playing && elapsed === duration) elapsed = 0;
  sync();
};
stage.querySelector('.film').onclick = () => play.click();
phone.onchange = () => { if (chapter === 'recording') select('recording'); };
document.addEventListener('visibilitychange', sync);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  sync();
}).observe(stage);
elapsed = playing ? cues[1] : duration;
new ResizeObserver(() => {
  const s = timeline[step]?.[1] ?? observations[0];
  drawPermissions(plot,s.issued,s.issued > s.active,step>=2);
}).observe(plot);
showStep(1);
sync();

const choices = [
  ['Protect a Stellar account', ['Share one limit', 'Prove ownership', 'Revoke old permissions'], el('toolQuestion').textContent, el('description').textContent, 'Try the challenge','/protect'],
  ['Sign with a wallet', ['Connect a wallet','Review the transaction','Sign'], 'How do I sign a payment?', 'Review a transaction from an app and sign it with your Stellar wallet.', 'Explore Varial','https://varialwallet.com/'],
  ['Build a transaction', ['Choose the source','Add operations','Inspect the envelope'], 'Can I build the change by hand?', 'Select the operations and parameters, inspect the envelope and sign the transaction.', 'Open Stellar Lab','https://lab.stellar.org/'],
  ['Require more approvals', ['Add a signer','Set thresholds','Review requests'], 'Can another signer review payments?', 'Add multisignature protection and review transactions with an additional signer.', 'Explore LOBSTR Vault','https://vault.lobstr.co/'],
];
const logos = [...document.querySelectorAll('.brands button')];
function compare(i) {
  const logo = logos[i];
  logos.forEach(b => b.setAttribute('aria-pressed', String(b === logo)));
  el('toolLogo').src = logo.querySelector('img').src;
  el('toolName').textContent = logo.getAttribute('aria-label');
  const [task, steps, question, description, action, href] = choices[i];
  el('task').textContent = task;
  el('toolSteps').replaceChildren(...steps.map(label => {
    const item = document.createElement('li');
    item.textContent = label;
    return item;
  }));
  el('toolQuestion').textContent = question;
  el('description').textContent = description;
  el('toolLink').textContent = action + ' ↗';
  el('toolLink').href = href;
  if (!reduce.matches) {
    for (const node of document.querySelectorAll('.inside,.exchange>*')) {
      node.animate([{opacity:0, transform:'translateY(6px)'}, {opacity:1, transform:'none'}],
        {duration:240, easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
}
logos.forEach((logo,i) => { logo.onclick = () => compare(i); });
compare(0);

function motionControl(id, name) {
  const button = el(id);
  const region = button.parentElement;
  let enabled = automatic(), inView = false;
  function update() {
    setControl(button, enabled, name);
    region.classList.toggle('running', enabled && inView);
  }
  button.onclick = () => { enabled = !enabled; update(); };
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); }).observe(region);
  reduce.addEventListener('change', () => { enabled = automatic(); update(); });
  update();
}
motionControl('orbitMotion', 'comparison');
motionControl('flowMotion', 'transaction paths');
reduce.addEventListener('change', () => {
  playing = automatic();
  if (!playing) {
    select('story');
    elapsed = duration;
    showStep(4);
  }
  sync();
});

const stack = document.querySelector('.stack');
const [back, next] = document.querySelectorAll('.pager button');
function edges() {
  back.disabled = stack.scrollLeft < 1;
  next.disabled = stack.scrollWidth - stack.scrollLeft - stack.clientWidth < 2;
}
for (const button of [back, next]) {
  button.onclick = () => {
    const [first, second] = stack.children;
    stack.scrollBy({left:(second.offsetLeft - first.offsetLeft) * (button === back ? -1 : 1),
      behavior:reduce.matches ? 'instant' : 'smooth'});
  };
}
stack.addEventListener('scroll', edges, {passive:true});
new ResizeObserver(edges).observe(stack);
edges();

// The timeline follows one fixed historical receipt. Only the dashboard performs a fresh check.
const traceSteps = [...el('traceSteps').querySelectorAll('button')];
const notes = [
  ['First payment settled', 'A received 150 test XLM. The daily key and its apps had already spent 11 of their 100 XLM.'],
  ['Old permissions revoked', 'One proof advanced the epoch. Flexible spending fell from 89 to zero while invoice B stayed payable.'],
  ['Retry skipped', 'The contract found A’s paid bit and returned false. The relay paid a fee. A received no second transfer.'],
  [el('traceTitle').textContent, el('traceDetail').textContent],
  ['Same account, new key', 'The replacement took over with 89 XLM still available. Two old requests then failed on Stellar.'],
];
let recorded;
for (const [i,step] of traceSteps.entries()) {
  step.onclick = async () => {
    for (const button of traceSteps) button.setAttribute('aria-pressed', String(step===button));
    el('traceTitle').textContent = notes[i][0];
    el('traceDetail').textContent = notes[i][1];
    const tx = el('traceTx');
    tx.hidden = true;
    try {
      recorded ??= fetch('/payroll.receipt.json').then(r=>r.json());
      const {transactions} = await recorded;
      if (step.getAttribute('aria-pressed')!=='true') return;
      const {hash,ledger} = transactions.find(t=>t.ledger===Number(step.dataset.ledger));
      if (!/^[a-f0-9]{64}$/.test(hash)) throw Error();
      tx.href = 'https://stellar.expert/explorer/testnet/tx/'+hash;
      tx.textContent = 'Open ledger '+ledger.toLocaleString('en-US')+' ↗';
    } catch {
      recorded = undefined;
      tx.href = '/dashboard#payroll-proof';
      tx.textContent = 'Check sample in the console ↗';
    }
    tx.hidden = false;
  };
}
