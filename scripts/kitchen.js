// The kitchen: a cozy room next to the garden and the farm. The shelves show what you've grown, the
// menu board shows what you can cook, and finished dishes wait on the table until you eat them.
// The rules are in lib/farm.js and the background worker saves every action.

import {
  CROPS, ANIMALS, INGREDIENTS, RECIPES, recipeById, canCook, missingFor, foodBoostText, MAX_BOOSTS, happyFrom, isGrown,
} from '../lib/farm.js';
import { itemSVG, dishSVG, starsHTML, heartSVG, animalSVG } from '../lib/farm-art.js';
import { squishySVG } from '../lib/squishies.js';
import { esc, burst } from '../lib/ui.js';
import { sendMessage } from '../lib/store.js';
import { playRecipe, stepsLabel } from './cooking.js';
import { farmOpen, gardenMood, pickSeed } from './farm.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

let state = null;
let ui = null; // { toast, sounds, openPanel, goTo }
let cookFilter = 'all';
const focusing = () => state?.session?.kind === 'focus';

/** Recipes you have everything for, new ones first. */
const readyRecipes = (farm) => RECIPES.filter((r) => canCook(r, farm.pantry)).sort((a, b) => !!farm.cooked[a.id] - !!farm.cooked[b.id]);
const dishes = (farm) => Object.entries(farm.fridge).map(([k, n]) => ({ r: recipeById(k.split(':')[0]), stars: Number(k.split(':')[1]), n }));

// ---------- drawing ----------

export function renderKitchen(st) {
  state = st;
  const open = farmOpen(st);
  const { farm } = st;
  const ready = open ? readyRecipes(farm) : [];
  const fresh = ready.filter((r) => !farm.cooked[r.id]).length;
  $('badge-kitchen').hidden = !fresh || focusing();
  $('badge-kitchen').innerHTML = `${fresh > 9 ? '9+' : fresh}<span class="visually-hidden"> new dishes you can cook</span>`;
  renderMood(open);
  if (!open) return;
  renderRoom(ready);
  renderCookbook(ready);
  renderFridge();
  renderPantry();
}

function boostsHTML() {
  return state.farm.boosts.map((b) => `<li title="${esc(`${recipeById(b.recipe).name}: ${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}">${dishSVG(b.recipe)}<b aria-hidden="true">${b.left}</b><span class="visually-hidden">${esc(`${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}</span></li>`).join('');
}

function renderMood(open) {
  const m = gardenMood(state);
  $('garden').dataset.mood = String(open ? m.index : 0);
  $('mood').hidden = !open;
  $('mood').innerHTML = `${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}<span class="mood-text"><strong>${m.name} garden</strong><span class="mood-bar"><i style="width:${m.v}%"></i></span></span><ul>${boostsHTML()}</ul>`;
  $('mood').title = `Garden happiness ${m.v}/100${m.percent ? `: +${m.percent}% coins` : ''}. Eat yummy food to cheer it up.`;
}

function renderRoom(ready) {
  const { farm, pets } = state;
  const off = focusing() ? 'disabled' : '';

  $('menu-board').innerHTML = ready.length
    ? ready.slice(0, 3).map((r) => `<li><button type="button" data-cook="${r.id}" ${off} title="${esc(`${foodBoostText(...r.boost)}. Cook it now`)}">${dishSVG(r.id)}<span>${esc(r.name)}${farm.cooked[r.id] ? '' : ' <em>new</em>'}</span></button></li>`).join('')
    : '<li class="none">Nothing to cook yet. The farm will help!</li>';

  // The shelves hold what you really have, fullest jars first.
  const stock = Object.entries(farm.pantry).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const slots = 15;
  const shown = stock.slice(0, stock.length > slots ? slots - 1 : slots);
  $('shelf-items').innerHTML = [0, 1, 2].map((row) => `<span class="k-shelf">${shown.slice(row * 5, row * 5 + 5).map(([id, n]) => `<span class="k-jar" title="${esc(INGREDIENTS[id].name)}">${itemSVG(id)}<b>${n}</b></span>`).join('')}${row === 2 && stock.length > slots ? `<span class="k-jar more">+${stock.length - shown.length}</span>` : ''}${row === 0 && !stock.length ? '<span class="k-empty">Empty shelves. Harvest something on the farm!</span>' : ''}</span>`).join('');
  document.querySelector('.k-shelves').setAttribute('aria-label', `Pantry shelves: ${stock.length ? stock.map(([id, n]) => `${n} ${INGREDIENTS[id].name.toLowerCase()}`).join(', ') : 'empty'}`);

  const foods = dishes(farm);
  const total = foods.reduce((t, x) => t + x.n, 0);
  const room = 4;
  $('table-dishes').innerHTML = foods.length
    ? foods.slice(0, room).map(({ r, stars, n }) => `<li><button type="button" class="k-dish" data-eat="${r.id}" data-stars="${stars}" ${off} title="${esc(`${r.name}: ${foodBoostText(...r.boost)} for ${plural(stars, 'session')}`)}" aria-label="${esc(`Eat ${r.name}: ${foodBoostText(...r.boost)} for ${plural(stars, 'session')}`)}">${n > 1 ? `<span class="count-chip">×${n}</span>` : ''}${dishSVG(r.id)}<span class="k-eat">Eat</span></button></li>`).join('')
      + (foods.length > room ? `<li><button type="button" class="k-dish k-more" data-open="fridge">+${foods.length - room} in the fridge</button></li>` : '')
    : '<li class="k-nofood">The table is set. What will you cook?</li>';
  $('fridge-label').textContent = total ? `Fridge · ${total}` : 'Fridge';
  $('badge-fridge').hidden = !total || focusing();
  $('badge-fridge').innerHTML = `${total > 9 ? '9+' : total}<span class="visually-hidden"> dishes to eat</span>`;
  $('place-kitchen').classList.toggle('waiting', focusing());

  // One of your pets helps out in a chef's hat.
  const animal = farm.animals.find((a) => a.pet);
  const art = animal ? animalSVG(animal.kind, { baby: !isGrown(animal) }) : pets.equipped[0] ? squishySVG(pets.equipped[0]) : '';
  const look = art ? `<svg class="k-hat${animal && !isGrown(animal) ? ' baby' : ''}" viewBox="0 0 60 46"><path d="M14 32C2 31 3 14 15 15 16 3 42 3 44 15 57 14 58 31 46 32V43H14Z" fill="#fff" stroke="#3b2a22" stroke-width="3" stroke-linejoin="round"/><path d="M14 35h32" stroke="#3b2a22" stroke-width="2.500"/></svg><span class="k-chef-body">${art}</span>` : '';
  if ($('k-chef').dataset.look !== look) { $('k-chef').innerHTML = look; $('k-chef').dataset.look = look; }
}

function needsHTML(r) {
  return Object.entries(r.needs).map(([id, n]) => {
    const have = state.farm.pantry[id] || 0;
    return `<li class="${have >= n ? 'ok' : 'short'}" title="${esc(`${INGREDIENTS[id].name}: ${INGREDIENTS[id].from}`)}">${itemSVG(id)}<b>${Math.min(have, 99)}/${n}</b><span class="visually-hidden"> ${esc(INGREDIENTS[id].name)}</span></li>`;
  }).join('');
}

/** Where an ingredient comes from, and the garden level that opens it. */
function sourceOf(id) {
  const crop = CROPS.find((c) => c.id === id);
  if (crop) return { place: 'farm', level: crop.level, crop };
  const animal = ANIMALS.find((a) => a.product === id || a.meat === id);
  return animal ? { place: 'farm', level: animal.level, animal } : { place: 'garden', level: 1 };
}

function renderCookbook(ready) {
  const { farm, level } = state;
  const list = cookFilter === 'ready' ? ready : [...ready, ...RECIPES.filter((r) => !ready.includes(r))];
  $('cook-count').textContent = `${Object.keys(farm.cooked).length} of ${RECIPES.length} dishes discovered`;
  document.querySelectorAll('#cook-filter button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.filter === cookFilter)));
  $('recipes').innerHTML = list.length ? list.map((r) => {
    const can = ready.includes(r);
    const best = farm.cooked[r.id];
    let action;
    if (can) action = `<button type="button" class="btn btn-gold" data-cook="${r.id}" ${focusing() ? 'disabled' : ''}>Cook <span class="steps">${stepsLabel(r)}</span></button>`;
    else {
      const id = missingFor(r, farm.pantry);
      const src = sourceOf(id);
      const name = esc(INGREDIENTS[id].name.toLowerCase());
      action = level < src.level
        ? `<button type="button" class="btn btn-secondary" disabled>${name}: level ${src.level}</button>`
        : `<button type="button" class="btn btn-secondary" data-find="${id}">Get ${name} →</button>`;
    }
    return `<li><div class="item recipe ${can ? 'can' : ''} ${best ? 'made' : ''}">${best ? starsHTML(best) : '<span class="new-chip">New</span>'}${dishSVG(r.id)}<h4>${esc(r.name)}</h4>
      <p class="boost">${esc(foodBoostText(...r.boost))}</p><ul class="needs">${needsHTML(r)}</ul>${action}</div></li>`;
  }).join('') : '<li class="muted">Nothing to cook with yet. Harvest crops and collect from your animals on the farm.</li>';
}

function renderFridge() {
  const { farm } = state;
  const m = gardenMood(state);
  $('kitchen-mood').innerHTML = `<div class="km-heart">${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}</div><div class="km-main"><strong>${m.name} garden</strong><div class="mood-bar big"><i style="width:${m.v}%"></i><em>${m.v} / 100</em></div>
      <small>${m.percent ? `+${m.percent}% coins on every bloom` : 'Eat something yummy to cheer up your garden'}${m.next ? ` · ${m.next.name} at ${m.next.at}` : ''}</small></div>
    <ul class="km-boosts" aria-label="Active food boosts">${Array.from({ length: MAX_BOOSTS }, (_, i) => {
      const b = farm.boosts[i];
      return b ? `<li>${dishSVG(b.recipe)}<span><strong>${esc(foodBoostText(b.kind, b.v))}</strong>${plural(b.left, 'session')} left</span></li>` : '<li class="none"><span>Room for a snack</span></li>';
    }).join('')}</ul>`;
  const foods = dishes(farm);
  $('fridge-list').innerHTML = foods.length ? foods.map(({ r, stars, n }) => `<li><div class="item food">${n > 1 ? `<span class="count-chip">×${n}</span>` : ''}${dishSVG(r.id)}${starsHTML(stars)}<h4>${esc(r.name)}</h4>
      <p class="boost">${esc(foodBoostText(...r.boost))}<br>for ${plural(stars, 'session')} · +${happyFrom(r, stars)} happy</p>
      <button type="button" class="btn btn-pink" data-eat="${r.id}" data-stars="${stars}" ${focusing() ? 'disabled' : ''}>Eat</button></div></li>`).join('')
    : '<li class="muted">Your fridge is empty. Cook something cute!</li>';
}

function renderPantry() {
  $('pantry').innerHTML = Object.entries(INGREDIENTS).map(([id, x]) => {
    const n = state.farm.pantry[id] || 0;
    const src = sourceOf(id);
    const shut = state.level < src.level;
    return `<li><button type="button" class="${n ? '' : 'none'}" data-find="${id}" ${shut ? 'disabled' : ''}>${itemSVG(id)}<span><strong>${esc(x.name)}</strong><small>${esc(shut ? `Opens at level ${src.level}` : x.from)}</small></span><b>${n}</b></button></li>`;
  }).join('');
}

/** Go to where an ingredient comes from, with a hint about what to do there. */
export function find(id) {
  const src = sourceOf(id);
  if (src.crop) pickSeed(id);
  ui.goTo(src.place);
  if (src.crop) return;
  const owned = src.animal && state.farm.animals.some((a) => a.kind === src.animal.id);
  const hint = !src.animal ? 'Grow a flower and the bees will make honey for you.'
    : owned ? `${INGREDIENTS[id].from}. ${src.animal.meat === id ? 'Tap a grown one to choose.' : 'They work while you focus.'}`
      : `${INGREDIENTS[id].from}. Adopt a ${src.animal.name.toLowerCase()} first!`;
  ui.toast(`${itemSVG(id)}<span>${esc(hint)}</span>`);
}

// ---------- eating and cooking ----------

async function eatDish(id, stars, host) {
  const res = await sendMessage({ type: 'eat', recipe: id, stars });
  if (!res?.ok) {
    ui.toast(`<span>${esc(res?.error || 'That dish is gone.')}</span>`, 'bad');
    return false;
  }
  const { before, after, kind, v, left } = res.result;
  const show = document.createElement('div');
  show.className = 'eat-show';
  show.innerHTML = `<div class="eat-card" role="status"><div class="eat-dish">${dishSVG(id)}</div><div class="ck-burst" aria-hidden="true"></div><h3>Nom nom nom!</h3>
    <div class="mood-bar big"><i style="width:${before}%"></i><em>${after} / 100 happy</em></div><p><strong>${esc(foodBoostText(kind, v))}</strong> for ${plural(left, 'focus session')}</p></div>`;
  host.appendChild(show);
  const dish = show.querySelector('.eat-dish');
  [250, 750, 1250].forEach((ms, i) => setTimeout(() => { dish.dataset.bites = String(i + 1); ui.sounds.pop(); }, ms));
  setTimeout(() => { show.querySelector('.mood-bar i').style.width = `${after}%`; burst(show.querySelector('.ck-burst')); ui.sounds.chime(); }, 1650);
  await new Promise((r) => { const t = setTimeout(r, 4200); show.addEventListener('click', () => { clearTimeout(t); r(); }); });
  show.remove();
  return true;
}

export function openRecipe(id) {
  const recipe = recipeById(id);
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  const back = () => { $('cook').close(); $('table-dishes').querySelector('button')?.focus({ preventScroll: true }); };
  playRecipe({
    dialog: $('cook'),
    recipe,
    sounds: ui.sounds,
    finish: async (stars) => {
      const res = await sendMessage({ type: 'cook', recipe: id, stars });
      if (res?.result?.compost) ui.toast('<span>The peelings became <strong>+1 compost</strong> for your farm</span>');
      return res;
    },
    eat: async (stars) => { await eatDish(id, stars, $('cook')); back(); },
    again: back,
  });
}

/** What would help most right now, and where it is: this is how the three places point at each other. */
export function nextStep(st, place) {
  if (!farmOpen(st) || st.session?.kind === 'focus') return null;
  const { farm } = st;
  const ripe = farm.patch.filter((t) => t && t.min >= CROPS.find((c) => c.id === t.crop).minutes).length;
  const waiting = farm.animals.filter((a) => a.waiting).length;
  const ready = readyRecipes(farm);
  const fresh = ready.find((r) => !farm.cooked[r.id]);
  const foods = dishes(farm);
  const hungry = foods.length && !farm.boosts.length;
  const cookIt = (r) => ({ icon: dishSVG(r.id), text: `You can cook ${r.name}`, go: 'kitchen' });
  if (place === 'garden') {
    if (ripe + waiting) return { icon: itemSVG(ripe ? 'carrot' : 'egg'), text: ripe && waiting ? 'Crops and goodies are ready' : ripe ? `${plural(ripe, 'crop')} ready to harvest` : 'Your animals made goodies', go: 'farm' };
    if (!farm.met) return { icon: animalSVG('chicken', { baby: true }), text: 'Your farm is waiting for its first chick', go: 'farm' };
    if (hungry) return { icon: dishSVG(foods[0].r.id), text: 'Eat something before you focus', go: 'kitchen' };
    return fresh ? cookIt(fresh) : null;
  }
  if (place === 'farm') {
    if (ripe + waiting || !farm.animals.length) return null; // there's something to do right here
    if (farm.patch.every((t) => !t)) return null;
    if (fresh) return cookIt(fresh);
    return { icon: itemSVG('honey'), text: 'Plant a flower: everything here grows with it', go: 'garden' };
  }
  if (hungry) return null; // the table says "Eat"
  if (farm.boosts.length) return { icon: dishSVG(farm.boosts[0].recipe), text: 'All boosted! Grow a flower now', go: 'garden' };
  if (ready.length) return null; // the menu board has it
  // Nothing to cook: point at the ingredient that's closest to finishing a dish.
  const close = RECIPES.map((r) => ({ r, id: missingFor(r, farm.pantry), n: Object.entries(r.needs).filter(([id, n]) => (farm.pantry[id] || 0) < n).length }))
    .filter((x) => Object.keys(x.r.needs).every((id) => st.level >= sourceOf(id).level)).sort((a, b) => a.n - b.n)[0];
  return close ? { icon: itemSVG(close.id), text: `Get ${INGREDIENTS[close.id].name.toLowerCase()} for ${close.r.name}`, find: close.id } : null;
}

export function initKitchen(hooks) {
  ui = hooks;
  $('k-lights').innerHTML = `<svg viewBox="0 0 1200 70" preserveAspectRatio="none"><path d="M0 6 Q100 64 200 12 T400 12 T600 12 T800 12 T1000 12 T1200 6" fill="none" stroke="#5a3f33" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>${Array.from({ length: 23 }, (_, i) => `<i style="--n:${i}"></i>`).join('')}`;

  $('mood').addEventListener('click', () => ui.openPanel('fridge'));
  $('stove').addEventListener('click', () => {
    if (focusing()) { ui.toast('<span>The stove is resting while your plant grows.</span>'); return; }
    ui.openPanel('cookbook');
  });
  $('cook-filter').addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]')?.dataset.filter;
    if (f) { cookFilter = f; renderCookbook(readyRecipes(state.farm)); }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cook], [data-eat], [data-find]');
    if (!b || b.disabled) return;
    if (b.dataset.cook) openRecipe(b.dataset.cook);
    else if (b.dataset.find) find(b.dataset.find);
    else { b.disabled = true; eatDish(b.dataset.eat, Number(b.dataset.stars), b.closest('dialog') || $('garden')).then((ok) => { if (!ok) b.disabled = false; }); }
  });
}
