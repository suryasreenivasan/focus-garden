// The farm and kitchen panels: planting and harvesting, looking after animals, the cookbook, the
// fridge and eating. The rules are in lib/farm.js and the background worker saves every action.

import {
  CROPS, cropById, ANIMALS, animalById, barnFor, tilesFor, MAX_TILES, isGrown, isRipe, INGREDIENTS, RECIPES, recipeById, canCook,
  foodBoostText, happyNow, moodFor, FARM_LEVEL, MAX_BOOSTS, MEAT_PER_ANIMAL, happyFrom,
} from '../lib/farm.js';
import { itemSVG, cropSVG, animalSVG, dishSVG, starsHTML, heartSVG } from '../lib/farm-art.js';
import { coinSVG, esc, burst } from '../lib/ui.js';
import { sendMessage } from '../lib/store.js';
import { dayKey } from '../lib/stats.js';
import { playRecipe, stepsLabel } from './cooking.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lower = (id) => INGREDIENTS[id].name.toLowerCase();
const gotText = (got) => Object.entries(got).map(([id, n]) => `${lower(id)} ×${n}`).join(', ');
const gotIcons = (got) => Object.keys(got).slice(0, 3).map((id) => itemSVG(id)).join('');

let state = null;
let ui = null; // { toast, sounds, openPanel, plantsToGo }
let seed = 'carrot';
let picked = null; // the animal whose card is open
let cookFilter = 'all';

export const farmOpen = (st) => st.level >= FARM_LEVEL;
const focusing = () => state?.session?.kind === 'focus';
export const gardenMood = (st) => {
  const v = happyNow(st.farm.happy, dayKey(Date.now()));
  return { v, ...moodFor(v) };
};

function say(where, text, bad = false) {
  $(where).textContent = text;
  $(where).classList.toggle('bad', bad);
}

async function act(msg, where) {
  const res = await sendMessage(msg);
  if (!res?.ok) say(where, res?.error || 'That did not work. Try again.', true);
  return res?.ok ? res.result : null;
}

// ---------- drawing ----------

export function renderFarm(st) {
  state = st;
  const open = farmOpen(st);
  document.querySelectorAll('.menu-btn[data-farm]').forEach((b) => b.classList.toggle('locked', !open));
  renderMood();
  const { farm } = st;
  const ripe = farm.patch.filter(isRipe).length;
  const waiting = farm.animals.filter((a) => a.waiting).length;
  dot('badge-farm', open && !focusing() ? ripe + waiting : 0, 'ready to collect');
  dot('badge-kitchen', open && !focusing() ? RECIPES.filter((r) => canCook(r, farm.pantry) && !farm.cooked[r.id]).length : 0, 'new dishes you can cook');
  document.querySelectorAll('.farm-wait').forEach((el) => { el.hidden = !focusing(); });
  if (!open) return;
  renderPatch(ripe);
  renderBarn(waiting);
  renderKitchen();
}

function dot(id, n, what) {
  $(id).hidden = !n;
  $(id).innerHTML = n ? `${n > 9 ? '9+' : n}<span class="visually-hidden"> ${what}</span>` : '';
}

function boostsHTML() {
  return state.farm.boosts.map((b) => `<li title="${esc(`${recipeById(b.recipe).name}: ${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}">${dishSVG(b.recipe)}<b aria-hidden="true">${b.left}</b><span class="visually-hidden">${esc(`${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}</span></li>`).join('');
}

function renderMood() {
  const open = farmOpen(state);
  const m = gardenMood(state);
  $('garden').dataset.mood = String(open ? m.index : 0);
  $('mood').hidden = !open;
  $('mood').innerHTML = `${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}<span class="mood-text"><strong>${m.name} garden</strong><span class="mood-bar"><i style="width:${m.v}%"></i></span></span><ul>${boostsHTML()}</ul>`;
  $('mood').title = `Garden happiness ${m.v}/100${m.percent ? `: +${m.percent}% coins` : ''}. Eat yummy food to cheer it up.`;
}

function renderPatch(ripe) {
  const { farm, coins, level } = state;
  const tiles = tilesFor(level);
  $('patch').innerHTML = Array.from({ length: Math.max(tiles, farm.patch.length) }, (_, i) => {
    const t = farm.patch[i];
    if (!t) return `<li><button type="button" class="tile-btn empty" data-tile="${i}" aria-label="Empty soil. Plant ${esc(lower(seed))} here"><span class="ghost" aria-hidden="true">${itemSVG(seed)}</span>${cropSVG('', 0)}</button></li>`;
    const c = cropById(t.crop);
    const p = Math.min(1, t.min / c.minutes);
    const left = Math.max(1, Math.ceil(c.minutes - t.min));
    return `<li><button type="button" class="tile-btn${p >= 1 ? ' ripe' : ''}" data-tile="${i}" aria-label="${esc(p >= 1 ? `Ripe ${c.name.toLowerCase()}. Harvest it` : `${c.name}, ${left} focus minutes to go`)}">${cropSVG(t.crop, p)}
      ${p >= 1 ? '<span class="tile-tag ready">Pick me!</span>' : `<span class="tile-tag">${left} min</span><span class="tile-bar"><i style="width:${Math.round(p * 100)}%"></i></span>`}</button></li>`;
  }).join('') + (tiles < MAX_TILES ? `<li><span class="tile-btn locked">+2 spots at<br>level ${level + 1}</span></li>` : '');
  $('harvest-all').disabled = !ripe || focusing();
  $('harvest-all').textContent = ripe ? `Harvest all (${ripe})` : 'Harvest all';
  $('plant-all').disabled = focusing() || farm.patch.every(Boolean);
  $('plant-all').textContent = `Plant all: ${lower(seed)}`;
  $('seed-tray').innerHTML = CROPS.map((c) => {
    const shut = level < c.level;
    return `<li><button type="button" class="seed-card" data-seed="${c.id}" aria-pressed="${c.id === seed}" ${shut ? 'disabled' : ''}>
      ${itemSVG(c.id)}<strong>${esc(c.name)}</strong>
      ${shut ? `<small>Level ${c.level}</small>` : `<span class="seed-price${c.price > coins ? ' poor' : ''}">${c.price ? `${coinSVG}${c.price}` : 'Free'}</span><small>${c.minutes} min · gives ${c.gives}</small>`}</button></li>`;
  }).join('');
}

function renderBarn(waiting) {
  const { farm, coins, level } = state;
  const room = barnFor(level);
  if (picked && !farm.animals.some((a) => a.id === picked)) picked = null;
  $('barn-count').textContent = `${farm.animals.length} of ${room} homes`;
  $('barnyard').innerHTML = farm.animals.length
    ? farm.animals.map((a, i) => {
      const info = animalById(a.kind);
      return `<li style="--i:${i}"><button type="button" class="critter" data-animal="${esc(a.id)}" aria-pressed="${a.id === picked}" aria-label="${esc(`${a.name} the ${(isGrown(a) ? info.name : info.baby).toLowerCase()}${a.pet ? ', your pet' : ''}${a.waiting ? `, has ${a.waiting} ${lower(info.product)}` : ''}`)}">
        ${a.waiting ? `<span class="critter-gift" aria-hidden="true">${itemSVG(info.product)}<b>${a.waiting}</b></span>` : ''}
        <span class="critter-body">${animalSVG(a.kind, { baby: !isGrown(a) })}</span><span class="critter-name">${a.pet ? heartSVG() : ''}${esc(a.name)}</span></button></li>`;
    }).join('')
    : '<li class="barn-empty">Your barnyard is empty. Adopt someone below!</li>';
  $('collect-all').disabled = !waiting || focusing();

  const a = farm.animals.find((x) => x.id === picked);
  $('critter-card').hidden = !a;
  if (a && !$('critter-card').contains(document.activeElement?.closest?.('input'))) {
    const info = animalById(a.kind);
    const grown = isGrown(a);
    const p = grown ? a.work / info.every : a.age / info.grow;
    $('critter-card').innerHTML = `<div class="cc-pic">${animalSVG(a.kind, { baby: !grown })}</div>
      <div class="cc-info"><label class="visually-hidden" for="cc-name">Name</label><input type="text" id="cc-name" maxlength="14" value="${esc(a.name)}" spellcheck="false" title="Click to rename">
        <p>${grown ? `Makes ${lower(info.product)} every ${info.every} focus minutes${a.pet ? ' (25% faster as your pet)' : ''}.` : `A baby! Grows up in ${plural(Math.ceil(info.grow - a.age), 'focus minute')}.`}</p>
        <div class="cc-bar" role="img" aria-label="${Math.round(p * 100)}% ${grown ? `to the next ${lower(info.product)}` : 'grown'}"><i style="width:${Math.round(p * 100)}%"></i></div></div>
      <div class="cc-acts">
        <button type="button" class="btn btn-primary" data-act="collect" ${a.waiting && !focusing() ? '' : 'disabled'}>${itemSVG(info.product)} Collect${a.waiting ? ` ${a.waiting}` : ''}</button>
        <button type="button" class="btn ${a.pet ? 'btn-secondary' : 'btn-pink'}" data-act="pet" ${focusing() ? 'disabled' : ''}>${a.pet ? 'Back to the barnyard' : 'Keep as a pet'}</button>
        <button type="button" class="btn btn-secondary" data-act="cook" ${!grown || a.pet || focusing() ? 'disabled' : ''} title="${a.pet ? 'Pets never go to the kitchen' : grown ? '' : 'Babies never go to the kitchen'}">${itemSVG(info.meat)} Send to the kitchen</button></div>`;
  }

  $('animal-shop').innerHTML = ANIMALS.map((x) => {
    let action;
    if (level < x.level) action = `<button type="button" class="btn btn-secondary" disabled>Level ${x.level}</button>`;
    else if (farm.animals.length >= room) action = '<button type="button" class="btn btn-secondary" disabled>Barnyard full</button>';
    else if (coins < x.price) action = `<button type="button" class="btn btn-secondary price" disabled>${coinSVG} ${x.price}</button><span class="need">need ${x.price - coins} more</span>`;
    else action = `<button type="button" class="btn btn-gold" data-adopt-animal="${x.id}" ${focusing() ? 'disabled' : ''}>${coinSVG} ${x.price} · Adopt</button>`;
    return `<li><div class="item animal-card">${animalSVG(x.id)}<h4>${esc(x.name)}</h4><p class="makes">${itemSVG(x.product)} ${esc(INGREDIENTS[x.product].name)} every ${x.every} min</p>${action}</div></li>`;
  }).join('');
}

function needsHTML(r) {
  return Object.entries(r.needs).map(([id, n]) => {
    const have = state.farm.pantry[id] || 0;
    return `<li class="${have >= n ? 'ok' : 'short'}" title="${esc(`${INGREDIENTS[id].name}: ${INGREDIENTS[id].from}`)}">${itemSVG(id)}<b>${Math.min(have, 99)}/${n}</b><span class="visually-hidden"> ${esc(INGREDIENTS[id].name)}</span></li>`;
  }).join('');
}

function renderKitchen() {
  const { farm } = state;
  const m = gardenMood(state);
  $('kitchen-mood').innerHTML = `<div class="km-heart">${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}</div><div class="km-main"><strong>${m.name} garden</strong><div class="mood-bar big"><i style="width:${m.v}%"></i><em>${m.v} / 100</em></div>
      <small>${m.percent ? `+${m.percent}% coins on every bloom` : 'Eat something yummy to cheer up your garden'}${m.next ? ` · ${m.next.name} at ${m.next.at}` : ''}</small></div>
    <ul class="km-boosts" aria-label="Active food boosts">${Array.from({ length: MAX_BOOSTS }, (_, i) => {
      const b = farm.boosts[i];
      return b ? `<li>${dishSVG(b.recipe)}<span><strong>${esc(foodBoostText(b.kind, b.v))}</strong>${plural(b.left, 'session')} left</span></li>` : '<li class="none"><span>Room for a snack</span></li>';
    }).join('')}</ul>`;

  const ready = RECIPES.filter((r) => canCook(r, farm.pantry));
  const list = cookFilter === 'ready' ? ready : [...ready, ...RECIPES.filter((r) => !ready.includes(r))];
  const done = Object.keys(farm.cooked).length;
  $('cook-count').textContent = `${done} of ${RECIPES.length} dishes discovered`;
  document.querySelectorAll('#cook-filter button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.filter === cookFilter)));
  $('recipes').innerHTML = list.length ? list.map((r) => {
    const can = ready.includes(r);
    const best = farm.cooked[r.id];
    return `<li><div class="item recipe ${can ? 'can' : ''} ${best ? 'made' : ''}">${best ? starsHTML(best) : '<span class="new-chip">New</span>'}${dishSVG(r.id)}<h4>${esc(r.name)}</h4>
      <p class="boost">${esc(foodBoostText(...r.boost))}</p><ul class="needs">${needsHTML(r)}</ul>
      <button type="button" class="btn ${can ? 'btn-gold' : 'btn-secondary'}" data-cook="${r.id}" ${can && !focusing() ? '' : 'disabled'}>${can ? `Cook <span class="steps">${stepsLabel(r)}</span>` : 'Need more'}</button></div></li>`;
  }).join('') : '<li class="muted">Nothing to cook with yet. Harvest crops and collect from your animals on the farm.</li>';

  const foods = Object.entries(farm.fridge).map(([k, n]) => ({ r: recipeById(k.split(':')[0]), stars: Number(k.split(':')[1]), n }));
  const total = foods.reduce((t, x) => t + x.n, 0);
  $('tab-fridge').textContent = total ? `Fridge (${total})` : 'Fridge';
  $('fridge').innerHTML = foods.length ? foods.map(({ r, stars, n }) => `<li><div class="item food">${n > 1 ? `<span class="count-chip">×${n}</span>` : ''}${dishSVG(r.id)}${starsHTML(stars)}<h4>${esc(r.name)}</h4>
      <p class="boost">${esc(foodBoostText(...r.boost))}<br>for ${plural(stars, 'session')} · +${happyFrom(r, stars)} happy</p>
      <button type="button" class="btn btn-pink" data-eat="${r.id}" data-stars="${stars}" ${focusing() ? 'disabled' : ''}>Eat</button></div></li>`).join('')
    : '<li class="muted">Your fridge is empty. Cook something cute!</li>';

  $('pantry').innerHTML = Object.entries(INGREDIENTS).map(([id, x]) => {
    const n = farm.pantry[id] || 0;
    return `<li class="${n ? '' : 'none'}">${itemSVG(id)}<span><strong>${esc(x.name)}</strong><small>${esc(x.from)}</small></span><b>${n}</b></li>`;
  }).join('');
}

// ---------- eating ----------

async function eatDish(id, stars, host) {
  const res = await sendMessage({ type: 'eat', recipe: id, stars });
  if (!res?.ok) {
    ui.toast(`<span>${esc(res?.error || 'That dish is gone.')}</span>`, 'bad');
    if ($('kitchen').open) say('kitchen-msg', res?.error || 'That dish is gone.', true);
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

function openRecipe(id) {
  const recipe = recipeById(id);
  const back = () => ui.openPanel('kitchen');
  $('kitchen').close();
  playRecipe({
    dialog: $('cook'),
    recipe,
    sounds: ui.sounds,
    finish: (stars) => sendMessage({ type: 'cook', recipe: id, stars }),
    eat: async (stars) => { await eatDish(id, stars, $('cook')); back(); },
    again: back,
  });
}

// ---------- taps ----------

export function initFarm(hooks) {
  ui = hooks;

  $('mood').addEventListener('click', () => ui.openPanel('kitchen'));

  $('seed-tray').addEventListener('click', (e) => {
    const b = e.target.closest('[data-seed]');
    if (!b) return;
    seed = b.dataset.seed;
    renderPatch(state.farm.patch.filter(isRipe).length);
    $('seed-tray').querySelector(`[data-seed="${seed}"]`).focus({ preventScroll: true });
    say('farm-msg', `${cropById(seed).name} picked. Tap some empty soil to plant it.`);
  });

  $('patch').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tile]');
    if (!b) return;
    const tile = Number(b.dataset.tile);
    const t = state.farm.patch[tile];
    if (t && !isRipe(t)) return say('farm-msg', `Your ${cropById(t.crop).name.toLowerCase()} needs ${plural(Math.ceil(cropById(t.crop).minutes - t.min), 'more focus minute')}.`);
    if (t) {
      const r = await act({ type: 'harvest', tile }, 'farm-msg');
      if (r) { ui.sounds.pop(); say('farm-msg', `Harvested ${gotText(r.got)}!`); }
    } else {
      const r = await act({ type: 'plantCrop', tile, crop: seed }, 'farm-msg');
      if (r) { ui.sounds.pop(); say('farm-msg', `Planted! It grows while you focus.`); }
    }
    $('patch').querySelector(`[data-tile="${tile}"]`)?.focus({ preventScroll: true });
  });
  $('harvest-all').addEventListener('click', async () => {
    const r = await act({ type: 'harvest' }, 'farm-msg');
    if (!r) return;
    ui.sounds.chime();
    say('farm-msg', `Harvested ${gotText(r.got)}!`);
  });
  $('plant-all').addEventListener('click', async () => {
    const r = await act({ type: 'plantCrop', crop: seed }, 'farm-msg');
    if (r) { ui.sounds.pop(); say('farm-msg', `Planted ${r.planted}${r.cost ? ` for ${plural(r.cost, 'coin')}` : ''}. They grow while you focus.`); }
  });

  $('barnyard').addEventListener('click', (e) => {
    const b = e.target.closest('[data-animal]');
    if (!b) return;
    picked = picked === b.dataset.animal ? null : b.dataset.animal;
    renderBarn(state.farm.animals.filter((a) => a.waiting).length);
    ui.sounds.pop();
    const node = $('barnyard').querySelector(`[data-animal="${CSS.escape(b.dataset.animal)}"]`);
    node?.focus({ preventScroll: true });
    node?.classList.add('boing');
  });
  $('collect-all').addEventListener('click', async () => {
    const r = await act({ type: 'collect' }, 'barn-msg');
    if (r) { ui.sounds.chime(); say('barn-msg', `Collected ${gotText(r.got)}!`); }
  });
  $('critter-card').addEventListener('change', async (e) => {
    if (e.target.id !== 'cc-name') return;
    const name = e.target.value;
    e.target.blur();
    const r = await act({ type: 'renameAnimal', id: picked, name }, 'barn-msg');
    if (r) say('barn-msg', `Hello, ${r.animal.name}!`);
    else renderFarm(state);
  });
  $('critter-card').addEventListener('click', async (e) => {
    const what = e.target.closest('[data-act]')?.dataset.act;
    const a = state.farm.animals.find((x) => x.id === picked);
    if (!what || !a) return;
    if (what === 'collect') {
      const r = await act({ type: 'collect', id: a.id }, 'barn-msg');
      if (r) { ui.sounds.pop(); say('barn-msg', `${a.name} gave you ${gotText(r.got)}!`); }
    } else if (what === 'pet') {
      const r = await act({ type: 'keepAsPet', id: a.id, on: !a.pet }, 'barn-msg');
      if (r) { ui.sounds.chime(); say('barn-msg', r.animal.pet ? `${a.name} is your pet now! Look for ${a.name} on your garden lawn.` : `${a.name} is back in the barnyard.`); }
    } else {
      const info = animalById(a.kind);
      $('bye-title').textContent = `Say goodbye to ${a.name}?`;
      $('bye-pic').innerHTML = `${animalSVG(a.kind)}<span aria-hidden="true">→</span>${itemSVG(info.meat)}<b>×${MEAT_PER_ANIMAL}</b>`;
      $('bye-text').textContent = `${a.name} will leave the farm for good and you'll get ${MEAT_PER_ANIMAL} ${lower(info.meat)} to cook with. This can't be undone.`;
      $('bye').dataset.animal = a.id;
      $('bye').returnValue = '';
      $('bye').showModal();
    }
  });
  $('bye').addEventListener('close', async () => {
    if ($('bye').returnValue !== 'cook') return;
    const r = await act({ type: 'toKitchen', id: $('bye').dataset.animal }, 'barn-msg');
    if (!r) return;
    say('barn-msg', `Thank you, ${r.name}. You got ${gotText(r.got)}.`);
    ui.toast(`${gotIcons(r.got)}<span>Thank you, <strong>${esc(r.name)}</strong>. +${esc(gotText(r.got))}</span>`);
  });
  $('animal-shop').addEventListener('click', async (e) => {
    const kind = e.target.closest('[data-adopt-animal]')?.dataset.adoptAnimal;
    if (!kind) return;
    const r = await act({ type: 'buyAnimal', kind }, 'barn-msg');
    if (!r) return;
    picked = r.animal.id;
    ui.sounds.chime();
    say('barn-msg', `Say hi to ${r.animal.name}! Babies grow up while you focus.`);
    renderFarm(state);
  });

  $('cook-filter').addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]')?.dataset.filter;
    if (f) { cookFilter = f; renderKitchen(); }
  });
  $('recipes').addEventListener('click', (e) => {
    const id = e.target.closest('[data-cook]')?.dataset.cook;
    if (id) openRecipe(id);
  });
  $('fridge').addEventListener('click', (e) => {
    const b = e.target.closest('[data-eat]');
    if (b) { b.disabled = true; eatDish(b.dataset.eat, Number(b.dataset.stars), $('kitchen')); }
  });
}

/** What happened on the farm while you focused, as a toast. */
export function farmNews(news) {
  if (!news) return;
  const parts = [];
  if (news.ripe) parts.push(`${plural(news.ripe, 'crop')} ${news.ripe === 1 ? 'is' : 'are'} ripe`);
  if (news.made) parts.push(`your animals made ${plural(news.made, 'goodie')}`);
  if (parts.length) ui.toast(`${itemSVG('carrot')}<span><strong>Farm news:</strong> ${parts.join(' and ')}!</span>`);
  for (const n of news.grownUp || []) ui.toast(`<span><strong>${esc(n)}</strong> is all grown up!</span>`, 'pet');
}
