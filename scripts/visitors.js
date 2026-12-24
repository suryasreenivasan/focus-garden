// The little animals that visit your garden: butterflies, bees, a ladybug and birds by day, fireflies and
// an owl at night. They fly around, land on your plants, sit there for a while and fly on.
//
// In the air they live in #fliers, a layer above the plots. When one lands, it's drawn right into the
// plant's own picture, so it sways, bounces and zooms in along with the plant. When the page draws that
// plant again, settle() puts the animal back on it. If the plant is gone, the animal flies up.

import { birdSVG, butterflySVG, fireflySVG, ladybugSVG, owlSVG } from '../lib/visitor-art.js';
import { beeSVG } from '../lib/farm-art.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = (a, b) => a + Math.random() * (b - a);
const oneOf = (list) => list[Math.floor(Math.random() * list.length)];

// box and feet: the drawing's size, and the point it stands on. looks: 1 if it's drawn looking right, -1
// left, 0 straight at you. size: how wide it is on a plant (a plant is 120 wide). air: how many pixels wide
// it is in the air. speed: pixels a second. flutter: how many pixels it bobs. sits: for how many seconds.
const KINDS = {
  butterfly: { art: butterflySVG, looks: 0, box: [40, 36], feet: [20, 30], size: 38, air: 36, speed: 105, flutter: 13, hz: 1.1, sits: [7, 15] },
  bee: { art: () => beeSVG, looks: -1, box: [34, 28], feet: [17, 26], size: 25, air: 27, speed: 165, flutter: 6, hz: 1.7, sits: [4, 8] },
  ladybug: { art: () => ladybugSVG, looks: 1, box: [36, 28], feet: [15, 25], size: 24, air: 27, speed: 100, flutter: 5, hz: 1.4, sits: [9, 18] },
  bird: { art: birdSVG, looks: 1, box: [46, 36], feet: [26, 33.5], size: 45, air: 46, speed: 270, flutter: 5, hz: 0.7, sits: [5, 11] },
  firefly: { art: () => fireflySVG, looks: 1, box: [34, 28], feet: [16, 23.5], size: 29, air: 31, speed: 62, flutter: 11, hz: 0.5, sits: [8, 17] },
  owl: { art: () => owlSVG, looks: 0, box: [44, 48], feet: [22, 45.5], size: 44, air: 50, speed: 210, flutter: 3, hz: 0.5, sits: [20, 34] },
};
// Birds are heavy: they like these best, or a fence post.
const STURDY = new Set(['sunflower', 'cactus', 'toadstool', 'bamboo', 'pineapple', 'blossom', 'lemon', 'bonsai', 'startree']);
const FENCE = { first: 23, gap: 46, count: 26, top: 247 }; // the tops of the posts, in the scene's own units

const everyone = []; // every animal that's here right now
const edges = new Map(); // where you can land on a plant: worked out once, because a plant never changes shape
let ui; // what the garden page tells us: see startVisitors
let world;
let layer;

const zoomed = () => !$('closeup').hidden;
const place = () => world.dataset.place;
const night = () => world.dataset.sky === 'night';

// ---------- where to sit ----------

/** The drawing an animal can sit on, if you can see it right now. */
function hostOf(key) {
  if (place() !== 'garden') return null;
  if (key.startsWith('post-')) return zoomed() ? null : $('posts');
  if (key.startsWith('wild-')) return zoomed() ? null : $('bed').querySelector(`[data-perch="${key}"]`);
  return (zoomed() ? $('cu-plants') : $('bed')).querySelector(`[data-id="${CSS.escape(key)}"] .sway`);
}

/** How wide an animal is on this drawing, in the drawing's units. Things that aren't plants have their own scale
    (data-size), and in the whole garden everyone is drawn a little bigger, or you'd hardly see them. */
const sizeOn = (v, host) => v.k.size * Number(host.dataset.size || 1) * (zoomed() ? 1 : { one: 1, two: 1.15 }[world.dataset.view] || 1.3);

/** Where a spot is in the layer, in pixels, and how many pixels one unit of the drawing is. */
function locate(host, { x, y }) {
  const m = host.getScreenCTM();
  const box = layer.getBoundingClientRect();
  return { x: m.a * x + m.c * y + m.e - box.x, y: m.b * x + m.d * y + m.f - box.y, unit: Math.hypot(m.a, m.b) };
}

/** Feel along the top of a drawing for places flat enough to stand on: petals, leaves, caps, branches. */
function spotsOn(key, host) {
  if (edges.has(key)) return edges.get(key);
  const toHost = host.getScreenCTM().inverse();
  const shapes = [];
  for (const el of host.querySelectorAll('path, circle, ellipse, rect')) {
    const { fill, opacity } = getComputedStyle(el);
    if (fill === 'none' || Number(opacity) < 0.6 || el.closest('.visitor')) continue;
    const m = toHost.multiply(el.getScreenCTM());
    const b = el.getBBox();
    const corners = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
    const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
    shapes.push({ el, back: m.inverse(), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
  }
  const spots = [];
  if (shapes.length) {
    const solid = (x, y) => shapes.some((s) => x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1 && s.el.isPointInFill(new DOMPoint(x, y).matrixTransform(s.back)));
    const [left, right] = [Math.min(...shapes.map((s) => s.x0)), Math.max(...shapes.map((s) => s.x1))];
    const high = Math.min(...shapes.map((s) => s.y0));
    const low = high + (Math.max(...shapes.map((s) => s.y1)) - high) * 0.72;
    const step = Math.max(3.5, (right - left) / 22);
    const line = [];
    for (let x = left + step / 2; x < right; x += step) {
      let y = high;
      while (y < low && !solid(x, y)) y += 3;
      for (let i = 0; i < 3 && y < low && solid(x, y - 1); i++) y -= 1;
      line.push([x, y < low ? y : null]);
    }
    line.forEach(([x, y], i) => {
      if (y === null) return;
      const [before, after] = [line[i - 1]?.[1] ?? y, line[i + 1]?.[1] ?? y];
      const slope = (after - before) / (2 * step);
      if (Math.abs(slope) < 1.3) spots.push({ x, y, tilt: Math.atan(slope) * 36 });
    });
  }
  if (edges.size > 300) edges.clear();
  edges.set(key, spots);
  return spots;
}

/** One good spot on a drawing, in its own units: ladybugs like leaves, birds a flat top, the others the blossom. */
function spotOn(v, key, host) {
  if (key.startsWith('post-')) return { key, x: FENCE.first + FENCE.gap * Number(key.slice(5)), y: FENCE.top, tilt: 0 };
  const spots = spotsOn(key, host);
  if (!spots.length) return null;
  const high = Math.min(...spots.map((s) => s.y));
  const tall = Math.max(1, Math.max(...spots.map((s) => s.y)) - high);
  let good = v.kind === 'ladybug' ? spots.filter((s) => s.y > high + tall * 0.3) : spots.filter((s) => s.y <= high + tall * 0.3);
  if (v.kind === 'bird' || v.kind === 'owl') good = good.sort((a, b) => Math.abs(a.tilt) - Math.abs(b.tilt)).slice(0, 2);
  return { key, ...oneOf(good.length ? good : spots) };
}

/** Fence posts with nothing in front of them. */
function freePosts() {
  const things = [...world.querySelectorAll('#bed .plot, .area-nav, .hive, .travel, .side-menu, .hud, .hud-mid > *')].map((el) => el.getBoundingClientRect()).filter((r) => r.width);
  const m = $('posts').getScreenCTM();
  return Array.from({ length: FENCE.count }, (_, i) => i).filter((i) => {
    const [x, y] = [m.a * (FENCE.first + FENCE.gap * i) + m.e, m.d * FENCE.top + m.f];
    return x > 40 && x < innerWidth - 40 && !things.some((r) => x > r.left - 24 && x < r.right + 24 && y > r.top - 6 && y - 44 < r.bottom);
  }).map((i) => `post-${i}`);
}

/** Pick somewhere to sit that isn't taken, or null. */
function findSeat(v) {
  if (place() !== 'garden') return null;
  const taken = new Set(everyone.flatMap((o) => (o === v ? [v.last] : [o.spot?.key, o.goal?.spot?.key])));
  const free = (keys) => keys.filter((k) => !taken.has(k));
  const all = [...(zoomed() ? $('cu-plants') : $('bed')).querySelectorAll('[data-id]:not([data-id="growing"])')].map((li) => li.dataset.id);
  const plants = free(all);
  if (zoomed() && plants.length <= Math.min(2, all.length - 1)) return null; // up close, a few plants stay free
  const wild = zoomed() ? [] : free([...$('bed').querySelectorAll('[data-perch]')].map((el) => el.dataset.perch));
  let keys = plants.length && (Math.random() < 0.85 || !wild.length) ? plants : wild;
  if (v.kind === 'bird' || v.kind === 'owl') {
    const sturdy = plants.filter((id) => STURDY.has(ui.species(id)));
    const posts = zoomed() ? [] : free(freePosts());
    const choices = [sturdy, posts, v.kind === 'bird' ? wild : []].filter((list) => list.length);
    keys = choices.length ? oneOf(choices) : zoomed() ? plants : [];
  }
  if (!keys.length) return null;
  const key = oneOf(keys);
  const host = hostOf(key);
  return host && spotOn(v, key, host);
}

// ---------- flying ----------

/** Where it is right now, sitting or in the air: { x, y, size, turn }. If its plant is gone, where it was. */
function whereIs(v) {
  if (v.spot) {
    const host = hostOf(v.spot.key);
    if (host) {
      const { x, y, unit } = locate(host, v.spot);
      v.at = { x, y, size: (sizeOn(v, host) * unit) / v.k.air, turn: v.spot.tilt };
    }
  } else if (v.flight) {
    const m = new DOMMatrix(getComputedStyle(v.el).transform);
    v.at = { x: m.e, y: m.f, size: Math.hypot(m.a, m.b), turn: (Math.atan2(m.b, m.a) * 180) / Math.PI };
  }
  return v.at;
}

const poseAt = ({ x, y, size, turn }) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${turn.toFixed(1)}deg) scale(${size.toFixed(3)})`;

/** Fly to a goal along a curve: up first, then down onto it, and slower at both ends. */
function fly(v, goal) {
  const from = { ...whereIs(v) };
  clearTimeout(v.timer);
  if (v.flight) {
    v.flight.onfinish = null;
    v.flight.cancel();
  }
  if (v.spot) { // off the plant and into the air, right where it sat
    v.seat.remove();
    v.last = v.spot.key;
    v.seat = v.spot = null;
  }
  v.goal = goal;
  v.el.hidden = false;

  const { speed, flutter, hz, looks } = v.k;
  const [dx, dy] = [goal.x - from.x, goal.y - from.y];
  const far = Math.hypot(dx, dy);
  const ms = clamp((far / speed) * 1000, 800, 9000);
  const lift = clamp(far * 0.26, 16, 130);
  const a = [from.x + dx * 0.22, from.y + dy * 0.1 - lift * between(0.6, 1.1)];
  const b = [goal.x - dx * 0.2, goal.y - dy * 0.1 - lift * between(0.6, 1.1)];
  const curve = (e, p0, p1, p2, p3) => (1 - e) ** 3 * p0 + 3 * (1 - e) ** 2 * e * p1 + 3 * (1 - e) * e * e * p2 + e ** 3 * p3;
  const phase = Math.random() * 6;
  const steps = clamp(Math.round(ms / 60), 12, 110);
  const frames = [];
  let before = from;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
    const loose = Math.min(1, Math.sin(Math.PI * t) * 1.8); // steady while it takes off and lands
    const beat = phase + (t * ms * hz * 2 * Math.PI) / 1000;
    const x = curve(e, from.x, a[0], b[0], goal.x) + Math.sin(beat * 0.55) * flutter * 0.8 * loose;
    const y = curve(e, from.y, a[1], b[1], goal.y) + Math.sin(beat) * flutter * loose;
    // A nose points where it's going. Animals drawn from the front rock from side to side instead.
    const nose = clamp((Math.atan2(y - before.y, Math.abs(x - before.x) + 0.01) * 180) / Math.PI, -24, 24) * 0.7 * (dx < 0 ? -1 : 1);
    const turn = from.turn * (1 - Math.min(1, t * 5)) + goal.turn * Math.max(0, t * 5 - 4) + (looks ? nose : Math.cos(beat) * 9) * loose;
    frames.push({ transform: poseAt({ x, y, turn, size: from.size + (goal.size - from.size) * e }) });
    before = { x, y };
  }
  if (Math.abs(dx) > 6) v.dir = Math.sign(dx);
  v.el.classList.toggle('mirrored', looks * v.dir < 0);
  v.flight = v.el.animate(frames, { duration: ms, fill: 'forwards' });
  v.flight.onfinish = () => {
    v.at = { x: goal.x, y: goal.y, size: goal.size, turn: goal.turn };
    v.el.style.transform = poseAt(v.at);
    v.flight.cancel();
    v.flight = v.goal = null;
    land(v, goal);
  };
}

function flyToSpot(v, spot, tries = 0) {
  const host = hostOf(spot.key);
  const { x, y, unit } = locate(host, spot);
  fly(v, { x, y, size: (sizeOn(v, host) * unit) / v.k.air, turn: spot.tilt, spot, tries });
}

function land(v, goal) {
  if (goal.gone) {
    remove(v);
    return;
  }
  if (goal.home) { // a bee is back in the hive with its honey
    v.el.hidden = true;
    v.timer = setTimeout(() => next(v), between(3000, 9000));
    return;
  }
  const host = goal.spot && hostOf(goal.spot.key);
  if (!host) {
    next(v);
    return;
  }
  // The plant may have moved while it was on its way: you zoomed in, or made the window smaller.
  const now = locate(host, goal.spot);
  if (Math.hypot(now.x - goal.x, now.y - goal.y) > 4 && goal.tries < 3) flyToSpot(v, goal.spot, goal.tries + 1);
  else sit(v, goal.spot, host);
}

/** Put its seat into a drawing. */
function attach(v, host) {
  const { x, y, tilt } = v.spot;
  const scale = sizeOn(v, host) / v.k.box[0];
  v.seat.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(1)}) scale(${(v.k.looks * v.dir < 0 ? -scale : scale).toFixed(3)} ${scale.toFixed(3)})`);
  host.append(v.seat);
}

/** Sit on a spot: from now on the animal is part of the plant's drawing. */
function sit(v, spot, host, seconds = between(...v.k.sits)) {
  const { feet } = v.k;
  const seat = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  seat.setAttribute('class', `visitor ${v.kind}`);
  seat.innerHTML = `<g class="perk"><g transform="translate(${-feet[0]} ${-feet[1]})">${v.inside}</g></g>`;
  Object.assign(v, { spot, seat, met: false, fed: true });
  attach(v, host);
  v.el.hidden = true;
  if (v.kind === 'bird') ui.chirp();
  if (!ui.reduced.matches) v.timer = setTimeout(() => next(v), seconds * 1000);
}

// ---------- what to do next ----------

const size = () => layer.getBoundingClientRect();

function next(v) {
  clearTimeout(v.timer);
  if (ui.reduced.matches) { // nobody flies: just sit somewhere else
    const spot = findSeat(v);
    if (v.seat) v.seat.remove();
    v.seat = v.spot = null;
    if (spot) sit(v, spot, hostOf(spot.key));
    else remove(v);
    return;
  }
  if (v.visits <= 0) {
    leave(v);
    return;
  }
  const hive = $('hive').getBoundingClientRect();
  if (v.kind === 'bee' && v.fed && hive.width && !zoomed()) {
    v.fed = false;
    const box = size();
    fly(v, { x: hive.x + hive.width / 2 - box.x, y: hive.y + hive.height * 0.8 - box.y, size: 0.5, turn: 0, home: true });
    return;
  }
  const spot = v.guest || Math.random() < 0.8 ? findSeat(v) : null;
  v.visits -= 1;
  if (spot) flyToSpot(v, spot);
  else wander(v);
}

/** Just fly around for a bit. */
function wander(v) {
  const { width, height } = size();
  const y = place() === 'farm' ? between(0.15, 0.32) : between(0.2, 0.55);
  v.last = null;
  fly(v, { x: width * between(0.14, 0.86), y: height * y, size: between(0.85, 1.1) * (zoomed() ? 1.4 : 1), turn: 0 });
}

function leave(v) {
  const { width, height } = size();
  v.leaving = true;
  const side = v.at.x > width / 2 ? 1 : -1;
  fly(v, { x: side > 0 ? width + 90 : -90, y: height * between(0.04, 0.3), size: 1, turn: 0, gone: true });
}

function remove(v) {
  clearTimeout(v.timer);
  if (v.flight) {
    v.flight.onfinish = null;
    v.flight.cancel();
  }
  v.seat?.remove();
  v.el.remove();
  everyone.splice(everyone.indexOf(v), 1);
}

// ---------- who is here ----------

let born = 0;

/** A new animal, just outside the picture. Guests only stay for a visit or two. */
function create(kind, guest = false) {
  const k = KINDS[kind];
  const [w, h] = k.box;
  const art = k.art(born++);
  const el = document.createElement('span');
  el.className = `flier ${kind}`;
  el.hidden = true;
  el.style.width = `${k.air}px`;
  const [fx, fy] = [(k.feet[0] / w) * 100, (k.feet[1] / h) * 100];
  el.innerHTML = `<span class="turn" style="translate:-${fx}% -${fy}%;transform-origin:${fx}% ${fy}%">${art}</span>`;
  layer.append(el);
  const { width, height } = size();
  const v = { kind, k, el, guest, visits: guest ? Math.ceil(Math.random() * 2) : Infinity, dir: 1, inside: art.replace(/^<svg[^>]*>|<\/svg>\s*$/g, '') };
  v.at = { x: Math.random() < 0.5 ? -70 : width + 70, y: height * between(0.1, 0.4), size: 1, turn: 0 };
  everyone.push(v);
  return v;
}

/** Who lives here now. It depends on the time of day, and on how much there is to visit. */
function residents() {
  if (place() === 'kitchen') return {};
  const few = ui.plants() < 3;
  if (night()) return { firefly: few ? 2 : 3 };
  return { butterfly: few ? 2 : 3, ladybug: few ? 0 : 1, bee: place() === 'garden' && ui.hive() ? 2 : 0 };
}

let opened = false;
function meet() {
  const want = residents();
  const here = {};
  for (const v of [...everyone]) {
    if (v.guest || v.leaving) continue;
    here[v.kind] = (here[v.kind] || 0) + 1;
    if (here[v.kind] <= (want[v.kind] || 0)) continue;
    if (ui.reduced.matches) remove(v);
    else leave(v);
  }
  for (const [kind, n] of Object.entries(want)) {
    for (let i = here[kind] || 0; i < n; i++) {
      const v = create(kind);
      // When you open the garden, some of them are already sitting on your flowers.
      const spot = !opened && kind !== 'bee' && i < Math.max(1, n - 1) ? findSeat(v) : null;
      if (spot) sit(v, spot, hostOf(spot.key), between(3, 11));
      else next(v);
    }
  }
  opened = true;
}

/** Every now and then a bird drops by, or an owl at night. */
function visit() {
  if (document.hidden || ui.reduced.matches || place() === 'kitchen' || !opened) return;
  const [kind, most] = night() ? ['owl', 1] : ['bird', 2];
  if (everyone.filter((v) => v.kind === kind).length < most) next(create(kind, true));
}

// ---------- for the garden page ----------

/**
 * @param {object} page
 * @param {(id: string) => string} page.species  what kind of plant this is
 * @param {() => number} page.plants  how many plants the garden has
 * @param {() => boolean} page.hive  are there bees yet?
 * @param {() => void} page.chirp  the sound of a little bird
 * @param {MediaQueryList} page.reduced  does this person prefer less motion?
 */
export function startVisitors(page) {
  ui = page;
  world = $('garden');
  layer = $('fliers');
  setInterval(() => opened && !document.hidden && meet(), 7_000); // the sun came up, or went down
  setInterval(() => Math.random() < 0.5 && visit(), 9_000);
  setTimeout(visit, 2_500);
}

/** Call this when the garden was drawn again, or you went somewhere else: everyone finds their place again. */
export function settle() {
  if (place() === 'kitchen') {
    [...everyone].forEach(remove);
    return;
  }
  for (const v of [...everyone]) {
    const key = (v.spot || v.goal?.spot)?.key;
    if (!key) continue;
    const host = hostOf(key);
    if (!host) next(v);
    else if (v.spot) {
      if (v.seat.parentNode !== host) attach(v, host);
      whereIs(v);
    }
  }
  meet();
}

/** You tapped a plant. Says who is sitting on it, if anyone: it hops, and flies on if you tap again. */
export function greet(id) {
  const v = everyone.find((x) => x.spot?.key === id);
  if (!v) return null;
  if (v.met && !ui.reduced.matches) {
    clearTimeout(v.timer);
    v.timer = setTimeout(() => next(v), 500);
  }
  v.met = true;
  const perk = v.seat.firstElementChild;
  perk.classList.remove('hop');
  void perk.getBoundingClientRect(); // start the hop again
  perk.classList.add('hop');
  return v.kind;
}

/** The plant is about to go: whoever sits on it flies up. */
export function shoo(id) {
  const v = everyone.find((x) => x.spot?.key === id);
  if (v) next(v);
}
