import { loadAll, saveSettings, saveChoice, sendMessage, reviveBackground, normalizeDomain, originsFor, LIMITS, PRESETS } from '../lib/store.js';
import { plantSVG, potOnlySVG, speciesName, PLANT_DEFS } from '../lib/plants.js';
import { SEEDS, POTS, levelInfo, legacyPot } from '../lib/catalog.js';
import { computeStats, lastDays, dayKey, formatMinutes, formatClock } from '../lib/stats.js';
import { coinSVG, draw, esc, roomiest } from '../lib/ui.js';
import { SQUISHIES, petName, squishySVG, squishyById } from '../lib/squishies.js';
import { SOUNDS, soundIcon, MUSIC_SITE_SUGGESTIONS } from '../lib/sounds.js';
import { listTracks, addTrack, removeTrack } from '../lib/tracks.js';
import { createAmbience } from '../lib/ambience.js';
import { FARM_LEVEL, NAMES, animalById, cleanName, isGrown } from '../lib/farm.js';
import { animalSVG, itemSVG, dishSVG, hiveSVG, beeSVG } from '../lib/farm-art.js';
import { initFarm, renderFarm, farmOpen, farmNews, farmShovel, gardenMood, renameAnimal } from './farm.js';
import { initKitchen, renderKitchen, nextStep, find } from './kitchen.js';
import { startVisitors, settle, greet, shoo } from './visitors.js';
import { initMoving, renderMoving } from './moving.js';
import {
  PLOT_SIZE, plotsFor, plotOpensAt, AREA_PLOTS, AREAS, areaOf, areaName, gardenSpots, isDug, PET_SLOT_LEVELS, petLevel, PET_BOOSTS, boostText,
  VARIANTS, skyPhase, skyArc, DEW_PER_DAY, dewLeft,
} from '../lib/game.js';
import { areaArt, wildSVG } from '../lib/area-art.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

document.body.insertAdjacentHTML('afterbegin', PLANT_DEFS); // colour filters for rare blooms

let state = null;
let granted = new Set();
let daysShown = 7;
let measure = 'minutes';
let seenIds = null; // plants already shown, so only new ones pop in
const popIns = new Map(); // new plants and when they started popping in
let routed = false;
const openedAt = Date.now();
let celebrated = 0; // the lastResult already celebrated with a toast
let plotEntries = []; // what's on the six spots of each open plot
let openPlots = 1;
let area = null; // the part of the garden you're in: 0 is the Meadow, 1 the Lily Pond…
let followed = null; // the session whose seed you've been taken to
let digging = false; // holding the shovel?
let sure = null; // a rare plant you tapped with the shovel: one more tap digs it up
let place = 'garden'; // where you are: 'garden', 'farm' or 'kitchen'
let bloomedAway = 0; // flowers that bloomed while you were on the farm or in the kitchen
if (['#farm', '#kitchen'].includes(location.hash)) $('garden').dataset.place = location.hash.slice(1); // no flash of the garden while loading
let zoomPlot = null; // the plot shown up close, or null for the whole garden
let dewOn = new Set(); // plants wearing a dewdrop right now
let dewToday = 0; // dewdrops you can still collect today
let soundOn = true; // garden sounds, saved as gardenSound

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

const MOVING = ['offer', 'otherGarden', 'updated']; // see background.js and moving.js

/** Another garden, or none: forget what was on screen and what the shovel could still undo. */
function lookAfresh() {
  seenIds = area = followed = null;
  digs.length = 0;
  leaveCloseup();
  if (location.hash.startsWith('#plot-')) history.replaceState(null, '', placeURL());
}

async function refresh() {
  const next = await loadAll(['welcomeDismissed', 'dew', 'gardenSound', 'arrived']);
  Object.assign(next, await chrome.storage.session.get(MOVING));
  if (state && state.history[0]?.id !== next.history[0]?.id && (state.history.length || next.arrived)) lookAfresh(); // it's a different garden
  state = next;
  soundOn = state.gardenSound !== false; // on unless you turned it off
  dewToday = dewLeft(state.dew, dayKey(Date.now()));
  if (state.session?.kind === 'focus' || !dewToday) dewOn.clear();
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
  renderCloseup();
  renderPets();
  renderFarm(state);
  renderKitchen(state);
  renderPlace();
  renderAction();
  if (state.session && $('picker').open) $('picker').close(); // you planted from the popup meanwhile
  else renderPicker();
  renderShop();
  renderPetPanel();
  renderStickers();
  renderJournal(stats);
  renderSites();
  renderTimer();
  renderSkySetting();
  renderMusic();
  renderWelcome();
  renderMoving(state, state.settings.blocklist.some((d) => !granted.has(d)));
  renderSound();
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
  world.style.setProperty('--arc-y', `${33 - Math.sin(Math.PI * arc) * 7}%`); // low enough to show its face under the notes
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
  $('decos').innerHTML = areaArt;
  let amb = '';
  for (let i = 0; i < 7; i++) amb += `<span class="petal" style="left:${8 + ((i * 41) % 84)}%;animation-delay:${-(i * 2.3)}s;animation-duration:${14 + (i % 3) * 3}s"></span>`;
  for (let i = 0; i < 18; i++) amb += `<span class="firefly" style="left:${(i * 37 + 9) % 95}%;top:${30 + ((i * 23) % 60)}%;animation-delay:${-(i * 0.7)}s"></span>`;
  $('ambient').innerHTML = amb;
})();

// ---------- plots ----------

const isPlanted = (e) => e.kind === 'plant' || e.kind === 'growing';
/** The number of the first plot where one of the spots passes the test, or 0. */
const plotWith = (test) => plotEntries.findIndex((p) => p.some(test)) + 1;
const lastArea = () => areaOf(openPlots);

/** What stands on every spot of every open plot. */
function layOutPlots(stats) {
  const growing = state.session?.kind === 'focus' ? state.session : null;
  const spots = gardenSpots(state.history, growing ? growing.startedAt : null);
  openPlots = plotsFor(stats.grown);
  const all = Array.from({ length: openPlots * PLOT_SIZE }, (_, i) => {
    if (!spots[i]) return { kind: 'empty' };
    return spots[i] === 'growing' ? { kind: 'growing' } : { kind: 'plant', h: spots[i] };
  });
  const free = all.find((e) => e.kind === 'empty');
  if (free && !growing) free.kind = 'next'; // the first free spot is where your next plant will grow
  plotEntries = Array.from({ length: openPlots }, (_, i) => all.slice(i * PLOT_SIZE, (i + 1) * PLOT_SIZE));
}

/** Which part of the garden to show: a seed's own when you plant it, at first your newest plant's, or else where you were. */
function pickArea() {
  const growing = plotWith((e) => e.kind === 'growing');
  if (growing && followed !== state.session.id) {
    followed = state.session.id;
    area = areaOf(growing);
  } else if (area === null) {
    const newest = plotEntries.flat().reduce((a, e) => (e.h && !(a?.endedAt > e.h.endedAt) ? e.h : a), null);
    area = areaOf(plotWith((e) => e.h && e.h === newest) || 1);
  }
  area = clamp(area, 0, lastArea());
}

function slotHTML(e) {
  if (e.kind === 'plant') {
    const { h } = e;
    const name = plantName(h);
    const isNew = seenIds && (!seenIds.has(h.id) || Date.now() - (popIns.get(h.id) || 0) < 900);
    const label = digging ? `Dig up your ${name.toLowerCase()}` : name;
    return `<li class="slot${isNew ? ' new' : ''}${h.variant ? ' rare' : ''}${sure === h.id ? ' sure' : ''}" data-id="${esc(h.id)}" data-spot="${esc(h.id)}">${dewOn.has(h.id) ? dewHTML(h.id) : ''}
      <span class="plant-tip" aria-hidden="true">${digging ? esc(sure === h.id ? 'Tap again to dig it up' : label) : `${esc(name)} · ${h.minutes} min · ${esc(when(h.endedAt))}<small>Right-click for a new pot</small>`}</span>
      <button type="button" data-plant="${esc(h.id)}" aria-label="${esc(`${label}, ${h.minutes} minutes, ${when(h.endedAt)}`)}">${plantSVG({ species: h.species, seed: h.seed, pot: h.pot || legacyPot(h.seed), variant: h.variant })}</button>
    </li>`;
  }
  if (e.kind === 'growing') {
    return `<li class="slot growing" id="growing-slot" data-spot="growing"><span class="plant-tip" aria-hidden="true">Growing now…</span>
      <button type="button" data-plant="growing" aria-label="Your ${esc(speciesName(state.session.species).toLowerCase())}, growing right now">${growingSVG()}</button></li>`;
  }
  if (e.kind === 'next') {
    return `<li class="slot next" data-spot="next"><span class="next-tag" aria-hidden="true">${plotWith((x) => x.h) ? 'Next' : 'Plant here'}</span>
      <span class="plant-tip" aria-hidden="true">Your next plant grows here</span>
      <button type="button" data-plant-here aria-label="Empty spot: your next plant grows here. Press to choose a flower.">${plantSVG({ species: 'none', seed: 4, pot: state.choice.pot, growth: 0, state: 'idle' })}</button></li>`;
  }
  return '<li class="slot empty"><span class="mound" aria-hidden="true"></span></li>';
}

const SPROUT_ICON = '<svg class="sprout" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><path d="M16 27 V15" fill="none" stroke="#3b2a22" stroke-width="5" stroke-linecap="round"/><path d="M16 27 V15" fill="none" stroke="#7ccf74" stroke-width="2" stroke-linecap="round"/><path d="M15.500 16 C6 17 3 11 3.500 5 C11 4 16 8 15.500 16Z M16.500 14 C16 6.500 21 2.500 28.500 4 C29 10.500 25 14.500 16.500 14Z" fill="#8be27c" stroke="#3b2a22" stroke-width="2.200" stroke-linejoin="round"/><path d="M6 27.500 C9 23 23 23 26 27.500Z" fill="#a2714f" stroke="#3b2a22" stroke-width="2.200" stroke-linejoin="round"/></svg>';

/** Where a plot isn't open yet, the garden is still wild. Only the next one to open has a sign. */
function closedHTML(n, grown, art = n) {
  const sign = n === openPlots + 1 ? `<div class="soon-sign">${SPROUT_ICON}<span><strong>Plot ${n}</strong>${plural(plotOpensAt(n) - grown, 'more plant')}</span></div>` : '';
  return `<div class="plot closed" data-closed="${n}">${wildSVG(art)}${sign}</div>`;
}

function plotHTML(n, grown) {
  if (n > openPlots) return closedHTML(n, grown);
  const list = plotEntries[n - 1];
  const k = list.filter(isPlanted).length;
  return `<div class="plot" data-plot="${n}">
    <ul class="slots" aria-label="Plot ${n}">${list.map(slotHTML).join('')}</ul>
    <div class="planter"><button type="button" class="plot-tag" data-zoom="${n}" title="Zoom in on plot ${n}" aria-label="Zoom in on plot ${n} (${k} of ${PLOT_SIZE} plants)">${MAG_ICON}Plot ${n} · ${k}/${PLOT_SIZE}</button></div></div>`;
}

function renderPlots(stats) {
  layOutPlots(stats);
  pickArea();
  $('garden').dataset.area = AREAS[area % AREAS.length].id;
  const first = area * AREA_PLOTS + 1;
  let html = '';
  // A new garden is a single plot, seen from up close. The camera moves back when the second and the third one open.
  const view = ['one', 'two'][openPlots - 1] || 'all';
  if (view === 'one') html = `<div class="patches">${closedHTML(3, stats.grown)}${closedHTML(2, stats.grown)}</div>`;
  for (let row = { one: 0, two: 1, all: 2 }[view]; row >= 0; row--) {
    html += `<div class="plot-row" data-depth="${row}">${plotHTML(first + row * 2, stats.grown)}${view === 'one' ? '' : plotHTML(first + row * 2 + 1, stats.grown)}</div>`;
  }
  const moves = $('garden').dataset.view && $('garden').dataset.view !== view && place === 'garden' && zoomPlot === null && !reducedMotion.matches;
  const before = moves && new Map([...document.querySelectorAll('#bed .plot[data-plot]')].map((el) => [el.dataset.plot, el.getBoundingClientRect()]));
  $('garden').dataset.view = view;
  draw($('bed'), html);
  if (moves) moveCamera(before);
  if (seenIds === null) seenPlants();
  renderAreas();

  const next = openPlots + 1;
  const opens = areaOf(next) > lastArea() ? areaName(areaOf(next)) : `plot ${next}`;
  $('meadow-foot').innerHTML = `<strong>${plural(plotEntries.flat().filter((e) => e.h).length, 'plant')}</strong> · ${esc(opens)} opens in ${plotOpensAt(next) - stats.grown} more`;
  $('meadow-foot').title = `Your garden never fills up: a new plot opens every ${PLOT_SIZE} plants, and a whole new part of the garden every ${PLOT_SIZE * AREA_PLOTS}. Don't want a plant? Dig it up with the shovel, and your next one grows there.`;
}

/** A plot opened and the camera moves back: every plot glides from where it was to where it is now. */
function moveCamera(before) {
  const timing = { duration: 1300, easing: 'cubic-bezier(.45, 0, .2, 1)', fill: 'backwards' };
  for (const el of document.querySelectorAll('#bed .plot')) {
    const from = before.get(el.dataset.plot);
    const to = el.getBoundingClientRect();
    if (from) el.animate([{ transformOrigin: '0 0', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width})` }, { transformOrigin: '0 0', transform: 'none' }], timing);
    else el.animate([{ opacity: 0, transform: 'translateY(24px) scale(1.3)' }, { opacity: 0, offset: 0.35 }, { opacity: 1, transform: 'none' }], timing);
  }
}

/** The sign on the fence: which part of the garden this is, with arrows to walk to the others. */
function renderAreas() {
  const last = lastArea();
  $('area-nav').hidden = !last;
  if (!last) return;
  draw($('area-sign'), `<strong>${esc(areaName(area))}</strong><small>${area + 1} of ${last + 1}</small>`);
  const growing = plotWith((e) => e.kind === 'growing');
  const goal = growing || plotWith((e) => e.kind === 'next');
  for (const [id, d] of [['area-prev', -1], ['area-next', 1]]) {
    const to = area + d;
    const btn = $(id);
    btn.disabled = to < 0 || to > last;
    if (btn.disabled) continue;
    const tag = goal && Math.sign(areaOf(goal) - area) === d ? (growing ? 'Growing' : 'Next') : '';
    btn.querySelector('.next-tag').textContent = tag;
    btn.querySelector('.next-tag').hidden = !tag;
    btn.title = areaName(to);
    btn.setAttribute('aria-label', `Walk to ${areaName(to)}${!tag ? '' : growing ? ', where your seed is growing' : ', where your next plant will grow'}`);
  }
}

/** Walk to another part of the garden. */
function showArea(to) {
  to = clamp(to, 0, lastArea());
  if (to === area) return;
  const d = Math.sign(to - area);
  const button = [$('area-prev'), $('area-next')].find((b) => b === document.activeElement);
  area = to;
  renderPlots(computeStats(state.history));
  if (button?.disabled) $(d > 0 ? 'area-prev' : 'area-next').focus({ preventScroll: true });
  settle();
  if (zoomPlot !== null || reducedMotion.matches) return;
  $('decos').style.setProperty('--from', `${d * 90}px`);
  $('bed').animate([{ opacity: 0, transform: `translateX(${d * 110}px)` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.85,.3,1)' });
}
$('area-prev').addEventListener('click', () => showArea(area - 1));
$('area-next').addEventListener('click', () => showArea(area + 1));

// On a touch screen, swipe across the plots to walk on.
let swipe = null;
$('bed').addEventListener('touchstart', (e) => { swipe = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$('bed').addEventListener('touchend', (e) => {
  if (!swipe) return;
  const dx = e.changedTouches[0].clientX - swipe[0];
  const dy = e.changedTouches[0].clientY - swipe[1];
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) showArea(area - Math.sign(dx));
});

/** Plants you've seen don't pop in again. One that blooms while you're on the farm waits until you're back. */
function seenPlants() {
  const here = new Set(state.history.filter((h) => h.status === 'grown' && !isDug(h)).map((h) => h.id));
  if (seenIds) for (const id of here) if (!seenIds.has(id)) popIns.set(id, Date.now());
  seenIds = here;
}

function growingSVG() {
  const s = state.session;
  const progress = clamp((Date.now() - s.startedAt) / (s.endsAt - s.startedAt));
  return plantSVG({ species: s.species, seed: s.seed, pot: s.pot, growth: progress, state: 'growing' });
}

$('bed').addEventListener('click', (e) => {
  const n = Number(e.target.closest('[data-closed]')?.dataset.closed);
  if (n) {
    const at = plotOpensAt(n);
    toast(`${SPROUT_ICON}<span>Plot ${n} opens when you've grown <strong>${at} plants</strong>. ${at - computeStats(state.history).grown} more to go!</span>`);
    return;
  }
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.zoom) {
    zoomTo(Number(btn.dataset.zoom));
  } else if (digging) {
    if (btn.matches('[data-plant-here]')) toast('<span>Nothing to dig up here: your next plant grows on this spot.</span>');
    else digUp(btn.dataset.plant);
  } else if (btn.matches('[data-plant-here]')) {
    openPanel('picker');
  } else {
    // Tapping a plant zooms in on its plot, and the plant says hi.
    zoomTo(Number(btn.closest('.plot').dataset.plot), btn.dataset.plant);
  }
});

// ---------- the shovel: dig up plants you don't want ----------

const SHOVEL_ICON = '<svg class="shovel-icon" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><g stroke="#3b2a22" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="M17.5 14.5 24.6 7.4" stroke-width="6.200"/><path d="M21.8 4.6 27.4 10.2" stroke-width="6.200"/><path d="M17.5 14.5 24.6 7.4" stroke="#e0a26c" stroke-width="2.200"/><path d="M21.8 4.6 27.4 10.2" stroke="#ff9fb8" stroke-width="2.200"/><path d="M12.2 11.6 20.4 19.8C20 24.6 12.6 29 4.4 27.6 3 19.4 7.4 12 12.2 11.6Z" fill="#e3ebf4" stroke-width="2.400"/><path d="M8.6 23.4 13.6 18.4" stroke="#fff" stroke-width="2.400"/></g></svg>';
const digs = []; // what you just dug up, newest last: { id, undo }

function setDigging(on) {
  if (on === digging || !state) return;
  if (on && !plotWith((e) => e.h)) {
    toast('<span>Nothing to dig up yet. Grow your first plant!</span>');
    return;
  }
  const inBar = $('action-bar').contains(document.activeElement);
  digging = on;
  sure = null;
  $('garden').classList.toggle('digging', on);
  renderAction();
  renderPlots(computeStats(state.history));
  settle();
  if (inBar) $(on ? 'dig-done' : 'shovel').focus({ preventScroll: true });
}

/** One tap digs a plant up. A rare one needs a second tap, so you can't lose it by accident. */
async function digUp(id) {
  const h = state.history.find((x) => x.id === id);
  if (!h) {
    toast('<span>That one is still growing! Let it bloom first.</span>');
    return;
  }
  const spot = (zoomPlot === null ? $('bed') : $('cu-plants')).querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (h.variant && sure !== id) {
    sure = id;
    toast(`<span>That's a <strong>${esc(VARIANTS[h.variant].name)}</strong> one! Tap it again if you really want to dig it up.</span>`, `ask rare ${h.variant}`);
    renderPlots(computeStats(state.history));
    settle();
    return;
  }
  sure = null;
  shoo(id);
  const plant = spot?.querySelector('.plant');
  const [art, box] = [plant?.outerHTML, plant?.getBoundingClientRect()];
  const at = [...document.querySelectorAll('#bed [data-plant]')].findIndex((b) => b === document.activeElement);
  const res = await sendMessage({ type: 'digUp', id });
  if (!res?.ok) {
    toast(`<span>${esc(res?.error || 'Could not dig that up.')}</span>`, 'bad');
    return;
  }
  ambience.dig();
  document.querySelector('.toast.ask')?.remove();
  if (box) popOut(art, box);
  dewOn.delete(id);
  digs.push({ id, undo: res.result });
  toast(`${SHOVEL_ICON}<span>Dug up your ${esc(plantName(h).toLowerCase())}. ${res.result.compost ? '<strong>+1 compost</strong> for the farm!' : 'It stays in your journal.'}</span>`, 'soil', { button: 'Undo', action: undoDig });
  await refresh();
  if (digging && !plotWith((e) => e.h)) setDigging(false);
  else if (at >= 0) { // keyboard: on to the next plant
    const left = document.querySelectorAll('#bed [data-plant]');
    (left[Math.min(at, left.length - 1)] || $('dig-done')).focus({ preventScroll: true });
  }
}

/** The plant pops out of the ground and tumbles away with a few crumbs of soil. */
function popOut(art, box) {
  if (reducedMotion.matches) return;
  const world = $('garden').getBoundingClientRect();
  const el = document.createElement('span');
  el.className = 'dug';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `left:${box.x - world.x}px;top:${box.y - world.y}px;width:${box.width}px;height:${box.height}px;--side:${Math.random() < 0.5 ? -1 : 1}`;
  el.innerHTML = art + Array.from({ length: 8 }, () => `<i style="--x:${(Math.random() - 0.5) * 110}px;--y:${-26 - Math.random() * 46}px"></i>`).join('');
  $('garden').appendChild(el);
  setTimeout(() => el.remove(), 950);
}

async function putBack(id, undo) {
  const res = await sendMessage({ type: 'putBack', id, undo });
  if (!res?.ok) {
    toast(`<span>${esc(res?.error || 'Could not put that back.')}</span>`, 'bad');
    return;
  }
  ambience.pop();
  await refresh();
  const h = state.history.find((x) => x.id === id);
  toast(`<span>Your ${esc(plantName(h).toLowerCase())} is back in the garden!</span>`);
}

function undoDig() {
  const last = digs.pop();
  if (last) putBack(last.id, last.undo);
}

$('shovel').innerHTML = SHOVEL_ICON;
$('dig-text').insertAdjacentHTML('beforebegin', SHOVEL_ICON);
$('shovel').addEventListener('click', () => setDigging(true));
$('dig-done').addEventListener('click', () => setDigging(false));

// ---------- close-up: zoom in on one plot ----------

const MAG_ICON = '<svg class="mag" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="13.5" cy="13.5" r="8.5" fill="#fff" stroke="#3b2a22" stroke-width="3.4"/><path d="M20 20l7 7" stroke="#3b2a22" stroke-width="3.8" stroke-linecap="round"/></svg>';

function cuSlot(e, i) {
  if (e.kind === 'plant') {
    const { h } = e;
    const name = plantName(h);
    const rare = h.variant ? `<em class="cu-rare ${h.variant}">${esc(VARIANTS[h.variant].name)} · ×${VARIANTS[h.variant].mult} coins</em>` : '';
    return `<li class="cu-slot${h.variant ? ' rare' : ''}" data-id="${esc(h.id)}" data-spot="${esc(h.id)}" style="--i:${i}">${dewOn.has(h.id) ? dewHTML(h.id) : ''}
      <button type="button" class="cu-plant" aria-label="${esc(`${name}: ${h.minutes} minutes of focus on ${when(h.endedAt)}. Say hi`)}">${plantSVG({ species: h.species, seed: h.seed, pot: h.pot || legacyPot(h.seed), variant: h.variant })}</button>
      <div class="cu-card"><strong>${esc(name)}</strong><span>${h.minutes} min focus · ${esc(when(h.endedAt))}</span>${rare}
        <button type="button" class="cu-dig cu-pot" data-repot="${esc(h.id)}" title="Change its pot (or right-click the plant)" aria-label="Change the pot of your ${esc(name.toLowerCase())}">${potOnlySVG(h.pot || legacyPot(h.seed))}</button>
        <button type="button" class="cu-dig" data-dig="${esc(h.id)}" title="Dig it up" aria-label="Dig up your ${esc(name.toLowerCase())}">${SHOVEL_ICON}</button></div></li>`;
  }
  if (e.kind === 'growing') {
    const left = Math.max(1, Math.ceil((state.session.endsAt - Date.now()) / 60000));
    return `<li class="cu-slot growing" data-id="growing" data-spot="growing" style="--i:${i}">
      <button type="button" class="cu-plant" aria-label="Your ${esc(speciesName(state.session.species).toLowerCase())}, growing right now">${growingSVG()}</button>
      <div class="cu-card"><strong>Growing now</strong><span>${plural(left, 'minute')} to go</span></div></li>`;
  }
  if (e.kind === 'next') {
    return `<li class="cu-slot next" data-spot="next" style="--i:${i}">
      <button type="button" class="cu-plant" data-plant-here aria-label="Empty spot: choose a flower to plant here">${plantSVG({ species: 'none', seed: 4, pot: state.choice.pot, growth: 0, state: 'idle' })}</button>
      <div class="cu-card"><strong>Next spot</strong><span>Your next plant grows here</span></div></li>`;
  }
  return `<li class="cu-slot empty" style="--i:${i}"><span class="mound" aria-hidden="true"></span><div class="cu-card"><strong>Empty</strong><span>Waiting for a plant</span></div></li>`;
}

function renderCloseup() {
  if (zoomPlot === null) return;
  zoomPlot = clamp(zoomPlot, 1, openPlots);
  const list = plotEntries[zoomPlot - 1] || [];
  $('cu-title').textContent = `Plot ${zoomPlot}`;
  $('cu-count').textContent = `${list.filter(isPlanted).length}/${PLOT_SIZE} plants`;
  draw($('cu-plants'), list.map(cuSlot).join(''));
  $('cu-prev').hidden = $('cu-next').hidden = openPlots < 2;
  const pets = state.pets.equipped;
  const farmPets = state.farm.animals.filter((a) => a.pet).map((a) => animalSVG(a.kind, { baby: !isGrown(a) }));
  $('cu-pets').innerHTML = [...farmPets, ...pets.map((id) => squishySVG(id))].slice(0, 3).map((art, i) => `<span class="cu-pet" style="--n:${i}">${art}</span>`).join('');
}

function plotRect(n) {
  return document.querySelector(`#bed .plot[data-plot="${n}"]`)?.getBoundingClientRect();
}

/** Fly the close-up between a plot in the garden and the middle of the screen, like a camera. */
function flyStage(n, reverse) {
  const src = plotRect(n);
  const stage = $('cu-stage');
  if (!src || reducedMotion.matches) return Promise.resolve();
  const dst = stage.getBoundingClientRect();
  const s = src.width / dst.width;
  const dx = src.x + src.width / 2 - (dst.x + dst.width / 2);
  const dy = src.y + src.height / 2 - (dst.y + dst.height / 2);
  const frames = [{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.3 }, { transform: 'none', opacity: 1 }];
  const anim = stage.animate(reverse ? frames.reverse() : frames, { duration: reverse ? 320 : 460, easing: reverse ? 'ease-in' : 'cubic-bezier(.2,.9,.25,1.08)' });
  return anim.finished.catch(() => {});
}

async function zoomTo(n, spotId) {
  if (place !== 'garden') goTo('garden', { push: false, instant: true });
  setDigging(false);
  const first = zoomPlot === null;
  zoomPlot = clamp(n, 1, openPlots);
  showArea(areaOf(zoomPlot)); // so the camera has a plot to come from, and to go back to
  slideIn();
  renderCloseup();
  $('closeup').hidden = false;
  $('garden').classList.add('zoomed');
  settle();
  if (location.hash !== `#plot-${zoomPlot}`) history.replaceState(null, '', `#plot-${zoomPlot}`);
  if (first) {
    $('cu-out').focus({ preventScroll: true });
    await flyStage(zoomPlot);
  }
  if (spotId) {
    const li = $('cu-plants').querySelector(`[data-id="${CSS.escape(spotId)}"]`);
    if (li) {
      li.querySelector('.cu-plant')?.focus({ preventScroll: true });
      sayHi(li);
    }
  }
}

/** Leave the close-up at once, without the flight back. */
function leaveCloseup() {
  zoomPlot = null;
  $('closeup').hidden = true;
  $('garden').classList.remove('zoomed');
}

async function zoomOut() {
  if (zoomPlot === null) return;
  const n = zoomPlot;
  $('garden').classList.remove('zoomed');
  await flyStage(n, true);
  zoomPlot = null;
  $('closeup').hidden = true;
  settle();
  if (location.hash.startsWith('#plot-')) history.replaceState(null, '', placeURL());
  document.querySelector(`#bed .plot[data-plot="${n}"] .plot-tag`)?.focus({ preventScroll: true });
}

/** The plants in the close-up pop up one after another when you arrive, but not when something changes later. */
let sliding;
function slideIn() {
  $('cu-plants').classList.add('enter');
  clearTimeout(sliding);
  sliding = setTimeout(() => $('cu-plants').classList.remove('enter'), 800);
}

function stepPlot(d) {
  if (zoomPlot === null || openPlots < 2) return;
  zoomPlot = ((zoomPlot - 1 + d + openPlots) % openPlots) + 1;
  showArea(areaOf(zoomPlot));
  slideIn();
  renderCloseup();
  settle();
  history.replaceState(null, '', `#plot-${zoomPlot}`);
  if (!reducedMotion.matches) $('cu-plants').animate([{ opacity: 0, transform: `translateX(${d * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
}

/** The plot with the newest plant around here: where the "zoom in" button and the Z key take you. */
function newestPlot() {
  let best = area * AREA_PLOTS + 1;
  let at = 0;
  for (let n = best; n <= Math.min(openPlots, (area + 1) * AREA_PLOTS); n++) {
    for (const e of plotEntries[n - 1]) {
      const t = e.kind === 'growing' ? Infinity : e.h?.endedAt || 0;
      if (t > at) [best, at] = [n, t];
    }
  }
  return best;
}

$('zoom-in').addEventListener('click', () => (zoomPlot === null ? zoomTo(newestPlot()) : zoomOut()));
$('cu-out').addEventListener('click', zoomOut);
$('cu-prev').addEventListener('click', () => stepPlot(-1));
$('cu-next').addEventListener('click', () => stepPlot(1));
$('cu-plants').addEventListener('click', (e) => {
  const tool = e.target.closest('.cu-dig');
  if (tool) {
    if (tool.dataset.dig) digUp(tool.dataset.dig);
    else openPotMenu(tool.dataset.repot);
    return;
  }
  const btn = e.target.closest('.cu-plant');
  if (!btn) return;
  if (btn.matches('[data-plant-here]')) openPanel('picker');
  else sayHi(btn.closest('.cu-slot'));
});

addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && place === 'garden' && digs.length) {
    e.preventDefault();
    undoDig();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const spot = { 1: 'garden', 2: 'farm', 3: 'kitchen' }[e.key];
  if (spot && !e.repeat) {
    e.preventDefault();
    goTo(spot);
  } else if (place === 'garden' && (e.key === 'p' || e.key === 'P') && !e.repeat) {
    e.preventDefault();
    openPanel('picker');
  } else if (place === 'garden' && (e.key === 'z' || e.key === 'Z')) {
    e.preventDefault();
    if (zoomPlot === null) zoomTo(newestPlot());
    else zoomOut();
  } else if ((e.key === 'd' || e.key === 'D') && !e.repeat && zoomPlot === null && place !== 'kitchen') {
    e.preventDefault();
    if (place === 'farm') farmShovel();
    else setDigging(!digging);
  } else if (e.key === 'Escape' && (zoomPlot !== null || digging)) {
    e.preventDefault();
    if (digging) setDigging(false);
    else zoomOut();
  } else if (place === 'garden' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const d = e.key === 'ArrowLeft' ? -1 : 1;
    e.preventDefault();
    if (zoomPlot === null) showArea(area + d);
    else stepPlot(d);
  }
});

// Scroll up over a plot to zoom in, scroll down to zoom back out.
let wheelAt = 0;
addEventListener('wheel', (e) => {
  if (place !== 'garden' || e.ctrlKey || document.querySelector('dialog[open]') || Date.now() - wheelAt < 700) return;
  if (zoomPlot === null && e.deltaY < 0) {
    const plot = e.target.closest?.('#bed .plot:not(.closed)');
    if (!plot) return;
    wheelAt = Date.now();
    zoomTo(Number(plot.dataset.plot));
  } else if (zoomPlot !== null && e.deltaY > 0 && e.target.closest?.('#closeup')) {
    wheelAt = Date.now();
    zoomOut();
  }
}, { passive: true });

// ---------- plants that say hi ----------

const CHATTER = {
  daisy: ['He loves me… he loves me lots!', 'I count my petals while you work.'],
  tulip: ['Tulips together!', 'I stood up straight the whole time.'],
  poppy: ['Pop! I\'m open!', 'I kept my head down, just like you.'],
  sunflower: ['I followed your focus like the sun.', 'Bright idea: one more session?'],
  lavender: ['Breathe in… and out…', 'Mmm. Smells like calm.'],
  cactus: ['Low water, high focus.', 'Sharp work today.'],
  fern: ['Fern-tastic focus!', 'I unrolled one leaf a minute.'],
  bluebell: ['Ding ding! You finished!', 'I practised my ringing the whole time.'],
  succulent: ['No rush. We got there.', 'I saved some water for later.'],
  toadstool: ['There\'s room for one more under my cap!', 'I had a fun-gal time!'],
  strawberry: ['Berry good session!', 'Sweet work.'],
  rose: ['I took my time, and it was worth it.', 'A rose for your hard work!'],
  bamboo: ['I shot up while you weren\'t looking.', 'Tall goals, small steps.'],
  blossom: ['Petals for your patience.', 'I only bloom when you focus.'],
  pineapple: ['I wore my crown just for your session.', 'You did it! Tropical dance!'],
  lemon: ['Zesty work today!', 'Lemonade break? You earned it.'],
  flytrap: ['Nom nom. That was a notification.', 'I ate three distractions. Delicious!'],
  bonsai: ['Big trees are just impatient.', 'One quiet minute at a time.'],
  startree: ['I saved a star for you.', 'Make a wish! I\'ll hold it.'],
};
// What a plant says while somebody is sitting on it.
const VISITOR_CHATTER = {
  butterfly: ['Shh… a butterfly picked me!', 'Hee hee, it tickles!', 'Do you think it likes my petals?'],
  bee: ['Bzz! Somebody loves my nectar.', 'One honey, coming right up!'],
  ladybug: ['A ladybug! That\'s good luck.', 'Seven spots. I counted twice.'],
  bird: ['A little bird told me you did great.', 'Tweet! I have a visitor.'],
  firefly: ['My own little night light!', 'Look, I glow in the dark!'],
  owl: ['Whooo is sitting on me?', 'The owl says: early bedtime.'],
};
const RARE_CHATTER = { golden: 'I feel like a million coins!', rainbow: 'Did you see my colors?!', moonlit: 'I bloomed under the moon.' };

function lineFor(id) {
  if (id === 'growing') return ['Shh… I\'m growing!', 'Keep going, I\'m almost there!', 'Every minute makes me taller.'][Math.floor(Math.random() * 3)];
  const h = state.history.find((x) => x.id === id);
  if (!h) return 'Hi!';
  const lines = [...(CHATTER[h.species] || []), `I grew in ${h.minutes} minutes of focus.`, 'Thanks for focusing with me!', `We met on ${when(h.endedAt)}.`];
  if (h.variant) lines.push(RARE_CHATTER[h.variant], RARE_CHATTER[h.variant]);
  return lines[Math.floor(Math.random() * lines.length)];
}

/** A plant wiggles, sends up little hearts and says something. */
function sayHi(li, line) {
  if (!li?.dataset.spot) return;
  const visitor = !line && greet(li.dataset.id);
  const plant = li.querySelector('.plant');
  plant?.classList.remove('tickled');
  void plant?.offsetWidth;
  plant?.classList.add('tickled');
  li.querySelector('.say')?.remove();
  const say = document.createElement('span');
  say.className = 'say';
  say.setAttribute('role', 'status');
  say.textContent = line || (visitor ? pickLine(VISITOR_CHATTER[visitor]) : lineFor(li.dataset.id));
  const guest = li.querySelector('.visitor')?.getBoundingClientRect();
  if (guest) { // the bubble goes above whoever sits there
    const box = li.getBoundingClientRect();
    say.style.setProperty('--over', `${Math.round(((box.bottom - guest.top) * li.offsetHeight) / box.height) + 10}px`);
  }
  li.appendChild(say);
  setTimeout(() => say.remove(), 3200);
  ambience.chime();
  floatHearts(li, 4);
}

function floatHearts(li, n) {
  if (reducedMotion.matches) return;
  for (let k = 0; k < n; k++) {
    const heart = document.createElement('span');
    heart.className = 'heart';
    heart.setAttribute('aria-hidden', 'true');
    heart.style.setProperty('--x', `${(Math.random() - 0.5) * 70}px`);
    heart.style.animationDelay = `${k * 0.12}s`;
    heart.innerHTML = '<svg viewBox="0 0 20 18"><path d="M10 17 C2 11 0 7 2.5 3.8 C4.8 1 8.4 1.8 10 4.6 C11.6 1.8 15.2 1 17.5 3.8 C20 7 18 11 10 17Z" fill="#ff8fb0" stroke="#3b2a22" stroke-width="1.6"/></svg>';
    heart.addEventListener('animationend', () => heart.remove());
    li.appendChild(heart);
  }
}

// ---------- right-click a plant to switch its pot ----------

const POT_CHATTER = ['Ooh, fancy!', 'It fits perfectly!', 'I feel brand new!', 'Do I look cute in this?', 'Best pot ever!'];
/** What stands on a spot, in the close-up or else in the garden: a plant, the one that's growing or the pot for your next one. */
const spotOf = (id) => (zoomPlot === null ? $('bed') : $('cu-plants')).querySelector(`[data-spot="${CSS.escape(id)}"]`);

function openPotMenu(id) {
  const li = spotOf(id);
  const plant = state.history.find((h) => h.id === id);
  const pot = id === 'next' ? state.choice.pot : id === 'growing' ? state.session?.pot : plant && (plant.pot || legacyPot(plant.seed));
  if (!li || !pot) return;
  const menu = $('pot-menu');
  const name = id === 'next' ? 'your next plant' : `your ${(plant ? plantName(plant) : speciesName(state.session.species)).toLowerCase()}`;
  const mine = POTS.filter((p) => state.unlocked.pots.includes(p.id));
  const more = POTS.length - mine.length;
  const n = mine.length + (more ? 1 : 0);
  menu.dataset.for = id;
  menu.style.setProperty('--cols', String(n > 5 ? Math.ceil(n / 2) : n));
  menu.setAttribute('aria-label', `A pot for ${name}`);
  menu.innerHTML = `<strong>A pot for ${esc(name)}</strong><div class="pot-row">${mine.map((p) => `<button type="button" class="pick-pot" data-pot="${p.id}" aria-pressed="${p.id === pot}" title="${esc(p.name)}" aria-label="${esc(p.name)} pot">${potOnlySVG(p.id)}</button>`).join('')}
    ${more ? `<button type="button" class="pick-pot more" data-more-pots title="${more} more in the shop" aria-label="${more} more pots in the shop"><b>+${more}</b></button>` : ''}</div>`;
  menu.showPopover();
  // Under the plant if there's room, or else above it.
  const at = li.querySelector('.plant').getBoundingClientRect();
  const [w, h] = [menu.offsetWidth, menu.offsetHeight];
  const x = clamp(at.x + at.width / 2 - w / 2, 10, innerWidth - w - 10);
  const under = at.bottom + 14 + h < innerHeight - 10;
  menu.classList.toggle('above', !under);
  menu.style.left = `${x}px`;
  menu.style.top = `${under ? at.bottom + 14 : Math.max(10, at.top - h - 14)}px`;
  menu.style.setProperty('--tip', `${clamp(at.x + at.width / 2 - x, 26, w - 26)}px`);
  menu.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

for (const list of [$('bed'), $('cu-plants')]) {
  list.addEventListener('contextmenu', (e) => {
    const id = e.target.closest('[data-spot]')?.dataset.spot;
    if (!id || digging) return;
    e.preventDefault();
    openPotMenu(id);
  });
}

$('pot-menu').addEventListener('click', async (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  const id = $('pot-menu').dataset.for;
  const { pot } = button.dataset;
  $('pot-menu').hidePopover();
  if (!pot) {
    openPanel('shop');
    selectTab($('tab-pots'));
    return;
  }
  if (button.getAttribute('aria-pressed') === 'true') return;
  if (id === 'next') await saveChoice({ pot });
  else {
    const res = await sendMessage({ type: 'repot', id, pot });
    if (!res?.ok) {
      toast(`<span>${esc(res?.error || 'That pot did not fit.')}</span>`, 'bad');
      return;
    }
  }
  ambience.pop();
  await refresh();
  const li = spotOf(id);
  li?.querySelector(zoomPlot === null ? '[data-plant], [data-plant-here]' : '.cu-plant')?.focus({ preventScroll: true });
  if (id !== 'next') sayHi(li, pickLine(POT_CHATTER));
});

// ---------- dewdrops: a little bonus between sessions ----------

const dewHTML = (id) => `<button type="button" class="dew" data-dew="${esc(id)}" aria-label="Dewdrop: collect 1 coin" title="A dewdrop! Tap it for 1 coin (up to ${DEW_PER_DAY} a day)"><svg viewBox="0 0 20 26" aria-hidden="true" focusable="false"><path d="M10 1.5 C10 1.5 2 11 2 16.5 a8 8 0 0 0 16 0 C18 11 10 1.5 10 1.5Z" fill="#c4ecff" stroke="#3b2a22" stroke-width="2" stroke-linejoin="round"/><ellipse cx="7" cy="15.5" rx="2" ry="3.2" fill="#fff" opacity="0.9"/></svg></button>`;

function spawnDew() {
  if (!state || place !== 'garden' || state.session?.kind === 'focus' || document.hidden || dewOn.size >= Math.min(2, dewToday)) return;
  const ids = [...document.querySelectorAll('#bed .slot[data-id]')].map((li) => li.dataset.id).filter((id) => !dewOn.has(id));
  if (!ids.length) return;
  const id = ids[Math.floor(Math.random() * ids.length)];
  dewOn.add(id);
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach((li) => li.insertAdjacentHTML('afterbegin', dewHTML(id)));
}

document.addEventListener('click', async (e) => {
  const drop = e.target.closest('.dew');
  if (!drop) return;
  e.stopPropagation();
  if (drop.disabled) return;
  const id = drop.dataset.dew;
  document.querySelectorAll(`.dew[data-dew="${CSS.escape(id)}"]`).forEach((d) => { d.disabled = true; d.classList.add('popped'); });
  dewOn.delete(id);
  ambience.pop();
  const res = await sendMessage({ type: 'collectDew' });
  if (res?.ok) {
    dewToday = res.result.left;
    toast(`${coinSVG}<span><strong>+1 coin</strong> from a dewdrop · ${dewToday ? `${dewToday} more today` : 'that was the last one today'}</span>`);
  } else {
    toast(`<span>${esc(res?.error || 'That dewdrop dried up.')}</span>`, 'bad');
  }
  setTimeout(() => document.querySelectorAll(`.dew[data-dew="${CSS.escape(id)}"]`).forEach((d) => d.remove()), 400);
}, true);

// ---------- little visitors ----------

startVisitors({
  species: (id) => state.history.find((h) => h.id === id)?.species,
  plants: () => plotEntries.flat().filter((e) => e.h).length,
  hive: () => farmOpen(state),
  chirp: () => ambience.chirp(),
  reduced: reducedMotion,
});

function shootingStar() {
  if (!state || place === 'kitchen' || $('garden').dataset.sky !== 'night' || reducedMotion.matches || document.hidden) return;
  const el = document.createElement('span');
  el.className = 'shooting-star';
  el.style.left = `${15 + Math.random() * 60}%`;
  el.style.top = `${4 + Math.random() * 18}%`;
  el.addEventListener('animationend', () => el.remove());
  $('ambient').appendChild(el);
}

// Pets chat to themselves now and then.
function petEmote() {
  if (!state || place !== 'garden' || reducedMotion.matches || document.hidden) return;
  const nodes = [...document.querySelectorAll(zoomPlot === null ? '#pet-lane .pet' : '#cu-pets .cu-pet')];
  const node = nodes[Math.floor(Math.random() * nodes.length)];
  if (!node || node.querySelector('.bubble.show, .emote')) return;
  const night = $('garden').dataset.sky === 'night';
  const picks = night ? ['z z', '♥', '✧', '☾'] : ['♥', '♪', '✿', '!', '★', '♪ ♪'];
  const emote = document.createElement('span');
  emote.className = 'emote';
  emote.setAttribute('aria-hidden', 'true');
  emote.textContent = picks[Math.floor(Math.random() * picks.length)];
  emote.addEventListener('animationend', () => emote.remove());
  node.appendChild(emote);
  squish(node);
}

// ---------- the beehive ----------

$('hive').innerHTML = `${hiveSVG}<i>${beeSVG}</i>`; // the other bees are out visiting your flowers
$('hive').addEventListener('click', () => {
  const honey = state.farm.pantry.honey || 0;
  squish($('hive'));
  ambience.buzz();
  toast(`${itemSVG('honey')}<span>Every flower you grow gives the kitchen <strong>1 honey</strong>. You have ${honey}.</span>`);
});

// ---------- pets wandering the garden ----------

const petNodes = new Map();
/** Where the other pets are standing, or walking to. */
const petSpots = (node) => [...petNodes.values()].filter((x) => x !== node).map((x) => parseFloat(x.style.left));
const startSpot = () => `${roomiest([25, 54, 83, 40, 69, 11], petSpots())}%`;

function renderPets() {
  const { equipped, xp } = state.pets;
  const farmPets = farmOpen(state) ? state.farm.animals.filter((a) => a.pet) : [];
  for (const [id, node] of petNodes) {
    if (equipped.includes(id) || farmPets.some((a) => `farm-${a.id}` === id)) continue;
    clearTimeout(node._walk);
    node.remove();
    petNodes.delete(id);
  }
  equipped.forEach((id, i) => {
    const name = petName(state.pets, id);
    const lv = petLevel(xp[id] || 0).level;
    let node = petNodes.get(id);
    if (!node) {
      node = document.createElement('button');
      node.type = 'button';
      node.className = 'pet';
      node.dataset.pet = id;
      node.title = 'Click to pet, right-click to rename';
      node.innerHTML = `<span class="pet-tag" aria-hidden="true"></span><span class="pet-body">${squishySVG(id)}</span>`;
      node.style.left = startSpot();
      $('pet-lane').appendChild(node);
      petNodes.set(id, node);
      node._walk = setTimeout(() => wander(node), 800 + i * 900);
    }
    node.style.setProperty('--row', String(i));
    node.setAttribute('aria-label', `${name}, level ${lv}: ${boostText(id, lv)}. Press to pet it.`);
    node.querySelector('.pet-tag').innerHTML = `${esc(name)} <b>Lv ${lv}</b>`;
  });
  // Farm animals you kept as pets live on the lawn too.
  farmPets.forEach((a, i) => {
    const key = `farm-${a.id}`;
    let node = petNodes.get(key);
    if (!node) {
      node = document.createElement('button');
      node.type = 'button';
      node.className = 'pet farm-pet';
      node.dataset.farmPet = a.id;
      node.title = 'Click to pet, right-click to rename';
      node.innerHTML = '<span class="pet-tag" aria-hidden="true"></span><span class="pet-body"></span>';
      node.style.left = startSpot();
      $('pet-lane').appendChild(node);
      petNodes.set(key, node);
      node._walk = setTimeout(() => wander(node), 1200 + i * 1100);
    }
    const look = `${a.kind}${isGrown(a)}`;
    if (node.dataset.look !== look) {
      node.dataset.look = look;
      node.querySelector('.pet-body').innerHTML = animalSVG(a.kind, { baby: !isGrown(a) });
    }
    node.style.setProperty('--row', String(i));
    node.setAttribute('aria-label', `${a.name}, your pet ${animalById(a.kind).name.toLowerCase()}. Press to pet it.`);
    node.querySelector('.pet-tag').textContent = a.name;
  });
}

/** Stroll to a random spot with some room, rest a bit, repeat. Pets stand still for people who prefer less motion. */
function wander(node) {
  clearTimeout(node._walk);
  if (reducedMotion.matches || !node.isConnected) return;
  const from = parseFloat(node.style.left) || 50;
  const to = roomiest(Array.from({ length: 4 }, () => {
    const x = 8 + Math.random() * 84;
    return Math.abs(x - from) < 10 ? (from < 50 ? from + 22 : from - 22) : x;
  }), petSpots(node));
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

const FARM_CHATTER = {
  chicken: ['Bawk! You did great today.', 'Cluck if you love carrots!'],
  fish: ['Blub blub! *happy splash*', 'My tub is the best tub.'],
  cow: ['Moo-velous focus!', 'Got a snack? Moo?'],
  sheep: ['Baa-rilliant work!', 'I am 90% fluff.'],
  pig: ['Oink! I found a nice smell.', 'Mud bath later?'],
};
const pickLine = (list) => list[Math.floor(Math.random() * list.length)];

function squish(el) {
  el.classList.remove('squished');
  void el.offsetWidth; // restart the animation
  el.classList.add('squished');
}

$('pet-lane').addEventListener('click', (e) => {
  const node = e.target.closest('.pet');
  if (!node) return;
  squish(node);
  const farmPet = state.farm.animals.find((a) => a.id === node.dataset.farmPet);
  const id = node.dataset.pet;
  const lv = id ? petLevel(state.pets.xp[id] || 0).level : 0;
  if (farmPet) {
    petSays(node, farmPet.name, pickLine(FARM_CHATTER[farmPet.kind]));
    ambience.call(farmPet.kind, { baby: !isGrown(farmPet), soft: true });
  } else {
    petSays(node, PET_BOOSTS[id].name, boostText(id, lv));
  }
});

function petSays(node, title, text) {
  let bubble = node.querySelector('.bubble');
  if (!bubble) {
    bubble = document.createElement('span');
    bubble.className = 'bubble';
    bubble.setAttribute('aria-hidden', 'true');
    node.appendChild(bubble);
  }
  bubble.innerHTML = `<strong>${esc(title)}</strong>${esc(text)}`;
  // Near the edge the bubble moves over, so the buttons there don't cover it.
  const at = node.getBoundingClientRect();
  const mid = at.x + at.width / 2;
  const room = bubble.offsetWidth / 2 + 10;
  bubble.style.setProperty('--over', `${Math.round(clamp(mid, room + 100, innerWidth - room - 100) - mid)}px`);
  bubble.classList.remove('show');
  void bubble.offsetWidth;
  bubble.classList.add('show');
  clearTimeout(bubble._hide);
  bubble._hide = setTimeout(() => bubble.classList.remove('show'), 3400);
}

// ---------- plant button and timer ----------

function renderAction() {
  const s = state.session;
  const { seed, pot, picked } = state.choice;
  $('plant-now').hidden = !!s || digging;
  $('change-seed').hidden = !!s || digging || !picked;
  $('timer-chip').hidden = !s || digging;
  $('shovel').hidden = digging;
  $('dig-bar').hidden = !digging;
  if (s) {
    tickTimer();
    return;
  }
  $('plant-now').innerHTML = picked
    ? `<span class="seed-icon" aria-hidden="true">${seedArt(seed, pot)}</span><span>Plant ${esc(aSeed(seed))} · ${state.settings.focusMinutes} min</span>`
    : `<span class="seed-icon ask" aria-hidden="true">${SPROUT_ICON}</span><span>Choose your ${plotWith((e) => e.h) ? 'next' : 'first'} flower</span>`;
}

const seedArt = (seed, pot) => (seed === 'surprise' ? '<b class="surprise-q">?</b>' : plantSVG({ species: seed, seed: 9, pot }));
/** "a tulip", "an orchid", "a surprise" */
const aSeed = (seed) => {
  const name = seed === 'surprise' ? 'surprise' : speciesName(seed).toLowerCase();
  return `${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}`;
};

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

async function plant({ seed, pot }) {
  const res = await sendMessage({ type: 'start', kind: 'focus', minutes: state.settings.focusMinutes, seed, pot });
  if (!res?.ok) toast(`<span>${esc(res?.error || 'Could not start a session.')}</span>`, 'bad');
  return res?.ok;
}
$('plant-now').addEventListener('click', () => (state.choice.picked ? plant(state.choice) : openPanel('picker')));

// ---------- choosing your next flower ----------

function renderPicker() {
  const { unlocked, choice } = state;
  const mine = SEEDS.filter((s) => unlocked.seeds.includes(s.id));
  const more = SEEDS.length - mine.length;
  const now = new FormData($('picker-form')); // what's picked in the open dialog stays picked
  const seed = now.get('seed') || (choice.picked ? choice.seed : null);
  const pot = now.get('pot') || choice.pot;
  const { focusMinutes } = state.settings;
  const last = state.history.length && !choice.picked ? choice.seed : '';
  const card = (id, name, tint, art) => `<label class="pick" style="--tint:${tint}" title="Double-click to plant it right away"><input type="radio" name="seed" value="${id}">${id === last ? '<em>Last time</em>' : ''}${art}<strong>${esc(name)}</strong></label>`;
  draw($('pick-seeds'), mine.map((s) => card(s.id, s.name, s.tint, plantSVG({ species: s.id, seed: 9, pot }))).join('')
    + card('surprise', 'Surprise me', '#efe6ff', '<b class="surprise-q" aria-hidden="true">?</b>')
    + (more ? `<button type="button" class="pick more" data-open="shop"><svg class="pick-shop" viewBox="0 0 32 32" aria-hidden="true" focusable="false">${document.querySelector('.menu-btn[data-open="shop"] svg').innerHTML}</svg><strong>${more} more in the shop</strong></button>` : ''));
  draw($('pick-pots'), POTS.filter((p) => unlocked.pots.includes(p.id)).map((p) => `<label class="pick-pot" title="${esc(p.name)}"><input type="radio" name="pot" value="${p.id}" aria-label="${esc(p.name)} pot">${potOnlySVG(p.id)}</label>`).join(''));
  const times = PRESETS.map((p) => p.focus);
  draw($('pick-times'), [...new Set([...times, focusMinutes])].sort((a, b) => a - b).map((n) => `<label class="pick-time"><input type="radio" name="minutes" value="${n}"><b>${n}</b> min</label>`).join(''));
  for (const [name, value] of [['seed', seed], ['pot', pot], ['minutes', focusMinutes]]) {
    const input = $('picker-form').querySelector(`input[name="${name}"][value="${value}"]`);
    if (input) input.checked = true;
  }
  $('picker-title').textContent = state.history.length ? 'What will you grow next?' : 'What will you grow first?';
  $('pick-plant').disabled = !seed;
  $('pick-plant').innerHTML = seed ? `<span>Plant ${aSeed(seed)}</span><small>${plural(focusMinutes, 'minute')} of focus</small>` : 'Pick a flower';
}

$('picker-form').addEventListener('change', async (e) => {
  if (e.target.name === 'minutes') {
    const minutes = Number(e.target.value);
    const preset = PRESETS.find((p) => p.focus === minutes);
    const patch = { focusMinutes: minutes, ...(preset ? { breakMinutes: preset.break } : {}) };
    Object.assign(state.settings, patch);
    renderPicker();
    await saveSettings(patch);
    return;
  }
  renderPicker();
  if (e.target.name === 'seed') {
    squish(e.target.parentElement);
    ambience.pop();
  }
});
$('picker-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const picked = Object.fromEntries(new FormData(e.target));
  if (picked.seed && await plant(picked)) $('picker').close();
});
$('pick-seeds').addEventListener('dblclick', (e) => {
  if (e.target.closest('label.pick')) $('picker-form').requestSubmit();
});
$('picker').addEventListener('close', () => { // ask afresh next time
  $('picker-form').reset();
  renderPicker();
});

// ---------- panels ----------

// Some panels are things you open in the farm or the kitchen, so opening one takes you there first.
const PANEL_PLACE = { adopt: 'farm', cookbook: 'kitchen', fridge: 'kitchen', 'pantry-panel': 'kitchen' };
const PANELS = [...Object.keys(PANEL_PLACE), 'picker', 'shop', 'pets', 'stickers', 'journal', 'music', 'settings', 'welcome', 'load'];

function openPanel(id, scrollTo) {
  const dialog = $(id);
  if (!dialog) return;
  if (PANEL_PLACE[id] && PANEL_PLACE[id] !== place && !goTo(PANEL_PLACE[id], { push: walked, instant: !walked })) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d !== dialog && d.close());
  setDigging(false);
  if (id === 'welcome' && !dialog.open) showTourPage(0);
  if (id === 'picker') {
    if (state.session) return;
    renderPicker();
  }
  if (!dialog.open) dialog.showModal();
  if (id === 'picker') { // arrow keys and Enter work right away
    const find = (sel) => $('pick-seeds').querySelector(sel);
    (find('input:checked') || find('.pick:has(em) input') || find('input')).focus();
  }
  if (location.hash !== `#${scrollTo || id}`) history.replaceState(null, '', `#${scrollTo || id}`);
  if (scrollTo) $(scrollTo)?.scrollIntoView({ block: 'start' });
}

/** Deep links (#shop, #settings, #remove, …) open the matching panel; the popup and napping page use them. */
function route() {
  if (!state) return; // it runs again as soon as your garden has loaded
  const hash = location.hash.slice(1);
  if (PLACES.includes(hash) || !hash) goTo(hash || 'garden', { push: false, instant: !walked });
  else if (hash === 'remove') openPanel('settings', 'remove');
  else if (PANELS.includes(hash)) openPanel(hash);
  else if (/^plot-\d+$/.test(hash)) zoomTo(Number(hash.slice(5)));
}
addEventListener('hashchange', route);

// ---------- walking between the garden, the farm and the kitchen ----------

const PLACES = ['garden', 'farm', 'kitchen'];
const PLACE_INFO = {
  garden: { title: 'My garden', skip: ['#bed', 'Skip to your plants'], heading: 'level-title' },
  farm: { title: 'My farm', skip: ['#patch', 'Skip to your crops'], heading: 'farm-title' },
  kitchen: { title: 'My kitchen', skip: ['#table-dishes', 'Skip to your dishes'], heading: 'kitchen-title' },
};
const placeURL = () => (place === 'garden' ? location.pathname : `#${place}`);
let walked = false; // the first place shown when the page opens appears without a walk
let walkTimer;

/** Go to a place. Returns false if it isn't open yet. Each place has its own link, and Back works. */
function goTo(to, { push = true, instant = false } = {}) {
  walked = true;
  if (to === place) return true;
  if (to !== 'garden' && !farmOpen(state)) {
    const lvl = levelInfo(computeStats(state.history).grown);
    toast(`${itemSVG('carrot')}<span>The ${to} opens at <strong>level ${FARM_LEVEL}</strong>. Grow ${plural(lvl.toNext, 'more flower')} first!</span>`);
    if (location.hash === `#${to}`) history.replaceState(null, '', placeURL());
    return false;
  }
  if (push && document.querySelector('dialog[open]')) history.replaceState(null, '', placeURL()); // so Back returns to the place, not the panel
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  setDigging(false);
  farmShovel(false);
  leaveCloseup();
  place = to;
  if (push && location.hash !== `#${to}`) history.pushState(null, '', placeURL());
  clearTimeout(walkTimer);
  const walk = $('walk');
  walk.className = 'walk';
  const arrive = () => {
    renderPlace();
    renderSound();
    const h = $(PLACE_INFO[place].heading);
    h.tabIndex = -1;
    h.focus({ preventScroll: true }); // so screen readers say where you are
  };
  if (instant || reducedMotion.matches) {
    arrive();
  } else {
    void walk.offsetWidth;
    walk.className = `walk go to-${to}`;
    walk.innerHTML = `<span>${document.querySelector(`.travel [data-go="${to}"] svg`).outerHTML}</span>`;
    walkTimer = setTimeout(() => {
      arrive();
      walkTimer = setTimeout(() => { walk.className = 'walk'; }, 420);
    }, 330);
  }
  return true;
}

function renderPlace() {
  if (place !== 'garden' && !farmOpen(state)) { // after a reset
    place = 'garden';
    history.replaceState(null, '', placeURL());
  }
  const info = PLACE_INFO[place];
  $('garden').dataset.place = place;
  document.title = `${info.title} · Focus Garden`;
  $('skip').href = info.skip[0];
  $('skip').textContent = info.skip[1];
  document.querySelectorAll('.travel [data-go]').forEach((b) => {
    if (b.dataset.go === place) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const honey = state.farm.pantry.honey || 0;
  $('hive').hidden = !farmOpen(state);
  $('hive').title = `Beehive: every flower you grow gives your kitchen 1 honey. You have ${honey}.`;
  $('hive').setAttribute('aria-label', $('hive').title);
  if (place === 'garden') {
    bloomedAway = 0;
    seenPlants();
  }
  setBadge('badge-garden', bloomedAway, bloomedAway === 1 ? 'new flower' : 'new flowers');
  // The timer sits by the plant button in the garden, and under the sky sign everywhere else.
  const spot = $(place === 'garden' ? 'action-bar' : 'hud-mid');
  if ($('timer-chip').parentElement !== spot) spot.prepend($('timer-chip'));
  $('garden').classList.toggle('timing', !!state.session);
  $('timer-note').innerHTML = timerNote();
  const next = nextStep(state, place);
  $('next-step').hidden = !next;
  if (next) {
    draw($('next-step'), `${next.icon}<span>${esc(next.text)}</span><b aria-hidden="true">→</b>`);
    $('next-step').onclick = () => (next.find ? find(next.find) : goTo(next.go));
  }
  settle(); // the animals too
}

/** Next to the timer on the farm and in the kitchen: what you can do now, and when to come back. */
function timerNote() {
  const s = state.session;
  if (!s) return '';
  if (s.kind !== 'focus') return place === 'farm' ? 'Say hi to your animals and plant something for your next session.' : 'The perfect time to cook something yummy!';
  if (place === 'kitchen') return '<strong>Cooking waits while you focus.</strong> Come back when your focus session is over!';
  const flower = esc(speciesName(s.species).toLowerCase());
  const { patch } = state.farm;
  const come = 'Come back when your focus session is over';
  return `<strong>Crops grow along with your ${flower}.</strong> ${patch.every(Boolean) ? `${come} to pick them!` : `Plant some, then ${come.toLowerCase()}!`}`;
}

document.querySelector('.travel').addEventListener('click', (e) => {
  const to = e.target.closest('[data-go]')?.dataset.go;
  if (to) goTo(to);
});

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
  // A click on the dimmed backdrop lands on the dialog itself: close it. Not when you were only selecting text.
  let from;
  dialog.addEventListener('pointerdown', (e) => { from = e.target; });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && from === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const hash = location.hash.slice(1);
    if (hash === dialog.id || (dialog.id === 'settings' && hash === 'remove')) history.replaceState(null, '', placeURL());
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
    farm: `<div class="ta-row ta-farm">${itemSVG('carrot')}${animalSVG('chicken')}${itemSVG('tomato')}</div>`,
    cook: `<div class="ta-row ta-cook">${dishSVG('burger')}${dishSVG('onigiri')}</div>`,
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

document.querySelectorAll('[data-grant]').forEach((button) => button.addEventListener('click', async () => {
  // permissions.request must run directly inside the click, before any other await.
  const ok = await chrome.permissions.request({ origins: state.settings.blocklist.flatMap(originsFor) });
  if (ok) {
    button.closest('dialog').close();
    toast('<span>Permission given! Blocked websites will now show your plant and timer.</span>');
  }
  refresh();
}));
$('welcome').addEventListener('close', () => chrome.storage.local.set({ welcomeDismissed: true }));

// ---------- toasts ----------

function toast(html, tone = 'good', { button, action, about = html } = {}) {
  // Saying it again (or something else about the same thing) starts it over instead of stacking up, and only the newest one has a button.
  [...$('toasts').children].filter((t) => t.about === about || (button && t.querySelector('button'))).forEach((t) => t.remove());
  const el = document.createElement('div');
  el.about = about;
  el.className = `toast ${tone}`;
  el.innerHTML = html;
  if (button) {
    el.insertAdjacentHTML('beforeend', `<button type="button" class="btn btn-secondary">${button}</button>`);
    el.lastChild.addEventListener('click', () => { el.remove(); action(); });
  }
  const stay = button ? 9000 : Math.max(3600, 280 * el.textContent.split(' ').length) + 900 * $('toasts').children.length; // long ones, and several at once, take longer to read
  $('toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), stay);
  setTimeout(() => el.remove(), stay + 500);
}

/** A plant that blooms (or wilts) while the garden is open gets a little celebration. */
function celebrate() {
  const r = state.lastResult;
  if (!r || r.at <= openedAt || r.at === celebrated) return;
  celebrated = r.at;
  if (r.status === 'grown') {
    if (place !== 'garden') {
      bloomedAway += 1;
      renderPlace();
    }
    const h = state.history.find((x) => x.id === r.id);
    toast(`${coinSVG}<span>Your ${esc(h ? plantName(h).toLowerCase() : 'plant')} bloomed! <strong>+${r.earned}</strong></span>`, r.variant ? `rare ${r.variant}` : 'good');
    if (r.levelUp) toast(`<span><strong>Level up!</strong> You're a ${esc(r.levelUp)}${r.newSlot ? ' · new pet slot' : ''}</span>`, 'level');
    if (r.newArea) toast(`<span><strong>Your garden got bigger!</strong> ${esc(r.newArea)} is open: follow the arrow on the sign.</span>`, 'level');
    else if (r.newPlot) toast(`<span><strong>Plot ${r.newPlot} is open!</strong> Room for ${PLOT_SIZE} more plants.</span>`, 'level');
    if (r.farmOpened) toast(`${itemSVG('carrot')}<span><strong>The farm and kitchen are open!</strong> Follow the signs on the right: your first chick is free.</span>`, 'level');
    farmNews(r.farm);
    for (const u of r.petUps || []) toast(`<span>${esc(petName(state.pets, u.id))} reached <strong>level ${u.level}</strong>!</span>`, 'pink');
  } else if (r.status === 'wilted') {
    const crops = state.farm.patch.some(Boolean) ? ' Your crops are fine and will grow next time.' : '';
    toast(`<span>Your plant wilted. Plant another whenever you are ready.${crops}</span>`, 'sad');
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
    const selected = choice.picked && choice.seed === s.id;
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
    await saveChoice({ seed: pickSeed, picked: true });
    if (!state.session) { // back to the chooser with it
      await refresh();
      openPanel('picker');
      return;
    }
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
    return `<li class="pet-slot filled">${squishySVG(id)}<span><strong>${esc(petName(pets, id))}</strong> Lv ${lv}<small>${esc(boostText(id, lv))}</small></span></li>`;
  }).join('');

  $('pet-list').innerHTML = SQUISHIES.map((q) => {
    const owned = pets.owned.includes(q.id);
    const equipped = pets.equipped.includes(q.id);
    const name = petName(pets, q.id);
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
      ${squishySVG(q.id, name)}
      <h4>${esc(name)}${owned ? ` <button type="button" class="rename" data-rename="${q.id}" title="Rename" aria-label="Rename ${esc(name)}">${PENCIL_ICON}</button>` : ''}</h4>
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
  const { adopt, equip, unequip, rename } = b.dataset;
  const id = adopt || equip || unequip || rename;
  if (!id) return;
  const name = petName(state.pets, id);
  if (adopt) {
    const res = await sendMessage({ type: 'buy', kind: 'pet', id });
    if (!res?.ok) return petMessage(res?.error || 'Could not adopt that pet.', true);
    const { equipped } = res.result;
    const called = await askName({ kind: id, art: squishySVG(id), name, save: (to) => savePetName(id, to) });
    petMessage(equipped ? `${called} moved into your garden and is helping already!` : `${called} moved in! Equip it when a slot is free.`);
    toast(`${squishySVG(id)}<span><strong>${esc(called)}</strong> joined your garden!</span>`, 'pink');
    if (!equipped) return;
    $('pets').close(); // go and meet it
    await refresh();
    const node = petNodes.get(id);
    clearTimeout(node._walk);
    node.classList.remove('walking');
    node.style.transitionDuration = '0ms';
    node.style.left = `${roomiest([50, 38, 62], petSpots(node))}%`;
    node._walk = setTimeout(() => wander(node), 4200);
    petSays(node, `Hi, I'm ${called}!`, called === name ? 'So this is my new home!' : 'Thanks for the lovely name.');
    floatHearts(node, 4);
  } else if (rename) {
    const called = await renamePet(id);
    if (called) petMessage(`Hello, ${called}!`);
    $('pet-list').querySelector(`[data-rename="${id}"]`)?.focus({ preventScroll: true });
  } else {
    const res = await sendMessage({ type: 'equip', id, on: !!equip });
    if (!res?.ok) return petMessage(res?.error || 'Could not change that.', true);
    petMessage(equip ? `${name} is helping now.` : `${name} is taking a nap.`);
  }
});

// ---------- naming somebody ----------

const PENCIL_ICON = '<svg class="pencil" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 20 5.500 14.500 15.500 4.500a2 2 0 0 1 2.800 0l1.200 1.200a2 2 0 0 1 0 2.800L9.500 18.500Z" fill="#ffd66b" stroke="#3b2a22" stroke-width="2.200" stroke-linejoin="round"/><path d="M13.500 6.500 17.500 10.500" stroke="#3b2a22" stroke-width="2.200"/></svg>';

const savePetName = async (id, name) => (await sendMessage({ type: 'renamePet', id, name }))?.ok;

/** Call a pet something else. Gives back its new name, or nothing if you kept the old one. */
async function renamePet(id) {
  const name = petName(state.pets, id);
  const called = await askName({ kind: id, art: squishySVG(id), name, save: (to) => savePetName(id, to), again: true });
  await refresh();
  return called === name ? '' : called;
}

// Right-click a pet on the lawn to rename it.
$('pet-lane').addEventListener('contextmenu', async (e) => {
  const node = e.target.closest('.pet');
  if (!node) return;
  e.preventDefault();
  const called = node.dataset.pet ? await renamePet(node.dataset.pet) : await renameAnimal(node.dataset.farmPet);
  if (!called) return;
  petSays(node, `I'm ${called}!`, 'Ooh, I like it.');
  floatHearts(node, 4);
});

/**
 * The popup that asks what somebody should be called: right after you adopt them, or `again` later on.
 * Leave the box empty (or close the popup) to keep `name`. Gives back the name they ended up with.
 */
function askName({ kind, art, name, save, again = false }) {
  const [dialog, input] = [$('name-pet'), $('name-input')];
  $('name-title').textContent = again ? 'A new name' : 'A new friend!';
  $('name-label').textContent = `What will you call your ${kind.toLowerCase()}?`;
  $('name-pic').innerHTML = art;
  input.value = again ? name : '';
  input.placeholder = name;
  const typed = () => cleanName(input.value) || name;
  const button = () => { $('name-save').textContent = typed() !== name ? `Hi, ${typed()}!` : `Keep “${name}”`; };
  button();
  input.oninput = () => {
    button();
    squish($('name-pic'));
  };
  $('name-idea').onclick = () => {
    const taken = [...state.farm.animals.map((a) => a.name), ...Object.values(state.pets.names), name, input.value];
    input.value = pickLine(NAMES.filter((n) => !taken.includes(n)));
    input.oninput();
    ambience.pop();
  };
  let called = name;
  $('name-form').onsubmit = async (e) => {
    e.preventDefault();
    if (typed() !== name && !await save(typed())) return;
    called = typed();
    dialog.close();
  };
  dialog.showModal();
  input.select();
  ambience.chime();
  return new Promise((done) => dialog.addEventListener('close', () => done(called), { once: true }));
}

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
          const out = !w && isDug(i);
          const label = w ? `${speciesName(i.species)}, wilted after ${i.focusedMinutes} min` : `${plantName(i)}, ${i.minutes} min${out ? ', dug up' : ''}`;
          const back = out ? `<button type="button" data-put-back="${esc(i.id)}" title="You dug this one up. Put it back in your garden?" aria-label="Put your ${esc(plantName(i).toLowerCase())} back in the garden">${SHOVEL_ICON}</button>` : '';
          return `<li title="${esc(label)}"${out ? ' class="out"' : ''}>${plantSVG({ species: i.species, seed: i.seed, pot: i.pot || legacyPot(i.seed), growth: w ? 0.7 : 1, state: w ? 'wilted' : 'grown', label, variant: i.variant })}${back}</li>`;
        }).join('');
        return `<article class="day card">
          <div><h4>${esc(dayLabel(key))}</h4><span>${grown.length} bloomed${wilted ? ` · ${wilted} wilted` : ''} · ${formatMinutes(minutes)}</span></div>
          <ul>${pots}</ul>
        </article>`;
      }).join('')
    : '<p class="muted">No sessions yet. Your journal fills in as you grow plants.</p>';
  $('more').hidden = keys.length <= daysShown;
  $('dug-note').hidden = !state.history.some(isDug);
}

$('days').addEventListener('click', (e) => {
  const id = e.target.closest('[data-put-back]')?.dataset.putBack;
  if (id) putBack(id);
});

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

$('reset').addEventListener('click', () => $('reset-dialog').showModal());
$('reset-dialog').addEventListener('close', async () => {
  if ($('reset-dialog').returnValue === 'reset') {
    await chrome.storage.local.set({
      history: [], cycle: 0, lastResult: null, coins: 0,
      unlocked: { seeds: [], pots: [] }, choice: { seed: 'daisy', pot: 'terracotta' },
      pets: { owned: [], equipped: [], xp: {} }, decor: { owned: [], placed: {} },
    });
    await chrome.storage.local.remove('farm');
    lookAfresh();
    refresh();
  }
});

// ---------- removing the extension safely ----------

function uninstallStep(step) {
  $('safe-uninstall').hidden = step === 2;
  $('safe-uninstall').disabled = step === 'busy';
  $('safe-uninstall').textContent = step === 'busy' ? 'Bringing tabs back…' : '1. Bring back napping tabs';
  $('confirm-uninstall').hidden = step !== 2;
  $('keep-installed').hidden = step !== 2;
}

let uninstallReset;
$('safe-uninstall').addEventListener('click', async () => {
  uninstallStep('busy');
  $('uninstall-msg').textContent = 'Waking up napping tabs. This can take a few seconds…';
  const res = await sendMessage({ type: 'prepareUninstall' });
  const { restored = 0, stuck = 0 } = res?.result || {};
  if (stuck) {
    uninstallStep(1);
    $('uninstall-msg').textContent = `${plural(stuck, 'tab')} didn't come back yet. Switch to ${stuck === 1 ? 'it' : 'them'} once, then press step 1 again.`;
    return;
  }
  $('uninstall-msg').textContent = `${restored === 1 ? 'Your napping tab is back' : restored ? `All ${restored} napping tabs are back` : 'No tabs were napping'}, so nothing will be lost. Blocking is paused. Press step 2 to remove Focus Garden.`;
  uninstallStep(2);
  $('confirm-uninstall').focus();
  // Changed your mind and walked away? Blocking comes back on by itself.
  clearTimeout(uninstallReset);
  uninstallReset = setTimeout(keepInstalled, 150_000);
});

async function keepInstalled() {
  clearTimeout(uninstallReset);
  uninstallStep(1);
  await sendMessage({ type: 'cancelUninstall' });
  $('uninstall-msg').textContent = 'Focus Garden is staying. Welcome back!';
}

$('confirm-uninstall').addEventListener('click', async () => {
  try {
    // Must run straight from this click: Chrome only shows its "Remove?" box for a fresh click.
    await chrome.management.uninstallSelf({ showConfirmDialog: true });
  } catch {
    await keepInstalled(); // cancelled in Chrome's box
  }
});
$('keep-installed').addEventListener('click', keepInstalled);

// ---------- garden sounds ----------

const ambience = createAmbience();

function renderSound() {
  const btn = $('garden-sound');
  btn.setAttribute('aria-pressed', String(soundOn));
  btn.title = `Garden sounds: ${soundOn ? 'on' : 'off'} (S)`;
  btn.setAttribute('aria-label', soundOn ? 'Garden sounds are on. Turn them off' : 'Garden sounds are off. Turn them on');
  ambience.setPhase($('garden').dataset.sky);
  ambience.setPlace(place);
  // Stay quiet when you can't see the garden, or while your focus music is playing.
  ambience.setQuiet(document.hidden || !!state?.music?.playing);
  if (heardClick) ambience.setOn(soundOn);
}

// Browsers only allow sound after you click or press a key on the page.
let heardClick = false;
function firstClick() {
  if (heardClick) return;
  heardClick = true;
  renderSound();
}
addEventListener('pointerdown', firstClick, { capture: true });
addEventListener('keydown', firstClick, { capture: true });
document.addEventListener('visibilitychange', renderSound);

async function toggleSound() {
  soundOn = !soundOn;
  heardClick = true;
  renderSound();
  await chrome.storage.local.set({ gardenSound: soundOn });
}
$('garden-sound').addEventListener('click', toggleSound);
addEventListener('keydown', (e) => {
  if ((e.key !== 's' && e.key !== 'S') || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  toggleSound();
});

const hooks = { toast, sounds: ambience, openPanel, askName, goTo, place: () => place, hearts: floatHearts, popOut, shovel: SHOVEL_ICON, pencil: PENCIL_ICON, songArrived: () => loadTracks() };
initFarm(hooks);
initKitchen(hooks);
initMoving(hooks);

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
    renderSound();
  }
  if (state.session?.kind === 'focus' && now - growAt > 20_000) {
    growAt = now;
    const btn = document.querySelector('#growing-slot button');
    if (btn) btn.innerHTML = growingSVG();
    renderFarm(state); // the crops grow along, and the kitchen counts down
    renderKitchen(state);
  }
}, 1000);

setTimeout(spawnDew, 4000);
setInterval(() => Math.random() < 0.5 && spawnDew(), 25_000);
setInterval(() => Math.random() < 0.5 && shootingStar(), 9_000);
setTimeout(shootingStar, 2500);
setInterval(petEmote, 6_500);
// A happy garden shows it: plants send up little hearts, more often the happier they are.
setInterval(() => {
  if (!state || place !== 'garden' || reducedMotion.matches || document.hidden || !farmOpen(state)) return;
  if (Math.random() * 4 > gardenMood(state).index) return;
  const spots = document.querySelectorAll('#bed .slot[data-id]');
  const li = spots[Math.floor(Math.random() * spots.length)];
  if (li) floatHearts(li, 2);
}, 3_500);

chrome.storage.onChanged.addListener((changes, where) => (where === 'local' || MOVING.some((key) => key in changes)) && refresh());
chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);
refresh();
reviveBackground(8000);
