// Squishies: soft little friends you buy with coins and place around your garden.
// All original designs, drawn as SVG in the same cocoa-outline sticker style as the plants.

export const SQUISHIES = [
  { id: 'bunny', name: 'Mochi Bunny', price: 35, blurb: 'Soft as a rice cake.' },
  { id: 'chick', name: 'Puffy Chick', price: 40, blurb: 'Cheeps when you finish a session.' },
  { id: 'bear', name: 'Peach Bear', price: 45, blurb: 'Smells faintly of peaches.' },
  { id: 'frog', name: 'Lil Frog', price: 45, blurb: 'Loves rainy study days.' },
  { id: 'cloud', name: 'Cloud Puff', price: 50, blurb: 'Floats over your best plants.' },
  { id: 'cat', name: 'Berry Cat', price: 60, blurb: 'A strawberry-pink kitty.' },
  { id: 'bee', name: 'Bumble Bun', price: 70, blurb: 'Keeps your flowers company.' },
  { id: 'star', name: 'Wish Star', price: 120, blurb: 'Rare and extra sparkly.' },
];
export const squishyById = (id) => SQUISHIES.find((s) => s.id === id);
/** What you call a pet: the name you gave it, or else its own. */
export const petName = (pets, id) => pets.names?.[id] || squishyById(id)?.name || id;

const OUT = '#5a3f33';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function face(cx, cy, s = 1) {
  return `<circle cx="${cx - 6 * s}" cy="${cy}" r="${2 * s}" fill="${OUT}"/><circle cx="${cx + 6 * s}" cy="${cy}" r="${2 * s}" fill="${OUT}"/>
    <circle cx="${cx - 5.3 * s}" cy="${cy - 0.8 * s}" r="${0.7 * s}" fill="#fff"/><circle cx="${cx + 6.7 * s}" cy="${cy - 0.8 * s}" r="${0.7 * s}" fill="#fff"/>
    <path d="M${cx - 2 * s} ${cy + 3 * s} q${2 * s} ${2.4 * s} ${4 * s} 0" fill="none" stroke="${OUT}" stroke-width="${1.3 * s}" stroke-linecap="round"/>
    <ellipse cx="${cx - 10 * s}" cy="${cy + 3.5 * s}" rx="${3 * s}" ry="${1.8 * s}" fill="#f590a6" opacity="0.7"/>
    <ellipse cx="${cx + 10 * s}" cy="${cy + 3.5 * s}" rx="${3 * s}" ry="${1.8 * s}" fill="#f590a6" opacity="0.7"/>`;
}

const stroke = `stroke="${OUT}" stroke-width="2" stroke-linejoin="round"`;

const ART = {
  bunny: () => `
    <ellipse cx="22" cy="16" rx="5.5" ry="14" fill="#fffaf5" ${stroke} transform="rotate(-10 22 16)"/>
    <ellipse cx="22" cy="17" rx="2.4" ry="9" fill="#ffc6d6" transform="rotate(-10 22 17)"/>
    <ellipse cx="38" cy="16" rx="5.5" ry="14" fill="#fffaf5" ${stroke} transform="rotate(10 38 16)"/>
    <ellipse cx="38" cy="17" rx="2.4" ry="9" fill="#ffc6d6" transform="rotate(10 38 17)"/>
    <path d="M8 46 C8 30 18 24 30 24 C42 24 52 30 52 46 C52 54 44 57 30 57 C16 57 8 54 8 46Z" fill="#fffaf5" ${stroke}/>
    ${face(30, 42)}`,
  chick: () => `
    <path d="M28 14 q2 -6 6 -4 q-3 1 -2 5" fill="#ffd25e" ${stroke}/>
    <path d="M9 42 C9 24 19 16 30 16 C41 16 51 24 51 42 C51 53 43 57 30 57 C17 57 9 53 9 42Z" fill="#ffe27a" ${stroke}/>
    <path d="M10 40 q-6 2 -5 8 q5 -1 7 -4" fill="#ffd25e" ${stroke}/>
    <path d="M50 40 q6 2 5 8 q-5 -1 -7 -4" fill="#ffd25e" ${stroke}/>
    ${face(30, 36)}
    <path d="M27.5 42.5 L30 45.5 L32.5 42.5Z" fill="#ff9f55" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>`,
  bear: () => `
    <circle cx="15" cy="22" r="7" fill="#ffc39a" ${stroke}/><circle cx="15" cy="22" r="3" fill="#ffa98a"/>
    <circle cx="45" cy="22" r="7" fill="#ffc39a" ${stroke}/><circle cx="45" cy="22" r="3" fill="#ffa98a"/>
    <path d="M8 44 C8 28 18 20 30 20 C42 20 52 28 52 44 C52 54 44 57 30 57 C16 57 8 54 8 44Z" fill="#ffc39a" ${stroke}/>
    <ellipse cx="30" cy="45" rx="8" ry="6" fill="#ffe2cc"/>
    ${face(30, 38)}`,
  frog: () => `
    <circle cx="19" cy="22" r="8" fill="#9be3a5" ${stroke}/><circle cx="41" cy="22" r="8" fill="#9be3a5" ${stroke}/>
    <path d="M6 45 C6 32 16 25 30 25 C44 25 54 32 54 45 C54 54 45 57 30 57 C15 57 6 54 6 45Z" fill="#9be3a5" ${stroke}/>
    <circle cx="19" cy="22" r="3.2" fill="${OUT}"/><circle cx="41" cy="22" r="3.2" fill="${OUT}"/>
    <circle cx="20" cy="21" r="1.1" fill="#fff"/><circle cx="42" cy="21" r="1.1" fill="#fff"/>
    <path d="M22 41 q8 7 16 0" fill="none" stroke="${OUT}" stroke-width="1.6" stroke-linecap="round"/>
    <ellipse cx="15" cy="41" rx="3.4" ry="2" fill="#f590a6" opacity="0.7"/><ellipse cx="45" cy="41" rx="3.4" ry="2" fill="#f590a6" opacity="0.7"/>
    <ellipse cx="30" cy="51" rx="11" ry="4" fill="#c9f2cf"/>`,
  cloud: () => `
    <path d="M12 50 C3 50 3 37 12 36 C11 26 23 21 29 28 C33 18 49 20 48 33 C57 33 58 50 48 50Z" fill="#ffffff" ${stroke}/>
    ${face(30, 40, 0.9)}
    <path d="M18 56 l-2 3 M30 56 l-1 3.4 M42 56 l-2 3" stroke="#9ccff2" stroke-width="2" stroke-linecap="round"/>`,
  cat: () => `
    <path d="M11 30 L13 13 L25 23Z" fill="#ffb6c9" ${stroke}/><path d="M49 30 L47 13 L35 23Z" fill="#ffb6c9" ${stroke}/>
    <path d="M14 25 L15 18 L20 23Z M46 25 L45 18 L40 23Z" fill="#fff0f4"/>
    <path d="M8 44 C8 28 18 21 30 21 C42 21 52 28 52 44 C52 54 44 57 30 57 C16 57 8 54 8 44Z" fill="#ffb6c9" ${stroke}/>
    <g fill="#fff6c9"><circle cx="16" cy="50" r="1"/><circle cx="22" cy="53" r="1"/><circle cx="40" cy="52" r="1"/><circle cx="45" cy="48" r="1"/></g>
    <path d="M4 40 h8 M4 45 h8 M48 40 h8 M48 45 h8" stroke="${OUT}" stroke-width="1" stroke-linecap="round" opacity="0.6"/>
    ${face(30, 38)}`,
  bee: () => `
    <ellipse cx="18" cy="22" rx="8" ry="6" fill="#e6f5ff" ${stroke} transform="rotate(-25 18 22)"/>
    <ellipse cx="42" cy="22" rx="8" ry="6" fill="#e6f5ff" ${stroke} transform="rotate(25 42 22)"/>
    <path d="M24 16 q-3 -7 -7 -7 M36 16 q3 -7 7 -7" fill="none" stroke="${OUT}" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="17" cy="9" r="2" fill="${OUT}"/><circle cx="43" cy="9" r="2" fill="${OUT}"/>
    <path d="M8 43 C8 27 18 20 30 20 C42 20 52 27 52 43 C52 54 44 57 30 57 C16 57 8 54 8 43Z" fill="#ffd25e" ${stroke}/>
    <path d="M10 47 Q30 52 50 47 L51 52 Q30 58 9 52Z" fill="${OUT}" opacity="0.85"/>
    ${face(30, 36)}`,
  star: () => `
    <path d="M30 6 L37 21 L54 23 L41.5 34.5 L45 51 L30 43 L15 51 L18.5 34.5 L6 23 L23 21Z" fill="#ffe27a" ${stroke}/>
    <path d="M30 12 L34 22" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
    ${face(30, 30, 0.8)}
    <path d="M52 8 l1.5 3 3 1.5 -3 1.5 -1.5 3 -1.5 -3 -3 -1.5 3 -1.5Z" fill="#ffe27a" stroke="${OUT}" stroke-width="1"/>`,
};

export function squishySVG(id, label = '') {
  const draw = ART[id];
  if (!draw) return '';
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true" focusable="false"';
  return `<svg class="squishy" viewBox="0 0 60 62" xmlns="http://www.w3.org/2000/svg" ${a11y}>
    <ellipse cx="30" cy="58.5" rx="20" ry="2.6" fill="rgba(90,63,51,0.18)"/>${draw()}</svg>`;
}
