// The kitchen: a cozy room next to the garden and the farm. The shelves show what you've grown, the
// menu board shows what you can cook, and finished dishes wait on the table until you eat them.
// The rules are in lib/farm.js and the background worker saves every action.

import {
  CROPS, ANIMALS, INGREDIENTS, RECIPES, MEAT_PER_ANIMAL, recipeById, canCook, missingFor, foodBoostText, MAX_BOOSTS, happyFrom, animalPrice, barnFor, isGrown, isRipe, cropLook, cookingWaits, minutesLeft, starOf,
} from '../lib/farm.js';
import { itemSVG, dishSVG, starsHTML, heartSVG, animalSVG } from '../lib/farm-art.js';
import { petName, squishySVG } from '../lib/squishies.js';
import { plantSVG, speciesName } from '../lib/plants.js';
import { legacyPot } from '../lib/catalog.js';
import { coinSVG, esc, burst, draw } from '../lib/ui.js';
import { sendMessage } from '../lib/store.js';
import { playRecipe, stepsLabel } from './cooking.js';
import { farmOpen, gardenMood, pickSeed } from './farm.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

let state = null;
let ui = null; // { toast, sounds, openPanel, goTo, hearts }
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
  if ($('ingredient').open) renderIngredient();
}

function boostsHTML() {
  return state.farm.boosts.map((b) => `<li title="${esc(`${recipeById(b.recipe).name}: ${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}">${dishSVG(b.recipe)}<b aria-hidden="true">${b.left}</b><span class="visually-hidden">${esc(`${foodBoostText(b.kind, b.v)}, ${plural(b.left, 'session')} left`)}</span></li>`).join('');
}

function renderMood(open) {
  const m = gardenMood(state);
  $('garden').dataset.mood = String(open ? m.index : 0);
  $('mood').hidden = !open;
  draw($('mood'), `${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}<span class="mood-text"><strong>${m.name} garden</strong><span class="mood-bar"><i style="width:${m.v}%"></i></span></span><ul>${boostsHTML()}</ul>`);
  $('mood').title = `Garden happiness ${m.v}/100${m.percent ? `: +${m.percent}% coins` : ''}. Eat yummy food to cheer it up.`;
}

function renderRoom(ready) {
  const { farm, pets } = state;
  const waits = focusing(); // the stove is off, but you can still look around and have a snack

  $('menu-title').textContent = waits ? 'For your break' : 'On the menu';
  draw($('menu-board'), ready.length
    ? ready.slice(0, 3).map((r) => `<li><button type="button" data-cook="${r.id}" ${waits ? 'aria-disabled="true"' : ''} title="${esc(`${foodBoostText(...r.boost)}. ${waits ? 'You can cook it when your focus session is over' : 'Cook it now'}`)}">${dishSVG(r.id)}<span>${esc(r.name)}${farm.cooked[r.id] ? '' : ' <em>new</em>'}</span></button></li>`).join('')
    : '<li class="none">Nothing to cook yet. The farm will help!</li>');

  // The shelves hold what you really have, fullest jars first. Room left over shows what you've run out of
  // (faded), starting with what would finish the most dishes. Tap any of them to see what you need.
  const stock = Object.entries(farm.pantry).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const last = RECIPES.map(shortOf).filter((short) => short.length === 1).map((short) => short[0].id); // the one thing a dish is still short of
  const finishes = (id) => last.filter((x) => x === id).length;
  const out = Object.keys(INGREDIENTS).filter((id) => !farm.pantry[id] && state.level >= sourceOf(id).level)
    .sort((a, b) => finishes(b) - finishes(a)).map((id) => [id, 0]);
  const jars = [...stock, ...out].map(([id, n]) => {
    const { name } = INGREDIENTS[id];
    return `<button type="button" class="k-jar${n ? '' : ' out'}" data-ingredient="${id}" aria-haspopup="dialog" aria-label="${esc(`${name}, ${n ? `you have ${n}` : 'none yet'}`)}">${itemSVG(id)}${n ? `<b>${n}</b>` : ''}<span class="k-tag">${esc(name)}${n ? '' : '<small>none yet</small>'}</span></button>`;
  });
  const hidden = stock.length - SHELF_ROOM + 1;
  if (hidden > 1) jars.splice(SHELF_ROOM - 1, Infinity, `<button type="button" class="k-jar more" data-open="pantry-panel" aria-label="${hidden} more in the pantry">+${hidden}</button>`);
  draw($('shelf-items'), [0, 5, 10].map((i) => `<span class="k-shelf">${jars.slice(i, i + 5).join('')}</span>`).join(''));

  const foods = dishes(farm);
  const total = foods.reduce((t, x) => t + x.n, 0);
  const room = 4;
  draw($('table-dishes'), foods.length
    ? foods.slice(0, room).map(({ r, stars, n }) => `<li><button type="button" class="k-dish" data-eat="${r.id}" data-stars="${stars}" title="${esc(`${r.name}: ${foodBoostText(...r.boost)} for ${plural(stars, 'session')}${farm.credit[`${r.id}:${stars}`] ? `. Courtesy of ${guests(farm.credit[`${r.id}:${stars}`])}` : ''}`)}" aria-label="${esc(`Eat ${r.name}: ${foodBoostText(...r.boost)} for ${plural(stars, 'session')}`)}">${n > 1 ? `<span class="count-chip">×${n}</span>` : ''}${dishSVG(r.id)}<span class="k-eat">Eat</span></button></li>`).join('')
      + (foods.length > room ? `<li><button type="button" class="k-dish k-more" data-open="fridge">+${foods.length - room} in the fridge</button></li>` : '')
    : `<li class="k-nofood">The table is set. What will you cook${waits ? ' on your break' : ''}?</li>`);
  $('fridge-label').textContent = total ? `Fridge · ${total}` : 'Fridge';
  $('badge-fridge').hidden = !total;
  $('badge-fridge').innerHTML = `${total > 9 ? '9+' : total}<span class="visually-hidden"> dishes to eat</span>`;
  $('place-kitchen').classList.toggle('waiting', waits);

  // The newest flower from your garden stands on the windowsill.
  const flower = state.history.reduce((a, h) => (h.status === 'grown' && !(a?.endedAt > h.endedAt) ? h : a), null);
  draw($('k-flower'), flower ? plantSVG({ species: flower.species, seed: flower.seed, pot: flower.pot || legacyPot(flower.seed), variant: flower.variant }) : '');
  $('k-flower').title = flower ? `Your newest flower: ${speciesName(flower.species).toLowerCase()}` : '';

  // One of your pets helps out in a chef's hat.
  const animal = chefAnimal();
  const art = animal ? animalSVG(animal.kind, { baby: !isGrown(animal) }) : pets.equipped[0] ? squishySVG(pets.equipped[0]) : '';
  const look = art ? `<svg class="k-hat${animal && !isGrown(animal) ? ' baby' : ''}" viewBox="0 0 60 46"><path d="M14 32C2 31 3 14 15 15 16 3 42 3 44 15 57 14 58 31 46 32V43H14Z" fill="#fff" stroke="#3b2a22" stroke-width="3" stroke-linejoin="round"/><path d="M14 35h32" stroke="#3b2a22" stroke-width="2.500"/></svg><span class="k-chef-body">${art}</span>` : '';
  draw($('chef-btn'), look);
  $('k-chef').hidden = !art;
  $('chef-btn').setAttribute('aria-label', `Chef ${animal?.name || (pets.equipped.length ? petName(pets, pets.equipped[0]) : '')}. Ask for a tip`);
}

const SHELF_ROOM = 15;
const chefAnimal = () => state.farm.animals.find((a) => a.pet);
const TIPS = [
  'Every flower you grow brings us honey!', 'Peelings turn into compost for the farm.', 'More stars make a boost last longer.', 'A happy garden earns more coins.',
  'Pets like me are never on the menu!', 'Boosts count when your flower blooms, so eat up first!', 'I keep the pot warm. It likes that.', 'Three different boosts fit in one tummy.',
];
let lastTip = -1;

/** Tap the chef for a tip, or for what to cook next. */
function chefTip() {
  const s = state.session;
  if (focusing()) return `Shh, your ${speciesName(s.species).toLowerCase()} is growing! See you in ${plural(minutesLeft(s, Date.now()), 'minute')}.`;
  const fresh = readyRecipes(state.farm).find((r) => !state.farm.cooked[r.id]);
  if (fresh && lastTip === -1) { lastTip = -2; return `Shall we try ${fresh.name}? We have everything!`; }
  lastTip = (lastTip < 0 ? Math.floor(Math.random() * TIPS.length) : lastTip + 1) % TIPS.length;
  return TIPS[lastTip];
}

/** What goes into a dish, with how many you have. Tap one for its card; `on` is the one whose card you're reading. */
function needsHTML(r, on = '') {
  return Object.entries(r.needs).map(([id, n]) => {
    const have = state.farm.pantry[id] || 0;
    const about = esc(`${INGREDIENTS[id].name}: you have ${have}, this needs ${n}`);
    const inside = `${itemSVG(id)}<b aria-hidden="true">${Math.min(have, 99)}/${n}</b>`;
    // The cookbook has about 90 of these, too many to Tab through. There the keyboard has the pantry and the "Get" buttons.
    return `<li class="${have >= n ? 'ok' : 'short'}">${id === on ? `<span title="${about}">${inside}<span class="visually-hidden">${about}</span></span>`
      : `<button type="button" data-ingredient="${id}" title="${about}" aria-label="${about}" ${on ? '' : 'tabindex="-1"'}>${inside}</button>`}</li>`;
  }).join('');
}

/** What a dish is still short of. */
const shortOf = (r) => Object.entries(r.needs).map(([id, n]) => ({ id, n: n - (state.farm.pantry[id] || 0), opens: sourceOf(id).level })).filter((x) => x.n > 0);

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
  $('cook-wait').hidden = !focusing();
  if (focusing()) $('cook-wait').textContent = cookingWaits(state.session, Date.now());
  draw($('recipes'), list.length ? list.map((r) => {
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
  }).join('') : '<li class="muted">Nothing to cook with yet. Harvest crops and collect from your animals on the farm.</li>');
}

function renderFridge() {
  const { farm } = state;
  const m = gardenMood(state);
  draw($('kitchen-mood'), `<div class="km-heart">${heartSVG(m.index ? '#ff7fa6' : '#e9c9d2')}</div><div class="km-main"><strong>${m.name} garden</strong><div class="mood-bar big"><i style="width:${m.v}%"></i><em>${m.v} / 100</em></div>
      <small>${m.percent ? `+${m.percent}% coins on every bloom` : 'Eat something yummy to cheer up your garden'}${m.next ? ` · ${m.next.name} at ${m.next.at}` : ''}</small></div>
    <ul class="km-boosts" aria-label="Active food boosts">${Array.from({ length: MAX_BOOSTS }, (_, i) => {
      const b = farm.boosts[i];
      return b ? `<li>${dishSVG(b.recipe)}<span><strong>${esc(foodBoostText(b.kind, b.v))}</strong>${plural(b.left, 'session')} left</span></li>` : '<li class="none"><span>Room for a snack</span></li>';
    }).join('')}</ul>`);
  const foods = dishes(farm);
  draw($('fridge-list'), foods.length ? foods.map(({ r, stars, n }) => `<li><div class="item food">${n > 1 ? `<span class="count-chip">×${n}</span>` : ''}${dishSVG(r.id)}${starsHTML(stars)}<h4>${esc(r.name)}</h4>
      ${farm.credit[`${r.id}:${stars}`] ? `<p class="courtesy">Courtesy of ${esc(guests(farm.credit[`${r.id}:${stars}`]))}</p>` : ''}
      <p class="boost">${esc(foodBoostText(...r.boost))}<br>for ${plural(stars, 'session')} · +${happyFrom(r, stars)} happy</p>
      <button type="button" class="btn btn-pink" data-eat="${r.id}" data-stars="${stars}">Eat</button></div></li>`).join('')
    : '<li class="muted">Your fridge is empty. Cook something cute!</li>');
}

function renderPantry() {
  draw($('pantry'), Object.entries(INGREDIENTS).map(([id, x]) => {
    const n = state.farm.pantry[id] || 0;
    const src = sourceOf(id);
    const shut = state.level < src.level;
    return `<li><button type="button" class="${n ? '' : 'none'}" data-ingredient="${id}" aria-haspopup="dialog">${itemSVG(id)}<span><strong>${esc(x.name)}</strong><small>${esc(shut ? `Opens at level ${src.level}` : x.from)}</small></span><b>${n}</b></button></li>`;
  }).join(''));
}

// ---------- one ingredient: how to get more, and what it makes ----------

let shown = ''; // whose card is open
let trail = []; // the ingredients you looked at before it, for the back arrow

function openIngredient(id) {
  trail = $('ingredient').open ? [...trail.filter((x) => x !== id), shown] : [];
  showIngredient(id);
}

function showIngredient(id) {
  shown = id;
  renderIngredient();
  ui.sounds.pop();
  if (!$('ingredient').open) $('ingredient').showModal(); // on top of the pantry or the cookbook, so closing it takes you back there
  $('ing-body').scrollTop = 0;
  $('ing-title').focus({ preventScroll: true });
}

/** How to get more of an ingredient, what's already on its way, and where to go for it. */
function howToGet(id) {
  const { farm, level, session } = state;
  const src = sourceOf(id);
  const text = `${INGREDIENTS[id].from}.`;
  if (level < src.level) return { text, facts: [`Opens at level ${src.level}`], now: `Your garden is level ${level}. Every flower you grow helps it level up!`, go: 'Grow a flower' };
  if (src.crop) {
    const { price, minutes, gives } = src.crop;
    const mine = farm.patch.filter((t) => t?.crop === id);
    const ripe = mine.filter(isRipe).length;
    const next = mine.filter((t) => !isRipe(t)).map((t) => cropLook(farm, t, session, Date.now())).sort((a, b) => a.after - b.after);
    let now = '';
    if (ripe) now = `${ripe} ${ripe === 1 ? 'is' : 'are'} ripe and ready to pick!`;
    else if (next.length) {
      const { after } = next[0];
      const one = next.length === 1;
      now = `${next.length} growing on your farm${focusing() && after ? `. After this session, ${one ? 'it' : 'the next one'} needs ${plural(after, 'more focus minute')}.`
        : `,${one ? '' : ' the next one'} ripe ${focusing() ? 'when your focus session is over!' : `after ${plural(after, 'more focus minute')}.`}`}`;
    }
    return { text, facts: [price ? `${coinSVG} ${price} a seed` : 'Free seeds', `${minutes} focus minutes`, `Gives ${gives}`], now, go: ripe ? `Go pick ${ripe === 1 ? 'it' : 'them'}` : farm.patch.every(Boolean) ? 'Go to your farm' : 'Go plant some' };
  }
  if (!src.animal) {
    return { text, facts: ['1 for every flower'], now: focusing() ? `Your ${speciesName(session.species).toLowerCase()} is growing right now. The bees bring honey when it blooms!` : '', go: focusing() ? 'See your flower' : 'Grow a flower' };
  }
  const { animal } = src;
  const meat = animal.meat === id;
  const mine = farm.animals.filter((a) => a.kind === animal.id && !(meat && a.pet)); // pets never go to the kitchen
  const grown = mine.filter(isGrown);
  const waiting = meat ? 0 : grown.reduce((t, a) => t + a.waiting, 0);
  const facts = [meat ? `Gives ${MEAT_PER_ANIMAL}` : `1 every ${animal.every} focus minutes`];
  if (farm.whose[id]) facts.push(`Yours is from ${esc(guests(farm.whose[id]))}`);
  if (waiting) return { text, facts, now: `${waiting} ${waiting === 1 ? 'is' : 'are'} waiting for you on the farm!`, go: 'Go collect' };
  if (grown.length) return { text, facts, now: `${crew(grown)} ${meat ? 'all grown up' : 'making more while you focus'}.`, go: 'Go to your farm' };
  if (mine.length) return { text, facts, now: `${esc(mine[0].name)} is still a baby. Grown up in ${plural(Math.ceil(animal.grow - mine[0].age), 'more focus minute')}.`, go: 'Go to your farm' };
  const baby = animal.baby.toLowerCase();
  const price = animalPrice(farm, animal.id);
  facts.push(price ? `${coinSVG} ${price} for a ${baby}` : `Your first ${baby} is free`);
  const pets = farm.animals.some((a) => a.kind === animal.id); // only pets are left at this point
  return { text, facts, now: farm.animals.length >= barnFor(level) ? 'Your barnyard is full right now.' : pets ? 'Pets never go to the kitchen, so yours are safe!' : '', go: `Adopt a ${baby}`, adopt: true };
}

/** "Nugget is", "Nugget and Peanut are", "Nugget and 2 friends are" */
const crew = (list) => `${esc(list[0].name)}${list.length === 2 ? ` and ${esc(list[1].name)}` : list.length > 2 ? ` and ${list.length - 1} friends` : ''} ${list.length === 1 ? 'is' : 'are'}`;

function renderIngredient() {
  const id = shown;
  const { farm, level } = state;
  const n = farm.pantry[id] || 0;
  const how = howToGet(id);
  $('ing-title').textContent = INGREDIENTS[id].name;
  $('ing-back').hidden = !trail.length;
  if (trail.length) $('ing-back').setAttribute('aria-label', `Back to ${INGREDIENTS[trail.at(-1)].name.toLowerCase()}`);
  // What you can cook now comes first, then what's closest.
  const shut = (x) => x.short.some((s) => s.opens > level);
  const list = RECIPES.filter((r) => r.needs[id]).map((r) => ({ r, short: shortOf(r) })).sort((a, b) => shut(a) - shut(b) || a.short.length - b.short.length);
  draw($('ing-body'), `<div class="ing-top">
      <div class="ing-pic${n ? '' : ' none'}">${itemSVG(id)}<span class="k-label">${n ? `You have ${n}` : 'None yet'}</span></div>
      <div><h3 class="shelf-title">How to get ${n ? 'more' : 'some'}</h3>
        <p>${esc(how.text)}</p>
        <ul class="ing-facts">${how.facts.map((f) => `<li>${f}</li>`).join('')}</ul>
        ${how.now ? `<p class="ing-now">${how.now}</p>` : ''}
        <button type="button" class="btn btn-primary" ${how.adopt ? 'data-open="adopt"' : `data-find="${id}"`}>${how.go} →</button></div></div>
    <h3 class="shelf-title">What it makes</h3>
    ${focusing() ? `<p class="cook-wait">${esc(cookingWaits(state.session, Date.now()))}</p>` : ''}
    <ul class="ing-dishes">${list.map(({ r, short }) => `<li class="ing-dish${short.length ? '' : ' can'}${farm.cooked[r.id] ? ' made' : ''}">${dishSVG(r.id)}
      <div><h4>${esc(r.name)}${farm.cooked[r.id] ? starsHTML(farm.cooked[r.id]) : ' <em>new</em>'}</h4><p>${esc(foodBoostText(...r.boost))}</p>
        <div class="ing-needs"><ul class="needs">${needsHTML(r, id)}</ul>${short.length ? `<p class="ing-short">Still need: <strong>${short.map((x) => `${esc(INGREDIENTS[x.id].name.toLowerCase())}${x.n > 1 ? ` ×${x.n}` : ''}${x.opens > level ? ` (level ${x.opens})` : ''}`).join(', ')}</strong></p>` : ''}</div></div>
      ${short.length ? '' : `<button type="button" class="btn btn-gold" data-cook="${r.id}" ${focusing() ? 'disabled' : ''}>Cook <span class="steps">${stepsLabel(r)}</span></button>`}</li>`).join('')}</ul>`);
}

/** Go to where an ingredient comes from, with a hint about what to do there. */
export function find(id) {
  const { crop, animal, place, level } = sourceOf(id);
  const { name, from } = INGREDIENTS[id];
  const shut = state.level < level; // growing flowers is how you get there
  if (crop && !shut) pickSeed(id);
  ui.goTo(shut ? 'garden' : place);
  if (crop && !shut) return;
  const mine = animal ? state.farm.animals.filter((a) => a.kind === animal.id) : [];
  const hint = shut ? `${name} opens at level ${level}. Every flower you grow helps!`
    : !animal ? focusing() ? 'The bees bring honey when your flower blooms.' : 'Grow a flower and the bees will make honey for you.'
      : !mine.length ? `${from}. Adopt a ${animal.baby.toLowerCase()} first!`
        : `${from}. ${animal.meat === id ? 'Tap a grown one to choose.' : mine.some((a) => a.waiting) ? 'Tap the ones with a bubble to collect.' : 'They work while you focus.'}`;
  ui.toast(`${itemSVG(id)}<span>${esc(hint)}</span>`);
}

// ---------- who's for dinner: dishes with meat thank the animal by name ----------

const COOKED = [
  (n) => `Courtesy of ${n}. Gone, but never forgotten.`,
  (n) => `Courtesy of ${n}, who gave it everything. Literally.`,
  (n) => `Courtesy of ${n}. Thanks for dinner, buddy.`,
  (n) => `Starring ${n}, in the role of a lifetime.`,
  (n) => `Made with love, and with ${n}.`,
  (n) => `In loving memory of ${n}. Best served hot.`,
];
const EATEN = [
  (n) => `You just ate ${n}. ${n} was delicious.`,
  (n) => `${n} is in a better place now: your tummy.`,
  (n) => `You and ${n} have never been closer.`,
  (n) => `Tastes like friendship. And ${n}.`,
  (n) => `Sorry, ${n}. You were just too tasty.`,
  (n) => `${n} always wanted to go places. Down the hatch!`,
];
/** "Nugget", "Nugget and Pudding", "Nugget and friends" */
const guests = (list = []) => {
  const names = [...new Set(list)];
  return names.length > 2 ? `${names[0]} and friends` : names.join(' and ');
};

/** The animal in a dish floats by with a halo, and we say a few words. Nothing for a dish without meat. */
function tribute(recipe, name, lines) {
  const animal = starOf(recipe);
  if (!animal) return '';
  const someone = `a very brave ${animal.name.toLowerCase()}`; // cooked before anybody kept track of names
  const line = name ? pickOne(lines)(name) : lines === COOKED ? `Courtesy of ${someone}.` : `You just ate ${someone}. It was delicious.`;
  return `<span class="angel" aria-hidden="true"><svg class="wings" viewBox="0 0 120 60" focusable="false"><g fill="#fff" stroke="#3b2a22" stroke-width="3" stroke-linejoin="round"><path d="M52 40C40 10 14 2 4 10c-3 8 2 14 8 16-3 6 3 12 9 12-1 7 8 11 14 9 5 5 13 2 17-7Z"/><path d="M68 40c12-30 38-38 48-30 3 8-2 14-8 16 3 6-3 12-9 12 1 7-8 11-14 9-5 5-13 2-17-7Z"/></g></svg>${animalSVG(animal.id)}</span><p class="tribute">${esc(line)}</p>`;
}

// ---------- eating and cooking ----------

async function eatDish(id, stars, host) {
  const res = await sendMessage({ type: 'eat', recipe: id, stars });
  if (!res?.ok) {
    ui.toast(`<span>${esc(res?.error || 'That dish is gone.')}</span>`, 'bad');
    return false;
  }
  const { before, after, kind, v, left, thanks } = res.result;
  const words = tribute(recipeById(id), thanks, EATEN);
  const show = document.createElement('div');
  show.className = 'eat-show';
  show.innerHTML = `<div class="eat-card" role="status"><div class="eat-dish">${dishSVG(id)}</div><div class="ck-burst" aria-hidden="true"></div><h3>Nom nom nom!</h3>${words}
    <div class="mood-bar big"><i style="width:${before}%"></i><em>${after} / 100 happy</em></div><p><strong>${esc(foodBoostText(kind, v))}</strong> for ${plural(left, 'focus session')}</p></div>`;
  show.popover = 'manual'; // on top of everything, however small the panel is that you're eating in
  host.appendChild(show);
  show.showPopover();
  const dish = show.querySelector('.eat-dish');
  [250, 750, 1250].forEach((ms, i) => setTimeout(() => { dish.dataset.bites = String(i + 1); ui.sounds.pop(); }, ms));
  setTimeout(() => { show.querySelector('.mood-bar i').style.width = `${after}%`; burst(show.querySelector('.ck-burst')); ui.sounds.chime(); }, 1650);
  if (words) setTimeout(() => { if (show.isConnected) ui.sounds.call(starOf(recipeById(id)).id, { soft: true }); }, 2300); // a faint voice from above
  await new Promise((r) => { const t = setTimeout(r, words ? 6200 : 4200); show.addEventListener('click', () => { clearTimeout(t); r(); }); });
  show.remove();
  return true;
}

/** The stove is off while you focus: say so, and say when to come back. */
const sayWait = () => ui.toast(`<span>${esc(cookingWaits(state.session, Date.now()))}</span>`);

export function openRecipe(id) {
  if (focusing()) { sayWait(); return; }
  const recipe = recipeById(id);
  const began = Date.now(); // a dish you've started can be finished, even if a focus session begins meanwhile
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  const back = () => { $('cook').close(); $('table-dishes').querySelector('button')?.focus({ preventScroll: true }); };
  playRecipe({
    dialog: $('cook'),
    recipe,
    sounds: ui.sounds,
    finish: async (stars) => {
      const res = await sendMessage({ type: 'cook', recipe: id, stars, began });
      if (res?.result?.compost) ui.toast('<span>The peelings became <strong>+1 compost</strong> for your farm</span>');
      return { ...res, words: res?.ok ? tribute(recipe, res.result.thanks, COOKED) : '' };
    },
    eat: async (stars) => { await eatDish(id, stars, $('cook')); back(); },
    again: back,
  });
}

/** What would help most right now, and where it is: this is how the three places point at each other. */
export function nextStep(st, place) {
  if (!farmOpen(st)) return null;
  const { farm } = st;
  const bare = farm.patch.every((t) => !t);
  const plantToo = { icon: itemSVG('wheat'), text: 'Your field is empty: plant crops to grow with your flower', go: 'farm' };
  if (st.session?.kind === 'focus') return bare && place !== 'farm' ? plantToo : null; // the rest can wait
  const ripe = farm.patch.filter(isRipe).length;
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
    return fresh ? cookIt(fresh) : bare ? plantToo : null;
  }
  if (place === 'farm') {
    if (ripe + waiting || !farm.animals.length || bare) return null; // there's something to do right here
    if (fresh) return cookIt(fresh);
    return { icon: itemSVG('honey'), text: 'Plant a flower: everything here grows with it', go: 'garden' };
  }
  if (hungry) return null; // the table says "Eat"
  if (farm.boosts.length) return { icon: dishSVG(farm.boosts[0].recipe), text: 'You\'re boosted! Grow a flower now', go: 'garden' };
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
  let hush;
  $('chef-btn').addEventListener('click', () => {
    const animal = chefAnimal();
    if (animal) ui.sounds.call(animal.kind, { baby: !isGrown(animal), soft: true });
    else ui.sounds.pop();
    $('chef-say').textContent = chefTip();
    $('chef-say').classList.add('show');
    ui.hearts($('k-chef'), 2);
    clearTimeout(hush);
    hush = setTimeout(() => $('chef-say').classList.remove('show'), 4500);
  });
  $('stove').addEventListener('click', () => {
    if (focusing()) { sayWait(); return; }
    ui.openPanel('cookbook');
  });
  $('cook-filter').addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]')?.dataset.filter;
    if (f) { cookFilter = f; renderCookbook(readyRecipes(state.farm)); }
  });
  $('ing-back').addEventListener('click', () => showIngredient(trail.pop()));
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cook], [data-eat], [data-find], [data-ingredient]');
    if (!b || b.disabled) return;
    if (b.dataset.cook) openRecipe(b.dataset.cook);
    else if (b.dataset.find) find(b.dataset.find);
    else if (b.dataset.ingredient) openIngredient(b.dataset.ingredient);
    else { b.disabled = true; eatDish(b.dataset.eat, Number(b.dataset.stars), b.closest('dialog') || $('garden')).then((ok) => { if (!ok) b.disabled = false; }); }
  });
}
