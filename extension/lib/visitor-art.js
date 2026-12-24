// The little animals that visit your garden, in the same soft "sticker" style as the plants.
// Parts with the class "in-air" only show while it flies, and "at-rest" parts only when it sits (see
// "Visitors" in styles/garden.css, where their wings move too). Everyone who isn't drawn from the front looks to the right.

const OL = '#3b2a22';
const svg = (box, inner) => `<svg viewBox="${box}" aria-hidden="true" focusable="false">${inner}</svg>`;
const line = `stroke="${OL}" stroke-linejoin="round" stroke-linecap="round"`;

/** Two eyes, a smile and pink cheeks, for faces seen from the front. */
const face = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="-1.9" cy="-0.3" r="1" fill="${OL}"/><circle cx="1.9" cy="-0.3" r="1" fill="${OL}"/>
  <path d="M-1.1 1.5 q1.1 1.2 2.2 0" fill="none" stroke="${OL}" stroke-width="0.9" stroke-linecap="round"/><ellipse cx="-3.3" cy="1.3" rx="1" ry="0.7" fill="#ff9fb8"/><ellipse cx="3.3" cy="1.3" rx="1" ry="0.7" fill="#ff9fb8"/></g>`;

const WINGS = [['#ffc2d3', '#ff94b4'], ['#d6c4fa', '#ab92e8'], ['#ffe98f', '#ffc552'], ['#b8e3ff', '#74c0f4'], ['#ffd3b0', '#ff9f70']];

export function butterflySVG(n = 0) {
  const [top, low] = WINGS[n % WINGS.length];
  const wing = `<g class="wing"><path d="M19.4 19 C18 8.500 9 1.500 4 5.500 C-0.600 10 5.500 20 19.400 19Z" fill="${top}"/><path d="M19.4 19.500 C11 19 4.500 23 6.800 28.700 C9.400 34 18 29.500 19.800 22Z" fill="${low}"/>
    <g fill="#fff" stroke="none" opacity="0.85"><circle cx="8.600" cy="9.800" r="2.400"/><circle cx="11.200" cy="26" r="1.800"/></g></g>`;
  return svg('0 0 40 36', `<g ${line} stroke-width="1.8">${wing}<g transform="matrix(-1 0 0 1 40 0)">${wing}</g>
    <path d="M18.7 9 C18.300 5.200 16.500 3.200 13.800 3.400 M21.300 9 C21.700 5.200 23.500 3.200 26.200 3.400" fill="none"/>
    <path d="M20 17 V28.500" stroke-width="5.6"/><path d="M20 17.500 V28" stroke="#93705a" stroke-width="2.200"/><circle cx="20" cy="13" r="5.200" fill="#ffeadb"/></g>${face(20, 13, 0.92)}`);
}

export const fireflySVG = svg('0 0 34 28', `<g class="lamp" fill="#fff48c"><circle cx="9.500" cy="18" r="19" opacity="0.22"/><circle cx="9.500" cy="18" r="12.500" opacity="0.4"/></g><g ${line} stroke-width="1.7">
    <ellipse cx="9.500" cy="18" rx="7.600" ry="6" fill="#fff59a"/><ellipse cx="17.500" cy="17" rx="6.800" ry="6.400" fill="#8b7ba8"/>
    <g class="wing" fill="#eef6ff" fill-opacity="0.9"><ellipse cx="12.500" cy="8" rx="4" ry="7" transform="rotate(-34 12.500 8)"/><ellipse cx="18.500" cy="7" rx="4" ry="7" transform="rotate(-6 18.500 7)"/></g>
    <path d="M24.500 10 q0.500 -4.500 4 -5.500 M27.500 11 q2.500 -3 5 -2" fill="none"/><circle cx="25" cy="15.500" r="5.600" fill="#ffeadb"/></g>${face(26, 15.5, 0.96)}`);

export const ladybugSVG = svg('0 0 36 28', `<g ${line} stroke-width="2">
    <g class="wing in-air" fill="#eef6ff" fill-opacity="0.9" stroke-width="1.6"><ellipse cx="9" cy="6" rx="4.200" ry="8.500" transform="rotate(-48 9 6)"/><ellipse cx="15" cy="3.500" rx="4.200" ry="8.500" transform="rotate(-20 15 3.500)"/></g>
    <path d="M8 23 v2.600 M15 23.500 v2.600 M22 23 v2.600" stroke-width="2.400"/><path d="M28 10 q0.500 -4 3.500 -4.600 M30.500 11.500 q2 -2.500 4.300 -1.800" fill="none" stroke-width="1.700"/>
    <circle cx="27.500" cy="16.500" r="6" fill="#4a3930"/><path d="M3 23 C2.500 11 9 5 15.500 5 C22 5 27 12 26.500 23Z" fill="#ff6b5e"/><path d="M14 5.200 C16 11 16 17 14.500 23" fill="none" stroke-width="1.700"/></g>
    <g fill="${OL}"><circle cx="9" cy="12.500" r="2.200"/><circle cx="8" cy="19" r="1.900"/><circle cx="20" cy="11.500" r="1.900"/><circle cx="21" cy="18" r="2.200"/></g>
    <circle cx="29.300" cy="15.500" r="1.900" fill="#fff"/><circle cx="29.800" cy="15.700" r="1" fill="${OL}"/><ellipse cx="29" cy="19.700" rx="1.500" ry="0.900" fill="#ff9fb8"/>`);

const FEATHERS = [['#7cc4f5', '#5aa9e0', '#e3f4ff', '#bfe2ff'], ['#ffd166', '#f0b23c', '#fff6d8', '#ffe7a3'], ['#c98d68', '#a86f4e', '#ffb08a', '#dda988']]; // body, tail, belly, wing

export function birdSVG(n = 0) {
  const [body, tail, belly, wing] = FEATHERS[n % FEATHERS.length];
  return svg('0 0 46 36', `<g ${line} stroke-width="2">
    <g class="at-rest" stroke-width="2.200"><path d="M23.500 28 V33 M28.500 28 V33 M21.300 33.400 h4.600 M26.300 33.400 h4.600"/></g>
    <path d="M14 17.500 L2.500 12.500 L4 20.500 L14 23Z" fill="${tail}"/><path class="wing in-air" d="M21 15 C15 3 7 3 5 9.500 C11 9.800 15 13 21 18Z" fill="${tail}"/>
    <path d="M23.500 9.500 C21.500 5.500 23.500 2.800 27 2.500 C26 5 27 7 29 8.800" fill="${body}"/><ellipse cx="25" cy="19" rx="13" ry="10.500" fill="${body}"/></g>
    <path d="M17 26 C21 20.500 33 20 36.300 23.200 C33.500 27.600 23 30.300 17 26Z" fill="${belly}"/>
    <g ${line} stroke-width="2"><path d="M37.600 16.800 l5.600 2 -5.800 2.300Z" fill="#ffb94d" stroke-width="1.800"/>
    <path class="wing in-air" d="M24 18.500 C20 9.500 11 9.500 10 15.500 C15.500 16.500 18.500 18.500 24 22Z" fill="${wing}"/>
    <path class="at-rest" d="M12.500 16.500 C17 11.500 26 13 27 18.500 C24 25 15 25.500 12.500 16.500Z" fill="${wing}"/><path class="at-rest" d="M17.500 20.500 q3.500 1.800 6.500 -0.500" fill="none" stroke="${tail}" stroke-width="1.500"/></g>
    <circle cx="32" cy="16" r="2.100" fill="${OL}"/><circle cx="32.700" cy="15.300" r="0.700" fill="#fff"/><ellipse cx="29.800" cy="21" rx="2.600" ry="1.500" fill="#ff9fb8" opacity="0.9"/>`);
}

const half = (inner) => `${inner}<g transform="matrix(-1 0 0 1 44 0)">${inner}</g>`;
export const owlSVG = svg('0 0 44 48', `<g ${line} stroke-width="2">
    ${half(`<path class="wing in-air" d="M10 21 C1 9 -9 12 -11 21 C-5 20.500 -4 26 1 26 C3 31 8 32 12 30Z" fill="#9a7357"/><path d="M8.500 17 L8 4 L20 8.500Z" fill="#b58b6b"/>`)}
    <g class="at-rest" stroke="${OL}" stroke-width="2.200"><path d="M16.500 41 V45 M27.500 41 V45 M14.500 45.400 h4.200 M25.500 45.400 h4.200"/></g>
    <path d="M22 7 C33 7 37.500 16 37.500 26 C37.500 37 31 42 22 42 C13 42 6.500 37 6.500 26 C6.500 16 11 7 22 7Z" fill="#b58b6b"/></g>
    <ellipse cx="22" cy="32.500" rx="10" ry="8.300" fill="#f6e3c8"/><path d="M16.500 30 q1.800 2 3.600 0 M23.900 30 q1.800 2 3.600 0 M20.200 34.500 q1.800 2 3.600 0" fill="none" stroke="#c9a27e" stroke-width="1.500" stroke-linecap="round"/>
    <g ${line} stroke-width="2">${half('<path class="at-rest" d="M7.500 22 C2.500 28 4 37 10.500 39 C13 33 12 26 7.500 22Z" fill="#9a7357"/>')}
    ${half('<circle cx="14.800" cy="19" r="6.600" fill="#fff6dc"/>')}<path d="M19.700 22.500 h4.600 l-2.300 4.200Z" fill="#ffb94d" stroke-width="1.700"/></g>
    <g class="blink">${half(`<circle cx="15.600" cy="19.300" r="3.500" fill="${OL}"/>`)}<circle cx="16.900" cy="18" r="1.200" fill="#fff"/><circle cx="29.700" cy="18" r="1.200" fill="#fff"/></g>
    <ellipse cx="10.500" cy="26.500" rx="2.200" ry="1.300" fill="#ff9fb8" opacity="0.85"/><ellipse cx="33.500" cy="26.500" rx="2.200" ry="1.300" fill="#ff9fb8" opacity="0.85"/>`);
