import { loadAll, saveSettings, saveChoice, sendMessage, normalizeDomain, originsFor, LIMITS } from '../lib/store.js';
import { plantSVG, potOnlySVG, speciesName, PLANT_DEFS } from '../lib/plants.js';
import { SEEDS, POTS, levelInfo, legacyPot } from '../lib/catalog.js';
import { computeStats, lastDays, dayKey, formatMinutes, formatClock } from '../lib/stats.js';
import { coinSVG, esc } from '../lib/ui.js';
import { SQUISHIES, squishySVG, squishyById } from '../lib/squishies.js';
import { SOUNDS, soundIcon, MUSIC_SITE_SUGGESTIONS } from '../lib/sounds.js';
import { listTracks, addTrack, removeTrack } from '../lib/tracks.js';
import {
  PLOT_SIZE, MAX_PLOTS, plotsFor, plotLevel, PET_SLOT_LEVELS, petLevel, PET_BOOSTS, boostText, VARIANTS, skyPhase, skyArc,
} from '../lib/game.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

document.body.insertAdjacentHTML('afterbegin', PLANT_DEFS); // colour filters for rare blooms

let state = null;
let granted = new Set();
let daysShown = 7;
let measure = 'minutes';
let seenIds = null; // plants already shown, so only new ones pop in
let routed = false;
const openedAt = Date.now();
let celebrated = 0; // the lastResult already celebrated with a toast

// ---------- little drawings ----------

const LOCK_ICON = `<svg class="lock" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M10.5 14v-3.5a5.5 5.5 0 0 1 11 0V14" fill="none" stroke="#3b2a22" stroke-width="3.2" stroke-linecap="round"/><rect x="7" y="13.5" width="18" height="14" rx="3.5" fill="#ffd25e" stroke="#3b2a22" stroke-width="2.4"/><circle cx="16" cy="19.6" r="2.1" fill="#3b2a22"/><path d="M16 21v3" stroke="#3b2a22" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const SKY_ICON = {
  day: `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M16 3v3.5M16 25.5V29M3 16h3.5M25.5 16H29M6.8 6.8l2.5 2.5M22.7 22.7l2.5 2.5M6.8 25.2l2.5-2.5M22.7 9.3l2.5-2.5" stroke="#3b2a22" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="16" r="6.6" fill="#ffd25e" stroke="#3b2a22" stroke-width="2.4"/></svg>`,
  night: `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M19.5 4.5A11.5 11.5 0 1 0 27.5 21a9 9 0 0 1-8-16.5Z" fill="#fff4c2" stroke="#3b2a22" stroke-width="2.4" stroke-linejoin="round"/><path d="M25 5l.8 1.8 1.8.8-1.8.8L25 10.2l-.8-1.8-1.8-.8 1.8-.8Z" fill="#fff" stroke="#3b2a22" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  horizon: `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M8 22.5a8 8 0 0 1 16 0Z" fill="#ffb36b" stroke="#3b2a22" stroke-width="2.4" stroke-linejoin="round"/><path d="M4 23h24M16 6.5v4M7.3 11l2.6 2.6M24.7 11l-2.6 2.6" stroke="#3b2a22" stroke-width="2.4" stroke-linecap="round"/></svg>`,
};
const SKY_TEXT = {
  dawn: { name: 'Sunrise', note: 'Early birds get the sunshine', icon: 'horizon' },
  day: { name: 'Daytime', note: 'Sunny and growing', icon: 'day' },
  dusk: { name: 'Sunset', note: 'Golden hour in the garden', icon: 'horizon' },
  night: { name: 'Night', note: 'Plants still grow by moonlight', icon: 'night' },
};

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
  if (!routed) {
    routed = true;
    route();
  }
}

function render() {
  const stats = computeStats(state.history);
  renderHud(stats);
  renderSky();
  renderPlots(stats);
  renderPets();
  renderAction();
  renderShop();
  renderPetPanel();
  renderStickers();
  renderJournal(stats);
  renderSites();
  renderTimer();
  renderSkySetting();
  renderMusic();
  renderWelcome();
  celebrate();
}

const when = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const plantName = (h) => `${h.variant ? `${VARIANTS[h.variant].name} ` : ''}${speciesName(h.species)}`;

function dayLabel(key) {
  const today = dayKey(Date.now());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === today) return 'Today';
  if (key === dayKey(y.getTime())) return 'Yesterday';
  return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

// ---------- HUD ----------

function renderHud(stats) {
  const lvl = levelInfo(stats.grown);
  $('lvl-badge').textContent = lvl.level;
  $('level-title').textContent = lvl.title;
  $('level-fill').style.width = `${Math.round(lvl.progress * 100)}%`;
  $('level-bar').setAttribute('aria-valuenow', String(Math.round(lvl.progress * 100)));
  $('level-bar').setAttribute('aria-label', lvl.next === null
    ? `Level ${lvl.level}, the top level`
    : `Level ${lvl.level}. ${plural(lvl.toNext, 'more plant')} to level ${lvl.level + 1}`);
  $('level-next').textContent = lvl.next === null ? 'Top level!' : `${stats.grown} / ${lvl.next} plants`;

  const coins = `${coinSVG}<span>${state.coins}</span><span class="visually-hidden"> coins</span>`;
  $('coins').innerHTML = coins;
  document.querySelectorAll('[data-coins]').forEach((el) => (el.innerHTML = coins));

  // Your avatar: the plant you're growing next, in the pot you picked.
  const seed = state.choice.seed === 'surprise' ? 'daisy' : state.choice.seed;
  $('avatar').innerHTML = plantSVG({ species: seed, seed: 5, pot: state.choice.pot });

  // Red dots: things you can buy right now, or a pet slot waiting for a pet.
  const { unlocked, pets, slots } = state;
  const canBuy = SEEDS.filter((s) => !unlocked.seeds.includes(s.id) && state.coins >= s.price).length
    + POTS.filter((p) => !unlocked.pots.includes(p.id) && state.coins >= p.price).length;
  const canAdopt = SQUISHIES.filter((q) => !pets.owned.includes(q.id) && state.coins >= q.price).length;
  const freeSlot = pets.equipped.length < slots && pets.owned.some((id) => !pets.equipped.includes(id)) ? 1 : 0;
  setBadge('badge-shop', canBuy, 'you can afford');
  setBadge('badge-pets', canAdopt + freeSlot, freeSlot ? 'waiting for you' : 'you can adopt');
}

function setBadge(id, n, what) {
  $(id).hidden = !n;
  $(id).innerHTML = n ? `${n > 9 ? '9+' : n}<span class="visually-hidden"> ${what}</span>` : '';
}

// ---------- sky ----------

function renderSky() {
  const pref = state?.settings.sky || 'clock';
  const now = new Date();
  const phase = skyPhase(now, pref);
  const arc = skyArc(now, pref);
  const world = $('garden');
  world.dataset.sky = phase;
  world.style.setProperty('--arc-x', `${12 + arc * 76}%`);
  world.style.setProperty('--arc-y', `${31 - Math.sin(Math.PI * arc) * 15}%`);
  const t = SKY_TEXT[phase];
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  // The note always answers "do plants grow now?"; a sky that's pinned in Settings says so instead of the time.
  const head = pref === 'clock' ? `${t.name} · ${time}` : `Always ${pref === 'day' ? 'daytime' : 'night'}`;
  $('sky-chip').innerHTML = `${SKY_ICON[t.icon]}<span><strong>${esc(head)}</strong><small>${esc(t.note)}</small></span>`;
  $('sky-chip').title = phase === 'night'
    ? `Plants grow at night too. A plant that blooms at night has a ${VARIANTS.moonlit.chance}% chance to be Moonlit (worth ${VARIANTS.moonlit.mult}× coins).`
    : pref === 'clock' ? 'The sky follows your clock: sunrise, day, sunset and night.' : 'The sky stays this way. Change it in Settings → Garden sky.';
}

// ---------- scenery that never changes ----------

(function buildScenery() {
  let p = '';
  for (let x = 14; x < 1200; x += 46) p += `<path d="M${x} 296 V256 l9 -9 l9 9 V296Z"/>`;
  $('posts').innerHTML = p;
  const colors = ['#fff', '#ffd25e', '#ff9fb8', '#c9b3f2'];
  let d = '';
  for (let i = 0; i < 90; i++) {
    const x = (i * 173) % 1200;
    const y = 322 + ((i * 97) % 310);
    const c = colors[i % colors.length];
    d += i % 3
      ? `<path d="M${x} ${y} q3 -10 6 0 M${x + 6} ${y} q4 -8 7 1" fill="none" stroke="rgba(40,90,40,0.35)" stroke-width="2.4" stroke-linecap="round"/>`
      : `<g transform="translate(${x} ${y})"><circle r="3.4" cy="-4" fill="${c}"/><circle r="3.4" cy="4" fill="${c}"/><circle r="3.4" cx="-4" fill="${c}"/><circle r="3.4" cx="4" fill="${c}"/><circle r="2.4" fill="#ffd25e" stroke="#5a3f33" stroke-width="0.8"/></g>`;
  }
  document.querySelector('.scene .dots').innerHTML = d;
  const fly = (color) => `<svg viewBox="0 0 26 20"><path d="M13 10 C6 0 0 4 3 10 C0 16 7 19 13 10Z M13 10 C20 0 26 4 23 10 C26 16 19 19 13 10Z" fill="${color}" stroke="#5a3f33" stroke-width="1.4"/><ellipse cx="13" cy="10" rx="1.5" ry="5" fill="#5a3f33"/></svg>`;
  let amb = '';
  [['#ffb3c7', 22, 40, 0], ['#c9b3f2', 64, 34, -5], ['#ffe27a', 40, 50, -9]].forEach(([c, x, y, delay]) => {
    amb += `<span class="fly" style="left:${x}%;top:${y}%;animation-delay:${delay}s">${fly(c)}</span>`;
  });
  for (let i = 0; i < 18; i++) amb += `<span class="firefly" style="left:${(i * 37 + 9) % 95}%;top:${30 + ((i * 23) % 60)}%;animation-delay:${-(i * 0.7)}s"></span>`;
  $('ambient').innerHTML = amb;
})();

// ---------- plots ----------

function renderPlots(stats) {
  const lvl = levelInfo(stats.grown);
  const open = plotsFor(lvl.level);
  const capacity = open * PLOT_SIZE;
  const grown = state.history.filter((h) => h.status === 'grown').sort((x, y) => x.endedAt - y.endedAt);
  const growing = state.session?.kind === 'focus' ? state.session : null;
  const shown = grown.slice(-(capacity - (growing ? 1 : 0)));
  const resting = grown.length - shown.length;
  const firstRender = seenIds === null;

  const slots = shown.map((h) => {
    const name = plantName(h);
    const isNew = !firstRender && !seenIds.has(h.id);
    return `<li class="slot${isNew ? ' new' : ''}${h.variant ? ' rare' : ''}">
      <span class="plant-tip" aria-hidden="true">${esc(name)} · ${h.minutes} min · ${esc(when(h.endedAt))}</span>
      <button type="button" aria-label="${esc(`${name}, ${h.minutes} minutes, ${when(h.endedAt)}`)}">${plantSVG({ species: h.species, seed: h.seed, pot: h.pot || legacyPot(h.seed), variant: h.variant })}</button>
    </li>`;
  });
  if (growing) {
    slots.push(`<li class="slot growing" id="growing-slot"><span class="plant-tip" aria-hidden="true">Growing now…</span>
      <button type="button" aria-label="Your ${esc(speciesName(growing.species).toLowerCase())}, growing right now">${growingSVG()}</button></li>`);
  }
  const filled = slots.length;
  // Empty spots. The first one shows where your next plant will grow.
  for (let i = filled; i < capacity; i++) {
    slots.push(i === filled && !growing
      ? `<li class="slot next"><span class="next-tag" aria-hidden="true">Next</span>
          <span class="plant-tip" aria-hidden="true">Your next plant grows here</span>
          <button type="button" data-plant-here aria-label="Empty spot: your next plant grows here. Press to plant now.">${plantSVG({ species: 'none', seed: 4, pot: state.choice.pot, growth: 0, state: 'idle' })}</button></li>`
      : '<li class="slot empty"><span class="mound" aria-hidden="true"></span></li>');
  }

  const plot = (i) => {
    if (i >= open) {
      const need = plotLevel(i + 1);
      const next = i === open;
      return `<div class="plot locked${next ? ' next-up' : ''}" data-plot="${i + 1}">
        <div class="lock-sign">${LOCK_ICON}<strong>Level ${need}</strong><span>${next ? `${plural(lvl.toNext, 'more plant')}` : 'New plot'}</span></div>
        <div class="planter"></div></div>`;
    }
    const n = clamp(filled - i * PLOT_SIZE, 0, PLOT_SIZE);
    return `<div class="plot" data-plot="${i + 1}">
      <ul class="slots" aria-label="Plot ${i + 1}">${slots.slice(i * PLOT_SIZE, (i + 1) * PLOT_SIZE).join('')}</ul>
      <div class="planter"><span class="plot-tag">Plot ${i + 1} · ${n}/${PLOT_SIZE}</span></div></div>`;
  };
  let html = '';
  for (let row = 2; row >= 0; row--) html += `<div class="plot-row" data-depth="${row}">${plot(row * 2)}${plot(row * 2 + 1)}</div>`;
  $('bed').innerHTML = html;
  seenIds = new Set(grown.map((h) => h.id));

  const parts = [`${filled}/${capacity} spots filled`];
  parts.push(open < MAX_PLOTS
    ? `plot ${open + 1} opens at level ${open + 1} (${plural(lvl.toNext, 'more plant')})`
    : `all ${MAX_PLOTS} plots open`);
  if (resting) parts.push(`${plural(resting, 'older plant')} resting in your journal`);
  $('meadow-foot').textContent = parts.join(' · ');
  $('meadow-foot').title = 'Every plant you grow goes in a plot. Level up to open more plots. When they are all full, your oldest plants move to your journal to make room (nothing is lost).';
}

function growingSVG() {
  const s = state.session;
  const progress = clamp((Date.now() - s.startedAt) / (s.endsAt - s.startedAt));
  return plantSVG({ species: s.species, seed: s.seed, pot: s.pot, growth: progress, state: 'growing' });
}

$('bed').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.matches('[data-plant-here]')) {
    plantNow();
    return;
  }
  btn.animate?.([{ transform: 'translateY(0)' }, { transform: 'translateY(-14px) rotate(4deg)' }, { transform: 'translateY(0)' }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.6,1)' });
});

// ---------- pets wandering the garden ----------

const petNodes = new Map();

function renderPets() {
  const { equipped, xp } = state.pets;
  for (const [id, node] of petNodes) {
    if (equipped.includes(id)) continue;
    clearTimeout(node._walk);
    node.remove();
    petNodes.delete(id);
  }
  equipped.forEach((id, i) => {
    const sq = squishyById(id);
    const lv = petLevel(xp[id] || 0).level;
    let node = petNodes.get(id);
    if (!node) {
      node = document.createElement('button');
      node.type = 'button';
      node.className = 'pet';
      node.dataset.pet = id;
      node.innerHTML = `<span class="pet-tag" aria-hidden="true"></span><span class="pet-body">${squishySVG(id)}</span>`;
      node.style.left = `${14 + ((i * 29 + 11) % 72)}%`;
      $('pet-lane').appendChild(node);
      petNodes.set(id, node);
      node._walk = setTimeout(() => wander(node), 800 + i * 900);
    }
    node.style.setProperty('--row', String(i));
    node.setAttribute('aria-label', `${sq.name}, level ${lv}: ${boostText(id, lv)}. Press to pet it.`);
    node.querySelector('.pet-tag').innerHTML = `${esc(sq.name)} <b>Lv ${lv}</b>`;
  });
}

/** Stroll to a random spot, rest a bit, repeat. Pets stand still for people who prefer less motion. */
function wander(node) {
  clearTimeout(node._walk);
  if (reducedMotion.matches || !node.isConnected) return;
  const from = parseFloat(node.style.left) || 50;
  let to = 8 + Math.random() * 84;
  if (Math.abs(to - from) < 10) to = from < 50 ? from + 22 : from - 22;
  const ms = Math.round(Math.abs(to - from) * 150);
  node.classList.toggle('flip', to < from);
  node.classList.add('walking');
  node.style.transitionDuration = `${ms}ms`;
  node.style.left = `${to}%`;
  node._walk = setTimeout(() => {
    node.classList.remove('walking');
    node._walk = setTimeout(() => wander(node), 1800 + Math.random() * 4200);
  }, ms);
}

function squish(el) {
  el.classList.remove('squished');
  void el.offsetWidth; // restart the animation
  el.classList.add('squished');
}

$('pet-lane').addEventListener('click', (e) => {
  const node = e.target.closest('.pet');
  if (!node) return;
  squish(node);
  const id = node.dataset.pet;
  const lv = petLevel(state.pets.xp[id] || 0).level;
  let bubble = node.querySelector('.bubble');
  if (!bubble) {
    bubble = document.createElement('span');
    bubble.className = 'bubble';
    bubble.setAttribute('aria-hidden', 'true');
    node.appendChild(bubble);
  }
  bubble.innerHTML = `<strong>${esc(PET_BOOSTS[id].name)}</strong>${esc(boostText(id, lv))}`;
  bubble.classList.remove('show');
  void bubble.offsetWidth;
  bubble.classList.add('show');
  clearTimeout(bubble._hide);
  bubble._hide = setTimeout(() => bubble.classList.remove('show'), 3400);
});

// ---------- plant button and timer ----------

function renderAction() {
  const s = state.session;
  $('plant-now').hidden = !!s;
  $('change-seed').hidden = !!s;
  $('timer-chip').hidden = !s;
  if (s) {
    tickTimer();
    return;
  }
  const seed = state.choice.seed;
  const label = seed === 'surprise' ? 'Plant a surprise' : `Plant a ${speciesName(seed).toLowerCase()}`;
  $('plant-now').innerHTML = `<span class="seed-icon" aria-hidden="true">${plantSVG({ species: seed === 'surprise' ? 'daisy' : seed, seed: 9, pot: state.choice.pot })}</span>
    <span>${esc(label)} · ${state.settings.focusMinutes} min</span>`;
}

function tickTimer() {
  const s = state?.session;
  if (!s) return;
  const left = s.endsAt - Date.now();
  const done = clamp(1 - left / (s.endsAt - s.startedAt));
  const ring = $('mini-ring-fill');
  ring.style.strokeDashoffset = String(113.1 * (1 - done));
  ring.setAttribute('stroke', s.kind === 'focus' ? '#7fd08a' : '#8cc8f5');
  $('timer-chip').classList.toggle('break', s.kind !== 'focus');
  $('timer-label').textContent = s.kind === 'focus' ? `Growing your ${speciesName(s.species).toLowerCase()}` : 'Break time';
  $('timer-clock').textContent = formatClock(left);
}

async function plantNow() {
  const res = await sendMessage({ type: 'start', kind: 'focus', minutes: state.settings.focusMinutes });
  if (!res?.ok) toast(`<span>${esc(res?.error || 'Could not start a session.')}</span>`, 'bad');
}
$('plant-now').addEventListener('click', plantNow);

// ---------- panels ----------

const PANELS = ['shop', 'pets', 'stickers', 'journal', 'music', 'settings', 'welcome'];

function openPanel(id, scrollTo) {
  const dialog = $(id);
  if (!dialog) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d !== dialog && d.close());
  if (id === 'welcome' && !dialog.open) showTourPage(0);
  if (!dialog.open) dialog.showModal();
  if (location.hash !== `#${scrollTo || id}`) history.replaceState(null, '', `#${scrollTo || id}`);
  if (scrollTo) $(scrollTo)?.scrollIntoView({ block: 'start' });
}

/** Deep links (#shop, #settings, #remove, …) open the matching panel; the popup and napping page use them. */
function route() {
  const hash = location.hash.slice(1);
  if (hash === 'remove') openPanel('settings', 'remove');
  else if (PANELS.includes(hash)) openPanel(hash);
}
addEventListener('hashchange', route);

document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-open]');
  if (opener) {
    if (opener.id === 'change-seed') selectTab($('tab-seeds'));
    openPanel(opener.dataset.open);
    return;
  }
  if (e.target.closest('[data-close]')) e.target.closest('dialog')?.close();
});
$('open-settings').addEventListener('click', () => openPanel('settings'));

document.querySelectorAll('dialog').forEach((dialog) => {
  // A click on the dimmed backdrop lands on the dialog itself: close it.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const hash = location.hash.slice(1);
    if (hash === dialog.id || (dialog.id === 'settings' && hash === 'remove')) history.replaceState(null, '', location.pathname);
  });
});

// ---------- welcome ----------

let welcomeChecked = false;
let tourPage = 0;
const tourPages = [...document.querySelectorAll('.tour-page')];

/** Little scenes for the guide, drawn with the game's own plants, coins and pets. */
function tourArt() {
  const art = {
    plant: `<div class="ta-row">${plantSVG({ species: 'tulip', seed: 4, pot: 'terracotta', growth: 0.08, state: 'growing' })}<span class="ta-arrow">▶</span>${plantSVG({ species: 'sunflower', seed: 11, pot: 'pink', growth: 0.35, state: 'growing' })}</div>`,
    focus: `<div class="ta-timer">${plantSVG({ species: 'sunflower', seed: 11, pot: 'pink', growth: 0.65, state: 'growing' })}<span class="ta-clock">25:00</span></div>`,
    nap: `<div class="ta-nap"><div class="ta-site"><span class="ta-bar"><i></i><i></i><i></i></span><span class="ta-zzz">z<small>z</small><sub>z</sub></span><span class="ta-moon"></span></div><p>This can wait!</p></div>`,
    coins: `<div class="ta-row">${plantSVG({ species: 'tulip', seed: 4, pot: 'terracotta', growth: 1, state: 'grown', variant: 'golden' })}<span class="ta-coins">${coinSVG}<b>+12</b></span></div>`,
    pets: `<div class="ta-row ta-pets">${squishySVG('bunny')}${squishySVG('chick')}${squishySVG('frog')}</div>`,
  };
  tourPages.forEach((page) => { page.querySelector('.tour-art').innerHTML = art[page.dataset.art]; });
  $('tour-dots').innerHTML = tourPages.map((_, i) => `<button type="button" class="tour-dot" data-page="${i}" aria-label="Step ${i + 1}"></button>`).join('');
}
tourArt();

function showTourPage(n) {
  tourPage = Math.max(0, Math.min(tourPages.length - 1, n));
  tourPages.forEach((page, i) => { page.hidden = i !== tourPage; });
  document.querySelectorAll('.tour-dot').forEach((dot, i) => dot.setAttribute('aria-current', i === tourPage ? 'step' : 'false'));
  const last = tourPage === tourPages.length - 1;
  $('tour-back').style.visibility = tourPage === 0 ? 'hidden' : '';
  $('tour-next').textContent = last ? 'Start growing' : 'Next';
}

function renderWelcome() {
  const missing = state.settings.blocklist.filter((d) => !granted.has(d));
  $('tour-perm').hidden = missing.length === 0;
  if (welcomeChecked) return;
  welcomeChecked = true;
  // The first time the garden opens, walk through how it works.
  if (!location.hash && !state.welcomeDismissed) openPanel('welcome');
}

$('tour-back').addEventListener('click', () => showTourPage(tourPage - 1));
$('tour-next').addEventListener('click', () => {
  if (tourPage < tourPages.length - 1) showTourPage(tourPage + 1);
  else $('welcome').close();
});
$('tour-dots').addEventListener('click', (e) => {
  const dot = e.target.closest('.tour-dot');
  if (dot) showTourPage(Number(dot.dataset.page));
});
$('welcome').addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === 'ArrowRight') showTourPage(tourPage + 1);
  if (e.key === 'ArrowLeft') showTourPage(tourPage - 1);
});
$('open-help').addEventListener('click', () => openPanel('welcome'));

$('grant').addEventListener('click', async () => {
  // permissions.request must run directly inside the click, before any other await.
  const ok = await chrome.permissions.request({ origins: state.settings.blocklist.flatMap(originsFor) });
  if (ok) {
    $('welcome').close();
    toast('<span>Permission given! Blocked websites will now show your plant and timer.</span>');
  }
  refresh();
});
$('welcome').addEventListener('close', () => chrome.storage.local.set({ welcomeDismissed: true }));

// ---------- toasts ----------

function toast(html, tone = 'good') {
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.innerHTML = html;
  $('toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), 3600);
  setTimeout(() => el.remove(), 4100);
}

/** A plant that blooms (or wilts) while the garden is open gets a little celebration. */
function celebrate() {
  const r = state.lastResult;
  if (!r || r.at <= openedAt || r.at === celebrated) return;
  celebrated = r.at;
  if (r.status === 'grown') {
    const h = state.history.find((x) => x.id === r.id);
    toast(`${coinSVG}<span>Your ${esc(h ? plantName(h).toLowerCase() : 'plant')} bloomed! <strong>+${r.earned}</strong></span>`, r.variant ? `rare ${r.variant}` : 'good');
    if (r.levelUp) toast(`<span><strong>Level up!</strong> You're a ${esc(r.levelUp)}${r.newPlot ? ' · new plot open' : ''}${r.newSlot ? ' · new pet slot' : ''}</span>`, 'level');
    for (const u of r.petUps || []) toast(`<span>${esc(squishyById(u.id)?.name || 'Your pet')} reached <strong>level ${u.level}</strong>!</span>`, 'pet');
  } else if (r.status === 'wilted') {
    toast('<span>Your plant wilted. Plant another whenever you are ready.</span>', 'sad');
  }
}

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
    else if (coins >= s.price) action = `<button type="button" class="btn btn-gold" data-buy-seed="${s.id}">${coinSVG} ${s.price} · Buy</button>`;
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
    else if (coins >= p.price) action = `<button type="button" class="btn btn-gold" data-buy-pot="${p.id}">${coinSVG} ${p.price} · Buy</button>`;
    else action = lockedButton(p.price, coins);
    return `<li><div class="item ${owned ? '' : 'locked'} ${selected ? 'selected' : ''}" style="--tint:#fffaf2">
      ${potOnlySVG(p.id)}<h4>${esc(p.name)}</h4>${action}</div></li>`;
  }).join('');
}

function shopMessage(text, bad = false) {
  $('shop-msg').textContent = text;
  $('shop-msg').classList.toggle('bad', bad);
}

$('shop').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { pickSeed, pickPot, buySeed, buyPot } = b.dataset;
  if (pickSeed) {
    await saveChoice({ seed: pickSeed });
    shopMessage(`Next session will plant a ${speciesName(pickSeed).toLowerCase()}.`);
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
      toast(`<span>Unlocked <strong>${esc(name)}</strong>!</span>`);
    } else {
      shopMessage(res?.error || 'Could not buy that.', true);
    }
  }
});

function selectTab(tab) {
  for (const t of tab.parentElement.querySelectorAll('[role="tab"]')) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}
document.querySelectorAll('[role="tablist"]').forEach((list) => {
  list.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next);
    next.focus();
  });
});

// ---------- pets panel ----------

function renderPetPanel() {
  const { pets, slots, coins } = state;
  $('pet-slots').innerHTML = PET_SLOT_LEVELS.map((need, i) => {
    if (i >= slots) return `<li class="pet-slot locked">${LOCK_ICON}<span>Opens at level ${need}</span></li>`;
    const id = pets.equipped[i];
    if (!id) return `<li class="pet-slot empty"><span class="plus" aria-hidden="true">+</span><span>${pets.owned.length > pets.equipped.length ? 'Free slot: equip a pet' : 'Free slot: adopt a pet'}</span></li>`;
    const lv = petLevel(pets.xp[id] || 0).level;
    return `<li class="pet-slot filled">${squishySVG(id)}<span><strong>${esc(squishyById(id).name)}</strong> Lv ${lv}<small>${esc(boostText(id, lv))}</small></span></li>`;
  }).join('');

  $('pet-list').innerHTML = SQUISHIES.map((q) => {
    const owned = pets.owned.includes(q.id);
    const equipped = pets.equipped.includes(q.id);
    const xp = pets.xp[q.id] || 0;
    const info = petLevel(xp);
    let action;
    if (equipped) action = `<button type="button" class="btn btn-secondary" data-unequip="${q.id}">Unequip</button>`;
    else if (owned) action = `<button type="button" class="btn btn-primary" data-equip="${q.id}">Equip</button>`;
    else if (coins >= q.price) action = `<button type="button" class="btn btn-gold" data-adopt="${q.id}">${coinSVG} ${q.price} · Adopt</button>`;
    else action = lockedButton(q.price, coins);
    const xpBar = owned
      ? `<div class="pet-xp" role="img" aria-label="${info.next === null ? 'Top level' : `${xp} of ${info.next} minutes to level ${info.level + 1}`}"><span style="width:${Math.round(info.progress * 100)}%"></span><em>${info.next === null ? 'Max level' : `${xp} / ${info.next} min`}</em></div>`
      : `<p class="pet-blurb">${esc(q.blurb)}</p>`;
    return `<li><div class="item pet-card ${owned ? 'owned' : 'not-owned'} ${equipped ? 'selected' : ''}">
      ${owned ? `<span class="lv-chip">Lv ${info.level}</span>` : ''}${equipped ? '<span class="eq-chip">Helping</span>' : ''}
      ${squishySVG(q.id, q.name)}
      <h4>${esc(q.name)}</h4>
      <p class="boost"><strong>${esc(PET_BOOSTS[q.id].name)}</strong>${esc(boostText(q.id, owned ? info.level : 1))}</p>
      ${xpBar}${action}</div></li>`;
  }).join('');
}

function petMessage(text, bad = false) {
  $('pets-msg').textContent = text;
  $('pets-msg').classList.toggle('bad', bad);
}

$('pets').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { adopt, equip, unequip } = b.dataset;
  const id = adopt || equip || unequip;
  if (!id) return;
  const name = squishyById(id).name;
  if (adopt) {
    const res = await sendMessage({ type: 'buy', kind: 'pet', id });
    if (!res?.ok) return petMessage(res?.error || 'Could not adopt that pet.', true);
    petMessage(res.result.equipped ? `${name} moved into your garden and is helping already!` : `${name} moved in! Equip it when a slot is free.`);
    toast(`<span><strong>${esc(name)}</strong> joined your garden!</span>`, 'pet');
  } else {
    const res = await sendMessage({ type: 'equip', id, on: !!equip });
    if (!res?.ok) return petMessage(res?.error || 'Could not change that.', true);
    petMessage(equip ? `${name} is helping now.` : `${name} is taking a nap.`);
  }
});

// ---------- stickers ----------

function renderStickers() {
  const counts = {};
  const rare = { rainbow: 0, golden: 0, moonlit: 0 };
  for (const h of state.history) {
    if (h.status !== 'grown') continue;
    counts[h.species] = (counts[h.species] || 0) + 1;
    if (h.variant in rare) rare[h.variant] += 1;
  }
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
  $('rare-list').innerHTML = Object.entries(VARIANTS).map(([id, v]) => {
    const n = rare[id];
    const odds = id === 'moonlit' ? `${v.chance}% at night` : `${v.chance}% chance`;
    return `<li class="rare-card ${id} ${n ? 'got' : ''}">
      ${plantSVG({ species: 'tulip', seed: 31, pot: 'cream', variant: id })}
      <strong>${v.name}</strong><span>${n ? `Found ${n}` : 'Not found yet'} · ${odds}</span><span class="mult">×${v.mult} coins</span>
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
          const label = w ? `${speciesName(i.species)}, wilted after ${i.focusedMinutes} min` : `${plantName(i)}, ${i.minutes} min`;
          return `<li title="${esc(label)}">${plantSVG({ species: i.species, seed: i.seed, pot: i.pot || legacyPot(i.seed), growth: w ? 0.7 : 1, state: w ? 'wilted' : 'grown', label, variant: i.variant })}</li>`;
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

document.querySelectorAll('#journal .seg button').forEach((btn) => {
  btn.addEventListener('click', () => {
    measure = btn.dataset.measure;
    document.querySelectorAll('#journal .seg button').forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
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
        const badge = friendly ? '' : `<span class="badge" title="Still blocked, but without permission for this site Chrome shows its own error page instead of your plant.">needs permission</span>`;
        return `<li><span class="site-name">${esc(d)} ${badge}</span>
          <span class="row">${friendly ? '' : `<button type="button" class="btn btn-gold" data-allow="${esc(d)}" title="Give Focus Garden permission for ${esc(d)}, so it shows your plant and timer there instead of Chrome's error page">Give permission</button>`}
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

// ---------- sky setting ----------

function renderSkySetting() {
  document.querySelectorAll('#sky-seg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.sky === state.settings.sky)));
}
$('sky-seg').addEventListener('click', async (e) => {
  const sky = e.target.closest('[data-sky]')?.dataset.sky;
  if (!sky) return;
  await saveSettings({ sky });
  flashSaved();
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
    await chrome.storage.local.set({
      history: [], cycle: 0, lastResult: null, coins: 0,
      unlocked: { seeds: [], pots: [] }, choice: { seed: 'daisy', pot: 'terracotta' },
      pets: { owned: [], equipped: [], xp: {} }, decor: { owned: [], placed: {} },
    });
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

// ---------- full screen ----------

async function toggleFullscreen() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  else await document.documentElement.requestFullscreen?.().catch(() => {});
}
$('fullscreen').addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  $('fullscreen').setAttribute('aria-pressed', String(on));
  $('fullscreen').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  $('fullscreen').title = on ? 'Exit full screen (F)' : 'Full screen (F)';
});
addEventListener('keydown', (e) => {
  if ((e.key !== 'f' && e.key !== 'F') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  toggleFullscreen();
});

// ---------- go ----------

let skyAt = Date.now();
let growAt = Date.now();
setInterval(() => {
  if (!state) return;
  tickTimer();
  const now = Date.now();
  if (now - skyAt > 30_000) {
    skyAt = now;
    renderSky();
  }
  if (state.session?.kind === 'focus' && now - growAt > 20_000) {
    growAt = now;
    const btn = document.querySelector('#growing-slot button');
    if (btn) btn.innerHTML = growingSVG();
  }
}, 1000);

chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);
refresh();
