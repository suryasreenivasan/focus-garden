// Small shared UI bits.

export const coinSVG = `<svg class="coin" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
  <circle cx="10" cy="10" r="8.6" fill="#ffd25e" stroke="#5a3f33" stroke-width="1.4"/>
  <circle cx="10" cy="10" r="5.6" fill="none" stroke="#e8a623" stroke-width="1.2"/>
  <path d="M8.2 7.2 Q10 5.8 11.8 7.2 Q10.8 9.4 10 12.6 Q9.2 9.4 8.2 7.2Z" fill="#7ac77f" stroke="#5a3f33" stroke-width="0.8" stroke-linejoin="round"/>
</svg>`;

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const drawn = new WeakMap();

/** Redraw `el` only when its HTML really changed, and give the keyboard focus back to the same control. */
export function draw(el, html) {
  if (drawn.get(el) === html) return;
  drawn.set(el, html);
  const had = el.contains(document.activeElement) ? document.activeElement : null;
  el.innerHTML = html;
  if (!had) return;
  const same = had.id ? `#${CSS.escape(had.id)}`
    : [...had.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  if (same) el.querySelector(same)?.focus({ preventScroll: true });
}

/** Of a few spots, the one with the most room, so wandering pets and animals don't end up standing on each other. */
export function roomiest(spots, others) {
  const room = (x) => Math.min(100, ...others.map((o) => Math.abs(o - x)));
  return spots.reduce((a, b) => (room(b) > room(a) ? b : a));
}

/** A little burst of pastel confetti inside `el` (skipped when the user prefers reduced motion). */
export function burst(el) {
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#ff8fab', '#ffd25e', '#8fd6a0', '#9ccff2', '#c9b3f2'];
  el.innerHTML = Array.from({ length: 18 }, (_, i) => {
    const a = (i / 18) * Math.PI * 2;
    const d = 70 + Math.random() * 40;
    return `<span style="--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.15}s"></span>`;
  }).join('');
  setTimeout(() => (el.innerHTML = ''), 1500);
}
