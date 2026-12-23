// The plants that arrived in v1.6. Each one is drawn from scratch out of the shared parts, looks a
// little different every time (its colour and shape come from its seed) and has a sprout, a growing,
// a blooming and a wilted look. `g` is how far it has grown, from 0 to 1.

import { clamp, f, pick, OUT, BX, BY, outlined, leaf, quadPoint, group, tinyFace, stemmed, bud } from './plant-parts.js';

// ---------- a few more parts ----------

const shape = (d, fill, width = 1.3, extra = '') => `<path d="${d}" fill="${fill}" stroke="${OUT}" stroke-width="${width}" stroke-linejoin="round" ${extra}/>`;
const oval = (x, y, rx, ry, fill, width = 1.3, extra = '') => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" stroke="${OUT}" stroke-width="${width}" ${extra}/>`;
const shine = (x, y, rx, ry, turn = 0) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" opacity="0.5" transform="rotate(${turn} ${x} ${y})"/>`;
const faceAt = (x, y, size, wilted) => `<g transform="translate(${f(x)} ${f(y)})">${tinyFace(size, wilted ? 'sad' : 'joy')}</g>`;
/** How far along something is that starts at `from` and is done at `to`. */
const during = (g, from, to) => clamp((g - from) / (to - from));

/** A fluffy cloud of circles with one outline around the lot: fatter dark circles first, colours on top. */
export function cloud(circles, fills) {
  return circles.map(([x, y, r]) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 1.4)}" fill="${OUT}"/>`).join('')
    + circles.map(([x, y, r], i) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fills[i % fills.length]}"/>`).join('');
}

/** Two baby leaves, for the plants whose own shape only shows up later. */
const sprout = (g, wilted, pal, x = BX) => (g < 0.3 && !wilted
  ? leaf(x, BY, -38, 5 + 26 * g, 0.5, pal.leaf, pal.vein) + leaf(x, BY, -142, 5 + 26 * g, 0.5, pal.leaf2, pal.vein) : '');

function starPath(r) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (i * 36 - 90) * (Math.PI / 180);
    const d = i % 2 ? r * 0.52 : r;
    return `${f(Math.cos(a) * d)} ${f(Math.sin(a) * d)}`;
  });
  return `M${pts.join('L')}Z`;
}

// ---------- flowers ----------

function drawPoppy(r, g, wilted, pal) {
  const color = wilted ? '#cfa58d' : pick(r, ['#ff7a5c', '#ff6b7d', '#ff9db4', '#ffb057']);
  const nod = r() < 0.5 ? 140 : -140;
  const s = stemmed(r, g, wilted, pal, { height: 55, stemWidth: 2.2, leaves: 3, leafLen: 16, leafWidth: 0.3 });
  const open = during(g, 0.68, 1);
  if (open <= 0) return s.svg + bud(s.tip, s.tipAngle + nod, g, pal.leaf2); // poppy buds hang their heads until they open
  const turn = (r() - 0.5) * 60;
  const petal = (a) => shape('M0 1.5 C-8 1.5 -14.6 -4 -13.2 -10.6 C-12.2 -15.6 -7 -17.4 -3.4 -16.6 C-1.6 -18.4 1.6 -18.4 3.4 -16.6 C7 -17.4 12.2 -15.6 13.2 -10.6 C14.6 -4 8 1.5 0 1.5Z', color, 1.2, `transform="rotate(${f(a + turn)})"`)
    + `<path d="M-4.5 -9.5 Q-5.6 -12 -5 -14 M4.5 -9.5 Q5.6 -12 5 -14" fill="none" stroke="#fff" stroke-width="1.1" stroke-linecap="round" opacity="0.4" transform="rotate(${f(a + turn)})"/>`;
  const seeds = Array.from({ length: 11 }, (_, i) => `<circle cy="-7.6" r="1" transform="rotate(${f(i * 32.7)})" fill="#6b3f4e"/>`).join('');
  return s.svg + group(s.tip[0], s.tip[1], s.tipAngle, 0.25 + open * 0.75,
    (wilted ? [180, 95, 265] : [0, 180, 90, 270]).map(petal).join('') + seeds + `<circle r="5.9" fill="${wilted ? '#c3bb8c' : '#dceba8'}" stroke="${OUT}" stroke-width="1.2"/>` + tinyFace(1, wilted ? 'sad' : 'joy'));
}

function drawLavender(r, g, wilted, pal) {
  const [light, dark] = wilted ? ['#c3b2b4', '#ab999c'] : pick(r, [['#c8adf7', '#a685e8'], ['#dcb4f3', '#bd8ae2'], ['#b3c0fa', '#8f9fee']]);
  let svg = '';
  for (const a of [-158, -134, -46, -22]) svg += leaf(BX, BY, wilted ? (a < -90 ? 168 : 12) : a, 19 * clamp(g / 0.35), 0.17, pal.leaf, pal.vein);
  for (const angle of [-29, 27, -14, 14, 0]) { // the middle one last, so it stands in front
    const side = Math.abs(angle) / 29;
    const grow = during(g, side * 0.12, 0.9);
    if (grow <= 0.05) continue;
    const len = (60 + r() * 6 - side * 15) * grow;
    const lean = wilted ? angle * 1.8 + (angle < 0 ? -18 : 18) : angle + (r() - 0.5) * 5;
    let spike = outlined(`M0 0 Q${f(-angle * 0.14)} ${f(-len * 0.5)} 0 ${f(-len)}`, wilted ? pal.stem : '#84bd86', 1.5);
    const open = during(g, 0.4 + side * 0.1, 0.92);
    for (let k = 0; open > 0 && k < 5; k++) {
      const y = -len + (13 - k * 4.4) * open;
      const w = (3.7 - k * 0.28) * open;
      for (const sx of [-1, 1]) spike += oval(sx * w * 0.82, y, w, w * 0.84, k % 2 ? dark : light, 0.9, `transform="rotate(${sx * 26} ${f(sx * w * 0.82)} ${f(y)})"`);
    }
    if (open > 0) spike += oval(0, -len - 8 * open, 2.3 * open, 3.2 * open, light, 0.9);
    svg += group(BX, BY, lean, 1, spike);
  }
  return svg + sprout(g, wilted, pal);
}

function drawBluebell(r, g, wilted, pal) {
  const color = wilted ? '#beb4b9' : pick(r, ['#8fa8f7', '#b39df2', '#86c8f4', '#f5a6cf']);
  const dir = r() < 0.5 ? -1 : 1;
  const h = Math.max(6, 66 * clamp(g / 0.9));
  const reach = 25 * clamp(g / 0.6);
  const top = [BX - dir * 9, BY - h * 1.16];
  const end = wilted ? [BX + dir * 30, BY - h * 0.34] : [BX + dir * reach, BY - h * 0.8];
  const lg = clamp(g / 0.4);
  let svg = leaf(BX, BY, wilted ? 164 : -90 - dir * 34, 36 * lg, 0.16, pal.leaf2, pal.vein) + leaf(BX, BY, wilted ? 16 : -90 + dir * 40, 27 * lg, 0.18, pal.leaf, pal.vein);
  svg += outlined(`M${BX} ${BY} Q${f(top[0])} ${f(top[1])} ${f(end[0])} ${f(end[1])}`, pal.stem, 2.3);
  const open = during(g, 0.52, 0.95);
  if (open <= 0) return svg + sprout(g, wilted, pal);
  const bell = (face) => shape('M-2.6 0.6 C-7 2.6 -5.8 9.5 -9.2 14 C-6.6 13.2 -5.4 15.8 -3.2 14.3 C-1.5 16.4 1.5 16.4 3.2 14.3 C5.4 15.8 6.6 13.2 9.2 14 C5.8 9.5 7 2.6 2.6 0.6 C1.4 -0.7 -1.4 -0.7 -2.6 0.6Z', color, 1.2)
    + '<path d="M-4 4.5 Q-4.8 8 -5.6 10.5" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity="0.6"/>' + (face ? faceAt(0.4, 8.8, 0.95, wilted) : '');
  // Each bell hangs from its own little stalk, the biggest one in front.
  [[1, 1, 3, 0.66], [0.8, 3, 5, 0.8], [0.34, -10, 3, 0.86], [0.56, 6, 9, 1.08]].forEach(([t, dx, dy, size], i) => {
    const [x, y] = quadPoint([BX, BY], top, end, t);
    const [bx, by] = [x + dir * dx, y + dy];
    svg += outlined(`M${f(x)} ${f(y)} Q${f(bx)} ${f(y - 2)} ${f(bx)} ${f(by)}`, pal.stem, 1.1) + group(bx, by, wilted ? dir * 14 : dir * (i - 1.5) * -5, open * size, bell(i === 3));
  });
  return svg;
}

function drawRose(r, g, wilted, pal) {
  const [color, deep] = wilted ? ['#c9a596', '#ad8878'] : pick(r, [['#ff8098', '#ee5574'], ['#ffa6c3', '#f47da4'], ['#ffd76f', '#f3b63c'], ['#fff0ea', '#f3cfc6'], ['#d3adf5', '#b184e4']]);
  const s = stemmed(r, g, wilted, pal, { height: 52, stemWidth: 2.8, leaves: 4, leafLen: 16, leafWidth: 0.46 });
  const open = during(g, 0.66, 1);
  if (open <= 0) {
    const b = during(g, 0.42, 0.66);
    return s.svg + group(s.tip[0], s.tip[1], s.tipAngle, b, shape('M0 1 C-6 0 -5.5 -9 0 -12.5 C5.5 -9 6 0 0 1Z', color, 1.2) + shape('M0 2 C-6 1.5 -6.5 -4 -4.5 -7 C-3.5 -4 -1.5 -3 0 -5.5 C1.5 -3 3.5 -4 4.5 -7 C6.5 -4 6 1.5 0 2Z', pal.leaf2, 1.1));
  }
  const bloom = [-52, 52, -18, 18].map((a) => leaf(0, 1, 90 + a * 1.5, 9, 0.36, pal.leaf2, pal.vein)).join('')
    + oval(-8.5, -9.5, 8.2, 8.6, color) + oval(8.5, -9.5, 8.2, 8.6, color) + oval(0, -15.5, 9.2, 7.6, color)
    + shape('M-10.5 -13 C-9 -20 9 -20 10.5 -13 C11 -4 5 0.5 0 0.5 C-5 0.5 -11 -4 -10.5 -13Z', color, 1.2)
    + `<path d="M-6.5 -13.5 C-5 -18 5.5 -18 6 -13.5 C6 -10.5 -2.5 -9.8 -3 -13 C-3 -15.5 2.5 -15.8 2.8 -13.6" fill="${deep}" stroke="${OUT}" stroke-width="1.1" stroke-linecap="round"/>`
    + shape('M-13.5 -8.5 C-13 2.5 -5 5 0 5 C5 5 13 2.5 13.5 -8.5 C9 -10.5 4 -8.5 0 -6.5 C-4 -8.5 -9 -10.5 -13.5 -8.5Z', color, 1.3)
    + faceAt(0, -1.6, 1.1, wilted);
  return s.svg + group(s.tip[0], s.tip[1], s.tipAngle * 0.5, 0.35 + open * 0.65, bloom);
}

// ---------- on the ground ----------

function drawSucculent(r, g, wilted) {
  const [body, tip, inner] = wilted ? ['#c9be98', '#b3a07c', '#d6ccaa'] : pick(r, [['#a5dfc2', '#ff9fb8', '#c4efd8'], ['#b4d8f3', '#c79ff0', '#d3e9fb'], ['#cbe6a0', '#ffb067', '#e0f3c0'], ['#f8c4d4', '#ff86a6', '#fddde7']]);
  const size = 0.3 + 0.7 * clamp(g / 0.85);
  const plump = (a, len, w, fill) => `<g transform="rotate(${f(a)})">${shape(`M0 0 C${f(-w)} ${f(-len * 0.3)} ${f(-w)} ${f(-len * 0.78)} 0 ${f(-len)} C${f(w)} ${f(-len * 0.78)} ${f(w)} ${f(-len * 0.3)} 0 0Z`, fill, 1.4)}
    <path d="M${f(-w * 0.42)} ${f(-len * 0.8)} Q0 ${f(-len * 0.7)} ${f(w * 0.42)} ${f(-len * 0.8)} L0 ${f(-len + 0.8)}Z" fill="${tip}"/></g>`;
  // Rings of plump leaves, seen a little from above: the far side is drawn first, the near side last.
  const ring = (n, len, w, fill, turn, from) => {
    const k = during(g, from, from + 0.3);
    if (k <= 0.05) return '';
    return Array.from({ length: n }, (_, i) => ((i * 360) / n + turn + 360) % 360).sort((a, b) => Math.cos(b * Math.PI / 180) - Math.cos(a * Math.PI / 180)).map((a) => plump(a, len * (0.4 + 0.6 * k), w * (0.5 + 0.5 * k), fill)).join('');
  };
  const start = r() * 40;
  const rosette = ring(9, 29, 9.4, body, start, 0.3) + ring(8, 23, 8.8, inner, start + 20, 0.12) + ring(6, 16, 8, body, start + 5, -0.1);
  let stalk = '';
  const bells = during(g, 0.78, 1);
  if (bells > 0 && !wilted) { // a slim stalk of little stars when it's happy
    const side = r() < 0.5 ? -1 : 1;
    const x = BX + side * 15;
    stalk = outlined(`M${BX + side * 4} ${BY - 14} Q${f(BX + side * 5)} ${f(BY - 14 - 30 * bells)} ${f(x)} ${f(BY - 14 - 34 * bells)}`, '#f29ab0', 1.5);
    [[0, 0, 1], [-side * 7, 4, 0.8], [-side * 10, 12, 0.65]].forEach(([dx, dy, k]) => { stalk += group(x + dx, BY - 14 - 34 * bells + dy, side * 14, bells * k, shape(starPath(6.4), '#ffd98a', 1.1) + '<circle r="1.6" fill="#fff"/>'); });
  }
  return stalk + `<g transform="translate(${BX} ${BY - 10}) scale(${f(size * 100) / 100} ${f(size * 72) / 100})">${rosette}</g>`
    + (g > 0.55 || wilted ? `<circle cx="${BX}" cy="${BY - 11}" r="6.2" fill="${inner}" stroke="${OUT}" stroke-width="1.2"/>${faceAt(BX, BY - 11, 1, wilted)}` : '');
}

function drawToadstool(r, g, wilted, pal) {
  const cap = wilted ? '#c89f8f' : pick(r, ['#ff7b72', '#ff9f5e', '#b993f2', '#70b9f2']);
  const spot = wilted ? '#e6d7c7' : '#fff8ee';
  const one = (x, h, w, lean, from, face) => {
    const k = during(g, from, 0.96);
    if (k <= 0) return '';
    const hh = h * (0.22 + 0.78 * k);
    const ww = w * (0.34 + 0.66 * k);
    const s = Math.max(3, ww * 0.18);
    const roof = ww * (0.86 - 0.2 * k); // young caps are round, grown ones spread out
    const dots = [[-0.27, -0.24, 0.085], [0.04, -0.42, 0.1], [0.29, -0.2, 0.075], [-0.06, -0.13, 0.06]]
      .map(([dx, dy, d]) => `<ellipse cx="${f(dx * ww)}" cy="${f(dy * roof * 1.35)}" rx="${f(d * ww)}" ry="${f(d * ww * 0.82)}" fill="${spot}"/>`).join('');
    return `<g transform="translate(${x} ${BY + 1}) rotate(${wilted ? lean * 3 + (x < BX ? -14 : 14) : lean})">
      ${shape(`M${f(-s * 1.3)} 0 C${f(-s)} ${f(-hh * 0.4)} ${f(-s * 0.85)} ${f(-hh * 0.7)} ${f(-s)} ${f(-hh)} H${f(s)} C${f(s * 0.85)} ${f(-hh * 0.7)} ${f(s)} ${f(-hh * 0.4)} ${f(s * 1.3)} 0 Q0 ${f(s * 0.5)} ${f(-s * 1.3)} 0Z`, wilted ? '#e0d2b8' : '#fff3df')}
      <g transform="translate(0 ${f(-hh)})">${shape(`M${f(-ww * 0.5)} 1 C${f(-ww * 0.54)} ${f(-roof)} ${f(ww * 0.54)} ${f(-roof)} ${f(ww * 0.5)} 1 C${f(ww * 0.3)} ${f(ww * 0.14)} ${f(-ww * 0.3)} ${f(ww * 0.14)} ${f(-ww * 0.5)} 1Z`, cap, 1.4)}${dots}</g>
      ${face && k > 0.45 ? faceAt(0, -hh * 0.42, 1.15 * k, wilted) : ''}</g>`;
  };
  const flip = r() < 0.5 ? -1 : 1;
  const grass = [-24, -9, 12, 25].map((x, i) => leaf(BX + x, BY + 1, -90 + (i - 1.5) * 16, 11 * clamp(g / 0.4), 0.2, i % 2 ? pal.leaf : pal.leaf2, pal.vein)).join('');
  return grass + one(BX - flip * 21, 20, 25, -flip * 7, 0.16) + one(BX + flip * 20, 29, 29, flip * 6, 0.08) + one(BX, 38, 45, 0, 0, true);
}

function drawPineapple(r, g, wilted, pal) {
  const [ripe, line] = wilted ? ['#c9b07a', '#a48c5c'] : pick(r, [['#ffcb52', '#e59a30'], ['#ffb85a', '#e2823a'], ['#ffd98f', '#ea9d63']]);
  const lg = clamp(g / 0.5);
  let svg = '';
  for (const [a, len] of [[-172, 27], [-8, 27], [-152, 34], [-28, 34], [-128, 33], [-52, 33]]) {
    svg += leaf(BX, BY, wilted ? (a < -90 ? a - 14 : a + 14) : a + (r() - 0.5) * 6, len * lg, 0.17, a % 3 ? pal.leaf2 : pal.leaf, pal.vein);
  }
  const fruit = during(g, 0.36, 0.95);
  if (fruit <= 0) return svg + leaf(BX, BY, -98, 30 * lg, 0.17, pal.leaf, pal.vein) + leaf(BX, BY, -80, 28 * lg, 0.17, pal.leaf2, pal.vein);
  const color = g < 0.72 && !wilted ? '#c5dc72' : ripe; // green at first, golden when it's ripe
  const crown = [-150, -30, -128, -52, -104, -76, -90].map((a, i) => leaf(0, -15, a, 17 + (i > 3 ? 4 : 0), 0.26, i % 2 ? pal.leaf : pal.leaf2, pal.vein)).join('');
  const weave = '<path d="M-13.5 -6 Q-5 -8 3 -17.5 M-14.6 4 Q-1 -2 10.5 -13 M-11 11.5 Q3 6 14.2 -5 M-4.5 16.5 Q7 12 13.6 5.5 M13.5 -6 Q5 -8 -3 -17.5 M14.6 4 Q1 -2 -10.5 -13 M11 11.5 Q-3 6 -14.2 -5 M4.5 16.5 Q-7 12 -13.6 5.5"';
  svg += outlined(`M${BX} ${BY} V${f(BY - 10 - 8 * fruit)}`, pal.stem, 3.6);
  return svg + group(BX, BY - 12 - 14 * fruit, wilted ? 16 : (r() - 0.5) * 6, 0.3 + fruit * 0.78, `${crown}${oval(0, 0, 14.6, 17.4, color, 1.4)}
    ${weave} fill="none" stroke="${line}" stroke-width="1.3" stroke-linecap="round" opacity="0.75"/>
    <ellipse cy="1.5" rx="8.8" ry="6.2" fill="${color}"/>${faceAt(0, 1.4, 1.6, wilted)}`);
}

// ---------- tall ones and trees ----------

function drawBamboo(r, g, wilted, pal) {
  const [body, ring] = wilted ? ['#cfc08c', '#b09d68'] : pick(r, [['#aede7e', '#80bd54'], ['#c9e083', '#9cba58'], ['#96daa6', '#66b57d']]);
  const flip = r() < 0.5 ? -1 : 1;
  let svg = '';
  [[-14 * flip, 46, 7, 0.14], [14 * flip, 58, 7.4, 0.06], [0, 74, 9.6, 0]].forEach(([dx, tall, w, from], i) => { // the tallest in front
    const h = tall * during(g, from, 0.96);
    if (h < 3) return;
    const lean = (wilted ? 13 : 2) * Math.sign(dx || flip) + (r() - 0.5) * 3;
    let stalk = `<rect x="${f(-w / 2)}" y="${f(-h)}" width="${w}" height="${f(h + 2)}" rx="${f(w * 0.34)}" fill="${body}" stroke="${OUT}" stroke-width="1.4"/><path d="M${f(-w * 0.2)} ${f(-h + 4)} V-2" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity="0.4"/>`;
    let leaves = '';
    for (let y = 14, k = 0; y < h - 3; y += 15, k++) {
      stalk += `<rect x="${f(-w / 2 - 1.1)}" y="${f(-y - 1.6)}" width="${f(w + 2.2)}" height="3.2" rx="1.6" fill="${ring}" stroke="${OUT}" stroke-width="1"/>`;
      const side = (k + i) % 2 ? 1 : -1;
      const len = 17 * during(h, y, y + 16);
      if (k > 0 || i < 2) leaves += leaf(side * w * 0.5, -y, wilted ? 90 - side * 40 : -90 + side * 52, len, 0.2, k % 2 ? pal.leaf : pal.leaf2, pal.vein) + leaf(side * w * 0.5, -y, wilted ? 90 - side * 16 : -90 + side * 84, len * 0.8, 0.2, pal.leaf2, pal.vein);
    }
    const tuft = clamp(h / 24);
    for (const a of [-136, -44, -112, -66]) leaves += leaf(0, -h + 1.5, wilted ? (a < -90 ? 150 : 30) : a, 16 * tuft, 0.21, a < -90 ? pal.leaf : pal.leaf2, pal.vein);
    svg += group(BX + dx, BY, lean, 1, leaves + stalk + (i === 2 && h > 40 ? faceAt(0, -36.6, 0.98, wilted) : ''));
  });
  return svg + sprout(g * 1.4, wilted, pal);
}

function drawLemon(r, g, wilted, pal) {
  const trunk = wilted ? '#a58b70' : '#b98560';
  const h = 9 + 30 * clamp(g / 0.8);
  let svg = outlined(`M${BX} ${BY} Q${f(BX + (r() - 0.5) * 8)} ${f(BY - h * 0.5)} ${BX} ${f(BY - h)}`, trunk, 3 + 2.2 * g);
  const crown = during(g, 0.12, 0.9);
  if (crown <= 0.04) return svg + leaf(BX, BY - h, -40, 10, 0.5, pal.leaf, pal.vein) + leaf(BX, BY - h, -140, 10, 0.5, pal.leaf2, pal.vein);
  const s = (0.25 + 0.75 * crown) * (wilted ? 0.78 : 1);
  const cy = BY - h - 15 * s;
  const greens = wilted ? ['#c8b98c', '#b9a878'] : ['#93d58a', '#a6df9b', '#84ca7c'];
  svg += cloud([[0, 0, 19], [-15, 5, 10.5], [15, 5, 10.5], [-10, -13, 10.5], [10, -13, 10.5], [0, -17, 9.5], [-6, 13, 9], [7, 13, 9]].map(([x, y, rad]) => [BX + x * s, cy + y * s, rad * s]), greens);
  const spots = [[-15, 8, 18], [14, 11, -16], [16, -8, 24], [-13, -12, -20], [2, -19, 8]];
  const lemons = during(g, 0.72, 0.98);
  const flowers = during(g, 0.5, 0.66);
  for (const [i, [x, y, turn]] of spots.entries()) {
    const at = [BX + (x + (r() - 0.5) * 3) * s, cy + (y + (r() - 0.5) * 3) * s];
    if (lemons > 0 && (!wilted || i % 2)) {
      svg += group(at[0], at[1], turn, lemons, shape('M-6.8 0 C-5.8 -5.6 4 -6 6 -1.4 L8.2 0 L6 1.4 C4 6 -5.8 5.6 -6.8 0Z', wilted ? '#cbb469' : '#ffe356', 1.2) + shine(-2, -2.2, 2.2, 1.1, -14) + leaf(-6, -0.6, -150, 6.5, 0.42, pal.leaf2, pal.vein));
    } else if (flowers > 0 && !wilted) {
      svg += group(at[0], at[1], turn, flowers, Array.from({ length: 5 }, (_, p) => `<circle cy="-2.7" r="2.2" transform="rotate(${p * 72})" fill="#fff" stroke="${OUT}" stroke-width="0.8"/>`).join('') + '<circle r="1.5" fill="#ffd25e"/>');
    }
  }
  return svg + (crown > 0.8 ? faceAt(BX, cy + 1, 1.45, wilted) : '');
}

function drawFlytrap(r, g, wilted, pal) {
  const [skin, mouth] = wilted ? ['#c5b98a', '#c69a90'] : pick(r, [['#9fdd80', '#ff8fae'], ['#8fd9a0', '#ff9a8a'], ['#c4e07a', '#f58fc6']]);
  const teeth = (at, y, dir) => at.map((x) => `M${f(x - 1.6)} ${f(y + Math.abs(x) * 0.16 * dir)} L${x} ${f(y + (3.4 + Math.abs(x) * 0.16) * dir)} L${f(x + 1.6)} ${f(y + Math.abs(x) * 0.16 * dir)}Z`).join(' ');
  /** A trap facing you: two lobes with a pink mouth between them. `gape` is how wide it's open. */
  const trap = (gape, face) => `${oval(0, 0, 13.4, 3 + gape, mouth, 1.3)}
    <g transform="translate(0 ${f(-gape)})"><path d="${teeth([-9, -3, 3, 9], -0.4, 1)}" fill="#fff" stroke="${OUT}" stroke-width="0.8" stroke-linejoin="round"/>${shape('M-15 1.6 C-16.5 -15.5 16.5 -15.5 15 1.6 C9 -2 -9 -2 -15 1.6Z', skin, 1.4)}${face ? '<ellipse cx="-6" cy="-9.6" rx="3" ry="1.5" fill="#fff" opacity="0.45"/>' : shine(-6, -6.5, 3, 1.4, -14)}</g>
    <g transform="translate(0 ${f(gape)})"><path d="${teeth([-6, 0, 6], 0.4, -1)}" fill="#fff" stroke="${OUT}" stroke-width="0.8" stroke-linejoin="round"/>${shape('M-15 -1.6 C-15.5 13.5 15.5 13.5 15 -1.6 C9 2 -9 2 -15 -1.6Z', skin, 1.4)}</g>
    ${face ? `<g transform="translate(0 ${f(-gape - 5.4)})"><circle cx="-5" r="1.7" fill="${OUT}"/><circle cx="5" r="1.7" fill="${OUT}"/>${wilted ? '' : '<circle cx="-4.4" cy="-0.6" r="0.6" fill="#fff"/><circle cx="5.6" cy="-0.6" r="0.6" fill="#fff"/>'}<ellipse cx="-9" cy="1.8" rx="1.9" ry="1.1" fill="#f590a6" opacity="0.8"/><ellipse cx="9" cy="1.8" rx="1.9" ry="1.1" fill="#f590a6" opacity="0.8"/></g>` : ''}`;
  const lg = clamp(g / 0.35);
  let svg = '';
  for (const a of [-166, -14, -146, -34]) svg += leaf(BX, BY, wilted ? (a < -90 ? 172 : 8) : a, 21 * lg, 0.36, pal.leaf2, pal.vein);
  const flip = r() < 0.5 ? -1 : 1;
  [[-flip * 23, 28, -flip * 24, 0.62, 0.3, 1.2], [flip * 22, 40, flip * 22, 0.72, 0.2, 2.6], [0, 54, 0, 1.08, 0.04, 5.6]].forEach(([dx, tall, turn, size, from, gape], i) => {
    const k = during(g, from, 0.94);
    if (k <= 0.04) return;
    const x = BX + dx * (0.4 + 0.6 * k);
    const y = wilted ? BY - tall * 0.55 : BY - tall * k;
    const lean = wilted ? (dx < 0 ? -58 : 58) : turn;
    svg += outlined(`M${BX} ${BY} Q${f(BX + dx * 0.15)} ${f(y + (BY - y) * 0.2)} ${f(x)} ${f(y)}`, pal.stem, i === 2 ? 3 : 2.4);
    svg += group(x, y - 4 * size * k, lean, size * (0.2 + 0.8 * k), trap(wilted ? 1 : gape * during(g, 0.5, 0.95), i === 2 && k > 0.5));
  });
  return svg;
}

function drawBonsai(r, g, wilted) {
  const [fill, light, dark] = wilted ? ['#c5b78a', '#d3c8a2', '#b3a475'] : pick(r, [['#86cf86', '#a9e2a4', '#6dbb72'], ['#f59f72', '#ffbd94', '#e2835a'], ['#ffb9cd', '#ffd6e2', '#f49ab5'], ['#f3cb5c', '#ffe08c', '#dfae3c']]);
  const flip = r() < 0.5 ? -1 : 1;
  const s = 0.34 + 0.66 * clamp(g / 0.85);
  const bark = wilted ? '#a58b70' : '#a9785a';
  const trunk = shape('M-8 1 C-10 -10 9 -15 1.5 -27 C-4 -35 -4 -44 0 -52 L5.5 -52 C3.5 -44 4 -37 9 -29 C18 -15 5 -9 9 1Z', bark, 1.5)
    + outlined('M0 -30 Q-10 -31 -17 -38', bark, 3.4) + outlined('M7 -34 Q15 -36 20 -44', bark, 3)
    + '<path d="M2 -6 Q4 -14 8 -19 M2.5 -34 Q1 -40 2.5 -45" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" opacity="0.35"/>';
  /** Leaves in flat, floating layers, the way bonsai are trimmed. */
  const layer = (x, y, w, from, face) => {
    const k = during(g, from, from + 0.42) * (wilted ? 0.74 : 1);
    if (k <= 0.05) return '';
    const at = [[-0.62, 0.1, 0.34], [0.62, 0.1, 0.34], [-0.24, -0.16, 0.42], [0.26, -0.14, 0.42], [0, 0.12, 0.38]].map(([dx, dy, rad]) => [dx * w, dy * w, rad * w]);
    return group(x, y, wilted ? flip * 8 : 0, k, cloud(at, [fill, dark, light, fill, fill]) + (face && k > 0.7 ? faceAt(0, 0, 1.45, wilted) : ''));
  };
  return `<g transform="translate(${BX} ${BY}) scale(${f(flip * s * 100) / 100} ${f(s * 100) / 100})">${trunk}${layer(-19, -40, 17, 0.22)}${layer(22, -47, 15, 0.34)}</g>`
    + layer(BX + flip * 2 * s, BY - 57 * s, 23, 0.12, true);
}

function drawStarTree(r, g, wilted) {
  const [night, dusk, bark, gold] = wilted ? ['#b3a9ae', '#c3babd', '#a2958f', '#cdbb8c'] : pick(r, [['#8b9cf0', '#a9b7fb', '#9a84d6', '#ffe06a'], ['#b08af0', '#c9adfa', '#8f78c9', '#ffe58a'], ['#74bdea', '#9fd7f7', '#8a86d2', '#fff0a0']]);
  const h = 8 + 32 * clamp(g / 0.8);
  const lean = (r() - 0.5) * 8;
  let svg = outlined(`M${BX} ${BY} C${BX - 5} ${f(BY - h * 0.4)} ${f(BX + 5 + lean)} ${f(BY - h * 0.6)} ${f(BX + lean)} ${f(BY - h)}`, bark, 3 + 2.6 * g);
  const crown = during(g, 0.16, 0.84);
  if (crown <= 0.04) return svg + leaf(BX + lean, BY - h, -40, 10, 0.5, dusk, '#fff') + leaf(BX + lean, BY - h, -140, 10, 0.5, night, '#fff');
  const s = (0.25 + 0.75 * crown) * (wilted ? 0.76 : 1);
  const [cx, cy] = [BX + lean, BY - h - 5 * s];
  const lit = during(g, 0.66, 0.92);
  for (const [i, [dx, len, size]] of [[-22, 15, 5], [-11, 21, 4.4], [12, 18, 5.2], [23, 13, 4.4]].entries()) { // stars on threads
    const x = cx + dx * s;
    const y = cy + 6 * s;
    if (lit > 0) svg += `<path d="M${f(x)} ${f(y)} V${f(y + len * lit)}" stroke="${OUT}" stroke-width="1.1"/>` + group(x, y + len * lit + size * 0.7, (i % 2 ? 1 : -1) * 9, lit, shape(starPath(size), gold, 1.1));
  }
  const top = during(g, 0.82, 1);
  if (top > 0 && !wilted) svg += [19, 15.5, 12].map((rad) => `<circle cx="${f(cx)}" cy="${f(cy - 25 * s)}" r="${f(rad * top)}" fill="#fff3b0" opacity="0.28"/>`).join(''); // its glow, behind the crown
  svg += cloud([[-17, 1, 10], [17, 1, 10], [-9, -8, 11.5], [9, -8, 11.5], [0, 1, 12]].map(([x, y, rad]) => [cx + x * s, cy + y * s, rad * s]), [night, night, dusk, dusk, night]);
  if (!wilted) for (let i = 0; i < 7; i++) svg += `<circle cx="${f(cx + (r() - 0.5) * 40 * s)}" cy="${f(cy + (r() - 0.62) * 20 * s)}" r="${f(0.7 + r() * 0.8)}" fill="#fff" opacity="0.9"/>`;
  if (top > 0) svg += group(cx, cy - 25 * s, wilted ? 24 : lean, top, shape(starPath(14), gold, 1.4) + faceAt(0, 0.8, 1.25, wilted));
  return svg;
}

export const MORE = {
  poppy: drawPoppy,
  lavender: drawLavender,
  bluebell: drawBluebell,
  rose: drawRose,
  succulent: drawSucculent,
  toadstool: drawToadstool,
  pineapple: drawPineapple,
  bamboo: drawBamboo,
  lemon: drawLemon,
  flytrap: drawFlytrap,
  bonsai: drawBonsai,
  startree: drawStarTree,
};
