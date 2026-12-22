import {runs} from './runs.mjs';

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
const title = heading.textContent;
heading.setAttribute('aria-label', title);

function setControl(button, enabled, name) {
  button.setAttribute('aria-pressed', String(enabled));
  button.setAttribute('aria-label', (enabled ? 'Pause ' : 'Play ') + name);
}

// The first chapter reveals the same historical records as the console.
// Its clock is independent of network latency, video decoding and autoplay.
const rows = runs[0].map(([action, ledger]) => {
  const row = document.createElement('div');
  const result = document.createElement('span');
  result.textContent = ledger ? 'Ledger ' + ledger : 'tx_bad_auth';
  result.className = ledger ? 'confirmed' : 'refused';
  row.append(action, result);
  replay.querySelector('.history').append(row);
  return row;
});
const cues = [850, 1800, 3700, 5500, 8200];
const duration = 11800;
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
  const failed = index === 3;
  overlay.classList.toggle('shown', [1, 3, 4].includes(index));
  overlay.classList.toggle('declined', failed);
  el('clipTitle').textContent = failed ? 'Payment refused' : 'Payment confirmed';
  el('signer').textContent = index === 4 ? 'Backup' : 'Original';
  el('clipCopy').textContent = failed ? 'The old key has zero weight. Stellar refused its signature.'
    : index === 4 ? 'The backup paid from the same address.' : 'The original key could still pay.';
}
function tick(now) {
  if (previous) elapsed += Math.min(100, now - previous);
  previous = now;
  if (!reduce.matches && elapsed < 1000) {
    const text = title.slice(0, 1 + Math.floor(elapsed / 28));
    if (text !== heading.textContent) heading.textContent = text;
  }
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
    el('clipStatus').textContent = 'Film unavailable. Showing the recorded handover. Select Console film to retry.';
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
    el('clipStatus').textContent = 'Recorded on Stellar Testnet';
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
    heading.textContent = title;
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
if (!playing) elapsed = duration;
showStep(playing ? -1 : 4);
sync();

const choices = [
  ['Test a recovery plan', ['Approve the backup', 'Switch keys', 'Retry the payment'], el('toolQuestion').textContent, el('description').textContent, 'Try the live demo','/demo'],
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
