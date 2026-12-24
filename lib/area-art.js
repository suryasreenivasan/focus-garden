// What you see behind the fence in each part of the garden. Drawn in the garden scene's own coordinates
// (1200 × 640, with the fence at about y 250 to 290). The hills and grass get their colours in styles/garden.css.

const OUT = '#5a3f33';

/** A round, fluffy tree: one outline around a few circles. (x, y) is where the trunk meets the hill. */
function tree(x, y, size, [main, light], trunk = '#a9785a') {
  const puffs = [[-15, -38, 14], [15, -38, 14], [0, -52, 16], [-6, -30, 13], [8, -29, 12]].map(([dx, dy, r]) => [x + dx * size, y + dy * size, r * size]);
  return `<rect x="${x - 4 * size}" y="${y - 24 * size}" width="${8 * size}" height="${26 * size}" fill="${trunk}"/>`
    + `<g stroke="none">${puffs.map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r + 3}" fill="${OUT}"/>`).join('')}${puffs.map(([cx, cy, r], i) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${i % 2 ? main : light}"/>`).join('')}</g>`;
}

const pad = (x, y, w, flower) => `<path d="M${x} ${y} L${x + w} ${y - w * 0.12} A${w} ${w * 0.36} 0 1 1 ${x + w * 0.8} ${y - w * 0.22}Z" fill="#7fcf8a" stroke-width="2.2"/>`
  + (flower ? `<g transform="translate(${x - w * 0.2} ${y - 3})" fill="${flower}" stroke-width="1.8"><path d="M-3 0 C-13 -3 -12 -9 -11 -11 C-6 -10 -3 -6 -3 0Z M3 0 C13 -3 12 -9 11 -11 C6 -10 3 -6 3 0Z"/><path d="M-1 1 C-9 -4 -7 -13 -5 -15 C-1 -12 1 -6 1 1Z M1 1 C9 -4 7 -13 5 -15 C1 -12 -1 -6 -1 1Z"/><path d="M0 1 C-5 -4 -4 -14 0 -18 C4 -14 5 -4 0 1Z"/></g>` : '');

const reeds = (x, y, flip = 1) => [[0, 62, 3], [12, 78, 7], [25, 56, 11]].map(([dx, h, lean]) => `<path d="M${x + dx * flip} ${y} q${lean * 0.3 * flip} ${-h * 0.6} ${lean * flip} ${-h}" fill="none" stroke="#5fa86a" stroke-width="4"/><rect x="${x + (dx + lean) * flip - 4.5}" y="${y - h - 9}" width="9" height="24" rx="4.5" fill="#b5764c" stroke-width="2.2"/>`).join('')
  + `<path d="M${x - 8 * flip} ${y} q${-10 * flip} -28 ${-20 * flip} -40 q${16 * flip} 10 ${26 * flip} 40Z" fill="#74c472" stroke-width="2.2"/>`;

const duck = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s} ${Math.abs(s)})"><g class="bobs"><path d="M-22 -4 C-24 -14 -14 -14 -8 -12 C-2 -10 2 -12 4 -16 C1 -30 22 -32 23 -18 C23 -10 20 -8 21 -2 C20 10 -18 10 -22 -4Z" fill="#fffaf0"/><path d="M22 -20 q9 -1 11 3 q-6 4 -11 2Z" fill="#ffb347" stroke-width="2"/><circle cx="14.5" cy="-20" r="2" fill="${OUT}" stroke="none"/><ellipse cx="17" cy="-14.5" rx="3" ry="1.8" fill="#ffb3c7" stroke="none"/><path d="M-12 -4 q8 8 18 0" fill="none" stroke-width="2.2"/></g><path d="M-30 6 q8 5 16 2 M12 8 q10 3 20 -2" fill="none" stroke="#fff" stroke-width="2.6"/></g>`;

const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-5" y="-14" width="10" height="16" fill="#a9785a"/>${[[-12, 30, 30], [-32, 25, 27], [-52, 19, 25]].map(([base, w, h]) => `<path d="M0 ${base - h} L${w} ${base} Q0 ${base + 6} ${-w} ${base}Z" fill="#7dbb9b"/><path d="M0 ${base - h} L${w * 0.44} ${base - h * 0.56} q${-w * 0.2} 6 ${-w * 0.3} 0 q${-w * 0.14} 7 ${-w * 0.28} 0 q${-w * 0.12} 5 ${-w * 0.3} 0Z" fill="#fff" stroke-width="2"/>`).join('')}</g>`;

/** Lavender in rows that run up and over both hills. */
const row = (i, [x, y], [toX, toY], colors, width, gap) => `<path d="M${600 + i * x} ${y} L${600 + i * toX} ${toY}" stroke="${colors[Math.abs(i % 2)]}" stroke-width="${width}" stroke-dasharray="0.1 ${gap}"/>`;
const across = Array.from({ length: 19 }, (_, i) => i - 9);
const rows = `<clipPath id="on-far"><use href="#hill-far"/></clipPath><clipPath id="on-near"><use href="#hill-near"/></clipPath>
    <g clip-path="url(#on-far)">${across.map((i) => row(i, [64, 262], [44, 120], ['#c4b1f2', '#b39be9'], 12, 10)).join('')}</g>
    <g clip-path="url(#on-near)"><use href="#hill-near" stroke="none"/>${across.map((i) => row(i, [82, 300], [66, 215], ['#a98fe3', '#967ad8'], 17, 13)).join('')}</g>`;

const cottage = `<path d="M806 236 V198 H880 V236Z" fill="#fff3df"/><path d="M856 186 V160 H869 V190Z" fill="#e9b9a0"/><path d="M796 202 L843 164 L890 202Z" fill="#9b7fd8"/><path d="M832 236 V216 q11 -11 22 0 V236Z" fill="#a9785a"/><circle cx="818" cy="214" r="6" fill="#ffe9b8" stroke-width="2.4"/><circle cx="868" cy="214" r="6" fill="#ffe9b8" stroke-width="2.4"/>`;

const snowman = `<g transform="translate(905 252)"><circle cy="-15" r="21" fill="#fff"/><circle cy="-46" r="15" fill="#fff"/><path d="M-20 -33 l-17 -12 M20 -33 l17 -14" stroke="#8a5a3f" stroke-width="4"/><path d="M-13 -36 Q0 -28 13 -36 l1 7 Q0 -21 -14 -29Z M8 -31 l7 15 -8 2 -5 -15Z" fill="#ff8f80" stroke-width="2.4"/><circle cx="-5" cy="-49" r="1.9" fill="${OUT}" stroke="none"/><circle cx="5" cy="-49" r="1.9" fill="${OUT}" stroke="none"/><path d="M0 -46 l10 3 -10 2Z" fill="#ffb347" stroke-width="1.6"/><path d="M-11 -58 H11 L9 -73 H-9Z" fill="#7a6bc2"/><path d="M-17 -58 H17" stroke-width="5"/></g>`;

const ART = {
  pond: `<ellipse cx="600" cy="290" rx="565" ry="68" fill="#9adcf2"/><path d="M250 258 q22 -7 44 0 M520 262 q18 -6 36 0 M690 246 q24 -7 48 0 M880 264 q20 -6 40 0" fill="none" stroke="#fff" stroke-width="3.4"/>
    ${pad(214, 250, 24, '#ffb3ca')}${pad(330, 240, 19)}${pad(790, 252, 24, '#fff3f8')}${pad(872, 240, 18)}${pad(985, 254, 23, '#ffb3ca')}
    ${duck(432, 243)}${duck(735, 238, -0.62)}${reeds(150, 268)}${reeds(1052, 268, -1)}`,
  blossom: [[150, 192, 0.9], [410, 194, 0.8], [470, 178, 1.05], [708, 176, 1.1], [772, 194, 0.8], [905, 176, 1]].map(([x, y, s]) => tree(x, y, s, ['#ffb3cb', '#ffd0de'])).join(''),
  lavender: rows + [[152, 196, 0.9], [290, 200, 1], [1030, 186, 1.1]].map(([x, y, s]) => tree(x, y, s, ['#8fcf8c', '#b3e2a5'])).join('') + cottage,
  maple: [[140, 192, 1, 0], [205, 182, 0.8, 1], [430, 188, 1.1, 2], [500, 172, 0.8, 0], [720, 178, 1.05, 1], [790, 194, 0.8, 2], [900, 176, 1.05, 0], [968, 170, 0.8, 2]]
    .map(([x, y, s, c]) => tree(x, y, s, [['#f5894a', '#ffa868'], ['#e8654f', '#ff8a70'], ['#f2b642', '#ffd06b']][c])).join('')
    + [[250, '#f5894a', '#ffd06b'], [840, '#ffa868', '#e8654f']].map(([x, a, b]) => `<path d="M${x} 262 q10 -26 34 -26 q26 0 36 26Z" fill="${a}"/><path d="M${x + 18} 252 q5 -6 10 0 M${x + 38} 250 q5 -6 10 0" fill="none" stroke="${b}" stroke-width="4"/>`).join(''),
  snow: `${pine(150, 200, 1)}${pine(205, 190, 0.72)}${pine(420, 194, 1.05)}${pine(480, 180, 0.7)}${pine(712, 180, 0.72)}${pine(766, 194, 1.05)}${pine(1000, 176, 0.9)}${pine(1052, 170, 0.68)}${snowman}`,
};

export const areaArt = Object.entries(ART).map(([id, art]) => `<g class="deco" data-deco="${id}">${art}</g>`).join('');

// ---------- wild patches: what grows where a plot isn't open yet ----------
// Drawn 320 wide and standing on y = 78. Bushes are the colour of the trees around them, and grass the colour of
// the lawn (--bush and --tuft in styles/garden.css).

const bush = (x, r, dots) => {
  const puffs = [[-0.95, -0.55, 0.62], [0.95, -0.5, 0.58], [-0.35, -1.05, 0.7], [0.45, -0.98, 0.66], [0, -0.45, 0.72]].map(([dx, dy, k]) => [x + dx * r, 76 + dy * r, k * r]);
  return `<g stroke="none">${puffs.map(([cx, cy, k]) => `<circle cx="${cx}" cy="${cy}" r="${k + 2.6}" fill="${OUT}"/>`).join('')}${puffs.map(([cx, cy, k], i) => `<circle cx="${cx}" cy="${cy}" r="${k}" fill="var(${i % 2 ? '--bush' : '--bush-2'})"/>`).join('')}
    ${dots ? [[-0.9, -0.6], [-0.2, -1.25], [0.55, -0.95], [0.1, -0.45], [1.05, -0.4]].map(([dx, dy]) => `<circle cx="${x + dx * r}" cy="${76 + dy * r}" r="3.2" fill="${dots}" stroke="${OUT}" stroke-width="1.4"/>`).join('') : ''}</g>`;
};
const tuft = (x, h, flip = 1) => `<path d="M${x - 9 * flip} 78 q${1 * flip} ${-h * 0.6} ${-7 * flip} ${-h * 0.8} q${11 * flip} ${h * 0.2} ${12 * flip} ${h * 0.5} q${-1 * flip} ${-h * 0.5} ${7 * flip} ${-h * 0.7} q${1 * flip} ${h * 0.3} ${0} ${h * 0.55} q${3 * flip} ${-h * 0.3} ${12 * flip} ${-h * 0.32} q${-8 * flip} ${h * 0.2} ${-9 * flip} ${h * 0.77}Z" fill="var(--tuft)" stroke-width="2.2"/>`;
const stone = (x, w) => `<path d="M${x - w} 78 C${x - w - 3} ${78 - w * 0.8} ${x - w * 0.4} ${78 - w * 1.25} ${x + w * 0.2} ${78 - w * 1.1} C${x + w} ${78 - w * 0.95} ${x + w + 4} ${78 - w * 0.3} ${x + w} 78Z" fill="#cfc8c2"/><path d="M${x - w * 0.45} ${78 - w * 0.75} q${w * 0.25} ${-w * 0.2} ${w * 0.5} ${-w * 0.16}" fill="none" stroke="#fff" stroke-width="2.6"/>`;
const flower = (x, h, color) => `<path d="M${x} 78 q${h * 0.12} ${-h * 0.5} 0 ${-h}" fill="none" stroke-width="4.4"/><path d="M${x} 78 q${h * 0.12} ${-h * 0.5} 0 ${-h}" fill="none" stroke="var(--tuft)" stroke-width="2"/><g transform="translate(${x} ${78 - h})" fill="${color}" stroke-width="1.6">${[0, 72, 144, 216, 288].map((a) => `<circle cy="-4.6" r="3.7" transform="rotate(${a})"/>`).join('')}<circle r="2.9" fill="#ffd25e"/></g>`;
const shroom = (x, s) => `<g transform="translate(${x} 78) scale(${s})"><path d="M-4.500 0 C-3.500 -6 -3.500 -9 -4 -13 H4 C3.500 -9 3.500 -6 4.500 0Z" fill="#fff3df"/><path d="M-12.500 -12 C-12 -22 -6 -26 0 -26 C6 -26 12 -22 12.500 -12 Q0 -8.500 -12.500 -12Z" fill="#ff8f80"/><g fill="#fff" stroke="none"><circle cx="-5" cy="-17" r="2.300"/><circle cx="4" cy="-20" r="2.100"/><circle cx="6.500" cy="-14.500" r="1.600"/></g></g>`;
const stump = (x) => `<path d="M${x - 27} 78 C${x - 20} 70 ${x - 21} 58 ${x - 21} 48 H${x + 21} C${x + 21} 58 ${x + 20} 70 ${x + 28} 78Z" fill="#b98461"/><ellipse cx="${x}" cy="48" rx="21" ry="7.500" fill="#f0cfa4"/><path d="M${x - 11} 48.500 a11 3.600 0 0 1 21 -1 M${x - 4} 49 a4.500 1.700 0 0 1 8 -0.500 M${x - 10} 62 v9 M${x + 8} 59 v8" fill="none" stroke="#a9734b" stroke-width="2"/>`;
const log = (x) => `<path d="M${x - 38} 78 H${x + 30} V54 H${x - 38} C${x - 47} 55 ${x - 47} 77 ${x - 38} 78Z" fill="#b98461"/><ellipse cx="${x + 30}" cy="66" rx="8" ry="12" fill="#f0cfa4"/><path d="M${x + 27} 66 a3.500 6 0 0 0 6 3 M${x - 30} 62 h16 M${x - 20} 70 h22 M${x + 2} 61 h12" fill="none" stroke="#a9734b" stroke-width="2.200"/>`;

const WILD = [
  () => bush(58, 25, '#ff9fb8') + tuft(118, 34) + flower(150, 34, '#fff') + flower(168, 24, '#ffd6e3') + stone(216, 19) + tuft(258, 30, -1) + flower(286, 26, '#d9c8fb'),
  () => tuft(40, 30) + stump(104) + shroom(148, 0.95) + shroom(170, 0.7) + tuft(204, 36, -1) + bush(262, 23, null),
  () => flower(32, 26, '#ffd6e3') + bush(84, 24, '#ff6b5e') + tuft(142, 38) + flower(170, 32, '#fff') + tuft(196, 30, -1) + bush(252, 27, '#ff6b5e'),
  () => stone(54, 22) + stone(88, 13) + flower(116, 32, '#ffd6e3') + tuft(148, 34) + bush(210, 26, '#fff') + tuft(266, 28, -1) + flower(292, 30, '#fff'),
  () => bush(52, 22, null) + tuft(104, 32, -1) + log(168) + shroom(222, 0.85) + flower(246, 30, '#d9c8fb') + tuft(276, 34),
  () => tuft(36, 34) + flower(64, 34, '#d9c8fb') + flower(84, 26, '#fff') + bush(142, 28, '#ffd25e') + tuft(202, 32, -1) + stone(244, 17) + tuft(282, 28),
];

/** The bushes, stones and wildflowers on plot n until it opens. Animals land here too: size is how big they are on it. */
export const wildSVG = (n, size = 0.5) => `<svg class="wild" viewBox="0 0 320 84" aria-hidden="true" focusable="false"><ellipse cx="160" cy="77" rx="156" ry="7" fill="rgba(40, 70, 30, 0.2)"/><g data-perch="wild-${n}" data-size="${size}" stroke="${OUT}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${WILD[n % WILD.length]()}</g></svg>`;
