import {compile, fixes} from './compiler.mjs';
import {customPolicy, evaluate} from './policy.mjs';
import {check} from './firewall.mjs';
import {assess, compare} from './scenarios.mjs';

// The product film. Every figure on screen is computed here from the engine,
// or read from the recorded drill report; the script only chooses the inputs.
const roles = ['Finance lead', 'Operations', 'Backup'];
const deviceNames = ['Laptop', 'Phone', 'Hardware key'];
const glyphs = {
  Laptop: 'M4 5h16v11H4zM2 19.5h20',
  Phone: 'M8 2.5h8A1.5 1.5 0 0 1 17.5 4v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18.5h2',
  'Hardware key': 'M9.5 2.5h5v6h-5zM7.5 8.5h9v8a5 5 0 0 1-9 0zM12 12.5v3',
};
const ease = 'cubic-bezier(.2,.7,.1,1)';
const NS = 'http://www.w3.org/2000/svg';
const dev = d => deviceNames[d] ?? 'Device ' + (d + 1);
const short = (k, a = 4, b = 4) => k.slice(0, a) + '…' + k.slice(-b);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const fmt = n => n.toLocaleString('en-US', {maximumFractionDigits: 7});
const pad = i => String(i + 1).padStart(2, '0');
const least = r => Math.min(r.payments.attackers ?? Infinity, r.changes.attackers ?? Infinity);
const show = n => Number.isFinite(n) ? String(n) : '—';
const devices = n => Number.isFinite(n) ? plural(n, 'device') : 'more devices than exist';

function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter(k => k != null && k !== false));
  return e;
}
function s(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const glyph = name => s('svg', {viewBox: '0 0 24 24', class: 'fc-glyph', 'aria-hidden': 'true'}, s('path', {d: glyphs[name] ?? glyphs.Laptop}));
const chip = d => h('span', 'fc-chip', glyph(dev(d)), dev(d));
const tone = (el, t) => { el.dataset.tone = t; return el; };

// Scripted inputs: a 2-of-3 treasury, then the same keys with two on one laptop.
function story() {
  const snap = customPolicy([1, 1, 1], 1, 2, 2), base = assess(snap);
  const keys = base.signers.map(x => x.key);
  const role = new Map(keys.map((k, i) => [k, roles[i]]));
  const spread = keys.map((_, i) => i), shared = [0, 0, 2];
  const on = (devices, state) => devices.map(d => d === 0 ? state : 'available');
  const options = fixes(snap, shared, keys), fix = options[0];
  if (!fix) throw Error('No verified fix.');
  for (const c of fix.changes) if (c.type === 'add') role.set(c.key, 'New signer');
  const proposal = {...fix.snapshot, limits: {...fix.snapshot.limits, high_threshold: 4}};
  const m = {
    snap, base, keys, role, spread, shared, fix, proposal, options: options.length,
    safe: compile(snap, spread), lost: evaluate(snap, on(spread, 'lost'), undefined, spread),
    risk: compile(snap, shared), stolen: evaluate(snap, on(shared, 'exposed'), undefined, shared),
    fixed: compile(fix.snapshot, fix.devices),
    verdict: check(fix.snapshot, proposal, fix.devices, assess(fix.snapshot).signers.map(x => x.key)),
    diff: compare(fix.snapshot, proposal),
  };
  // The captions state these outcomes in words; refuse to play if the engine disagrees.
  if (base.totalWeight !== 3 || base.payments.required !== 2 || base.changes.required !== 2 ||
      !m.lost.team.payments.canAuthorize || !m.stolen.exposed.payments.canAuthorize ||
      !Number.isFinite(least(m.risk)) || m.verdict.verdict !== 'block') throw Error('The engine no longer matches the film.');
  return m;
}

// Confirmed receipts and balances from the recorded drill, or null.
function ledger(report) {
  const rows = Array.isArray(report?.transactions) ? report.transactions : [];
  const confirmed = rows.filter(t => t?.result === 'success' && /^[0-9a-f]{64}$/.test(t.hash) && Number.isSafeInteger(t.ledger));
  if (!confirmed.length) return null;
  const sum = list => Array.isArray(list) ? list.reduce((n, a) => n + (Number(a?.LFUND) || 0), 0) : 0;
  return {confirmed, refused: rows.length - confirmed.length, issued: sum(report.before), retained: sum(report.after)};
}

const weightOf = (snapshot, key) => snapshot.keys.find(k => k.key === key).weight;
const holdersOf = (m, snapshot, devices) => {
  const signers = assess(snapshot).signers, groups = new Map();
  devices.forEach((d, i) => groups.set(d, [...(groups.get(d) ?? []), m.role.get(signers[i].key)]));
  return [...groups].sort((a, b) => a[0] - b[0]);
};
const describe = (m, c) => c.type === 'move' ? `Move the ${m.role.get(c.key)} key to the ${dev(c.to)}`
  : c.type === 'add' ? `Add a signer of weight ${c.weight} on the ${dev(c.device)}`
  : c.type === 'weight' ? `Set the ${m.role.get(c.key)} weight from ${c.from} to ${c.to}`
  : `Set the ${c.field === 'med_threshold' ? 'payment' : 'key-change'} threshold from ${c.from} to ${c.to}`;
const fields = {low: 'low_threshold', payments: 'med_threshold', changes: 'high_threshold'};
const verdicts = {block: ['Blocked', 'bad'], warn: ['Review', 'warn'], allow: ['Allowed', 'ok']};

// Components. Each returns its element and a setter the script calls later.
function card(m, key, d) {
  const pill = h('span', 'fc-pill', 'Available'), place = h('span', null, chip(d));
  const el = tone(h('div', 'fc-card', place, h('b', null, m.role.get(key)),
    h('code', null, short(key)), h('small', null, 'Weight ' + weightOf(m.snap, key)), pill), 'ok');
  return {el, set: (t, text) => { tone(el, t); pill.textContent = text; }, move: to => place.replaceChildren(chip(to))};
}
function meter(label, total, need) {
  const segs = Array.from({length: total}, () => h('i')), mark = h('em'), value = h('span'), note = h('span');
  mark.style.left = need / total * 100 + '%';
  const el = h('div', 'fc-panel fc-meter', h('p', null, h('b', null, label), value),
    h('div', 'fc-seg', ...segs, mark), h('p', null, note, h('span', null, 'Needs ' + need)));
  const set = (n, t, text) => {
    segs.forEach((x, j) => x.classList.toggle('on', j < n));
    value.textContent = n + ' of ' + total;
    tone(el, t);
    note.textContent = text;
  };
  return {el, set};
}
function stat(label, value, unit) {
  const v = h('strong', null, value), u = h('small', null, unit);
  return {el: h('div', 'fc-panel fc-stat', h('span', null, label), v, u), v, u};
}
const rise = (k, els, delay = 200, step = 120) =>
  els.forEach((el, i) => k.anim(el, [{opacity: 0, transform: 'translateY(1.4em)'}, {opacity: 1, transform: 'none'}], {delay: delay + i * step, duration: 800}));
// Caption words rise one by one. Each sentence is one inline block, so a line
// breaks between phrases before it ever breaks inside one.
function words(k, text, delay = 250) {
  let n = 0;
  return text.match(/[^.?]+[.?]?/g).flatMap((sentence, i) => {
    const group = h('span', null, ...sentence.trim().split(' ').flatMap((w, j) => {
      const word = h('span', null, w);
      k.anim(word, [{opacity: 0, transform: 'translateY(.4em)'}, {opacity: 1, transform: 'none'}], {delay: delay + n++ * 60, duration: 650});
      return j ? [' ', word] : [word];
    }));
    return i ? [' ', group] : [group];
  });
}

// Scenes 1-3 share one layout so their crossfades read as a state change.
function signers(m, k, devices) {
  const cards = m.keys.map((key, i) => card(m, key, devices[i]));
  const total = m.base.totalWeight;
  const wrap = h('div', 'fc-cards', ...cards.map(c => c.el));
  return {cards, total, wrap};
}
function scene1(m, k) {
  const {cards, total, wrap} = signers(m, k, m.spread);
  const pay = meter('Payments', total, m.base.payments.required), chg = meter('Key changes', total, m.base.changes.required);
  const a = stat('Survives', '0', 'lost device'), b = stat('Attacker needs', '0', 'devices');
  rise(k, cards.map(c => c.el), 150);
  rise(k, [pay.el, chg.el, a.el, b.el], 700, 100);
  for (const mtr of [pay, chg]) {
    mtr.set(k.still ? total : 0, 'ok', 'Holds');
    if (!k.still) for (let n = 1; n <= total; n++) k.at(1100 + n * 260, () => mtr.set(n, 'ok', 'Holds'));
  }
  k.count(a.v, 0, m.safe.survives, 1500, 900);
  a.u.textContent = m.safe.survives === 1 ? 'lost device' : 'lost devices';
  k.count(b.v, 0, least(m.safe), 1700, 900);
  k.point(cards[2].el, 3300, 1100);
  k.point(b.el, 4600, 900);
  return [wrap, h('div', 'fc-rail', pay.el, chg.el, a.el, b.el)];
}
function scene2(m, k) {
  const {cards, total, wrap} = signers(m, k, m.spread);
  const {team} = m.lost;
  const pay = meter('Payments', total, m.base.payments.required), chg = meter('Key changes', total, m.base.changes.required);
  const a = stat('Spare weight', String(m.base.payments.margin), 'before payments stop'), b = stat('Weight left', show(total), 'of ' + total);
  const verdict = ok => ok ? ['ok', 'Holds'] : ['bad', 'Stops'];
  pay.set(total, 'ok', 'Holds');
  chg.set(total, 'ok', 'Holds');
  k.point(cards[0].el, 700, 1000, () => {
    m.spread.forEach((d, i) => d === 0 && cards[i].set('warn', 'Lost'));
    k.count(a.v, m.base.payments.margin, team.payments.margin, 200, 600);
    k.count(b.v, total, team.usableWeight, 200, 600);
    k.at(700, () => {
      pay.set(team.usableWeight, ...verdict(team.payments.canAuthorize));
      chg.set(team.usableWeight, ...verdict(team.changes.canAuthorize));
    });
  });
  k.point(pay.el, 3600, 900, null, false);
  return [wrap, h('div', 'fc-rail', pay.el, chg.el, a.el, b.el)];
}
function scene3(m, k) {
  const {cards, total, wrap} = signers(m, k, m.spread);
  const {team, exposed} = m.stolen;
  const thief = meter('Attacker', total, m.base.payments.required), left = meter('Team', total, m.base.payments.required);
  const a = stat('Attacker needs', show(least(m.safe)), 'devices'), b = stat('Survives', show(m.safe.survives), 'lost devices');
  thief.set(0, 'ok', 'Nothing stolen');
  left.set(total, 'ok', 'Holds');
  const moved = m.keys.map((_, i) => i).filter(i => m.shared[i] !== m.spread[i]);
  k.point(cards[moved[0]].el, 500, 900, () => moved.forEach(i => {
    cards[i].move(m.shared[i]);
    k.anim(cards[i].el, [{transform: 'translateY(-.6em)'}, {transform: 'none'}], {duration: 500, fill: 'none'});
  }));
  k.at(2500, () => {
    m.shared.forEach((d, i) => d === 0 && cards[i].set('bad', 'Stolen'));
    k.anim(wrap, [{transform: 'translateX(.5em)'}, {transform: 'translateX(-.5em)'}, {transform: 'none'}], {duration: 360, iterations: 2, fill: 'none'});
    thief.set(exposed.usableWeight, ...exposed.payments.canAuthorize ? ['bad', 'Can pay'] : ['ok', 'Cannot pay']);
    left.set(team.usableWeight, ...team.payments.canAuthorize ? ['ok', 'Can pay'] : ['bad', 'Cannot pay']);
    tone(a.el, 'bad');
    tone(b.el, 'bad');
    k.count(a.v, least(m.safe), least(m.risk), 300, 500, show);
    k.count(b.v, m.safe.survives, m.risk.survives ?? 0, 300, 500);
    a.u.textContent = least(m.risk) === 1 ? 'device' : 'devices';
  });
  return [wrap, h('div', 'fc-rail', thief.el, left.el, a.el, b.el)];
}

// The attack-path graph: devices, the two actions, the treasury.
function scene4(m, k) {
  const {risk} = m, ids = risk.devices, v = k.narrow, W = v ? 360 : 640, H = 300;
  const keysOn = d => m.shared.filter(x => x === d).length;
  // Narrow films run the graph top to bottom so its labels stay legible.
  const pos = new Map(ids.map((d, j) => [d, v ? [W * (j + .5) / ids.length, 30] : [86, H * (j + 1) / (ids.length + 1)]]));
  const acts = v ? {payments: [92, 150], changes: [268, 150]} : {payments: [330, 92], changes: [330, 208]}, vault = v ? [180, 270] : [560, 150];
  const node = ([x, y], label, sub, cls = '') => s('g', {class: 'fc-node ' + cls},
    s('rect', {x: x - 72, y: y - 27, width: 144, height: 54, rx: 12}),
    s('text', {x, y: y - 3, 'text-anchor': 'middle'}, label),
    s('text', {x, y: y + 15, 'text-anchor': 'middle', class: 'fc-sub'}, sub));
  const curve = ([x1, y1], [x2, y2]) => v ? `M${x1} ${y1 + 27}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2 - 27}`
    : `M${x1 + 72} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2 - 72} ${y2}`;
  const edges = s('g', {class: 'fc-edges'}), hot = s('g', {class: 'fc-attack'});
  const spf = new Set([...risk.payments.singlePoints.attack, ...risk.changes.singlePoints.attack]);
  const paths = [];
  for (const [a, at] of Object.entries(acts)) {
    edges.append(s('path', {d: curve(at, vault)}));
    for (const d of ids) edges.append(s('path', {d: curve(pos.get(d), at)}));
    for (const set of risk[a].minimalAttacks.filter(x => x.length === risk[a].attackers)) {
      paths.push(set.map(dev).join(' + ') + ' → ' + (a === 'payments' ? 'Payments' : 'Key changes'));
      for (const d of set) hot.append(s('path', {d: curve(pos.get(d), at), pathLength: 1}));
      hot.append(s('path', {d: curve(at, vault), pathLength: 1}));
    }
  }
  const nodes = ids.map(d => node(pos.get(d), dev(d), plural(keysOn(d), 'key'), spf.has(d) ? 'fc-spf' : ''));
  const svg = s('svg', {viewBox: `0 0 ${W} ${H}`, class: 'fc-graph', role: 'presentation'}, edges, hot,
    ...nodes, node(acts.payments, 'Payments', 'needs ' + m.base.payments.required),
    node(acts.changes, 'Key changes', 'needs ' + m.base.changes.required), node(vault, 'Treasury', short(m.snap.address)));
  [...hot.children].forEach((p, i) => k.anim(p, [{strokeDashoffset: 1}, {strokeDashoffset: 0}], {delay: 1300 + i * 380, duration: 900, easing: 'cubic-bezier(.6,0,.3,1)'}));
  nodes.forEach(n => n.classList.contains('fc-spf') && k.at(2400, () => n.classList.add('fc-on')));
  if (k.still) nodes.forEach(n => n.classList.contains('fc-spf') && n.classList.add('fc-on'));
  const a = stat('Attacker needs', '0', least(risk) === 1 ? 'device' : 'devices');
  k.count(a.v, 0, least(risk), 1500, 700, show);
  tone(a.el, 'bad');
  const list = h('ol', 'fc-paths', ...paths.map(p => h('li', null, p)));
  rise(k, [...list.children], 1500, 380);
  const rail = h('div', 'fc-side', a.el, h('div', 'fc-panel', h('span', 'fc-label', 'Minimal attack paths'), list),
    h('div', 'fc-panel', h('span', 'fc-label', 'Single points of failure'), h('div', 'fc-chips', ...[...spf].map(chip))));
  rise(k, [...rail.children], 400, 140);
  k.cam([{transform: 'scale(1.35) translate(12%, 0)'}, {transform: 'none'}], {duration: 2600, delay: 200, easing: 'cubic-bezier(.5,0,.15,1)'});
  return [h('div', 'fc-graph-wrap', svg), rail];
}

function scene5(m, k) {
  const {fix, risk, fixed} = m;
  const rows = [
    ['Attacker needs', least(risk), least(fixed), 'devices'],
    ['Survives', risk.survives ?? 0, fixed.survives ?? 0, 'lost devices'],
  ].map(([label, from, to, unit]) => {
    const v = h('strong', null, show(from));
    return {el: tone(h('div', 'fc-delta', h('span', null, label), h('b', null, show(from), ' → '), v, h('small', null, unit)), 'bad'), v, from, to};
  });
  const button = h('span', 'fc-btn', 'Apply fix');
  const strip = layout => h('div', 'fc-strip', ...layout.map(([d, who]) => h('div', null, chip(d), h('span', null, who.join(' · ')))));
  const before = strip(holdersOf(m, m.snap, m.shared)), after = strip(holdersOf(m, fix.snapshot, fix.devices));
  const swap = h('div', 'fc-swap', k.still ? after : before);
  const card = h('div', 'fc-panel fc-fix',
    h('p', 'fc-head', h('span', 'fc-label', 'Smallest verified fix'), h('span', 'fc-tag', `Rank 1 of ${m.options}`)),
    h('ol', 'fc-changes', ...fix.changes.map(c => h('li', null, describe(m, c)))),
    h('p', 'fc-note', `Resolves ${plural(fix.resolves.length, 'single point')} of failure`), button);
  const side = h('div', 'fc-side', ...rows.map(r => r.el), h('div', 'fc-panel', h('span', 'fc-label', 'Devices'), swap));
  const apply = () => {
    button.textContent = 'Verified';
    tone(button, 'ok');
    rows.forEach(r => { tone(r.el, 'ok'); k.count(r.v, r.from, r.to, 100, 600, show); });
    swap.replaceChildren(after);
    k.anim(after, [{opacity: 0, transform: 'translateY(.6em)'}, {opacity: 1, transform: 'none'}], {duration: 600});
  };
  rise(k, [card, ...side.children], 200, 140);
  if (k.still) apply(); else k.point(button, 2100, 1000, apply);
  k.cam([{transform: 'scale(.94)'}, {transform: 'none'}], {duration: 5000, easing: 'cubic-bezier(.3,0,.2,1)'});
  return [card, side];
}

function scene6(m, k) {
  const {verdict, diff, fix} = m;
  const [word, t] = verdicts[verdict.verdict];
  const sign = h('span', 'fc-btn', 'Sign');
  const tx = h('div', 'fc-panel fc-tx',
    h('p', 'fc-head', h('span', 'fc-label', 'Proposed transaction'), h('span', 'fc-tag', 'Unsigned')),
    h('dl', null, h('dt', null, 'operation'), h('dd', null, 'set_options'),
      ...diff.thresholds.flatMap(x => [h('dt', null, fields[x.action]), h('dd', null, `${x.before} → ${x.after}`)]),
      h('dt', null, 'source'), h('dd', null, short(fix.snapshot.address))), sign);
  const stamp = tone(h('strong', 'fc-stamp', word), t);
  const reasons = h('ul', 'fc-reasons', ...verdict.reasons.map(r => tone(h('li', null, r.text), r.level === 'block' ? 'bad' : 'warn')));
  const result = h('div', 'fc-result', stamp, reasons, h('p', 'fc-note', 'Checked before signing. Nothing was signed or submitted.'));
  const wait = h('p', 'fc-wait', 'Waiting for a signature');
  const panel = h('div', 'fc-panel fc-verdict', h('span', 'fc-label', 'Signer firewall'), k.still ? result : wait);
  rise(k, [tx, panel], 200, 160);
  if (k.still) tone(sign, t);
  else k.point(sign, 1500, 1000, () => {
    panel.replaceChildren(panel.firstChild, result);
    tone(sign, t);
    k.anim(tx, [{transform: 'translateX(.6em)'}, {transform: 'translateX(-.6em)'}, {transform: 'none'}], {duration: 300, iterations: 2, fill: 'none'});
    k.anim(stamp, [{opacity: 0, transform: 'scale(1.6)'}, {opacity: 1, transform: 'none'}], {duration: 500, easing: 'cubic-bezier(.3,1.4,.5,1)'});
    rise(k, [...reasons.children, result.lastChild], 350, 160);
  });
  k.cam([{transform: 'translateX(3%)'}, {transform: 'translateX(-1%)'}], {duration: 6000, easing: 'cubic-bezier(.4,0,.3,1)'});
  return [tx, panel];
}

function scene7(m, k, r) {
  const head = h('span', 'fc-label', 'Recorded drill · Stellar testnet');
  if (!r) {
    const box = h('div', 'fc-panel fc-proof', head, h('p', 'fc-big', 'Receipts checked against Horizon'));
    rise(k, [box]);
    return [box];
  }
  const n = h('strong', null, '0');
  k.count(n, 0, r.confirmed.length, 600, 2600);
  const facts = [[fmt(r.issued), 'LFUND issued'], [fmt(r.retained), 'LFUND retained'], [String(r.refused), 'attempts refused']]
    .map(([v, l]) => h('li', null, h('b', null, v), ' ' + l));
  const left = h('div', 'fc-panel fc-proof', head, n, h('p', null, 'confirmed transactions'), h('ul', 'fc-facts', ...facts));
  // Narrow frames list the latest receipts and say how many earlier ones the report holds.
  const shown = r.confirmed.slice(k.narrow ? -5 : -11), earlier = r.confirmed.length - shown.length;
  const rows = shown.map(t => h('li', null, h('span', null, '#' + t.ledger), h('span', null, t.step ?? ''), h('code', null, short(t.hash, 6, 4))));
  const more = earlier > 0 && h('li', 'fc-more', `+ ${plural(earlier, 'earlier receipt')} in the report`);
  const list = h('div', 'fc-panel fc-ledger', h('p', 'fc-head', h('span', 'fc-label', 'Ledger receipts'), h('span', 'fc-tag', 'Horizon')), h('ol', null, more, ...rows));
  rise(k, [left, list], 150, 150);
  rise(k, facts, 1400, 200);
  rise(k, rows, 600, 2600 / rows.length);
  k.cam([{transform: 'scale(1.04)'}, {transform: 'none'}], {duration: 7000, easing: 'linear'});
  return [left, list];
}

function scene8(m, k, r) {
  const {fixed, fix} = m;
  const chips = holdersOf(m, fix.snapshot, fix.devices).map(([d, who]) => tone(h('div', 'fc-end-chip', chip(d), h('span', null, who.join(' · '))), 'ok'));
  const facts = [`Survives ${plural(fixed.survives ?? 0, 'lost device')}`, `Attacker needs ${devices(least(fixed))}`,
    r && plural(r.confirmed.length, 'testnet receipt')].filter(Boolean);
  const line = h('p', 'fc-end-facts', ...facts.map(f => h('span', null, f)));
  rise(k, [...chips, line], 900, 140);
  k.cam([{transform: 'scale(1.06)'}, {transform: 'none'}], {duration: 5000, easing: 'cubic-bezier(.3,0,.2,1)'});
  // The closing line is set inside the frame, so headline and outcome read as one group.
  return [h('p', 'fc-end-title', ...words(k, scenes.at(-1).cap, 200)), h('div', 'fc-end-row', ...chips), line];
}

const scenes = [
  {cap: '2-of-3 feels safe.', short: 'Setup', tab: 'Signer review', ms: 6000, build: scene1,
    say: m => `Three keys on three devices: ${m.spread.map(dev).join(', ')}. Payments need ${m.base.payments.required} of ${m.base.totalWeight} signing weight and key changes ${m.base.changes.required}. The layout survives ${plural(m.safe.survives, 'lost device')} and an attacker needs ${devices(least(m.safe))}.`},
  {cap: 'A laptop goes missing. Payments survive.', short: 'Lost', tab: 'Signer review', ms: 6000, build: scene2,
    say: m => `With the laptop lost, ${m.lost.team.usableWeight} of ${m.base.totalWeight} signing weight remains, so payments ${m.lost.team.payments.canAuthorize ? 'still go through' : 'stop'}.`},
  {cap: 'Two keys, one laptop. Stolen.', short: 'Stolen', tab: 'Signer review', ms: 6500, build: scene3,
    say: m => `A second key also sits on the laptop. Stolen, it gives the attacker ${m.stolen.exposed.usableWeight} weight, ${m.stolen.exposed.payments.canAuthorize ? 'enough' : 'not enough'} to pay, and leaves the team ${m.stolen.team.usableWeight}, which ${m.stolen.team.payments.canAuthorize ? 'can' : 'cannot'} pay.`},
  {cap: 'Afterlight traces the attack path.', short: 'Trace', tab: 'Attack paths', ms: 6500, build: scene4,
    say: m => `Minimal attack paths: ${['payments', 'changes'].flatMap(a => m.risk[a].minimalAttacks.map(x => x.map(dev).join(' and ') + ' to ' + (a === 'payments' ? 'payments' : 'key changes'))).join('; ')}. An attacker needs ${devices(least(m.risk))}.`},
  {cap: 'Then writes the smallest fix.', short: 'Fix', tab: 'Repairs', ms: 6500, build: scene5,
    say: m => `${m.fix.changes.map(c => describe(m, c)).join(', then ')}. Ranked first of ${m.options} verified repairs. The attacker then needs ${devices(least(m.fixed))}, up from ${least(m.risk)}, and the layout survives ${plural(m.fixed.survives ?? 0, 'lost device')}.`},
  {cap: 'Unsafe change? Blocked before signing.', short: 'Block', tab: 'Firewall', ms: 6000, build: scene6,
    say: m => `A transaction changing ${m.diff.thresholds.map(x => `${fields[x.action]} from ${x.before} to ${x.after}`).join(' and ')} is ${verdicts[m.verdict.verdict][0].toLowerCase()}. ${m.verdict.reasons.map(r => r.text).join(' ')}`},
  {cap: 'Recovery proven on Stellar testnet.', short: 'Prove', tab: 'Drill evidence', ms: 7000, build: scene7,
    say: (m, r) => r ? `The recorded drill has ${r.confirmed.length} confirmed transactions on Stellar testnet: ${fmt(r.issued)} LFUND issued, ${fmt(r.retained)} retained and ${r.refused} attempts refused.` : 'The recorded drill report could not be loaded.'},
  {cap: 'Lose a key. Keep the treasury.', short: 'Keep', tab: 'Assurance', ms: 5500, build: scene8,
    say: m => `After the fix the layout survives ${plural(m.fixed.survives ?? 0, 'lost device')} and an attacker needs ${devices(least(m.fixed))}.`},
];

// Animation kit. In still mode every cue runs at once, leaving the final frame.
function kit(still, track, stage) {
  let pos = null;
  const at = (ms, fn) => still ? fn() : track(Object.assign(new Animation(new KeyframeEffect(null, null, ms)), {onfinish: fn}));
  const anim = (el, frames, o) => still ? null : track(el.animate(frames, {duration: 700, easing: ease, fill: 'both', ...o}));
  const count = (el, from, to, delay, ms, out = String) => {
    el.textContent = out(still ? to : from);
    const steps = Number.isFinite(from) && Number.isFinite(to) ? Math.min(Math.abs(to - from), 24) : 0;
    for (let i = 1; i <= steps; i++) at(delay + ms * i / steps, () => { el.textContent = out(Math.round(from + (to - from) * i / steps)); });
    if (!steps && !still) at(delay + ms, () => { el.textContent = out(to); });
  };
  // Glide the cursor to an element, then click it and run fn. The cursor lives
  // in the camera and targets layout offsets, so camera moves and rising
  // panels never pull it off the element it clicks. The click is placed after
  // fn runs, so the cursor stays on an element that the change re-centres.
  const point = (el, delay, ms, fn, click = true) => at(delay, () => {
    if (still) return fn?.();
    const cam = k.view, cursor = cam.querySelector('.fc-cursor');
    const spot = () => {
      let x = el.offsetWidth * .62, y = el.offsetHeight * .58;
      for (let n = el; n && n !== cam; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
      return `translate(${x}px, ${y}px)`;
    };
    const to = spot(), from = pos ?? `translate(${cam.offsetWidth * .78}px, ${cam.offsetHeight * .9}px)`;
    anim(cursor, [{transform: from, opacity: pos ? 1 : 0}, {transform: to, opacity: 1}], {duration: ms, easing: 'cubic-bezier(.65,0,.25,1)', fill: 'forwards'});
    pos = to;
    if (click) at(ms, () => {
      fn?.();
      const now = pos = spot();
      anim(cursor, [{transform: now}, {transform: now + ' scale(.8)'}, {transform: now}], {duration: 240, fill: 'forwards'});
      anim(cam.querySelector('.fc-ripple'), [{transform: now + ' scale(.3)', opacity: .7}, {transform: now + ' scale(2.2)', opacity: 0}], {duration: 650, easing: 'ease-out'});
    });
  });
  const k = {still, at, anim, count, point, narrow: !stage || stage.clientWidth <= 760, cam: (frames, o) => anim(k.view, frames, o)};
  return k;
}

const pointer = () => h('div', 'fc-cursor', s('svg', {viewBox: '0 0 24 24'}, s('path', {d: 'M5 2.5l14 11.2-6.3.9 3.6 6.9-2.6 1.4-3.6-7L5 20z'})));
const frame = (i, k, m, r) => {
  const cam = k.view = h('div', 'fc-cam');
  cam.append(...scenes[i].build(m, k, r));
  if (!k.still) cam.append(pointer(), h('i', 'fc-ripple'));
  return h('div', 'fc-scene fc-s' + (i + 1), cam);
};

function player(root, m, data) {
  const view = h('div', 'fc-view'), num = h('span', 'fc-num'), cap = h('p', 'fc-cap');
  const tab = h('span'), logo = h('img');
  Object.assign(logo, {src: '/mark.svg', alt: ''});
  const top = h('div', 'fc-top', logo, h('b', null, 'Afterlight'), '/', tab, h('code', null, 'Sample treasury ' + short(m.snap.address)));
  const stage = h('div', 'fc-stage', top, view, h('div', 'fc-caption', num, cap));
  stage.setAttribute('aria-hidden', 'true');
  const use = s('use', {href: '/icons.svg#pause'});
  const play = h('button', 'fc-play', s('svg', {class: 'icon', 'aria-hidden': 'true'}, use));
  const jump = i => { wanted = inView = playing = true; go(i); sync(); };
  const bars = scenes.map((sc, i) => {
    const b = h('button', 'fc-chapter', h('i', null, h('b')), h('span', null, sc.short));
    b.setAttribute('aria-label', `Chapter ${i + 1} of ${scenes.length}: ${sc.cap}`);
    b.onclick = () => jump(i);
    return b;
  });
  for (const b of [play, ...bars]) b.type = 'button';
  const bar = h('div', 'fc-bar', play, h('div', 'fc-chapters', ...bars));
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Film controls');
  root.append(h('div', 'fc-shell', stage, bar));

  let live = new Set(), playing = false, wanted = true, inView = false, poster = true, current = 0;
  const track = a => { live.add(a); if (!playing) a.pause(); else if (a.playState === 'idle') a.play(); return a; };
  function go(i, still = false) {
    // A poster leaving for its own scene is swapped in one frame: fading two
    // copies of the same layout would double every card.
    const old = poster && i === current ? (view.lastElementChild?.remove(), null) : view.lastElementChild;
    const shared = old && i <= 2 && i === current + 1;
    for (const el of [...view.children]) if (el !== old) el.remove();
    // Freeze the outgoing scene where it is; drop timers and cursor moves.
    for (const a of live) a.effect?.target && old?.contains(a.effect.target) ? a.pause() : a.cancel();
    live = new Set();
    current = i;
    poster = still;
    stage.dataset.scene = i + 1;
    tab.textContent = scenes[i].tab;
    bars.forEach((b, j) => {
      b.classList.toggle('done', j < i);
      if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    const k = kit(still, track, stage);
    const el = frame(i, k, m, data());
    view.append(el);
    num.textContent = pad(i) + ' / ' + pad(scenes.length - 1);
    cap.replaceChildren(...words(k, scenes[i].cap));
    if (still) return;
    if (old) {
      // Scenes 1-3 share a layout: fade in place so the state change reads cleanly.
      k.anim(old, [{opacity: 1}, {opacity: 0, transform: shared ? 'none' : 'scale(1.03)'}], {duration: shared ? 400 : 600, fill: 'forwards'})
        .finished.then(() => old.remove(), () => {});
      k.anim(el, [{opacity: 0, transform: shared ? 'none' : 'scale(.97)'}, {opacity: 1, transform: 'none'}], {duration: shared ? 400 : 800});
    }
    const fill = track(bars[i].querySelector('b').animate([{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: scenes[i].ms, fill: 'forwards'}));
    fill.onfinish = () => go((i + 1) % scenes.length);
  }
  function sync() {
    const on = wanted && inView && !document.hidden;
    if (on && poster) { playing = true; go(current); }
    else if (on !== playing) {
      playing = on;
      for (const a of live) if (a.playState === (on ? 'paused' : 'running')) on ? a.play() : a.pause();
    }
    use.setAttribute('href', '/icons.svg#' + (wanted ? 'pause' : 'play'));
    play.setAttribute('aria-label', (wanted ? 'Pause' : 'Play') + ' product film');
  }
  play.onclick = () => { wanted = !wanted; if (wanted) inView = true; sync(); };
  const io = new IntersectionObserver(([e]) => {
    if (e.intersectionRatio >= .4) inView = true;
    else if (!e.isIntersecting) inView = false;
    else return;
    sync();
  }, {threshold: [0, .4]});
  io.observe(root);
  document.addEventListener('visibilitychange', sync);
  go(0, true);
  sync();
  return {
    play: () => jump(0),
    stop() {
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
      for (const a of live) a.cancel();
    },
  };
}

// Reduced motion: a still storyboard of the final frame of each scene.
function board(root, m, data) {
  const k = kit(true);
  root.append(h('ol', 'fc-board', ...scenes.map((sc, i) => {
    const still = h('div', 'fc-frame', frame(i, k, m, data()));
    still.setAttribute('aria-hidden', 'true');
    return h('li', null, still, h('p', null, h('span', 'fc-num', pad(i)), sc.cap));
  })));
  return {};
}

/**
 * Render the product film into the page's <figure id="film" data-report>.
 * @returns {{play: () => void} | undefined} Restarts the film from scene 1; a still storyboard ignores it.
 */
export function mount(root) {
  if (!root || root.classList.contains('fc')) return;
  let m;
  try { m = story(); } catch { return; }
  root.classList.add('fc');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const transcript = h('ol');
  let receipts = null, film = {};
  const say = () => transcript.replaceChildren(...scenes.map(sc => h('li', null, sc.cap + ' ' + sc.say(m, receipts))));
  const render = () => {
    film.stop?.();
    root.replaceChildren();
    film = (reduced.matches ? board : player)(root, m, () => receipts);
    say();
    root.append(h('figcaption', 'sr-only', 'Product film transcript', transcript));
  };
  reduced.addEventListener('change', render);
  render();
  if (root.dataset.report) {
    fetch(root.dataset.report).then(r => r.ok ? r.json() : null).then(report => {
      receipts = ledger(report);
      if (!receipts) return;
      if (reduced.matches) render(); else say();
    }).catch(() => {});
  }
  return {play: () => film.play?.()};
}
