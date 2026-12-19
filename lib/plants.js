// Procedural plant art in a soft "sticker" style: pastel colours, cocoa outlines and a pot with
// a little face. Each plant is drawn from its species, a seed (so no two look the same), how far
// it has grown (0..1), its pot, and whether it is growing, fully grown or wilted.

import { SEEDS, legacyPot } from './catalog.js';

export const SPECIES_IDS = SEEDS.map((s) => s.id);
export function speciesName(id) {
  return SEEDS.find((s) => s.id === id)?.name || 'Plant';
}
export function newSeed() {
  return Math.floor(Math.random() * 2 ** 31);
}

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

const OUT = '#5a3f33'; // cocoa outline
const LIVE = { stem: '#6cbf6a', leaf: '#8fd48a', leaf2: '#74c472', vein: '#c9efc0' };
const DEAD = { stem: '#b49a72', leaf: '#cdb489', leaf2: '#bea27a', vein: '#e2d3b6' };

export const POT_STYLES = {
  terracotta: { body: '#f3a683', rim: '#e88f6c' },
  cream: { body: '#fdf1dc', rim: '#f2dfbd' },
  mint: { body: '#bfe8d0', rim: '#a3dbbd' },
  pink: { body: '#fbc8d6', rim: '#f4adc2' },
  sky: { body: '#c4e3f7', rim: '#a8d3f0' },
  lavender: { body: '#ddd0f5', rim: '#c8b7ec' },
  polka: { body: '#fff5e6', rim: '#fbdcc0', dots: '#f6a9bc' },
  gold: { body: '#f9dc7c', rim: '#f0c552', shine: true },
};

const BX = 60;
const BY = 104; // where the stem meets the soil

// ---------- building blocks ----------

/** A stroke with a cocoa outline: draws the path twice, thick dark then thinner colour. */
function outlined(d, color, width) {
  return `<path d="${d}" fill="none" stroke="${OUT}" stroke-width="${f(width + 2.6)}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function leaf(x, y, angle, len, width, fill, vein, outline = true) {
  if (len < 0.6) return '';
  const w = len * width;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)})">
    <path d="M0 0 C${f(len * 0.2)} ${f(-w * 1.25)} ${f(len * 0.85)} ${f(-w * 1.1)} ${f(len)} 0 C${f(len * 0.85)} ${f(w * 1.1)} ${f(len * 0.2)} ${f(w * 1.25)} 0 0Z"
      fill="${fill}" ${outline ? `stroke="${OUT}" stroke-width="1.3" stroke-linejoin="round"` : ''}/>
    <path d="M${f(len * 0.15)} 0 Q${f(len * 0.5)} ${f(-w * 0.15)} ${f(len * 0.75)} 0" fill="none" stroke="${vein}" stroke-width="1" stroke-linecap="round"/>
  </g>`;
}

function quadPoint(p0, c, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]];
}

function group(x, y, angle, scale, inner) {
  if (scale <= 0.02) return '';
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)}) scale(${f(scale * 100) / 100})">${inner}</g>`;
}

function tinyFace(size = 1, mood = 'joy') {
  const s = size;
  const eyes = mood === 'sad'
    ? `<path d="M${-2.6 * s} ${-0.4 * s} l${1.4 * s} ${0.6 * s} M${2.6 * s} ${-0.4 * s} l${-1.4 * s} ${0.6 * s}" stroke="${OUT}" stroke-width="${0.8 * s}" stroke-linecap="round"/>`
    : `<circle cx="${-1.9 * s}" cy="${-0.6 * s}" r="${0.75 * s}" fill="${OUT}"/><circle cx="${1.9 * s}" cy="${-0.6 * s}" r="${0.75 * s}" fill="${OUT}"/>`;
  const mouth = mood === 'sad'
    ? `<path d="M${-1 * s} ${1.6 * s} q${1 * s} ${-0.8 * s} ${2 * s} 0" fill="none" stroke="${OUT}" stroke-width="${0.7 * s}" stroke-linecap="round"/>`
    : `<path d="M${-1 * s} ${0.8 * s} q${1 * s} ${1 * s} ${2 * s} 0" fill="none" stroke="${OUT}" stroke-width="${0.7 * s}" stroke-linecap="round"/>`;
  return `${eyes}${mouth}<ellipse cx="${-3.2 * s}" cy="${0.6 * s}" rx="${1 * s}" ry="${0.6 * s}" fill="#f590a6" opacity="0.7"/><ellipse cx="${3.2 * s}" cy="${0.6 * s}" rx="${1 * s}" ry="${0.6 * s}" fill="#f590a6" opacity="0.7"/>`;
}

/** Stem with leaves for the flowering species. Returns { svg, tip, tipAngle }. */
function stemmed(r, g, wilted, pal, o) {
  const h = Math.max(6, o.height * g);
  const bend = (r() - 0.5) * 12;
  const dir = r() < 0.5 ? -1 : 1;
  const p0 = [BX, BY];
  let c, tip, tipAngle;
  if (wilted) {
    c = [BX + dir * 5, BY - h * 0.95];
    tip = [BX + dir * h * 0.48, BY - h * 0.5];
    tipAngle = dir * 120;
  } else {
    c = [BX + bend, BY - h * 0.5];
    tip = [BX + bend * 0.4, BY - h];
    tipAngle = bend * 0.5;
  }
  let svg = outlined(`M${p0[0]} ${p0[1]} Q${f(c[0])} ${f(c[1])} ${f(tip[0])} ${f(tip[1])}`, pal.stem, o.stemWidth);
  for (let i = 0; i < o.leaves; i++) {
    const t = 0.2 + (i * 0.5) / o.leaves;
    const grow = clamp((g - (0.1 + i * 0.14)) / 0.25);
    const side = (i % 2 === 0 ? 1 : -1) * dir;
    const [x, y] = quadPoint(p0, c, tip, t);
    const angle = wilted ? (side > 0 ? 40 : 140) : side > 0 ? -28 - r() * 12 : -152 + r() * 12;
    svg += leaf(x, y, angle, o.leafLen * grow * (1 - i * 0.07), o.leafWidth, i % 2 ? pal.leaf2 : pal.leaf, pal.vein);
  }
  if (g < 0.16 && !wilted) {
    svg += leaf(tip[0], tip[1], -35, 9, 0.5, pal.leaf, pal.vein) + leaf(tip[0], tip[1], -145, 9, 0.5, pal.leaf2, pal.vein);
  }
  return { svg, tip, tipAngle };
}

function bud(tip, angle, g, color) {
  const s = clamp((g - 0.5) / 0.18);
  if (s <= 0) return '';
  return group(tip[0], tip[1], angle, s, `<ellipse cx="0" cy="-4" rx="4" ry="5.5" fill="${color}" stroke="${OUT}" stroke-width="1.3"/>`);
}

// ---------- species ----------

function drawDaisy(r, g, wilted, pal) {
  const petal = wilted ? '#e4d6b8' : pick(r, ['#ffffff', '#ffd6e3', '#e4dafb']);
  const s = stemmed(r, g, wilted, pal, { height: 54, stemWidth: 2.6, leaves: 3, leafLen: 14, leafWidth: 0.42 });
  const bloom = clamp((g - 0.7) / 0.3);
  if (bloom <= 0) return s.svg + bud(s.tip, s.tipAngle, g, pal.leaf2);
  let petals = '';
  for (let i = 0; i < 8; i++) {
    if (wilted && i % 3) continue;
    petals += `<ellipse cx="0" cy="-8.2" rx="4.4" ry="6.6" transform="rotate(${i * 45})" fill="${petal}" stroke="${OUT}" stroke-width="1.2"/>`;
  }
  const centre = `<circle r="6" fill="${wilted ? '#c9a868' : '#ffd25e'}" stroke="${OUT}" stroke-width="1.2"/>${tinyFace(1, wilted ? 'sad' : 'joy')}`;
  return s.svg + group(s.tip[0], s.tip[1], s.tipAngle, bloom, petals + centre);
}

function drawTulip(r, g, wilted, pal) {
  const color = wilted ? '#d2b394' : pick(r, ['#ff8fa3', '#ffb3c7', '#ffb27d', '#c7a6f2', '#ffd66b']);
  const s = stemmed(r, g, wilted, pal, { height: 50, stemWidth: 2.8, leaves: 0, leafLen: 0, leafWidth: 0 });
  const lg = clamp(g / 0.4);
  const leaves = wilted
    ? leaf(BX, BY, 160, 26 * lg, 0.28, pal.leaf, pal.vein) + leaf(BX, BY, 20, 24 * lg, 0.28, pal.leaf2, pal.vein)
    : leaf(BX - 1, BY, -116, 28 * lg, 0.3, pal.leaf, pal.vein) + leaf(BX + 1, BY, -64, 25 * lg, 0.3, pal.leaf2, pal.vein);
  const bloom = clamp((g - 0.66) / 0.34);
  if (bloom <= 0) return s.svg + leaves + bud(s.tip, s.tipAngle, g, pal.leaf2);
  const cup = `<path d="M-9 -2 C-10.5 -12 -8 -19 -4.5 -21 C-3 -17 -1.5 -15 0 -15 C1.5 -15 3 -17 4.5 -21 C8 -19 10.5 -12 9 -2 C6 3.5 -6 3.5 -9 -2Z" fill="${color}" stroke="${OUT}" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M-4.5 -21 C-2 -14 2 -14 4.5 -21" fill="none" stroke="${OUT}" stroke-width="1" opacity="0.5"/>
    <ellipse cx="-4.6" cy="-9" rx="1.6" ry="4" fill="#fff" opacity="0.45"/>
    <g transform="translate(0 -6)">${tinyFace(0.9, wilted ? 'sad' : 'joy')}</g>`;
  return s.svg + leaves + group(s.tip[0], s.tip[1], s.tipAngle, 0.4 + bloom * 0.6, cup);
}

function drawSunflower(r, g, wilted, pal) {
  const s = stemmed(r, g, wilted, pal, { height: 60, stemWidth: 3.2, leaves: 4, leafLen: 17, leafWidth: 0.5 });
  const bloom = clamp((g - 0.72) / 0.28);
  if (bloom <= 0) return s.svg + bud(s.tip, s.tipAngle, g, pal.leaf2);
  let petals = '';
  for (let i = 0; i < 14; i++) {
    if (wilted && i % 2) continue;
    petals += `<path d="M0 -8 C-3.4 -11 -3 -17 0 -19.5 C3 -17 3.4 -11 0 -8Z" transform="rotate(${f(i * (360 / 14))})" fill="${wilted ? '#d8c08a' : '#ffcf3f'}" stroke="${OUT}" stroke-width="1.1" stroke-linejoin="round"/>`;
  }
  const centre = `<circle r="9.5" fill="${wilted ? '#8d6f52' : '#a5683f'}" stroke="${OUT}" stroke-width="1.3"/>
    <circle r="6.8" fill="none" stroke="#7d4b2c" stroke-width="0.8" stroke-dasharray="1 1.6" opacity="0.6"/>
    <g fill="#fff">${wilted ? '' : '<circle cx="-2.4" cy="-1.3" r="0.35"/><circle cx="1.4" cy="-1.3" r="0.35"/>'}</g>
    ${tinyFace(1.25, wilted ? 'sad' : 'joy')}`;
  return s.svg + group(s.tip[0], s.tip[1], s.tipAngle * 0.4, bloom, petals + centre);
}

function drawCactus(r, g, wilted) {
  const body = wilted ? '#c9bb8a' : '#8fd6a0';
  const dark = wilted ? '#b3a473' : '#72c487';
  const h = 14 + 50 * g;
  const top = BY - h;
  const arm = (side, at, grow) => {
    if (grow <= 0) return '';
    const y = BY - h * at;
    const x0 = BX + side * 8;
    const x1 = BX + side * (9 + 10 * grow);
    const y1 = wilted ? y + 8 * grow : y - 15 * grow;
    return outlined(`M${f(x0)} ${f(y)} H${f(x1)} V${f(y1)}`, body, 8);
  };
  const first = r() < 0.5 ? -1 : 1;
  let svg = arm(first, 0.42, clamp((g - 0.35) / 0.3)) + arm(-first, 0.62, clamp((g - 0.58) / 0.3));
  svg += `<rect x="49" y="${f(top)}" width="22" height="${f(h + 2)}" rx="11" fill="${body}" stroke="${OUT}" stroke-width="1.4"/>`;
  svg += `<path d="M55 ${f(top + 7)} V${BY - 2} M65 ${f(top + 7)} V${BY - 2}" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>`;
  for (let i = 0; i < Math.floor(h / 10); i++) {
    const y = top + 9 + i * 10;
    const x = i % 2 ? 52.5 : 67.5;
    svg += `<path d="M${x} ${f(y)} l${i % 2 ? -2 : 2} -1.6 M${x} ${f(y)} l${i % 2 ? -2.2 : 2.2} 0.6" stroke="#fff" stroke-width="0.9" stroke-linecap="round"/>`;
  }
  const bloom = clamp((g - 0.85) / 0.15);
  if (bloom > 0 && !wilted) {
    const color = pick(r, ['#ff9ec0', '#ffb37a', '#f7a1e0']);
    let petals = '';
    for (let i = 0; i < 5; i++) petals += `<ellipse cx="0" cy="-3.6" rx="2.6" ry="4" transform="rotate(${i * 72})" fill="${color}" stroke="${OUT}" stroke-width="1"/>`;
    svg += group(BX, top + 1, 0, bloom, `${petals}<circle r="2" fill="#ffe27a" stroke="${OUT}" stroke-width="0.8"/>`);
  }
  return wilted ? `<g transform="rotate(12 ${BX} ${BY})">${svg}</g>` : svg;
}

function drawFern(r, g, wilted, pal) {
  const angles = [-62, -32, -4, 26, 56].map((a) => a + (r() - 0.5) * 8);
  let svg = '';
  angles.forEach((angle, i) => {
    const grow = clamp((g - Math.abs(i - 2) * 0.1) / 0.7);
    if (grow <= 0) return;
    const len = (40 + r() * 10) * grow * (i === 2 ? 1.1 : 1);
    const curl = (angle < 0 ? -1 : 1) * (5 + r() * 5);
    const rot = wilted ? angle * 1.25 + (angle < 0 ? -12 : 12) : angle;
    const p0 = [0, 0];
    const c = [curl, -len * 0.55];
    const p2 = [curl * 0.2 + (wilted ? curl * 1.5 : 0), -len];
    let fr = outlined(`M0 0 Q${f(c[0])} ${f(c[1])} ${f(p2[0])} ${f(p2[1])}`, pal.stem, 1.6);
    const n = Math.max(2, Math.round(len / 6));
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 0.4);
      const [x, y] = quadPoint(p0, c, p2, t);
      const size = 8 * (1 - t * 0.6) * Math.min(1, grow * 1.4);
      fr += leaf(x, y, -40, size, 0.5, pal.leaf, pal.vein) + leaf(x, y, -140, size, 0.5, pal.leaf2, pal.vein);
    }
    svg += `<g transform="translate(${BX} ${BY}) rotate(${f(rot)})">${fr}</g>`;
  });
  if (!svg) svg = leaf(BX, BY, -55, 8, 0.5, pal.leaf, pal.vein) + leaf(BX, BY, -125, 8, 0.5, pal.leaf2, pal.vein);
  return svg;
}

function drawStrawberry(r, g, wilted, pal) {
  let svg = '';
  const stems = [-50, -22, 4, 30, 56];
  const tips = [];
  stems.forEach((angle, i) => {
    const grow = clamp((g - Math.abs(i - 2) * 0.08) / 0.55);
    if (grow <= 0) return;
    const len = (22 + r() * 8) * grow;
    const a = ((wilted ? angle * 1.7 : angle) - 90) * (Math.PI / 180);
    const x = BX + Math.cos(a) * len;
    const y = BY + Math.sin(a) * len;
    tips.push([x, y, angle]);
    svg += outlined(`M${BX} ${BY} Q${f(BX + Math.cos(a) * len * 0.3)} ${f(BY + Math.sin(a) * len * 0.7)} ${f(x)} ${f(y)}`, pal.stem, 1.6);
    const s = 9 * grow;
    const base = (wilted ? angle * 1.7 : angle) - 90;
    svg += leaf(x, y, base - 40, s, 0.55, pal.leaf2, pal.vein) + leaf(x, y, base + 40, s, 0.55, pal.leaf2, pal.vein) + leaf(x, y, base, s * 1.15, 0.55, pal.leaf, pal.vein);
  });
  // White flowers turn into berries that hang between the leaves.
  const flower = clamp((g - 0.55) / 0.15);
  const berry = clamp((g - 0.72) / 0.28);
  const spots = [[BX - 15, BY - 12], [BX + 14, BY - 16], [BX + 2, BY - 30]].slice(0, 2 + (r() < 0.5 ? 1 : 0));
  for (const [x, y] of spots) {
    if (berry > 0) {
      const color = wilted ? '#b88f78' : '#ff6b81';
      svg += group(x, y, wilted ? 20 : 0, 0.5 + berry * 0.5, `
        <path d="M0 -1 C-7 -1 -8 8 0 13 C8 8 7 -1 0 -1Z" fill="${color}" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>
        <g fill="#ffe7a0"><circle cx="-2.6" cy="3" r="0.7"/><circle cx="2.4" cy="2.6" r="0.7"/><circle cx="0" cy="6.5" r="0.7"/><circle cx="-2" cy="8.6" r="0.6"/><circle cx="2.2" cy="8.2" r="0.6"/></g>
        <path d="M-4 -1 L-1.5 -2.4 L0 -4.5 L1.5 -2.4 L4 -1 L0 0.6Z" fill="${pal.leaf}" stroke="${OUT}" stroke-width="0.9" stroke-linejoin="round"/>`);
    } else if (flower > 0) {
      let petals = '';
      for (let i = 0; i < 5; i++) petals += `<circle cx="0" cy="-3.2" r="2.6" transform="rotate(${i * 72})" fill="#fff" stroke="${OUT}" stroke-width="0.9"/>`;
      svg += group(x, y, 0, flower, `${petals}<circle r="1.8" fill="#ffd25e"/>`);
    }
  }
  if (!tips.length) svg = leaf(BX, BY, -55, 8, 0.5, pal.leaf, pal.vein) + leaf(BX, BY, -125, 8, 0.5, pal.leaf2, pal.vein);
  return svg;
}

function drawBlossom(r, g, wilted) {
  const trunk = wilted ? '#a58b70' : '#a9785a';
  const h = 10 + 40 * g;
  const lean = (r() - 0.5) * 10;
  const top = [BX + lean, BY - h];
  let svg = outlined(`M${BX} ${BY} C${BX - 4} ${f(BY - h * 0.4)} ${f(BX + lean + 5)} ${f(BY - h * 0.6)} ${f(top[0])} ${f(top[1])}`, trunk, 4 + 2 * g);
  if (g > 0.3) {
    const bg = clamp((g - 0.3) / 0.3);
    svg += outlined(`M${f(BX + lean * 0.5)} ${f(BY - h * 0.55)} q${f(-9 * bg)} ${f(-4 * bg)} ${f(-14 * bg)} ${f(-12 * bg)}`, trunk, 2.6);
    svg += outlined(`M${f(BX + lean * 0.6)} ${f(BY - h * 0.7)} q${f(8 * bg)} ${f(-3 * bg)} ${f(13 * bg)} ${f(-11 * bg)}`, trunk, 2.4);
  }
  const canopy = clamp((g - 0.2) / 0.8);
  if (canopy > 0) {
    const pinks = wilted ? ['#d9c8b4', '#cbb8a2'] : ['#ffc2d4', '#ffd6e2', '#ffb0c8'];
    const blobs = [[0, -4, 13], [-13, 2, 10], [13, 1, 10], [-7, -14, 10], [8, -14, 10], [0, 6, 9]];
    const scale = canopy * (wilted ? 0.7 : 1);
    const shapes = blobs.map(([x, y, rr]) => [top[0] + x * scale, top[1] + y * scale, rr * scale]);
    // Outline first (fatter circles), then fill on top: the result is one fluffy cloud with an outline.
    svg += shapes.map(([x, y, rr]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr + 1.4)}" fill="${OUT}"/>`).join('');
    svg += shapes.map(([x, y, rr], i) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr)}" fill="${pinks[i % pinks.length]}"/>`).join('');
    if (!wilted) {
      for (let i = 0; i < 7; i++) {
        const x = top[0] + (r() - 0.5) * 34 * scale;
        const y = top[1] + (r() - 0.6) * 24 * scale;
        svg += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(1.3 * scale + 0.4)}" fill="#fff" opacity="0.85"/>`;
      }
      if (canopy > 0.9) svg += `<g transform="translate(${f(top[0])} ${f(top[1] - 2)})">${tinyFace(1.2, 'joy')}</g>`;
    }
  }
  // Falling petals
  if (g > 0.8 || wilted) {
    const c = wilted ? '#cbb8a2' : '#ffb0c8';
    svg += `<ellipse cx="${BX - 26}" cy="${BY - 8}" rx="2" ry="1.3" transform="rotate(30 ${BX - 26} ${BY - 8})" fill="${c}" stroke="${OUT}" stroke-width="0.6"/>
      <ellipse cx="${BX + 27}" cy="${BY - 20}" rx="2" ry="1.3" transform="rotate(-20 ${BX + 27} ${BY - 20})" fill="${c}" stroke="${OUT}" stroke-width="0.6"/>`;
  }
  return svg;
}

const DRAW = {
  daisy: drawDaisy,
  tulip: drawTulip,
  sunflower: drawSunflower,
  cactus: drawCactus,
  fern: drawFern,
  strawberry: drawStrawberry,
  blossom: drawBlossom,
};

// ---------- pot with a face ----------

function potSVG(potId, mood) {
  const p = POT_STYLES[potId] || POT_STYLES.terracotta;
  let deco = '';
  if (p.dots) {
    deco = [[42, 120], [73, 119], [48, 138], [70, 136], [60, 141]]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="${p.dots}"/>`)
      .join('');
  }
  if (p.shine) deco = `<path d="M40 117 L44 117 L41.5 140 L38.5 140Z" fill="#fff" opacity="0.55"/>`;
  let eyes;
  let mouth;
  if (mood === 'sleepy') {
    eyes = `<path d="M49.5 125 q2.5 2 5 0 M65.5 125 q2.5 2 5 0" fill="none" stroke="${OUT}" stroke-width="1.4" stroke-linecap="round"/>`;
    mouth = `<ellipse cx="60" cy="131" rx="1.4" ry="1.1" fill="${OUT}"/>`;
  } else if (mood === 'happy') {
    eyes = `<path d="M49.5 126 q2.5 -3 5 0 M65.5 126 q2.5 -3 5 0" fill="none" stroke="${OUT}" stroke-width="1.5" stroke-linecap="round"/>`;
    mouth = `<path d="M57.5 129.5 q2.5 2.6 5 0" fill="none" stroke="${OUT}" stroke-width="1.4" stroke-linecap="round"/>`;
  } else if (mood === 'sad') {
    eyes = `<circle cx="52" cy="126" r="1.7" fill="${OUT}"/><circle cx="68" cy="126" r="1.7" fill="${OUT}"/>
      <path d="M49 122.5 l4.5 -1.4 M71 122.5 l-4.5 -1.4" stroke="${OUT}" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M71.5 129 q-1.2 2.4 0 3.4 q1.2 -1 0 -3.4Z" fill="#9fd3f5"/>`;
    mouth = `<path d="M57.5 132 q2.5 -2.2 5 0" fill="none" stroke="${OUT}" stroke-width="1.4" stroke-linecap="round"/>`;
  } else {
    eyes = `<circle cx="52" cy="125.5" r="2.2" fill="${OUT}"/><circle cx="68" cy="125.5" r="2.2" fill="${OUT}"/>
      <circle cx="52.8" cy="124.6" r="0.8" fill="#fff"/><circle cx="68.8" cy="124.6" r="0.8" fill="#fff"/>`;
    mouth = `<path d="M57 129.3 q3 4.4 6 0Z" fill="#f2768c" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>`;
  }
  return `
  <ellipse cx="60" cy="147" rx="27" ry="2.8" fill="rgba(90,63,51,0.16)"/>
  <path d="M33.5 110 H86.5 L81.6 140 Q80.8 145.6 75 145.6 H45 Q39.2 145.6 38.4 140Z" fill="${p.body}" stroke="${OUT}" stroke-width="1.6" stroke-linejoin="round"/>
  ${deco}
  <ellipse cx="45" cy="131" rx="4" ry="2.4" fill="#f590a6" opacity="0.55"/>
  <ellipse cx="75" cy="131" rx="4" ry="2.4" fill="#f590a6" opacity="0.55"/>
  ${eyes}${mouth}
  <rect x="29" y="99" width="62" height="13" rx="6.5" fill="${p.rim}" stroke="${OUT}" stroke-width="1.6"/>
  <ellipse cx="60" cy="104" rx="25" ry="3.6" fill="#7b5441"/>`;
}

function sparkles(r, colors = ['#ffe27a']) {
  const star = (x, y, s, delay, i) =>
    `<path class="twinkle" style="animation-delay:${delay}s" transform="translate(${f(x)} ${f(y)}) scale(${s})" d="M0 -5 Q0.9 -0.9 5 0 Q0.9 0.9 0 5 Q-0.9 0.9 -5 0 Q-0.9 -0.9 0 -5Z" fill="${colors[i % colors.length]}" stroke="${OUT}" stroke-width="0.9" stroke-linejoin="round"/>`;
  return star(24 + r() * 8, 40 + r() * 20, 0.9, 0, 0) + star(92 + r() * 6, 30 + r() * 20, 0.7, 0.8, 1) + star(82 + r() * 8, 76 + r() * 10, 0.55, 1.6, 2);
}

// ---------- rare blooms ----------
// Golden and Moonlit plants are tinted with the colour filters in PLANT_DEFS, which a page adds
// once (filters inside hidden panels would not render). Rainbow plants get a rainbow behind them.

const RARE = {
  golden: { glow: '#ffe27a', stars: ['#ffd23f', '#fff1a6', '#ffd23f'], filter: 'fg-golden' },
  rainbow: { glow: null, stars: ['#ff8fab', '#8cc8f5', '#ffe27a'], filter: null },
  moonlit: { glow: '#cfe0ff', stars: ['#f4f8ff', '#cfe0ff', '#f4f8ff'], filter: 'fg-moonlit' },
};

export const PLANT_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
  <filter id="fg-golden" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0.6 0.6 0.1 0 0.12  0.45 0.5 0.05 0 0.06  0.05 0.1 0 0 0  0 0 0 1 0"/></filter>
  <filter id="fg-moonlit" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0.55 0.25 0.2 0 0.05  0.3 0.55 0.25 0 0.08  0.3 0.3 0.6 0 0.18  0 0 0 1 0"/></filter>
</defs></svg>`;

function aura(variant) {
  if (variant === 'rainbow') {
    const bands = ['#ff8fab', '#ffb86b', '#ffe27a', '#8fd6a0', '#8cc8f5', '#c9a7f2'];
    return `<g class="aura" fill="none" stroke-width="5.5" opacity="0.8">${bands
      .map((c, i) => `<path d="M${8 + i * 5.5} 100 A${52 - i * 5.5} ${52 - i * 5.5} 0 0 1 ${112 - i * 5.5} 100" stroke="${c}"/>`)
      .join('')}</g>`;
  }
  const c = RARE[variant].glow;
  return `<g class="aura">${[50, 40, 30].map((rad) => `<circle cx="60" cy="62" r="${rad}" fill="${c}" opacity="0.24"/>`).join('')}</g>`;
}

/**
 * @param {object} p
 * @param {string} p.species  a seed id, or 'none' for an empty pot
 * @param {number} p.seed
 * @param {string} [p.pot]  pot id (defaults to one picked from the seed)
 * @param {number} [p.growth=1]  0..1
 * @param {'idle'|'growing'|'grown'|'wilted'} [p.state='grown']
 * @param {string} [p.label]  accessible name; omit to hide from screen readers
 * @param {boolean} [p.sparkle]  twinkling stars around a grown plant
 * @param {'golden'|'rainbow'|'moonlit'} [p.variant]  a rare bloom
 */
export function plantSVG({ species, seed = 1, pot, growth = 1, state = 'grown', label = '', className = '', sparkle = false, variant = null }) {
  const r = rng(seed);
  const wilted = state === 'wilted';
  const pal = wilted ? DEAD : LIVE;
  const draw = DRAW[species];
  const g = clamp(growth);
  const plant = draw ? draw(r, g, wilted, pal) : '';
  const mood = wilted ? 'sad' : state === 'grown' ? 'joy' : state === 'idle' || g < 0.08 ? 'sleepy' : 'happy';
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  const rare = state === 'grown' && RARE[variant] ? RARE[variant] : null;
  const tint = rare?.filter ? ` filter="url(#${rare.filter})"` : '';
  return `<svg class="plant ${esc(className)} ${state}${rare ? ` variant-${variant}` : ''}" viewBox="0 0 120 150" xmlns="http://www.w3.org/2000/svg" ${a11y}>
  ${rare ? aura(variant) : ''}
  ${potSVG(pot || legacyPot(seed), mood)}
  <g class="sway"><g transform="translate(${BX} ${BY}) scale(1.2) translate(${-BX} ${-BY})"${tint}>${plant}</g></g>
  ${rare ? sparkles(r, rare.stars) : sparkle && state === 'grown' ? sparkles(r) : ''}
</svg>`;
}

/** Just a pot (for the pot shop). */
export function potOnlySVG(potId, label = '') {
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="plant" viewBox="18 92 84 58" xmlns="http://www.w3.org/2000/svg" ${a11y}>${potSVG(potId, 'happy')}</svg>`;
}
