// The farm: a place of its own next to the garden. Animals you adopt roam the pasture and talk, and
// the field grows with your garden level. The rules are in lib/farm.js and the background worker
// saves every action.

import {
  CROPS, cropById, cropLook, ANIMALS, animalById, animalPrice, barnFor, tilesFor, MAX_TILES, isGrown, isRipe, INGREDIENTS, happyNow, moodFor,
  FARM_LEVEL, MEAT_PER_ANIMAL, plantAgain,
} from '../lib/farm.js';
import { itemSVG, cropSVG, animalSVG, heartSVG } from '../lib/farm-art.js';
import { coinSVG, draw, esc, roomiest } from '../lib/ui.js';
import { sendMessage } from '../lib/store.js';
import { dayKey } from '../lib/stats.js';
import { speciesName } from '../lib/plants.js';

const $ = (id) => document.getElementById(id);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lower = (id) => INGREDIENTS[id].name.toLowerCase();
const gotText = (got) => Object.entries(got).map(([id, n]) => `${lower(id)} ×${n}`).join(', ');
const gotIcons = (got) => Object.keys(got).slice(0, 3).map((id) => itemSVG(id)).join('');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const isNight = () => $('garden').dataset.sky === 'night';
const pickOne = (list) => list[Math.floor(Math.random() * list.length)];

let state = null;
let ui = null; // { toast, sounds, openPanel, askName, goTo, place, hearts, popOut, shovel, pencil }
let seed = 'carrot';
let picked = null; // the animal being looked after in the dock
let digging = false; // holding the shovel?
let focused; // was a focus session running the last time the farm was drawn?

export const farmOpen = (st) => st.level >= FARM_LEVEL;
const focusing = () => state?.session?.kind === 'focus';
const look = (t) => cropLook(state.farm, t, state.session, Date.now());
export const gardenMood = (st) => {
  const v = happyNow(st.farm.happy, dayKey(Date.now()));
  return { v, ...moodFor(v) };
};

function say(where, text, bad = false) {
  $(where).textContent = text;
  $(where).classList.toggle('bad', bad);
}

async function act(msg, where = 'farm-msg') {
  const res = await sendMessage(msg);
  if (!res?.ok) say(where, res?.error || 'That did not work. Try again.', true);
  return res?.ok ? res.result : null;
}

/** What you just picked up floats out of the spot it came from. */
function floatGot(el, got) {
  if (!el || calm.matches) return;
  const box = el.getBoundingClientRect();
  const world = $('garden').getBoundingClientRect();
  Object.entries(got).forEach(([id, n], i, all) => {
    const node = document.createElement('span');
    node.className = 'got-float';
    node.setAttribute('aria-hidden', 'true');
    node.innerHTML = `${itemSVG(id)}<b>+${n}</b>`;
    node.style.left = `${box.x - world.x + box.width / 2 + (i - (all.length - 1) / 2) * 76}px`;
    node.style.animationDelay = `${i * 45}ms`;
    node.style.top = `${box.y - world.y + box.height * 0.2}px`;
    node.addEventListener('animationend', () => node.remove());
    $('garden').appendChild(node);
  });
}

// ---------- drawing ----------

export function renderFarm(st) {
  state = st;
  const open = farmOpen(st);
  document.querySelectorAll('.travel [data-go="farm"], .travel [data-go="kitchen"]').forEach((b) => b.classList.toggle('locked', !open));
  const ripe = st.farm.patch.filter(isRipe).length;
  const waiting = st.farm.animals.filter((a) => a.waiting).length;
  $('badge-farm').hidden = !open || !(ripe + waiting);
  $('badge-farm').innerHTML = `${ripe + waiting > 9 ? '9+' : ripe + waiting}<span class="visually-hidden"> ready to collect</span>`;
  if (!open) return;
  if (focusing() !== focused) { // a session just started or ended, so the old message no longer fits
    focused = focusing();
    sayHint();
  }
  renderPatch();
  renderPasture();
  renderDock();
  renderAdopt();
}

/** The field. While a flower grows this runs again now and then, so you can watch the crops grow with it. */
function renderPatch() {
  const { farm, level } = state;
  const ripe = farm.patch.filter(isRipe).length;
  const tiles = Math.max(tilesFor(level), farm.patch.length);
  const cells = tiles + (tiles < MAX_TILES ? 1 : 0);
  $('place-farm').style.setProperty('--rows-6', String(Math.ceil(cells / 6)));
  $('place-farm').style.setProperty('--rows-4', String(Math.ceil(cells / 4))); // phones
  $('patch').style.setProperty('--cols', String(Math.min(6, cells)));
  draw($('patch'), Array.from({ length: tiles }, (_, i) => {
    const t = farm.patch[i];
    if (!t) return `<li><button type="button" class="tile-btn empty" data-tile="${i}" aria-label="Empty soil. Plant ${esc(lower(seed))} here"><span class="ghost" aria-hidden="true">${itemSVG(seed)}</span>${cropSVG('', 0)}</button></li>`;
    const c = cropById(t.crop);
    const { min, left, after } = look(t);
    const p = isRipe(t) ? 1 : Math.min(0.99, min / c.minutes);
    const wait = focusing() && !after ? `ripe when your focus session is over, in ${plural(left, 'minute')}` : `${plural(left, 'focus minute')} to go`;
    return `<li><button type="button" class="tile-btn${p >= 1 ? ' ripe' : ''}${t.rich ? ' rich' : ''}" data-tile="${i}" ${t.rich ? 'title="Planted with compost: one more to harvest"' : ''} aria-label="${esc(p >= 1 ? `Ripe ${c.name.toLowerCase()}. Harvest it` : `${c.name}, ${wait}`)}">${cropSVG(t.crop, p)}
      ${p >= 1 ? '<span class="tile-tag ready">Pick me!</span>' : `<span class="tile-tag">${left} min</span><span class="tile-bar"><i style="width:${Math.round(p * 100)}%"></i></span>`}</button></li>`;
  }).join('') + (tiles < MAX_TILES ? `<li><span class="tile-btn locked">+2 spots at<br>level ${level + 1}</span></li>` : ''));
  const ready = ripe + farm.animals.filter((a) => a.waiting).length;
  $('harvest-all').disabled = !ready;
  $('harvest-all').textContent = ready ? `Collect all (${ready})` : 'Collect all';
}

function renderDock() {
  const { farm, coins, level } = state;
  const a = farm.animals.find((x) => x.id === picked);
  if (!a) picked = null;
  $('seed-dock').hidden = !!a;
  $('critter-card').hidden = !a;
  $('compost').hidden = !farm.compost || !!a;
  $('compost').innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 12h20l-2.500 15h-15Z" fill="#8bbf6a" stroke="#3b2a22" stroke-width="2.500" stroke-linejoin="round"/><path d="M5 12c2-7 6-5 7-7 3-2 5 1 7 1 4-1 6 3 8 6Z" fill="#8a5a3f" stroke="#3b2a22" stroke-width="2.500" stroke-linejoin="round"/></svg>Compost ×${farm.compost}`;
  $('compost').title = `Cooking leaves compost. Your next ${plural(farm.compost, 'seed')} will give one more each.`;
  $('plant-all').disabled = farm.patch.every(Boolean);
  $('plant-all').title = `Plant ${lower(seed)} in every empty spot`;
  draw($('seed-tray'), CROPS.map((c) => {
    const shut = level < c.level;
    const about = shut ? `${c.name}: opens at level ${c.level}` : `${c.name}: ${c.price ? plural(c.price, 'coin') : 'free'}, ${c.minutes} focus minutes, gives ${c.gives}`;
    return `<li><button type="button" class="seed-card" data-seed="${c.id}" aria-pressed="${c.id === seed}" title="${esc(about)}" aria-label="${esc(about)}" ${shut ? 'disabled' : ''}>
      ${itemSVG(c.id)}${shut ? `<small>Lv ${c.level}</small>` : `<span class="seed-price${c.price > coins ? ' poor' : ''}">${c.price ? `${coinSVG}${c.price}` : 'Free'}</span><small>${c.minutes} min</small>`}</button></li>`;
  }).join(''));
  if (a) draw($('critter-card'), careHTML(a));
}

/** What the picked seeds cost, and when they'd be ripe if you planted them now. */
function sayHint() {
  const c = cropById(seed);
  const cost = `${c.name} seeds: ${c.price ? plural(c.price, 'coin') : 'free'}`;
  const { after } = look({ crop: seed, min: 0 });
  say('farm-msg', !focusing() ? `${cost}, ripe after ${c.minutes} focus minutes. Tap the soil to plant.`
    : `${cost}. Planted now, ${after ? `they need ${plural(after, 'focus minute')} more after this session` : 'they\'ll be ripe when your focus session is over'}.`);
}

/** What to expect from a crop that isn't ripe yet. */
function ripeText(t) {
  const { left, after } = look(t);
  const many = lower(t.crop).endsWith('ies'); // strawberries and blueberries
  const [it, them, s] = many ? ['They', 'them', ''] : ['It', 'it', 's'];
  if (!focusing()) return `need${s} ${plural(left, 'more focus minute')}. ${it} grow${s} along with your next flower`;
  const flower = speciesName(state.session.species).toLowerCase();
  return after ? `grow${s} along with your ${flower}. After this session ${it.toLowerCase()} need${s} ${plural(after, 'more focus minute')}`
    : `grow${s} along with your ${flower}. Come back when your focus session is over, in ${plural(left, 'minute')}, to pick ${them}`;
}

function careHTML(a) {
  const info = animalById(a.kind);
  const grown = isGrown(a);
  const p = grown ? a.work / info.every : a.age / info.grow;
  return `<div class="cc-pic">${animalSVG(a.kind, { baby: !grown })}</div>
    <div class="cc-info"><button type="button" class="cc-name" data-act="rename" title="Rename" aria-label="Rename ${esc(a.name)}"><span>${esc(a.name)}</span>${ui.pencil}</button>
      <p>${grown ? `Makes ${lower(info.product)}${['egg', 'truffle'].includes(info.product) ? 's' : ''} every ${info.every} focus minutes${a.pet ? ' (25% faster as your pet)' : ''}.` : `A baby! Grows up in ${plural(Math.ceil(info.grow - a.age), 'focus minute')}.`}</p>
      <div class="cc-bar" role="img" aria-label="${Math.round(p * 100)}% ${grown ? `to the next ${lower(info.product)}` : 'grown'}"><i style="width:${Math.round(p * 100)}%"></i></div></div>
    <div class="cc-acts">
      <button type="button" class="btn btn-primary" data-act="collect" ${a.waiting ? '' : 'disabled'}>${itemSVG(info.product)} Collect${a.waiting ? ` ${a.waiting}` : ''}</button>
      <button type="button" class="btn ${a.pet ? 'btn-secondary' : 'btn-pink'}" data-act="pet" title="${a.pet ? '' : 'Pets also visit your garden, work faster and never go to the kitchen'}">${a.pet ? 'Stop being a pet' : 'Keep as a pet'}</button>
      <button type="button" class="btn btn-secondary${!grown || a.pet ? ' off' : ''}" data-act="cook" title="${a.pet ? 'Pets never go to the kitchen' : grown ? '' : 'Not yet!'}">${itemSVG(info.meat)} Send to the kitchen</button></div>
    <button type="button" class="close-btn" data-act="done" aria-label="Back to the seeds"></button>`;
}

function renderAdopt() {
  const { farm, coins, level } = state;
  const room = barnFor(level);
  const full = farm.animals.length >= room;
  $('barn-count').textContent = `${farm.animals.length} of ${room} homes taken${room < 8 ? ', and each garden level adds one' : ''}.`;
  const can = full ? 0 : ANIMALS.filter((x) => level >= x.level && coins >= animalPrice(farm, x.id)).length;
  $('badge-adopt').hidden = !can;
  $('badge-adopt').innerHTML = `${can}<span class="visually-hidden"> you can adopt</span>`;
  $('gate-sign').hidden = farm.animals.length > 0;
  const free = animalPrice(farm, 'chicken') === 0;
  $('first-chick').textContent = free ? 'Adopt a chick · Free' : 'Adopt an animal';
  draw($('animal-shop'), ANIMALS.map((x) => {
    const price = animalPrice(farm, x.id);
    let action;
    if (level < x.level) action = `<button type="button" class="btn btn-secondary" disabled>Level ${x.level}</button>`;
    else if (full) action = '<button type="button" class="btn btn-secondary" disabled>No homes left</button>';
    else if (coins < price) action = `<button type="button" class="btn btn-secondary price" disabled>${coinSVG} ${price}</button><span class="need">need ${price - coins} more</span>`;
    else action = `<button type="button" class="btn btn-gold" data-adopt-animal="${x.id}">${price ? `${coinSVG} ${price} · Adopt` : 'Free · Adopt'}</button>`;
    return `<li><div class="item animal-card">${animalSVG(x.id)}<h4>${esc(x.name)}</h4><p class="makes">${itemSVG(x.product)} ${esc(INGREDIENTS[x.product].name)} every ${x.every} min</p>${action}</div></li>`;
  }).join(''));
}

// ---------- animals roaming the pasture ----------

const critters = new Map(); // animal id → its <li>
const SOUND = { chicken: ['Bawk!', 'Buk buk!', 'Ba-kawk!'], cow: ['Moo!', 'Mooo…', 'Moo?'], sheep: ['Baa!', 'Baa-aa!', 'Meh-eh!'], pig: ['Oink!', 'Snort!', 'Oink oink!'], fish: ['Blub!', 'Splish!', 'Blub blub!'] };
const BABY_SOUND = { chicken: ['Peep!', 'Peep peep!'], cow: ['Meew… moo?'], sheep: ['Meh!'], pig: ['Wee!'], fish: ['Bip!'] };
/** Each animal has its own slightly higher or lower voice, always the same one. */
const voiceOf = (id) => 0.88 + ([...id].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) % 97, 7) / 97) * 0.26;

function renderPasture() {
  const { animals } = state.farm;
  document.querySelectorAll('#farm-scene [data-home]').forEach((g) => g.classList.toggle('here', animals.some((a) => a.kind === g.dataset.home)));
  for (const [id, li] of critters) {
    if (animals.some((a) => a.id === id)) continue;
    clearTimeout(li._walk);
    li.remove();
    critters.delete(id);
  }
  animals.forEach((a, i) => {
    const info = animalById(a.kind);
    const grown = isGrown(a);
    let li = critters.get(a.id);
    if (!li) {
      li = document.createElement('li');
      li.className = `roamer ${a.kind}`;
      li.innerHTML = `<button type="button" class="critter" data-animal="${esc(a.id)}"><span class="critter-gift" aria-hidden="true"></span><span class="critter-body"></span><span class="critter-name" aria-hidden="true"></span></button>`;
      li.style.left = `${8 + ((i * 0.618 + 0.24) % 1) * 84}%`; // spread out, however many there are
      $('barnyard').appendChild(li);
      critters.set(a.id, li);
      li._walk = setTimeout(() => roam(li, a.kind), 700 + Math.random() * 3000);
    }
    li.style.setProperty('--depth', String(i % 3));
    li.style.setProperty('--nth', String(animals.slice(0, i).filter((x) => x.kind === a.kind).length));
    li.style.setProperty('--i', String(i));
    const b = li.firstElementChild;
    const look = `${a.kind}${grown}`;
    if (li.dataset.look !== look) {
      li.dataset.look = look;
      b.querySelector('.critter-body').innerHTML = animalSVG(a.kind, { baby: !grown });
    }
    b.setAttribute('aria-pressed', String(a.id === picked));
    b.setAttribute('aria-label', `${a.name} the ${(grown ? info.name : info.baby).toLowerCase()}${a.pet ? ', your pet' : ''}${a.waiting ? `, has ${a.waiting} ${lower(info.product)}` : ''}`);
    const gift = b.querySelector('.critter-gift');
    gift.hidden = !a.waiting;
    gift.innerHTML = a.waiting ? `${itemSVG(info.product)}<b>${a.waiting}</b>` : '';
    b.querySelector('.critter-name').innerHTML = `${a.pet ? heartSVG() : ''}${esc(a.name)}`;
  });
}

/** Wander to a new spot, look around, repeat. An animal you're looking after waits for you. */
function roam(li, kind) {
  clearTimeout(li._walk);
  if (!li.isConnected) return;
  const again = (ms) => { li._walk = setTimeout(() => roam(li, kind), ms); };
  if (calm.matches) return;
  if (ui.place() !== 'farm' || document.hidden || li.querySelector('[aria-pressed="true"]')) { again(2500); return; }
  const from = parseFloat(li.style.left) || 50;
  const others = [...critters.values()].filter((x) => x !== li).map((x) => parseFloat(x.style.left));
  const to = roomiest(Array.from({ length: 4 }, () => Math.max(from - 34, Math.min(from + 34, 4 + Math.random() * 92))), others);
  if (Math.abs(to - from) < 5) { again(1500); return; }
  const ms = Math.round(Math.abs(to - from) * (kind === 'chicken' ? 120 : 190));
  li.classList.toggle('flip', to > from); // the animals are drawn facing left
  li.classList.add('walking');
  li.style.transitionDuration = `${ms}ms`;
  li.style.left = `${to}%`;
  li._walk = setTimeout(() => {
    li.classList.remove('walking');
    again((2200 + Math.random() * 6000) * (isNight() ? 2.5 : 1));
  }, ms);
}

/** An animal calls out: its own voice from where it's standing, and a little speech bubble. */
function speak(a, soft, asleep, words) {
  const li = critters.get(a.id);
  if (!li) return;
  const baby = !isGrown(a);
  const box = li.getBoundingClientRect();
  if (!asleep) ui.sounds.call(a.kind, { baby, voice: voiceOf(a.id), pan: ((box.x + box.width / 2) / innerWidth - 0.5) * 1.7, soft });
  li.querySelector('.bubble')?.remove();
  const bubble = document.createElement('span');
  bubble.className = 'bubble show';
  bubble.setAttribute('aria-hidden', 'true');
  bubble.textContent = words || (asleep ? 'z z z' : pickOne((baby ? BABY_SOUND : SOUND)[a.kind]));
  li.appendChild(bubble);
  setTimeout(() => bubble.remove(), words ? 3000 : 1700);
  li.classList.remove('calling');
  void li.offsetWidth;
  li.classList.toggle('calling', !asleep);
}

/** The farm gets chattier as it fills up: one animal calls now and then, eight keep each other company. At night most of them doze. */
function chatter() {
  const n = state?.farm.animals.length || 0;
  const night = isNight();
  if (n && ui.place() === 'farm' && !document.hidden && !document.querySelector('dialog[open]')) speak(pickOne(state.farm.animals), true, night && Math.random() < 0.65);
  setTimeout(chatter, (n ? (3200 + Math.random() * 6500) / Math.sqrt(n) + 1500 : 3000) * (night ? 2 : 1));
}

// ---------- taps ----------

/** After planting: how it grows, and when to come back for it. */
function plantedText(n, rich, cost = 0) {
  const c = cropById(seed);
  const it = n === 1 ? 'It' : 'They';
  const s = n === 1 ? 's' : '';
  const what = `Planted${n === 1 ? '' : ` ${n}`}${cost ? ` for ${plural(cost, 'coin')}` : ''}${rich ? n === 1 ? ' with compost (one more to pick)' : `, ${rich} with compost` : ''}!`;
  if (!focusing()) return `${what} ${it} grow${s} while you focus: ripe after ${c.minutes} focus minutes.`;
  const { left, after } = look({ crop: seed, min: 0 });
  return after ? `${what} After this session ${it.toLowerCase()} need${s} ${plural(after, 'more focus minute')}.`
    : `${what} Come back when your focus session is over, in ${plural(left, 'minute')}, to pick ${n === 1 ? 'it' : 'them'}.`;
}

/** Used by the kitchen's "get more" buttons: arrive at the farm with the right seed in hand. */
export function pickSeed(id) {
  seed = id;
  picked = null;
  if (!state || !farmOpen(state)) return;
  sayHint();
  renderFarm(state);
  $('seed-tray').querySelector(`[data-seed="${seed}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

/** Pick up the shovel, or put it away (the button in the dock, or D). */
export function farmShovel(on = !digging) {
  if (on === digging || !state) return;
  if (on && !state.farm.patch.some(Boolean)) {
    say('farm-msg', 'There is nothing to dig up. Tap the soil to plant something first.');
    return;
  }
  digging = on;
  $('place-farm').classList.toggle('digging', on);
  $('farm-shovel').setAttribute('aria-pressed', String(on));
  if (!on) sayHint();
  else say('farm-msg', 'Tap a crop to dig it up. Tap the shovel again when you\'re done.');
}

/** You tried to send a baby or a pet to the kitchen. */
function notDinner(a) {
  const info = animalById(a.kind);
  const wait = plural(Math.ceil(info.grow - a.age), 'focus minute');
  const meal = `${MEAT_PER_ANIMAL} ${lower(info.meat)}`;
  const line = pickOne(a.pet ? [
    `${a.name} is your pet! Pets never go to the kitchen. And yes, it heard that.`,
    `${a.name} trusted you! Pets never go to the kitchen.`,
    `Eat ${a.name}? Your own pet? The chef needs to sit down for a minute.`,
  ] : [
    `Patience, chef! ${a.name} is barely a nibble. Grown up, that's ${meal}. Only ${wait} to go!`,
    `${a.name} is still a snack. Wait ${wait} and you'll get a whole meal: ${meal}.`,
    `That's not dinner, that's a crumb with a face. Be patient, ${a.name} is grown up in ${wait}.`,
    `The chef took one look at ${a.name} and said "aww". Come back in ${wait}, when there's more of it.`,
    `${a.name} hasn't had its growth spurt yet! In ${wait} you'll get ${meal} instead of a mouthful.`,
  ]);
  speak(a, false, false, pickOne(a.pet ? ['I heard that!', 'I thought we were friends!', 'Excuse me?!'] : ['I\'m a baby!', 'Not yet!', 'Excuse me?!', 'I\'m still tiny!', 'Rude!']));
  const li = critters.get(a.id);
  li?.classList.remove('nope');
  void li?.offsetWidth;
  li?.classList.add('nope');
  ui.toast(`${animalSVG(a.kind, { baby: !isGrown(a) })}<span>${esc(line)}</span>`, 'pink', { about: 'not dinner' });
}

/** Call an animal something else. Gives back its new name, or nothing if you kept the old one. */
export async function renameAnimal(id) {
  const a = state.farm.animals.find((x) => x.id === id);
  if (!a) return '';
  const baby = !isGrown(a);
  const info = animalById(a.kind);
  const called = await ui.askName({ kind: baby ? info.baby : info.name, art: animalSVG(a.kind, { baby }), name: a.name, again: true, save: (to) => act({ type: 'renameAnimal', id, name: to }) });
  $('critter-card').querySelector('[data-act="rename"]')?.focus({ preventScroll: true });
  if (called === a.name) return '';
  say('farm-msg', `Hello, ${called}!`);
  if (ui.place() === 'farm') {
    speak(a);
    ui.hearts(critters.get(id), 3);
  }
  return called;
}

async function digCrop(tile) {
  const crop = $('patch').querySelector(`[data-tile="${tile}"] svg`);
  const [art, box] = [crop.outerHTML, crop.getBoundingClientRect()];
  const r = await act({ type: 'digCrop', tile });
  if (!r) return;
  ui.sounds.dig();
  ui.popOut(art, box);
  if (state.farm.patch.every((t, i) => !t || i === tile)) farmShovel(false); // that was the last one
  say('farm-msg', `Dug up the ${lower(r.crop)}.${r.back ? ` You got ${plural(r.back, 'coin')} back.` : ''}`);
}

async function adopt(kind, where) {
  const r = await act({ type: 'buyAnimal', kind }, where);
  if (!r) return null;
  $('adopt').close();
  const { id, name } = r.animal;
  const called = await ui.askName({ kind: animalById(kind).baby, art: animalSVG(kind, { baby: true }), name, save: (to) => act({ type: 'renameAnimal', id, name: to }) });
  ui.toast(`${animalSVG(kind, { baby: true })}<span>Say hi to <strong>${esc(called)}</strong>! Babies grow up while you focus.</span>`, 'pink');
  setTimeout(() => { const a = state.farm.animals.find((x) => x.id === id); if (a) speak(a); }, 300);
  return r;
}

export function initFarm(hooks) {
  ui = hooks;

  let posts = '';
  for (let x = 384; x < 1016; x += 42) posts += `<path d="M${x} 294 V256 l7 -8 7 8 V294Z"/>`;
  $('farm-posts').innerHTML = posts;
  const colors = ['#fff', '#ffd25e', '#ff9fb8', '#c9b3f2'];
  $('farm-tufts').innerHTML = Array.from({ length: 46 }, (_, i) => {
    const x = (i * 191 + 30) % 1200;
    const y = 306 + ((i * 71) % 320);
    if (y > 462 && y < 512 && (Math.abs(x - 192) < 90 || Math.abs(x - 1008) < 110)) return ''; // not in the mud or the pond
    return i % 4 ? `<path d="M${x} ${y} q3 -10 6 0 M${x + 6} ${y} q4 -8 7 1" fill="none" stroke="rgba(40,90,40,0.35)" stroke-width="2.4" stroke-linecap="round"/>`
      : `<g transform="translate(${x} ${y})" fill="${colors[(i / 4) % 4]}"><circle r="3.4" cy="-4"/><circle r="3.4" cy="4"/><circle r="3.4" cx="-4"/><circle r="3.4" cx="4"/><circle r="2.4" fill="#ffd25e" stroke="#5a3f33" stroke-width="0.8"/></g>`;
  }).join('');

  $('seed-tray').addEventListener('click', (e) => {
    const b = e.target.closest('[data-seed]');
    if (!b) return;
    pickSeed(b.dataset.seed);
    $('seed-tray').querySelector(`[data-seed="${seed}"]`).focus({ preventScroll: true });
  });

  $('patch').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tile]');
    if (!b) return;
    const tile = Number(b.dataset.tile);
    const t = state.farm.patch[tile];
    if (digging && !(t && isRipe(t))) { // a ripe one gets picked, not dug up
      if (t) await digCrop(tile);
      else say('farm-msg', 'Nothing grows there yet. Tap the shovel again when you\'re done.');
    } else if (t && !isRipe(t)) {
      say('farm-msg', `Your ${lower(t.crop)} ${ripeText(t)}.`);
      return;
    } else if (t) {
      const r = await act({ type: 'harvest', tile });
      if (r) { ui.sounds.pop(); floatGot($('patch').children[tile], r.got); say('farm-msg', `Harvested ${gotText(r.got)}! It's in your kitchen now.`); }
    } else {
      const r = await act({ type: 'plantCrop', tile, crop: seed });
      if (r) { ui.sounds.pop(); say('farm-msg', plantedText(1, r.rich)); }
    }
    $('patch').querySelector(`[data-tile="${tile}"]`)?.focus({ preventScroll: true });
  });
  $('farm-shovel').innerHTML = ui.shovel;
  $('farm-shovel').addEventListener('click', () => farmShovel());
  $('harvest-all').addEventListener('click', async () => {
    const r = await act({ type: 'gather' });
    if (!r) return;
    ui.sounds.chime();
    floatGot($('patch'), r.got);
    say('farm-msg', `You got ${gotText(r.got)}! It's in your kitchen now.`);
    const copy = structuredClone(state.farm); // what planting it all again would cost: try it on a copy first
    r.was.forEach(({ tile }) => { copy.patch[tile] = null; });
    let again;
    try {
      again = plantAgain(copy, { was: r.was }, state);
    } catch {
      return; // nothing to plant, or no coins for it
    }
    ui.toast(`${[...new Set(r.was.map((x) => x.crop))].slice(0, 3).map((id) => itemSVG(id)).join('')}<span>Plant the same again?</span>`, 'good', {
      button: `Replant${again.planted < r.was.length ? ` ${again.planted} of ${r.was.length}` : ''}${again.cost ? ` · ${plural(again.cost, 'coin')}` : ''}`,
      action: async () => {
        const res = await act({ type: 'plantAgain', was: r.was });
        if (res) { ui.sounds.pop(); say('farm-msg', `Planted ${res.planted === 1 ? 'it' : `all ${res.planted}`} again${res.cost ? ` for ${plural(res.cost, 'coin')}` : ''}! Everything here grows while you focus.`); }
      },
    });
  });
  $('plant-all').addEventListener('click', async () => {
    const r = await act({ type: 'plantCrop', crop: seed });
    if (r) { ui.sounds.pop(); say('farm-msg', plantedText(r.planted, r.rich, r.cost)); }
  });

  $('barnyard').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-animal]');
    const a = b && state.farm.animals.find((x) => x.id === b.dataset.animal);
    if (!a) return;
    // Stop right where it is, so it doesn't walk out from under your pointer.
    const li = b.parentElement;
    const at = ((li.getBoundingClientRect().x + li.offsetWidth / 2 - $('barnyard').getBoundingClientRect().x) / $('barnyard').offsetWidth) * 100;
    li.style.transitionDuration = '0ms';
    li.style.left = `${at}%`;
    li.classList.remove('walking');
    if (!a.waiting) speak(a);
    ui.hearts(li, 3);
    farmShovel(false);
    picked = a.id;
    say('farm-msg', a.pet ? `${a.name} is your pet and visits your garden too.` : `${a.name} is happy to see you!`);
    renderFarm(state);
    if (a.waiting) { // tapping an animal with a gift takes the gift
      const r = await act({ type: 'collect', id: a.id });
      if (r) { ui.sounds.pop(); floatGot(b, r.got); say('farm-msg', `${a.name} gave you ${gotText(r.got)}!`); }
      setTimeout(() => speak(a), calm.matches ? 0 : 900); // once the gift has floated off, as its bubble goes in the same spot
    }
  });

  const unpick = () => {
    const last = picked;
    picked = null;
    sayHint();
    renderFarm(state);
    critters.get(last)?.firstElementChild.focus({ preventScroll: true });
  };
  $('place-farm').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picked) unpick();
    else if (e.key === 'Escape') farmShovel(false);
  });
  $('barnyard').addEventListener('contextmenu', (e) => { // right-click somebody to rename them
    const id = e.target.closest('[data-animal]')?.dataset.animal;
    if (!id) return;
    e.preventDefault();
    renameAnimal(id);
  });
  $('critter-card').addEventListener('click', async (e) => {
    const what = e.target.closest('[data-act]')?.dataset.act;
    if (what === 'done') { unpick(); return; }
    const a = state.farm.animals.find((x) => x.id === picked);
    if (!what || !a) return;
    if (what === 'collect') {
      const r = await act({ type: 'collect', id: a.id });
      if (r) { ui.sounds.pop(); floatGot(critters.get(a.id), r.got); say('farm-msg', `${a.name} gave you ${gotText(r.got)}!`); }
    } else if (what === 'pet') {
      const r = await act({ type: 'keepAsPet', id: a.id, on: !a.pet });
      if (r) { ui.sounds.chime(); say('farm-msg', r.animal.pet ? `${a.name} is your pet now, and will visit your garden too!` : `${a.name} lives on the farm full time again.`); }
    } else if (what === 'rename') {
      renameAnimal(a.id);
    } else if (a.pet || !isGrown(a)) {
      notDinner(a);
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
    const r = await act({ type: 'toKitchen', id: $('bye').dataset.animal });
    if (!r) return;
    say('farm-msg', `Thank you, ${r.name}. You got ${gotText(r.got)}.`);
    ui.toast(`${gotIcons(r.got)}<span>Thank you, <strong>${esc(r.name)}</strong>. +${esc(gotText(r.got))}</span>`);
  });

  $('first-chick').addEventListener('click', () => {
    if (animalPrice(state.farm, 'chicken') === 0) adopt('chicken');
    else ui.openPanel('adopt');
  });
  $('animal-shop').addEventListener('click', (e) => {
    const kind = e.target.closest('[data-adopt-animal]')?.dataset.adoptAnimal;
    if (kind) adopt(kind, 'barn-msg');
  });
  $('adopt').addEventListener('close', () => say('barn-msg', ''));

  setTimeout(chatter, 2500);
}

/** What happened on the farm while you focused, as a toast. */
export function farmNews(news) {
  if (!news) return;
  const parts = [];
  if (news.ripe) parts.push(`${plural(news.ripe, 'crop')} ${news.ripe === 1 ? 'is' : 'are'} ripe`);
  if (news.made) parts.push(`your animals made ${plural(news.made, 'goodie')}`);
  if (parts.length) ui.toast(`${itemSVG('carrot')}<span><strong>Farm news:</strong> ${parts.join(' and ')}!</span>`);
  if (news.honey) ui.toast(`${itemSVG('honey')}<span>Bees loved your flower. <strong>+${news.honey} honey</strong> for the kitchen</span>`);
  for (const n of news.grownUp || []) ui.toast(`<span><strong>${esc(n)}</strong> is all grown up!</span>`, 'pink');
}
