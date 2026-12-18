import { loadAll, saveSettings, saveChoice, sendMessage, normalizeDomain, originsFor, LIMITS } from '../lib/store.js';
import { plantSVG, potOnlySVG, speciesName } from '../lib/plants.js';
import { SEEDS, POTS, levelInfo, legacyPot } from '../lib/catalog.js';
import { computeStats, lastDays, dayKey, formatMinutes } from '../lib/stats.js';
import { coinSVG, esc } from '../lib/ui.js';
import { SQUISHIES, squishySVG, squishyById } from '../lib/squishies.js';
import { SOUNDS, soundIcon, MUSIC_SITE_SUGGESTIONS } from '../lib/sounds.js';
import { listTracks, addTrack, removeTrack } from '../lib/tracks.js';

const $ = (id) => document.getElementById(id);

let state = null;
let granted = new Set();
let daysShown = 7;
let measure = 'minutes';
let seenIds = null; // plants already shown, so only new ones pop in

// ---------- data ----------

async function refresh() {
  state = await loadAll();
  const { welcomeDismissed } = await chrome.storage.local.get('welcomeDismissed');
  state.welcomeDismissed = !!welcomeDismissed;
  granted = new Set();
  for (const d of state.settings.blocklist) {
    if (await chrome.permissions.contains({ origins: originsFor(d) })) granted.add(d);
  }
  render();
}

function render() {
  const stats = computeStats(state.history);
  renderHeader(stats);
  renderWelcome();
  renderMeadow(stats);
  renderShop();
  renderSquishyShop();
  renderStickers();
  renderJournal(stats);
  renderSites();
  renderTimer();
  renderMusic();
}

const when = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function dayLabel(key) {
  const today = dayKey(Date.now());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === today) return 'Today';
  if (key === dayKey(y.getTime())) return 'Yesterday';
  return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

// ---------- header ----------

function renderHeader(stats) {
  const lvl = levelInfo(stats.grown);
  $('coins').innerHTML = `${coinSVG}<span>${state.coins}</span><span class="visually-hidden"> coins</span>`;
  $('level-pill').textContent = `Lv ${lvl.level} · ${lvl.title}`;
}

// ---------- welcome ----------

function renderWelcome() {
  const missing = state.settings.blocklist.filter((d) => !granted.has(d));
  const forced = location.hash === '#welcome';
  const show = (forced || !state.welcomeDismissed) && (missing.length > 0 || forced);
  $('welcome').hidden = !show;
  if (!show) return;
  $('welcome-art').innerHTML = plantSVG({ species: 'sunflower', seed: 11, pot: 'pink', growth: 1, state: 'grown', sparkle: true });
  $('grant').hidden = missing.length === 0;
  $('perm-text').hidden = missing.length === 0;
}

$('grant').addEventListener('click', async () => {
  // permissions.request must run directly inside the click, before any other await.
  const ok = await chrome.permissions.request({ origins: state.settings.blocklist.flatMap(originsFor) });
  if (ok) await chrome.storage.local.set({ welcomeDismissed: true });
  if (location.hash === '#welcome') history.replaceState(null, '', location.pathname);
  refresh();
});
$('dismiss-welcome').addEventListener('click', async () => {
  await chrome.storage.local.set({ welcomeDismissed: true });
  if (location.hash === '#welcome') history.replaceState(null, '', location.pathname);
  refresh();
});

// ---------- meadow ----------

const MAX_IN_MEADOW = 36;
// How many pots fit on one planter row (each pot is about 94px wide).
const PER_ROW = () => Math.max(4, Math.min(10, Math.floor(($('meadow').clientWidth - 110) / 94)));

// Scenery that never changes: fence posts and little flowers in the grass.
(function buildScenery() {
  const posts = document.getElementById('posts');
  let p = '';
  for (let x = 14; x < 1200; x += 46) p += `<path d="M${x} 386 V346 l9 -9 l9 9 V386Z"/>`;
  posts.innerHTML = p;
  const dots = document.querySelector('.scene .dots');
  const colors = ['#fff', '#ffd25e', '#ff9fb8', '#c9b3f2'];
  let d = '';
  for (let i = 0; i < 70; i++) {
    const x = (i * 173) % 1200;
    const y = 410 + ((i * 97) % 220);
    const c = colors[i % colors.length];
    d += i % 3
      ? `<path d="M${x} ${y} q3 -10 6 0 M${x + 6} ${y} q4 -8 7 1" fill="none" stroke="rgba(40,90,40,0.35)" stroke-width="2.4" stroke-linecap="round"/>`
      : `<g transform="translate(${x} ${y})"><circle r="3.4" cy="-4" fill="${c}"/><circle r="3.4" cy="4" fill="${c}"/><circle r="3.4" cx="-4" fill="${c}"/><circle r="3.4" cx="4" fill="${c}"/><circle r="2.4" fill="#ffd25e" stroke="#5a3f33" stroke-width="0.8"/></g>`;
  }
  dots.innerHTML = d;
  const fly = (color) => `<svg viewBox="0 0 26 20"><path d="M13 10 C6 0 0 4 3 10 C0 16 7 19 13 10Z M13 10 C20 0 26 4 23 10 C26 16 19 19 13 10Z" fill="${color}" stroke="#5a3f33" stroke-width="1.4"/><ellipse cx="13" cy="10" rx="1.5" ry="5" fill="#5a3f33"/></svg>`;
  let amb = '';
  [['#ffb3c7', 12, 38, 0], ['#c9b3f2', 58, 30, -5], ['#ffe27a', 30, 52, -9]].forEach(([c, x, y, delay]) => {
    amb += `<span class="fly" style="left:${x}%;top:${y}%;animation-delay:${delay}s">${fly(c)}</span>`;
  });
  for (let i = 0; i < 14; i++) amb += `<span class="firefly" style="left:${(i * 37) % 95}%;top:${35 + ((i * 23) % 50)}%;animation-delay:${-(i * 0.7)}s"></span>`;
  document.getElementById('ambient').innerHTML = amb;
})();

function renderMeadow(stats) {
  const lvl = levelInfo(stats.grown);
  $('level-title').textContent = `Level ${lvl.level} · ${lvl.title}`;
  $('level-fill').style.width = `${Math.round(lvl.progress * 100)}%`;
  $('level-bar').setAttribute('aria-valuenow', String(Math.round(lvl.progress * 100)));
  $('level-bar').setAttribute('aria-label', `Progress to level ${lvl.level + 1}`);
  $('level-next').textContent = lvl.next === null
    ? 'Top level reached. Your garden is legendary!'
    : `${lvl.toNext} more plant${lvl.toNext === 1 ? '' : 's'} to level ${lvl.level + 1}`;

  const grown = state.history.filter((h) => h.status === 'grown').sort((x, y) => x.endedAt - y.endedAt);
  const shown = grown.slice(-MAX_IN_MEADOW);
  const firstRender = seenIds === null;
  const items = shown.map((h) => {
    const name = speciesName(h.species);
    const isNew = !firstRender && !seenIds.has(h.id);
    return `<li class="${isNew ? 'new' : ''}">
      <span class="plant-tip" aria-hidden="true">${esc(name)} · ${h.minutes} min · ${esc(when(h.endedAt))}</span>
      <button type="button" aria-label="${esc(`${name}, ${h.minutes} minutes, ${when(h.endedAt)}`)}">${plantSVG({ species: h.species, seed: h.seed, pot: h.pot || legacyPot(h.seed), growth: 1, state: 'grown' })}</button>
    </li>`;
  });
  if (state.session?.kind === 'focus') {
    const s = state.session;
    const progress = Math.min(1, (Date.now() - s.startedAt) / (s.endsAt - s.startedAt));
    items.push(`<li><span class="plant-tip" aria-hidden="true">Growing now…</span>
      <button type="button" aria-label="Your ${esc(speciesName(s.species).toLowerCase())}, growing right now">${plantSVG({ species: s.species, seed: s.seed, pot: s.pot, growth: progress, state: 'growing' })}</button></li>`);
  }
  // A few empty, sleepy pots so a new garden doesn't look bare.
  const empties = Math.max(1, 5 - items.length);
  for (let i = 0; i < empties; i++) {
    items.push(`<li class="empty-slot"><span class="plant-tip" aria-hidden="true">Empty pot: start a session to fill it</span>
      <button type="button" aria-label="Empty pot">${plantSVG({ species: 'none', seed: 3 + i, pot: ['cream', 'terracotta', 'mint'][i % 3], growth: 0, state: 'idle' })}</button></li>`);
  }
  // Split into planter rows: the newest row in front, older rows further back.
  const per = PER_ROW();
  const rows = [];
  for (let end = items.length; end > 0; end -= per) rows.unshift(items.slice(Math.max(0, end - per), end));
  const visible = rows.slice(-3);
  $('bed').innerHTML = visible
    .map((row, i) => `<div class="terrace" data-depth="${visible.length - 1 - i}"><div class="box"><ul>${row.join('')}</ul><div class="planter"></div></div></div>`)
    .join('');
  seenIds = new Set(grown.map((h) => h.id));
  const onScreen = Math.min(shown.length, visible.reduce((n, row) => n + row.length, 0) - items.length + shown.length);
  $('meadow-foot').textContent = grown.length > onScreen
    ? `Showing your newest ${onScreen} of ${grown.length} plants. Every one is in your journal.`
    : grown.length
      ? `${grown.length} plant${grown.length === 1 ? '' : 's'} and counting`
      : 'Your garden is waiting! Pick a seed in the toolbar popup and press Plant.';
  renderDecor();
}

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => state && render(), 200);
});

$('bed').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  btn?.animate?.([{ transform: 'translateY(0)' }, { transform: 'translateY(-14px) rotate(4deg)' }, { transform: 'translateY(0)' }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.6,1)' });
});

$('fullscreen').addEventListener('click', async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await $('meadow').requestFullscreen?.().catch(() => {});
});
document.addEventListener('fullscreenchange', () => {
  const on = document.fullscreenElement === $('meadow');
  $('fullscreen').textContent = on ? 'Exit full screen' : 'Full screen';
  $('fullscreen').setAttribute('aria-pressed', String(on));
});

// ---------- squishies in the garden ----------

let dragging = null;

function renderDecor() {
  if (dragging) return; // don't yank a squishy out from under the pointer
  const { decor } = state;
  const placed = Object.entries(decor.placed);
  const focusedId = document.activeElement?.dataset?.squish;
  $('decor').innerHTML = placed
    .map(([id, { x, y }]) => {
      const sq = squishyById(id);
      return `<button type="button" class="squish" data-squish="${id}" style="left:${x}%;top:${y}%"
        aria-label="${esc(sq.name)}. Drag, or use arrow keys, to move. Press Enter to squish.">
        <span class="squish-name" aria-hidden="true">${esc(sq.name)}</span>${squishySVG(id)}</button>`;
    })
    .join('');
  if (focusedId) $('decor').querySelector(`[data-squish="${focusedId}"]`)?.focus();
  $('decor-hint').textContent = placed.length
    ? 'Drag your squishies anywhere in the garden (or focus one and use the arrow keys). Tap one to squish it!'
    : decor.owned.length
      ? 'Your squishies are resting. Put them in the garden from the shop below.'
      : '';
}

const clampPos = (x, y) => ({ x: Math.min(97, Math.max(3, x)), y: Math.min(98, Math.max(30, y)) });

async function savePos(id, pos) {
  const { decor } = await loadAll();
  if (!decor.owned.includes(id)) return;
  decor.placed[id] = { x: Math.round(pos.x * 10) / 10, y: Math.round(pos.y * 10) / 10 };
  await chrome.storage.local.set({ decor });
}

function squish(el) {
  el.classList.remove('squished');
  void el.offsetWidth; // restart the animation
  el.classList.add('squished');
}

$('decor').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.squish');
  if (!el) return;
  const box = $('meadow').getBoundingClientRect();
  dragging = { el, id: el.dataset.squish, startX: e.clientX, startY: e.clientY, moved: false, box };
  el.setPointerCapture(e.pointerId);
  el.classList.add('dragging');
});
$('decor').addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const { el, box } = dragging;
  if (Math.hypot(e.clientX - dragging.startX, e.clientY - dragging.startY) > 4) dragging.moved = true;
  if (!dragging.moved) return;
  const pos = clampPos(((e.clientX - box.left) / box.width) * 100, ((e.clientY - box.top + 26) / box.height) * 100);
  el.style.left = `${pos.x}%`;
  el.style.top = `${pos.y}%`;
  dragging.pos = pos;
});
$('decor').addEventListener('pointerup', async () => {
  if (!dragging) return;
  const { el, id, moved, pos } = dragging;
  el.classList.remove('dragging');
  dragging = null;
  if (moved && pos) await savePos(id, pos);
  else squish(el);
});
$('decor').addEventListener('keydown', async (e) => {
  const el = e.target.closest('.squish');
  if (!el) return;
  const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
  if (!step) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      squish(el);
    }
    return;
  }
  e.preventDefault();
  const cur = state.decor.placed[el.dataset.squish];
  const pos = clampPos(cur.x + step[0], cur.y + step[1]);
  state.decor.placed[el.dataset.squish] = pos;
  el.style.left = `${pos.x}%`;
  el.style.top = `${pos.y}%`;
  await savePos(el.dataset.squish, pos);
  $('decor').querySelector(`[data-squish="${el.dataset.squish}"]`)?.focus();
});

// ---------- shop ----------

/** A price you can't afford yet: the price on the button, how far off you are underneath. */
function lockedButton(price, coins) {
  return `<button type="button" class="btn btn-secondary price" disabled aria-label="Costs ${price} coins, you need ${price - coins} more">${coinSVG} ${price}</button>
    <span class="need" aria-hidden="true">need ${price - coins} more</span>`;
}

function renderShop() {
  const { unlocked, choice, coins } = state;
  $('shop-seeds').innerHTML = SEEDS.map((s) => {
    const owned = unlocked.seeds.includes(s.id);
    const selected = choice.seed === s.id;
    let action;
    if (selected) action = `<button type="button" class="btn btn-secondary" disabled>Planting next</button>`;
    else if (owned) action = `<button type="button" class="btn btn-secondary" data-pick-seed="${s.id}">Plant next</button>`;
    else if (coins >= s.price) action = `<button type="button" class="btn btn-pink" data-buy-seed="${s.id}">Unlock · ${s.price} ${coinSVG}</button>`;
    else action = lockedButton(s.price, coins);
    return `<li><div class="item ${owned ? '' : 'locked'} ${selected ? 'selected' : ''}" style="--tint:${s.tint}">
      ${plantSVG({ species: s.id, seed: 9, pot: choice.pot, growth: 1, state: 'grown' })}
      <h4>${esc(s.name)}</h4><p>${esc(s.blurb)}</p>${action}</div></li>`;
  }).join('');

  $('shop-pots').innerHTML = POTS.map((p) => {
    const owned = unlocked.pots.includes(p.id);
    const selected = choice.pot === p.id;
    let action;
    if (selected) action = `<button type="button" class="btn btn-secondary" disabled>In use</button>`;
    else if (owned) action = `<button type="button" class="btn btn-secondary" data-pick-pot="${p.id}">Use this pot</button>`;
    else if (coins >= p.price) action = `<button type="button" class="btn btn-pink" data-buy-pot="${p.id}">Unlock · ${p.price} ${coinSVG}</button>`;
    else action = lockedButton(p.price, coins);
    return `<li><div class="item ${owned ? '' : 'locked'} ${selected ? 'selected' : ''}" style="--tint:#fffaf2">
      ${potOnlySVG(p.id)}<h4>${esc(p.name)}</h4>${action}</div></li>`;
  }).join('');
}

function renderSquishyShop() {
  const { decor, coins } = state;
  $('shop-squishies').innerHTML = SQUISHIES.map((q) => {
    const owned = decor.owned.includes(q.id);
    const placed = !!decor.placed[q.id];
    let action;
    if (owned) action = `<button type="button" class="btn btn-secondary" data-toggle-squishy="${q.id}">${placed ? 'Put away' : 'Put in garden'}</button>`;
    else if (coins >= q.price) action = `<button type="button" class="btn btn-pink" data-buy-squishy="${q.id}">Adopt · ${q.price} ${coinSVG}</button>`;
    else action = lockedButton(q.price, coins);
    return `<li><div class="item ${owned ? '' : 'locked-soft'}" style="--tint:#fff6fa">
      ${squishySVG(q.id, q.name)}<h4>${esc(q.name)}</h4><p>${esc(q.blurb)}</p>${action}</div></li>`;
  }).join('');
}

function shopMessage(text, bad = false) {
  $('shop-msg').textContent = text;
  $('shop-msg').classList.toggle('bad', bad);
}

$('shop').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { pickSeed, pickPot, buySeed, buyPot, buySquishy, toggleSquishy } = b.dataset;
  if (buySquishy) {
    const res = await sendMessage({ type: 'buy', kind: 'squishy', id: buySquishy });
    if (res?.ok) shopMessage(`${squishyById(buySquishy).name} moved into your garden! Scroll up to see it.`);
    else shopMessage(res?.error || 'Could not adopt that squishy.', true);
  } else if (toggleSquishy) {
    const { decor } = await loadAll();
    if (decor.placed[toggleSquishy]) delete decor.placed[toggleSquishy];
    else decor.placed[toggleSquishy] = { x: 15 + Math.round(Math.random() * 70), y: 85 };
    await chrome.storage.local.set({ decor });
  } else if (pickSeed) {
    await saveChoice({ seed: pickSeed });
    shopMessage(`Next session will plant ${speciesName(pickSeed).toLowerCase()}.`);
  } else if (pickPot) {
    await saveChoice({ pot: pickPot });
    shopMessage(`Your next plant goes in the ${POTS.find((p) => p.id === pickPot).name.toLowerCase()} pot.`);
  } else if (buySeed || buyPot) {
    const kind = buySeed ? 'seed' : 'pot';
    const id = buySeed || buyPot;
    const res = await sendMessage({ type: 'buy', kind, id });
    if (res?.ok) {
      const name = kind === 'seed' ? speciesName(id) : POTS.find((p) => p.id === id).name;
      shopMessage(`Unlocked: ${name}! It's ready for your next session.`);
    } else {
      shopMessage(res?.error || 'Could not buy that.', true);
    }
  }
});

// ---------- stickers ----------

function renderStickers() {
  const counts = {};
  for (const h of state.history) if (h.status === 'grown') counts[h.species] = (counts[h.species] || 0) + 1;
  const got = SEEDS.filter((s) => counts[s.id]).length;
  $('sticker-count').textContent = `${got} of ${SEEDS.length} collected`;
  $('sticker-list').innerHTML = SEEDS.map((s, i) => {
    const n = counts[s.id] || 0;
    const owned = state.unlocked.seeds.includes(s.id);
    const sub = n ? `Grown ${n} time${n === 1 ? '' : 's'}` : owned ? 'Grow one to collect it' : `Unlock in the shop · ${s.price} coins`;
    return `<li class="sticker ${n ? 'got' : ''}" style="--tint:${s.tint};--tilt:${[-3, 2, -1, 3, -2, 1, -3][i % 7]}deg">
      ${plantSVG({ species: s.id, seed: 21 + i, pot: 'cream', growth: 1, state: 'grown', sparkle: n > 0 })}
      <strong>${n ? esc(s.name) : '???'}</strong><span>${esc(sub)}</span>
      <span class="visually-hidden">${n ? 'Collected' : 'Not collected yet'}</span>
    </li>`;
  }).join('');
}

// ---------- journal ----------

function renderJournal(stats) {
  $('t-streak').textContent = stats.streak;
  $('t-best').textContent = stats.bestStreak;
  $('t-time').textContent = formatMinutes(stats.totalMinutes);
  $('t-grown').textContent = stats.grown;
  renderChart(stats);

  const groups = new Map();
  for (const s of [...state.history].sort((x, y) => y.endedAt - x.endedAt)) {
    const key = dayKey(s.endedAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const keys = [...groups.keys()];
  $('days').innerHTML = keys.length
    ? keys.slice(0, daysShown).map((key) => {
        const items = groups.get(key);
        const grown = items.filter((i) => i.status === 'grown');
        const wilted = items.length - grown.length;
        const minutes = grown.reduce((t, i) => t + i.minutes, 0);
        const pots = items.slice().reverse().map((i) => {
          const w = i.status === 'wilted';
          const label = w ? `${speciesName(i.species)}, wilted after ${i.focusedMinutes} min` : `${speciesName(i.species)}, ${i.minutes} min`;
          return `<li title="${esc(label)}">${plantSVG({ species: i.species, seed: i.seed, pot: i.pot || legacyPot(i.seed), growth: w ? 0.7 : 1, state: w ? 'wilted' : 'grown', label })}</li>`;
        }).join('');
        return `<article class="day card">
          <div><h4>${esc(dayLabel(key))}</h4><span>${grown.length} bloomed${wilted ? ` · ${wilted} wilted` : ''} · ${formatMinutes(minutes)}</span></div>
          <ul>${pots}</ul>
        </article>`;
      }).join('')
    : '<p class="muted">No sessions yet. Your journal fills in as you grow plants.</p>';
  $('more').hidden = keys.length <= daysShown;
}

$('more').addEventListener('click', () => {
  daysShown += 14;
  render();
});

function renderChart(stats) {
  const days = lastDays(stats.byDay, 14);
  const W = 700, H = 220, padL = 34, padB = 30, padT = 18;
  const values = days.map((d) => (measure === 'minutes' ? d.minutes : d.sessions));
  const rawMax = Math.max(...values, measure === 'minutes' ? 60 : 4);
  const step = measure === 'minutes' ? (rawMax > 240 ? 120 : rawMax > 120 ? 60 : 30) : rawMax > 8 ? 4 : rawMax > 4 ? 2 : 1;
  const max = Math.ceil(rawMax / step) * step;
  const plotH = H - padB - padT;
  const slot = (W - padL) / days.length;
  const bw = Math.min(30, slot * 0.6);
  const today = dayKey(Date.now());
  let svg = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">`;
  for (let v = 0; v <= max; v += step) {
    const y = padT + plotH - (v / max) * plotH;
    svg += `<line class="grid" x1="${padL}" x2="${W}" y1="${y}" y2="${y}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${v}</text>`;
  }
  days.forEach((d, i) => {
    const v = values[i];
    const h = (v / max) * plotH;
    const x = padL + slot * i + (slot - bw) / 2;
    const y = padT + plotH - h;
    const date = new Date(d.ts);
    if (v > 0) {
      svg += `<rect class="bar ${d.key === today ? 'today' : ''}" x="${x}" y="${y}" width="${bw}" height="${Math.max(h, 3)}" rx="8"/>`;
      svg += `<text class="val" x="${x + bw / 2}" y="${y - 6}" text-anchor="middle">${v}</text>`;
    }
    const label = d.key === today ? 'Today' : `${date.toLocaleDateString(undefined, { weekday: 'short' })} ${date.getDate()}`;
    svg += `<text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle">${label}</text>`;
  });
  if (values.every((v) => v === 0)) {
    svg += `<text class="empty-note" x="${padL + (W - padL) / 2}" y="${padT + plotH * 0.75}" text-anchor="middle">Grow your first plant and it shows up here</text>`;
  }
  $('chart').innerHTML = svg + '</svg>';
  $('chart-table').querySelector('tbody').innerHTML = days
    .map((d) => `<tr><th scope="row">${esc(dayLabel(d.key))}</th><td>${d.sessions}</td><td>${d.minutes}</td><td>${d.wilted}</td></tr>`)
    .join('');
}

document.querySelectorAll('.seg button').forEach((btn) => {
  btn.addEventListener('click', () => {
    measure = btn.dataset.measure;
    document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
    render();
  });
});

// ---------- block list ----------

function renderSites() {
  const focusing = state.session?.kind === 'focus';
  $('lock-note').textContent = focusing
    ? 'A seed is growing right now: you can add sites, and remove them once it blooms.'
    : 'Sites (and their subdomains) paused during a focus session. Breaks are never blocked.';
  const list = state.settings.blocklist;
  $('site-list').innerHTML = list.length
    ? list.map((d) => {
        const friendly = granted.has(d);
        const badge = friendly ? '' : `<span class="badge" title="Without access to this site, Chrome shows its own 'blocked' error page instead of your plant.">basic block</span>`;
        return `<li><span class="site-name">${esc(d)} ${badge}</span>
          <span class="row">${friendly ? '' : `<button type="button" class="btn btn-ghost" data-allow="${esc(d)}">Allow cute page</button>`}
          <button type="button" class="btn btn-secondary" data-remove="${esc(d)}" ${focusing ? 'disabled' : ''} aria-label="Remove ${esc(d)}">Remove</button></span></li>`;
      }).join('')
    : '<li class="muted">Nothing blocked. Add a site above.</li>';
}

$('site-list').addEventListener('click', async (e) => {
  const allow = e.target.closest('[data-allow]')?.dataset.allow;
  const remove = e.target.closest('[data-remove]')?.dataset.remove;
  if (allow) {
    await chrome.permissions.request({ origins: originsFor(allow) });
    refresh();
  } else if (remove) {
    await saveSettings({ blocklist: state.settings.blocklist.filter((d) => d !== remove) });
    await chrome.permissions.remove({ origins: originsFor(remove) }).catch(() => {}); // give back access we no longer need
    refresh();
    $('add-input').focus();
  }
});

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('add-error').textContent = '';
  const domain = normalizeDomain($('add-input').value);
  if (!domain) {
    $('add-error').textContent = "That doesn't look like a website. Try something like example.com.";
    return;
  }
  if (state.settings.blocklist.includes(domain)) {
    $('add-error').textContent = `${domain} is already on your list.`;
    return;
  }
  // Ask for access to just this site (inside the submit, as Chrome requires).
  const permission = chrome.permissions.request({ origins: originsFor(domain) }).catch(() => false);
  await saveSettings({ blocklist: [...state.settings.blocklist, domain] });
  await permission;
  $('add-input').value = '';
  refresh();
});

// ---------- music ----------

let tracks = [];
const sizeLabel = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function renderMusic() {
  const m = state.settings.music;
  const playing = state.music.playing;
  $('sound-tiles').innerHTML = SOUNDS.map((snd) => {
    const on = playing === snd.id;
    const empty = snd.id === 'mine' && !tracks.length;
    return `<li><button type="button" data-sound="${snd.id}" style="--tint:${snd.tint}" aria-pressed="${on}"
      aria-label="${esc(snd.name)}${on ? ', playing. Press to pause' : ''}">${soundIcon(snd.id)}${esc(snd.name)}
      <span class="state">${on ? 'Playing · tap to pause' : empty ? 'Add files first' : m.sound === snd.id ? 'Picked · tap to play' : 'Tap to play'}</span></button></li>`;
  }).join('');
  if (document.activeElement !== $('m-vol')) $('m-vol').value = String(Math.round(m.volume * 100));
  $('m-auto').checked = m.withFocus;
  $('m-breaks').checked = m.duringBreaks;
  $('track-list').innerHTML = tracks.length
    ? tracks.map((t) => `<li><span class="t-name">${esc(t.name)}</span><span class="row"><span class="muted small">${sizeLabel(t.size)}</span>
        <button type="button" class="btn btn-secondary" data-remove-track="${esc(t.id)}" aria-label="Remove ${esc(t.name)}">Remove</button></span></li>`).join('')
    : '<li class="muted small">No music added yet.</li>';
  const sites = state.settings.musicSites;
  $('msite-list').innerHTML = sites.map((d) => `<li><span class="site-name">${esc(d)}</span>
    <button type="button" class="btn btn-secondary" data-remove-msite="${esc(d)}" aria-label="Stop allowing ${esc(d)}">Remove</button></li>`).join('');
  const ideas = MUSIC_SITE_SUGGESTIONS.filter((d) => !sites.includes(d));
  $('msite-suggest').innerHTML = ideas.length
    ? `<span class="muted small">Quick add:</span>${ideas.map((d) => `<button type="button" class="btn btn-ghost" data-add-msite="${d}">+ ${d}</button>`).join('')}`
    : '';
}

async function loadTracks() {
  tracks = await listTracks().catch(() => []);
  if (state) renderMusic();
}

$('sound-tiles').addEventListener('click', async (e) => {
  const id = e.target.closest('[data-sound]')?.dataset.sound;
  if (!id) return;
  if (state.music.playing === id) {
    await sendMessage({ type: 'musicStop' });
  } else if (id === 'mine' && !tracks.length) {
    $('m-files').click();
  } else {
    const res = await sendMessage({ type: 'musicPlay', sound: id });
    if (!res?.ok) $('m-file-error').textContent = res?.error || 'Could not play that sound.';
  }
});

let musicVolTimer;
$('m-vol').addEventListener('input', () => {
  clearTimeout(musicVolTimer);
  musicVolTimer = setTimeout(() => sendMessage({ type: 'musicVolume', volume: Number($('m-vol').value) / 100 }), 120);
});
$('m-auto').addEventListener('change', () => saveSettings({ music: { ...state.settings.music, withFocus: $('m-auto').checked } }));
$('m-breaks').addEventListener('change', () => saveSettings({ music: { ...state.settings.music, duringBreaks: $('m-breaks').checked } }));

$('m-files').addEventListener('change', async () => {
  $('m-file-error').textContent = '';
  const problems = [];
  for (const file of $('m-files').files) {
    try {
      await addTrack(file);
    } catch (err) {
      problems.push(err.message);
    }
  }
  $('m-files').value = '';
  if (problems.length) $('m-file-error').textContent = problems.join(' ');
  await loadTracks();
});

$('track-list').addEventListener('click', async (e) => {
  const id = e.target.closest('[data-remove-track]')?.dataset.removeTrack;
  if (!id) return;
  await removeTrack(id);
  await loadTracks();
  if (!tracks.length && state.music.playing === 'mine') await sendMessage({ type: 'musicStop' });
});

async function allowMusicSite(input) {
  $('msite-error').textContent = '';
  const domain = normalizeDomain(input);
  if (!domain) {
    $('msite-error').textContent = "That doesn't look like a website. Try something like music.youtube.com.";
    return;
  }
  if (state.settings.musicSites.includes(domain)) {
    $('msite-error').textContent = `${domain} is already allowed.`;
    return;
  }
  await saveSettings({ musicSites: [...state.settings.musicSites, domain] });
  $('msite-input').value = '';
}

$('msite-form').addEventListener('submit', (e) => {
  e.preventDefault();
  allowMusicSite($('msite-input').value);
});
$('msite-suggest').addEventListener('click', (e) => {
  const d = e.target.closest('[data-add-msite]')?.dataset.addMsite;
  if (d) allowMusicSite(d);
});
$('msite-list').addEventListener('click', async (e) => {
  const d = e.target.closest('[data-remove-msite]')?.dataset.removeMsite;
  if (d) await saveSettings({ musicSites: state.settings.musicSites.filter((x) => x !== d) });
});

loadTracks();

// ---------- timer settings ----------

const FIELDS = [
  ['s-focus', 'focusMinutes', LIMITS.minFocus, LIMITS.maxFocus],
  ['s-break', 'breakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
  ['s-long', 'longBreakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
  ['s-every', 'longBreakEvery', 2, 12],
];

function renderTimer() {
  for (const [id, key] of FIELDS) if (document.activeElement !== $(id)) $(id).value = state.settings[key];
  $('s-auto').checked = !!state.settings.autoStartBreak;
}

let savedTimer;
function flashSaved() {
  $('saved').textContent = 'Saved.';
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => ($('saved').textContent = ''), 1800);
}

for (const [id, key, lo, hi] of FIELDS) {
  $(id).addEventListener('change', async () => {
    let v = Math.round(Number($(id).value));
    if (!Number.isFinite(v)) v = state.settings[key];
    v = Math.min(hi, Math.max(lo, v));
    $(id).value = v;
    await saveSettings({ [key]: v });
    flashSaved();
  });
}
$('s-auto').addEventListener('change', async () => {
  await saveSettings({ autoStartBreak: $('s-auto').checked });
  flashSaved();
});

// ---------- data ----------

$('export').addEventListener('click', async () => {
  const data = await chrome.storage.local.get(null);
  const blob = new Blob([JSON.stringify({ app: 'Focus Garden', exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `focus-garden-${dayKey(Date.now())}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$('reset').addEventListener('click', () => $('reset-dialog').showModal());
$('reset-dialog').addEventListener('close', async () => {
  if ($('reset-dialog').returnValue === 'reset') {
    await chrome.storage.local.set({ history: [], cycle: 0, lastResult: null, coins: 0, unlocked: { seeds: [], pots: [] }, choice: { seed: 'daisy', pot: 'terracotta' }, decor: { owned: [], placed: {} } });
    seenIds = null;
    refresh();
  }
});

// ---------- removing the extension safely ----------

$('safe-uninstall').addEventListener('click', async () => {
  const res = await sendMessage({ type: 'prepareUninstall' });
  const n = res?.result?.restored || 0;
  $('uninstall-msg').textContent = n ? `Brought back ${n} napping tab${n === 1 ? '' : 's'}.` : 'No tabs were napping.';
  try {
    await chrome.management.uninstallSelf({ showConfirmDialog: true });
  } catch {
    // Cancelled: switch blocking back on if a session is running.
    await sendMessage({ type: 'cancelUninstall' });
    $('uninstall-msg').textContent += ' Focus Garden is staying. Welcome back!';
  }
});

// ---------- go ----------

chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);
refresh();
