// The shapes every plant is built from: outlined stems, leaves, buds and tiny faces, all in the same
// soft "sticker" style. A plant is drawn with its stem at (BX, BY), where it meets the soil.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const f = (n) => Math.round(n * 10) / 10;
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

export const OUT = '#5a3f33'; // cocoa outline
export const LIVE = { stem: '#6cbf6a', leaf: '#8fd48a', leaf2: '#74c472', vein: '#c9efc0' };
export const DEAD = { stem: '#b49a72', leaf: '#cdb489', leaf2: '#bea27a', vein: '#e2d3b6' };

export const BX = 60;
export const BY = 104; // where the stem meets the soil

// ---------- building blocks ----------

/** A stroke with a cocoa outline: draws the path twice, thick dark then thinner colour. */
export function outlined(d, color, width) {
  return `<path d="${d}" fill="none" stroke="${OUT}" stroke-width="${f(width + 2.6)}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${f(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

export function leaf(x, y, angle, len, width, fill, vein, outline = true) {
  if (len < 0.6) return '';
  const w = len * width;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)})">
    <path d="M0 0 C${f(len * 0.2)} ${f(-w * 1.25)} ${f(len * 0.85)} ${f(-w * 1.1)} ${f(len)} 0 C${f(len * 0.85)} ${f(w * 1.1)} ${f(len * 0.2)} ${f(w * 1.25)} 0 0Z"
      fill="${fill}" ${outline ? `stroke="${OUT}" stroke-width="1.3" stroke-linejoin="round"` : ''}/>
    <path d="M${f(len * 0.15)} 0 Q${f(len * 0.5)} ${f(-w * 0.15)} ${f(len * 0.75)} 0" fill="none" stroke="${vein}" stroke-width="1" stroke-linecap="round"/>
  </g>`;
}

export function quadPoint(p0, c, p2, t) {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1]];
}

export function group(x, y, angle, scale, inner) {
  if (scale <= 0.02) return '';
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(angle)}) scale(${f(scale * 100) / 100})">${inner}</g>`;
}

export function tinyFace(size = 1, mood = 'joy') {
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
export function stemmed(r, g, wilted, pal, o) {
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
  if (g < (o.leaves ? 0.62 : 0.16) && !wilted) { // two young leaves at the top, with the bud between them later on
    const len = 9 * clamp((0.62 - g) / 0.12);
    svg += leaf(tip[0], tip[1], -35, len, 0.5, pal.leaf, pal.vein) + leaf(tip[0], tip[1], -145, len, 0.5, pal.leaf2, pal.vein);
  }
  return { svg, tip, tipAngle };
}

/** A bud: petals in the flower's own colour in a green cup. It shows up at 40%, and from the halfway point on the petals spread. */
export function bud(tip, angle, g, color, green, petals = 3) {
  if (g < 0.4) return '';
  const open = clamp((g - 0.48) / 0.18);
  const petal = (a) => `<path d="M0 1 C-6 0 -5.5 -9 0 -12.5 C5.5 -9 6 0 0 1Z" transform="rotate(${f(a * open)})" fill="${color}" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>`;
  return group(tip[0], tip[1], angle, 0.6 + 0.4 * clamp((g - 0.4) / 0.26), `${(petals > 3 ? [-58, 58, -30, 30, 0] : [-32, 32, 0]).map(petal).join('')}
    <path d="M0 2 C-6 1.5 -6.5 -4 -4.5 -7 C-3.5 -4 -1.5 -3 0 -5.5 C1.5 -3 3.5 -4 4.5 -7 C6.5 -4 6 1.5 0 2Z" transform="scale(${f(1 + 0.3 * open)} ${f(1 - 0.1 * open)})" fill="${green}" stroke="${OUT}" stroke-width="1.1" stroke-linejoin="round"/>`);
}
