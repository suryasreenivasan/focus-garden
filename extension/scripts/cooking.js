// The cooking mini-game. Every recipe is two or three short rounds (chop, mix, stir, heat), about ten
// seconds each, played with a mouse, a finger or just the keyboard. Good timing earns more stars.
// Nothing is used up until the dish is finished, so closing the kitchen halfway costs nothing.

import { cropById, starsFor, foodBoostText, happyFrom } from '../lib/farm.js';
import { itemSVG, dishSVG, starsHTML, starSVG } from '../lib/farm-art.js';
import { esc, burst } from '../lib/ui.js';

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const SOCK = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M24 6 H44 V34 C44 38 50 42 54 47 C58 54 52 60 44 59 C36 58 26 50 24 42Z" fill="#b9c4d6" stroke="#5a3f33" stroke-width="2" stroke-linejoin="round"/><path d="M24 6 H44 V15 H24Z" fill="#8b9bb5" stroke="#5a3f33" stroke-width="2"/><path d="M29 28 l4 3 M29 31 l4 -3 M37 28 l4 3 M37 31 l4 -3 M31 38 q4 -4 8 0" fill="none" stroke="#5a3f33" stroke-width="1.800" stroke-linecap="round"/><path d="M12 14 q-4 5 0 9 t0 9 M6 20 q-3 4 0 7" fill="none" stroke="#8fb36b" stroke-width="2.600" stroke-linecap="round"/></svg>';
const KNIFE = '<svg viewBox="0 0 40 120" aria-hidden="true"><path d="M14 44 V108 Q14 114 20 116 Q30 104 30 78 V44Z" fill="#eef3f8" stroke="#3b2a22" stroke-width="3" stroke-linejoin="round"/><path d="M19 52 V100" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="13" y="6" width="18" height="40" rx="8" fill="#ff8fab" stroke="#3b2a22" stroke-width="3"/><circle cx="19" cy="22" r="1.800" fill="#3b2a22"/><circle cx="26" cy="22" r="1.800" fill="#3b2a22"/><path d="M20.500 27 q2 2.400 4 0" fill="none" stroke="#3b2a22" stroke-width="1.600" stroke-linecap="round"/></svg>';
const SPOON = '<svg viewBox="0 0 40 140" aria-hidden="true"><path d="M20 60 V8" stroke="#3b2a22" stroke-width="13" stroke-linecap="round"/><path d="M20 60 V8" stroke="#d99a57" stroke-width="7" stroke-linecap="round"/><ellipse cx="20" cy="86" rx="16" ry="24" fill="#d99a57" stroke="#3b2a22" stroke-width="3"/><ellipse cx="20" cy="86" rx="9" ry="16" fill="#c07f40"/></svg>';
const BOWL = '<svg viewBox="0 0 140 90" aria-hidden="true"><path d="M8 22 H132 C132 62 108 86 70 86 C32 86 8 62 8 22Z" fill="#8cc8f5" stroke="#3b2a22" stroke-width="3.500" stroke-linejoin="round"/><ellipse cx="70" cy="22" rx="62" ry="14" fill="#cfe8fb" stroke="#3b2a22" stroke-width="3.500"/><ellipse cx="70" cy="24" rx="50" ry="8.500" fill="#ffe9c4"/><circle cx="54" cy="55" r="4" fill="#3b2a22"/><circle cx="86" cy="55" r="4" fill="#3b2a22"/><circle cx="55.500" cy="53.500" r="1.400" fill="#fff"/><circle cx="87.500" cy="53.500" r="1.400" fill="#fff"/><path d="M65 60 q5 6 10 0" fill="none" stroke="#3b2a22" stroke-width="3" stroke-linecap="round"/><ellipse cx="43" cy="62" rx="6" ry="3.500" fill="#f590a6" opacity="0.8"/><ellipse cx="97" cy="62" rx="6" ry="3.500" fill="#f590a6" opacity="0.8"/></svg>';

const STEPS = {
  chop: { name: 'Chop!', how: 'Cut when the knife is over the glowing line.', keys: 'Click, tap or press <kbd>Space</kbd>' },
  mix: { name: 'Mix it in!', how: 'Catch the ingredients in your bowl. Dodge the stinky socks!', keys: 'Move the mouse or use <kbd>←</kbd> <kbd>→</kbd>' },
  stir: { name: 'Stir!', how: 'Keep your spoon on the star as it circles the bowl.', keys: 'Move the mouse in circles or hold <kbd>←</kbd> <kbd>→</kbd>' },
  heat: { name: 'Cook it!', how: 'Flip when the arrow is in the golden zone. Don’t let it burn!', keys: 'Click, tap or press <kbd>Space</kbd>' },
};
const STEP_ICON = { chop: '🔪', mix: '🥣', stir: '🥄', heat: '🍳' };
export const stepsLabel = (recipe) => recipe.steps.map((s) => `<span title="${esc(STEPS[s].name)}" aria-label="${esc(STEPS[s].name.replace('!', ''))}">${STEP_ICON[s]}</span>`).join('');

const praise = (s) => (s >= 0.85 ? 'Perfect!' : s >= 0.6 ? 'Yummy!' : s >= 0.3 ? 'Not bad!' : 'Oopsie!');

/**
 * Play a recipe in `dialog`. `finish(stars)` saves the dish and resolves to { ok, error, result, words };
 * `eat(stars)` is what the "Eat it now" button does; `again()` goes back to the kitchen.
 */
export function playRecipe({ dialog, recipe, sounds, finish, eat, again }) {
  const stage = dialog.querySelector('#cook-stage');
  const pips = dialog.querySelector('#cook-steps');
  dialog.querySelector('#cook-title').textContent = recipe.name;
  const life = new AbortController(); // ends the game when the dialog closes
  const { signal } = life;
  dialog.addEventListener('close', () => life.abort(), { once: true });
  const scores = [];
  const things = Object.entries(recipe.needs).flatMap(([id, n]) => Array(n).fill(id));

  const drawPips = (now) => {
    pips.innerHTML = recipe.steps.map((s, i) => `<li class="${i < now ? 'done' : i === now ? 'now' : ''}">${STEP_ICON[s]}<span class="visually-hidden">${esc(STEPS[s].name)}${i < now ? ' done' : ''}</span></li>`).join('');
  };

  /** Runs `tick(dt, elapsed)` every frame until it returns a score. The clock stops in a hidden tab. */
  const loop = (tick) => new Promise((resolve) => {
    let last = performance.now();
    let elapsed = 0;
    const frame = (now) => {
      if (signal.aborted) return;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      elapsed += dt;
      const score = tick(dt, elapsed);
      if (score === undefined) requestAnimationFrame(frame);
      else resolve(clamp(score));
    };
    requestAnimationFrame(frame);
  });

  // Keys count wherever the focus is: the Start button you just pressed is gone, and the focus with it.
  const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right' };
  const held = { left: false, right: false };
  const holding = () => held.left || held.right;
  addEventListener('keydown', (e) => { if (ARROWS[e.key]) held[ARROWS[e.key]] = true; }, { signal });
  addEventListener('keyup', (e) => { if (ARROWS[e.key]) held[ARROWS[e.key]] = false; }, { signal });
  addEventListener('blur', () => { held.left = held.right = false; }, { signal });

  /** One control scheme for every round: a press anywhere, a pointer position, and held arrow keys. */
  const controls = (area, { press, move } = {}) => {
    const round = new AbortController();
    const opts = { signal: AbortSignal.any ? AbortSignal.any([signal, round.signal]) : round.signal };
    const at = (e) => {
      if (holding()) return; // a nudge of the mouse doesn't take over from the arrow keys
      const r = area.getBoundingClientRect();
      move?.(clamp((e.clientX - r.x) / r.width), clamp((e.clientY - r.y) / r.height));
    };
    area.addEventListener('pointerdown', (e) => { at(e); press?.(); }, opts);
    area.addEventListener('pointermove', at, opts);
    addEventListener('keydown', (e) => {
      if (ARROWS[e.key]) e.preventDefault();
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if (e.target.closest?.('.close-btn')) return;
      e.preventDefault();
      if (!e.repeat) press?.();
    }, opts);
    return { held, done: () => round.abort() };
  };

  const float = (text, tone, x = 50, y = 30) => {
    const el = document.createElement('span');
    el.className = `ck-float ${tone}`;
    el.textContent = text;
    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
    stage.appendChild(el);
    setTimeout(() => el.remove(), 750);
  };

  // ---------- the four rounds ----------

  const rounds = {
    async chop() {
      const id = things.find((t) => cropById(t) && t !== 'wheat' && t !== 'rice') || things.find((t) => itemSVG(t)) || 'carrot';
      const N = 4;
      const slice = (i) => `<span class="ck-slice" style="--i:${i}"><span>${itemSVG(id)}</span></span>`;
      stage.innerHTML = `<div class="ck-board"><div class="ck-food">${Array.from({ length: N + 1 }, (_, i) => slice(i)).join('')}${Array.from({ length: N }, (_, i) => `<i class="ck-line" style="left:${((i + 1) / (N + 1)) * 100}%"></i>`).join('')}<div class="ck-knife">${KNIFE}</div></div></div>`;
      const knife = stage.querySelector('.ck-knife');
      const lines = [...stage.querySelectorAll('.ck-line')];
      const slices = [...stage.querySelectorAll('.ck-slice')];
      let cut = 0;
      let total = 0;
      let x = 0;
      let t = 0;
      let rest = 0;
      lines[0].classList.add('now');
      const c = controls(stage, {
        press() {
          if (rest > 0 || cut >= N) return;
          const miss = Math.abs(x * 1.2 - 0.1 - (cut + 1) / (N + 1));
          const s = clamp(1.15 - miss / 0.12);
          total += s;
          float(s > 0.85 ? 'Perfect!' : s > 0.4 ? 'Nice!' : 'Wobbly!', s > 0.4 ? 'good' : 'meh', 50, 14);
          sounds.pop();
          knife.classList.add('down');
          setTimeout(() => knife.classList.remove('down'), 140);
          lines[cut].className = 'ck-line cut';
          // Cut pieces slide off to the left. What's still whole stays put under its lines.
          slices.forEach((el, i) => el.style.setProperty('--shift', `${Math.min(i - cut - 1, 0) * 9}px`));
          cut++;
          lines[cut]?.classList.add('now');
          rest = 0.35;
        },
      });
      const score = await loop((dt, elapsed) => {
        rest -= dt;
        if (cut >= N) return rest <= 0 ? total / N : undefined;
        if (elapsed > 16) return total / N;
        if (rest > 0) return undefined;
        t += dt * (1.5 + cut * 0.25);
        x = 0.5 - Math.cos(t) * 0.5;
        knife.style.left = `${(x * 1.2 - 0.1) * 100}%`; // a little past each end
        return undefined;
      });
      c.done();
      return score;
    },

    async mix() {
      stage.innerHTML = `<div class="ck-sky"><div class="ck-bowl">${BOWL}</div></div>`;
      const sky = stage.querySelector('.ck-sky');
      const bowl = stage.querySelector('.ck-bowl');
      // Eight things to catch and three socks, in a shuffled order.
      const drops = [...Array.from({ length: 8 }, (_, i) => things[i % things.length]), 'sock', 'sock', 'sock'].map((id) => ({ id, k: Math.random() })).sort((a, b) => a.k - b.k);
      if (drops[0].id === 'sock') drops.push(drops.shift());
      let x = 0.5;
      let caught = 0;
      let socks = 0;
      let next = 0.2;
      let lastX = 0.5;
      const live = [];
      const c = controls(stage, { move: (px) => { x = px; } });
      const score = await loop((dt, elapsed) => {
        if (c.held.left) x -= dt * 1.100;
        if (c.held.right) x += dt * 1.100;
        x = clamp(x, 0.08, 0.92);
        bowl.style.left = `${x * 100}%`;
        if (drops.length && elapsed > next) {
          const d = drops.shift();
          const el = document.createElement('span');
          el.className = 'ck-drop';
          el.innerHTML = d.id === 'sock' ? SOCK : itemSVG(d.id);
          lastX = clamp(lastX + (Math.random() - 0.5) * 0.9, 0.1, 0.9);
          el.style.left = `${lastX * 100}%`;
          sky.appendChild(el);
          live.push({ ...d, el, x: lastX, y: -0.12, v: 0.42 + Math.random() * 0.12, spin: (Math.random() - 0.5) * 160 });
          next = elapsed + 0.72;
        }
        for (const d of [...live]) {
          d.y += d.v * dt;
          d.el.style.top = `${d.y * 100}%`;
          d.el.style.rotate = `${d.y * d.spin}deg`;
          const hit = d.y > 0.7 && d.y < 0.84 && Math.abs(d.x - x) < 0.115;
          if (!hit && d.y < 1.1) continue;
          live.splice(live.indexOf(d), 1);
          d.el.remove();
          if (!hit) continue;
          if (d.id === 'sock') { socks++; float('Eww!', 'bad', d.x * 100, 58); }
          else { caught++; sounds.pop(); float('+1', 'good', d.x * 100, 58); }
          bowl.classList.remove('gulp');
          void bowl.offsetWidth;
          bowl.classList.add('gulp');
        }
        return !drops.length && !live.length ? (caught - socks * 1.200) / 8 : undefined;
      });
      c.done();
      return score;
    },

    async stir() {
      const SECS = 8;
      stage.innerHTML = `<div class="ck-pot"><div class="ck-swirl"></div>${[...new Set(things)].slice(0, 4).map((id, i) => `<span class="ck-bob" style="--a:${i * 90}deg">${itemSVG(id)}</span>`).join('')}<span class="ck-star">${starSVG(true)}</span><span class="ck-spoon">${SPOON}</span></div><div class="ck-meter"><span></span></div>`;
      const pot = stage.querySelector('.ck-pot');
      const star = stage.querySelector('.ck-star');
      const spoon = stage.querySelector('.ck-spoon');
      const bar = stage.querySelector('.ck-meter span');
      const swirl = stage.querySelector('.ck-swirl');
      let me = -Math.PI / 2;
      let goal = -Math.PI / 2;
      let on = 0;
      let turn = 0;
      const place = (el, a, r) => { el.style.left = `${50 + Math.cos(a) * r}%`; el.style.top = `${50 + Math.sin(a) * r}%`; };
      const c = controls(stage);
      const aim = (e) => {
        if (holding()) return;
        const r = pot.getBoundingClientRect();
        const dx = e.clientX - (r.x + r.width / 2);
        const dy = e.clientY - (r.y + r.height / 2);
        if (Math.hypot(dx, dy) > r.width * 0.06) me = Math.atan2(dy, dx);
      };
      stage.addEventListener('pointermove', aim, { signal });
      stage.addEventListener('pointerdown', aim, { signal });
      const score = await loop((dt, elapsed) => {
        const way = Math.floor(elapsed / 3.200) % 2 ? -1 : 1; // changes direction now and then
        goal += dt * way * (1.700 + elapsed * 0.08);
        if (c.held.left) me -= dt * 3.400;
        if (c.held.right) me += dt * 3.400;
        const off = Math.abs(Math.atan2(Math.sin(goal - me), Math.cos(goal - me)));
        const good = off < 0.550;
        if (good) on += dt;
        turn += dt * way * (good ? 150 : 40);
        swirl.style.rotate = `${turn}deg`;
        pot.style.setProperty('--turn', `${turn * 0.500}deg`);
        pot.classList.toggle('good', good);
        place(star, goal, 33);
        place(spoon, me, 33);
        const s = clamp(on / (SECS * 0.780));
        bar.style.width = `${s * 100}%`;
        return elapsed >= SECS ? s : undefined;
      });
      stage.removeEventListener('pointermove', aim);
      stage.removeEventListener('pointerdown', aim);
      c.done();
      return score;
    },

    async heat() {
      const main = things.find((t) => ['beef', 'chicken', 'bacon', 'lamb', 'fish', 'egg', 'potato', 'corn', 'cocoa'].includes(t)) || things[0];
      stage.innerHTML = `<div class="ck-stove"><div class="ck-pan"><span class="ck-fry">${itemSVG(main)}</span><i></i><i></i><i></i></div><div class="ck-flames"><b></b><b></b><b></b><b></b><b></b></div></div>
        <div class="ck-heat"><span class="zone raw">raw</span><span class="zone almost"></span><span class="zone gold">golden</span><span class="zone burnt">burnt</span><i class="ck-arrow"></i></div>`;
      const fry = stage.querySelector('.ck-fry');
      const arrow = stage.querySelector('.ck-arrow');
      let total = 0;
      let turns = 0;
      let p = 0;
      let rest = 0;
      const judge = () => {
        // The golden zone runs from 60% to 80%; the middle of it is best.
        const s = clamp(1.300 - Math.abs(p - 0.700) / 0.170);
        total += s;
        float(p > 0.830 ? 'A bit burnt!' : s > 0.800 ? 'Golden!' : p < 0.600 ? 'Too soon!' : 'Tasty!', s > 0.500 ? 'good' : 'meh', 50, 8);
        if (s > 0.500) sounds.chime(); else sounds.pop();
        fry.classList.remove('flip');
        void fry.offsetWidth;
        fry.classList.add('flip');
        turns++;
        rest = 0.750;
      };
      const c = controls(stage, { press() { if (rest <= 0 && turns < 2) judge(); } });
      const score = await loop((dt) => {
        if (rest > 0) {
          rest -= dt;
          if (rest > 0) return undefined;
          p = 0;
          if (turns >= 2) return total / 2;
        }
        p += dt * (turns ? 0.360 : 0.270);
        fry.style.filter = `sepia(${clamp(p) * 0.550}) brightness(${1.050 - Math.max(0, p - 0.450) * 0.750})`;
        arrow.style.left = `${clamp(p) * 100}%`;
        if (p >= 1) judge();
        return undefined;
      });
      c.done();
      return score;
    },
  };

  // ---------- from the first round to the finished dish ----------

  const intro = (step, i) => new Promise((resolve) => {
    drawPips(i);
    const s = STEPS[step];
    stage.innerHTML = `<div class="ck-card"><span class="ck-icon" aria-hidden="true">${STEP_ICON[step]}</span><h3>${s.name}</h3><p>${s.how}</p><p class="ck-keys">${s.keys}</p>
      <button type="button" class="gbtn green" id="ck-go">Start</button>${i === 0 ? '<button type="button" class="btn btn-ghost" id="ck-skip">Skip the game (1 star)</button>' : ''}</div>`;
    const go = stage.querySelector('#ck-go');
    go.focus({ preventScroll: true });
    const shown = performance.now();
    const answer = new AbortController();
    const start = (yes) => { answer.abort(); resolve(yes); };
    go.addEventListener('click', () => start(true));
    stage.querySelector('#ck-skip')?.addEventListener('click', () => start(false));
    if (!s.keys.includes('←')) return;
    // A round you play with the arrow keys starts with them too, unless you're still busy with the round before.
    const opts = { signal: AbortSignal.any ? AbortSignal.any([signal, answer.signal]) : answer.signal };
    addEventListener('keydown', (e) => {
      if (!ARROWS[e.key] || e.repeat || performance.now() - shown < 500) return;
      e.preventDefault();
      start(true);
    }, opts);
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  if (!dialog.open) dialog.showModal(); // before the first round, so its Start button keeps the focus
  (async () => {
    let skipped = false;
    for (const [i, step] of recipe.steps.entries()) {
      if (!(await intro(step, i))) { skipped = true; break; }
      if (signal.aborted) return;
      const score = await rounds[step]();
      if (signal.aborted) return;
      scores.push(score);
      stage.insertAdjacentHTML('beforeend', `<div class="ck-praise"><strong>${praise(score)}</strong></div>`);
      await wait(850);
      if (signal.aborted) return;
    }
    drawPips(recipe.steps.length);
    const stars = skipped ? 1 : starsFor(scores);
    const res = await finish(stars);
    if (signal.aborted) return;
    if (!res?.ok) {
      stage.innerHTML = `<div class="ck-card"><h3>Oh no!</h3><p>${esc(res?.error || 'That dish could not be saved.')}</p><button type="button" class="gbtn white" id="ck-again">Back to the kitchen</button></div>`;
      stage.querySelector('#ck-again').addEventListener('click', again);
      return;
    }
    sounds.chime();
    stage.innerHTML = `<div class="ck-done"><div class="ck-rays" aria-hidden="true"></div><div class="ck-dish">${dishSVG(recipe.id)}</div><div class="ck-burst" aria-hidden="true"></div>
      ${starsHTML(stars)}<h3 tabindex="-1">${res.result.first ? 'New dish! ' : ''}${esc(recipe.name)}</h3>${res.words}
      <p><strong>${esc(foodBoostText(...recipe.boost))}</strong> for ${stars} focus session${stars === 1 ? '' : 's'} · +${happyFrom(recipe, stars)} garden happiness</p>
      <div class="row"><button type="button" class="gbtn green" id="ck-eat">Eat it now</button><button type="button" class="gbtn white" id="ck-again">Save it for later</button></div></div>`;
    stage.querySelector('h3').focus({ preventScroll: true });
    burst(stage.querySelector('.ck-burst'));
    stage.querySelector('#ck-eat').addEventListener('click', () => eat(stars), { once: true });
    stage.querySelector('#ck-again').addEventListener('click', again);
  })();

}
