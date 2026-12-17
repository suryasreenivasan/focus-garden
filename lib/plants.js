// Procedural plant art. Every plant is drawn as an SVG string from its species, a random
// seed (so no two look exactly alike), how far it has grown (0..1) and whether it wilted.

export const SPECIES = {
  daisy: { name: 'Daisy' },
  tulip: { name: 'Tulip' },
  sunflower: { name: 'Sunflower' },
  cactus: { name: 'Cactus' },
  fern: { name: 'Fern' },
};
export const SPECIES_IDS = Object.keys(SPECIES);

export function randomPlant() {
  const seed = Math.floor(Math.random() * 2 ** 31);
  return { species: SPECIES_IDS[seed % SPECIES_IDS.length], seed };
}

export function speciesName(id) {
  return SPECIES[id]?.name || 'Plant';
}

// Small seeded random number generator (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const f = (n) => Math.round(n * 10) / 10;
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const LIVE = { stem: '#4b8446', leaf: '#68a85b', leafDark: '#4b8446', vein: '#3d6e39' };
const DEAD = { stem: '#8d7a52', leaf: '#ad9461', leafDark: '#8d7a52', vein: '#76653f' };
const POTS = [
  { body: '#c8714a', rim: '#b05f3a', band: '#d98a63' },
  { body: '#e6d8bd', rim: '#cdbb98', band: '#f1e7d3' },
  { body: '#7d9e94', rim: '#678a80', band: '#93b3a9' },
  { body: '#4f6385', rim: '#3f5272', band: '#64799c' },
];

const BASE_X = 60;
const BASE_Y = 108;

function leaf(x, y, angle, len, width, fill, vein) {
  if (len < 0.5) return '';
  const w = len * width;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)})">
    <path d="M0 0 Q${f(len * 0.45)} ${f(-w)} ${f(len)} 0 Q${f(len * 0.45)} ${f(w)} 0 0Z" fill="${fill}"/>
    <path d="M1 0 L${f(len * 0.8)} 0" stroke="${vein}" stroke-width="0.7" stroke-linecap="round" opacity="0.6"/>
  </g>`;
}

function quadPoint(p0, c, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]];
}

/** Stem + leaves shared by the flowering species. Returns { svg, tip, tipAngle }. */
function stemmed(r, g, wilted, pal, opts) {
  const h = Math.max(5, opts.height * g);
  const bend = (r() - 0.5) * 14;
  const dir = r() < 0.5 ? -1 : 1;
  const p0 = [BASE_X, BASE_Y];
  let c, tip, tipAngle;
  if (wilted) {
    c = [BASE_X + dir * 6, BASE_Y - h * 0.95];
    tip = [BASE_X + dir * h * 0.5, BASE_Y - h * 0.45];
    tipAngle = dir * 125;
  } else {
    c = [BASE_X + bend, BASE_Y - h * 0.5];
    tip = [BASE_X + bend * 0.5, BASE_Y - h];
    tipAngle = bend * 0.6;
  }
  let svg = `<path d="M${p0[0]} ${p0[1]} Q${f(c[0])} ${f(c[1])} ${f(tip[0])} ${f(tip[1])}" fill="none" stroke="${pal.stem}" stroke-width="${opts.stemWidth}" stroke-linecap="round"/>`;
  const n = opts.leaves;
  for (let i = 0; i < n; i++) {
    const t = 0.18 + (i * 0.55) / n;
    const grow = clamp((g - (0.08 + i * 0.14)) / 0.25);
    const side = (i % 2 === 0 ? 1 : -1) * dir;
    const [x, y] = quadPoint(p0, c, tip, t);
    const angle = wilted ? (side > 0 ? 35 : 145) : side > 0 ? -32 - r() * 10 : -148 + r() * 10;
    svg += leaf(x, y, angle, opts.leafLen * grow * (1 - i * 0.08), opts.leafWidth, i % 2 ? pal.leafDark : pal.leaf, pal.vein);
  }
  if (g < 0.12 && !wilted) {
    // Fresh sprout: two tiny seed leaves.
    svg += leaf(tip[0], tip[1], -30, 7, 0.45, pal.leaf, pal.vein) + leaf(tip[0], tip[1], -150, 7, 0.45, pal.leaf, pal.vein);
  }
  return { svg, tip, tipAngle };
}

function flowerGroup(tip, angle, scale, inner) {
  if (scale <= 0.02) return '';
  return `<g transform="translate(${f(tip[0])} ${f(tip[1])}) rotate(${f(angle)}) scale(${f(scale * 100) / 100})">${inner}</g>`;
}

function bud(tip, angle, g, color) {
  const s = clamp((g - 0.5) / 0.2);
  if (s <= 0) return '';
  return flowerGroup(tip, angle, s, `<ellipse cx="0" cy="-3" rx="3" ry="4.5" fill="${color}"/>`);
}

function drawDaisy(r, g, wilted, pal) {
  const petal = wilted ? '#d8c9a6' : pick(r, ['#fffdf6', '#f9c9da', '#ddd0f5']);
  const centre = wilted ? '#a8894a' : '#f2b92f';
  const s = stemmed(r, g, wilted, pal, { height: 60, stemWidth: 2.4, leaves: 3 + Math.floor(r() * 2), leafLen: 15, leafWidth: 0.34 });
  const bloom = clamp((g - 0.7) / 0.3);
  let petals = '';
  const count = 12;
  for (let i = 0; i < count; i++) {
    if (wilted && i % 3 !== 0) continue;
    petals += `<ellipse cx="0" cy="-7.5" rx="2.6" ry="6.2" transform="rotate(${i * (360 / count)})" fill="${petal}" stroke="#d9cdb4" stroke-width="0.5"/>`;
  }
  const flower = `${petals}<circle r="4.6" fill="${centre}"/><circle r="4.6" fill="none" stroke="#c98d17" stroke-width="0.6" opacity="0.6"/>`;
  const fallen = wilted ? `<ellipse cx="44" cy="109" rx="2.2" ry="5" transform="rotate(70 44 109)" fill="${petal}"/><ellipse cx="74" cy="110" rx="2.2" ry="5" transform="rotate(-60 74 110)" fill="${petal}"/>` : '';
  return s.svg + (bloom > 0 ? flowerGroup(s.tip, s.tipAngle, bloom, flower) : bud(s.tip, s.tipAngle, g, pal.leafDark)) + fallen;
}

function drawTulip(r, g, wilted, pal) {
  const color = wilted ? '#b99a7a' : pick(r, ['#e0524d', '#ec7fa6', '#f3964a', '#9a6cd1', '#f2c94c']);
  const s = stemmed(r, g, wilted, pal, { height: 56, stemWidth: 2.6, leaves: 0, leafLen: 0, leafWidth: 0 });
  // Tulip leaves hug the stem from the base.
  const lg = clamp(g / 0.4);
  let svg = '';
  if (wilted) {
    svg += leaf(BASE_X, BASE_Y, 160, 30 * lg, 0.2, pal.leaf, pal.vein) + leaf(BASE_X, BASE_Y, 20, 28 * lg, 0.2, pal.leafDark, pal.vein);
  } else {
    svg += leaf(BASE_X - 1, BASE_Y, -112, 34 * lg, 0.2, pal.leaf, pal.vein) + leaf(BASE_X + 1, BASE_Y, -66, 30 * lg, 0.2, pal.leafDark, pal.vein);
  }
  const bloom = clamp((g - 0.68) / 0.32);
  const flower = `<path d="M-8 -1 C-9.5 -11 -6.5 -19 -3.2 -20.5 L0 -14 L3.2 -20.5 C6.5 -19 9.5 -11 8 -1 C5 3 -5 3 -8 -1Z" fill="${color}"/>
    <path d="M-3.2 -20.5 Q0 -9 3.2 -20.5" fill="none" stroke="rgba(0,0,0,0.18)" stroke-width="1"/>
    <path d="M-5.5 -4 Q-6.5 -12 -3.8 -17" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2" stroke-linecap="round"/>`;
  return s.svg + svg + (bloom > 0 ? flowerGroup(s.tip, s.tipAngle, 0.35 + bloom * 0.65, flower) : bud(s.tip, s.tipAngle, g, pal.leafDark));
}

function drawSunflower(r, g, wilted, pal) {
  const petal = wilted ? '#c7ad72' : '#f6b73c';
  const centre = wilted ? '#5e4a33' : '#6b4423';
  const s = stemmed(r, g, wilted, pal, { height: 78, stemWidth: 3.2, leaves: 4, leafLen: 19, leafWidth: 0.45 });
  const bloom = clamp((g - 0.72) / 0.28);
  let petals = '';
  for (let i = 0; i < 16; i++) {
    if (wilted && i % 2) continue;
    petals += `<ellipse cx="0" cy="-11" rx="2.9" ry="7" transform="rotate(${i * 22.5})" fill="${petal}" stroke="#de981d" stroke-width="0.5"/>`;
  }
  let seeds = '';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    seeds += `<circle cx="${f(Math.cos(a) * 4.6)}" cy="${f(Math.sin(a) * 4.6)}" r="0.9" fill="#3e2714"/>`;
  }
  const flower = `${petals}<circle r="8" fill="${centre}"/>${seeds}<circle r="1.6" fill="#3e2714"/>`;
  return s.svg + (bloom > 0 ? flowerGroup(s.tip, s.tipAngle * 0.5, bloom, flower) : bud(s.tip, s.tipAngle, g, pal.leafDark));
}

function drawCactus(r, g, wilted, pal) {
  const body = wilted ? '#a99a6a' : '#5e9e62';
  const rib = wilted ? '#8d7f52' : '#47804b';
  const h = 12 + 56 * g;
  const top = BASE_Y - h;
  let svg = '';
  const arm = (side, at, grow) => {
    if (grow <= 0) return '';
    const y = BASE_Y - h * at;
    const x0 = BASE_X + side * 8;
    const x1 = BASE_X + side * (8 + 11 * grow);
    const y1 = wilted ? y + 10 * grow : y - 17 * grow;
    return `<path d="M${f(x0)} ${f(y)} H${f(x1)} V${f(y1)}" fill="none" stroke="${body}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  const leftFirst = r() < 0.5 ? -1 : 1;
  svg += arm(leftFirst, 0.42, clamp((g - 0.35) / 0.3));
  svg += arm(-leftFirst, 0.62, clamp((g - 0.6) / 0.3));
  svg += `<path d="M50 ${BASE_Y} V${f(top + 10)} Q50 ${f(top)} 60 ${f(top)} Q70 ${f(top)} 70 ${f(top + 10)} V${BASE_Y}Z" fill="${body}"/>`;
  for (const x of [54.5, 60, 65.5]) {
    svg += `<path d="M${x} ${f(top + 5)} V${BASE_Y - 1}" stroke="${rib}" stroke-width="0.8" opacity="0.7"/>`;
  }
  // Spines
  const spines = Math.floor(h / 9);
  for (let i = 0; i < spines; i++) {
    const y = top + 8 + i * 9;
    const x = i % 2 ? 51 : 69;
    svg += `<path d="M${x} ${f(y)} l${i % 2 ? -2.5 : 2.5} -1.5 M${x} ${f(y)} l${i % 2 ? -2.5 : 2.5} 1" stroke="#f2eee0" stroke-width="0.6" stroke-linecap="round"/>`;
  }
  const bloom = clamp((g - 0.86) / 0.14);
  if (bloom > 0 && !wilted) {
    const color = pick(r, ['#f07aa0', '#f5a142', '#e65f5c']);
    let petals = '';
    for (let i = 0; i < 6; i++) petals += `<ellipse cx="0" cy="-3.5" rx="1.8" ry="3.6" transform="rotate(${i * 60})" fill="${color}"/>`;
    svg += flowerGroup([BASE_X, top + 1], 0, bloom, `${petals}<circle r="1.8" fill="#ffe08a"/>`);
  }
  return wilted ? `<g transform="rotate(14 ${BASE_X} ${BASE_Y})">${svg}</g>` : svg;
}

function drawFern(r, g, wilted, pal) {
  const angles = [-64, -34, -6, 24, 54].map((a) => a + (r() - 0.5) * 10);
  let svg = '';
  angles.forEach((angle, i) => {
    const grow = clamp((g - Math.abs(i - 2) * 0.1) / 0.7);
    if (grow <= 0) return;
    const len = (42 + r() * 14) * grow * (i === 2 ? 1.1 : 1);
    const curl = (angle < 0 ? -1 : 1) * (6 + r() * 6);
    const rot = wilted ? angle * 1.9 + (angle < 0 ? -20 : 20) : angle;
    const p0 = [0, 0];
    const c = [curl, -len * 0.55];
    const p2 = [curl * 0.2 + (wilted ? curl * 1.5 : 0), -len];
    let fr = `<path d="M0 0 Q${f(c[0])} ${f(c[1])} ${f(p2[0])} ${f(p2[1])}" fill="none" stroke="${pal.stem}" stroke-width="1.4" stroke-linecap="round"/>`;
    const n = Math.max(2, Math.round(len / 5));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const [x, y] = quadPoint(p0, c, p2, t);
      const size = 7.5 * (1 - t * 0.75) * Math.min(1, grow * 1.4);
      fr += leaf(x, y, -35, size, 0.38, pal.leaf, pal.vein) + leaf(x, y, -145, size, 0.38, pal.leafDark, pal.vein);
    }
    svg += `<g transform="translate(${BASE_X} ${BASE_Y}) rotate(${f(rot)})">${fr}</g>`;
  });
  if (!svg) svg = leaf(BASE_X, BASE_Y, -60, 6, 0.45, pal.leaf, pal.vein) + leaf(BASE_X, BASE_Y, -120, 6, 0.45, pal.leaf, pal.vein);
  return svg;
}

const DRAW = { daisy: drawDaisy, tulip: drawTulip, sunflower: drawSunflower, cactus: drawCactus, fern: drawFern };

/**
 * @param {object} p
 * @param {string} p.species  one of SPECIES_IDS, or 'empty' for a pot with no plant
 * @param {number} p.seed
 * @param {number} [p.growth=1] 0..1
 * @param {'growing'|'grown'|'wilted'} [p.state='grown']
 * @param {string} [p.label]  accessible name; omit to hide the image from screen readers
 */
export function plantSVG({ species, seed = 1, growth = 1, state = 'grown', label = '', className = '' }) {
  const r = rng(seed);
  const pot = POTS[Math.floor(r() * POTS.length)];
  const wilted = state === 'wilted';
  const pal = wilted ? DEAD : LIVE;
  const draw = DRAW[species];
  const plant = draw ? draw(r, clamp(growth), wilted, pal) : '';
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="plant ${esc(className)} ${state}" viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" ${a11y}>
  <ellipse cx="60" cy="147" rx="27" ry="2.6" fill="rgba(0,0,0,0.13)"/>
  <path d="M36 116 H84 L78.5 145 H41.5Z" fill="${pot.body}"/>
  <path d="M37.5 124 H82.5 L81.8 128 H38.2Z" fill="${pot.band}" opacity="0.7"/>
  <rect x="31" y="105" width="58" height="12" rx="3" fill="${pot.rim}"/>
  <ellipse cx="60" cy="108" rx="25" ry="3.4" fill="#5a3d2a"/>
  <g class="sway">${plant}</g>
</svg>`;
}
