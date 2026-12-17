import { loadAll, saveSettings, normalizeDomain, originsFor, LIMITS } from '../lib/store.js';
import { plantSVG, speciesName } from '../lib/plants.js';
import { computeStats, lastDays, dayKey, formatMinutes } from '../lib/stats.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let state = null;
let granted = new Set();
let daysShown = 14;
let measure = 'minutes';

// ---------- data ----------

async function refresh() {
  state = await loadAll();
  const { welcomeDismissed } = await chrome.storage.local.get('welcomeDismissed');
  state.welcomeDismissed = !!welcomeDismissed;
  granted = new Set();
  for (const d of state.settings.blocklist) {
    if (await chrome.permissions.contains({ origins: originsFor(d) })) granted.add(d);
  }
  render();
}

// ---------- render ----------

function render() {
  const stats = computeStats(state.history);
  renderWelcome();
  $('t-streak').textContent = stats.streak;
  $('t-best').textContent = stats.bestStreak;
  $('t-time').textContent = formatMinutes(stats.totalMinutes);
  $('t-grown').textContent = stats.grown;
  renderGarden(stats);
  renderChart(stats);
  renderSites();
  renderTimer();
}

function renderWelcome() {
  const missing = state.settings.blocklist.filter((d) => !granted.has(d));
  const forced = location.hash === '#welcome';
  const show = (forced || !state.welcomeDismissed) && (missing.length > 0 || forced);
  $('welcome').hidden = !show;
  if (!show) return;
  $('welcome-art').innerHTML = plantSVG({ species: 'sunflower', seed: 11, growth: 1, state: 'grown' });
  $('grant').hidden = missing.length === 0;
  $('perm-text').hidden = missing.length === 0;
}

$('grant').addEventListener('click', async () => {
  // permissions.request must run directly inside the click, before any other await.
  const ok = await chrome.permissions.request({ origins: state.settings.blocklist.flatMap(originsFor) });
  if (ok) await chrome.storage.local.set({ welcomeDismissed: true });
  if (location.hash === '#welcome') history.replaceState(null, '', location.pathname);
  refresh();
});
$('dismiss-welcome').addEventListener('click', async () => {
  await chrome.storage.local.set({ welcomeDismissed: true });
  if (location.hash === '#welcome') history.replaceState(null, '', location.pathname);
  refresh();
});

function dayLabel(key) {
  const today = dayKey(Date.now());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === today) return 'Today';
  if (key === dayKey(y.getTime())) return 'Yesterday';
  return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function renderGarden(stats) {
  const groups = new Map();
  for (const s of [...state.history].sort((a, b) => b.endedAt - a.endedAt)) {
    const key = dayKey(s.endedAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const keys = [...groups.keys()];
  $('garden-sub').textContent = state.history.length
    ? `${stats.grown} grown · ${stats.wilted} wilted`
    : '';

  if (!keys.length) {
    $('shelves').innerHTML = `<div class="card empty-garden">
      ${plantSVG({ species: 'daisy', seed: 7, growth: 0.04, state: 'growing' })}
      <h3>Nothing planted yet</h3>
      <p class="muted">Click the Focus Garden button in your toolbar and start a session. Your first plant will appear here.</p>
    </div>`;
    $('more').hidden = true;
    return;
  }

  $('shelves').innerHTML = keys
    .slice(0, daysShown)
    .map((key) => {
      const items = groups.get(key);
      const grown = items.filter((i) => i.status === 'grown');
      const minutes = grown.reduce((t, i) => t + i.minutes, 0);
      const pots = items
        .slice()
        .reverse()
        .map((i) => {
          const name = speciesName(i.species);
          const time = new Date(i.endedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
          const wilted = i.status === 'wilted';
          const growth = wilted ? Math.max(0.6, Math.min(1, (i.endedAt - i.startedAt) / (i.minutes * 60000))) : 1;
          const caption = wilted
            ? `${name}, wilted after ${i.focusedMinutes} min`
            : `${name}, ${i.minutes} min`;
          return `<li><figure class="pot ${wilted ? 'wilted' : ''}">
            ${plantSVG({ species: i.species, seed: i.seed, growth, state: wilted ? 'wilted' : 'grown' })}
            <figcaption>${esc(caption)}<br><span class="visually-hidden">finished at </span>${esc(time)}</figcaption>
          </figure></li>`;
        })
        .join('');
      return `<article class="shelf" aria-label="${esc(dayLabel(key))}">
        <div class="shelf-head"><h3>${esc(dayLabel(key))}</h3><span>${grown.length} plant${grown.length === 1 ? '' : 's'} · ${formatMinutes(minutes)}</span></div>
        <ul class="pots">${pots}</ul>
      </article>`;
    })
    .join('');
  $('more').hidden = keys.length <= daysShown;
}

$('more').addEventListener('click', () => {
  daysShown += 30;
  render();
});

function renderChart(stats) {
  const days = lastDays(stats.byDay, 14);
  const W = 700, H = 220, padL = 34, padB = 30, padT = 18;
  const values = days.map((d) => (measure === 'minutes' ? d.minutes : d.sessions));
  const rawMax = Math.max(...values, measure === 'minutes' ? 60 : 4);
  const step = measure === 'minutes' ? (rawMax > 240 ? 120 : rawMax > 120 ? 60 : 30) : rawMax > 8 ? 4 : rawMax > 4 ? 2 : 1;
  const max = Math.ceil(rawMax / step) * step;
  const plotH = H - padB - padT;
  const slot = (W - padL) / days.length;
  const bw = Math.min(30, slot * 0.6);
  const today = dayKey(Date.now());
  let svg = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">`;
  for (let v = 0; v <= max; v += step) {
    const y = padT + plotH - (v / max) * plotH;
    svg += `<line class="grid" x1="${padL}" x2="${W}" y1="${y}" y2="${y}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${v}</text>`;
  }
  days.forEach((d, i) => {
    const v = values[i];
    const h = (v / max) * plotH;
    const x = padL + slot * i + (slot - bw) / 2;
    const y = padT + plotH - h;
    const date = new Date(d.ts);
    if (v > 0) {
      svg += `<rect class="bar ${d.key === today ? 'today' : ''}" x="${x}" y="${y}" width="${bw}" height="${Math.max(h, 2)}" rx="5"/>`;
      svg += `<text class="val" x="${x + bw / 2}" y="${y - 5}" text-anchor="middle">${v}</text>`;
    }
    const label = d.key === today ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'narrow' }) + ' ' + date.getDate();
    svg += `<text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle">${label}</text>`;
  });
  svg += '</svg>';
  $('chart').innerHTML = svg;
  $('chart-table').querySelector('tbody').innerHTML = days
    .map((d) => `<tr><th scope="row">${esc(dayLabel(d.key))}</th><td>${d.sessions}</td><td>${d.minutes}</td><td>${d.wilted}</td></tr>`)
    .join('');
}

document.querySelectorAll('.seg button').forEach((btn) => {
  btn.addEventListener('click', () => {
    measure = btn.dataset.measure;
    document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
    render();
  });
});

// ---------- block list ----------

function renderSites() {
  const focusing = state.session?.kind === 'focus';
  $('lock-note').textContent = focusing
    ? 'A focus session is running: you can add sites now, and remove them once it ends.'
    : 'Sites (and their subdomains) that are paused during a focus session. Breaks are never blocked.';
  const list = state.settings.blocklist;
  $('site-list').innerHTML = list.length
    ? list
        .map((d) => {
          const friendly = granted.has(d);
          const badge = friendly
            ? ''
            : `<span class="badge" title="Without access to this site, Chrome shows its own 'blocked' error page instead of your timer.">basic block</span>`;
          return `<li><span class="site-name">${esc(d)} ${badge}</span>
            <span class="row">${friendly ? '' : `<button type="button" class="btn btn-ghost" data-allow="${esc(d)}">Allow friendly page</button>`}
            <button type="button" class="btn btn-secondary" data-remove="${esc(d)}" ${focusing ? 'disabled' : ''} aria-label="Remove ${esc(d)}">Remove</button></span></li>`;
        })
        .join('')
    : '<li class="muted">Nothing blocked. Add a site above.</li>';
}

$('site-list').addEventListener('click', async (e) => {
  const allow = e.target.closest('[data-allow]')?.dataset.allow;
  const remove = e.target.closest('[data-remove]')?.dataset.remove;
  if (allow) {
    await chrome.permissions.request({ origins: originsFor(allow) });
    refresh();
  } else if (remove) {
    const blocklist = state.settings.blocklist.filter((d) => d !== remove);
    await saveSettings({ blocklist });
    // Give back the access we no longer need.
    await chrome.permissions.remove({ origins: originsFor(remove) }).catch(() => {});
    refresh();
    $('add-input').focus();
  }
});

$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('add-error').textContent = '';
  const domain = normalizeDomain($('add-input').value);
  if (!domain) {
    $('add-error').textContent = "That doesn't look like a website. Try something like example.com.";
    return;
  }
  if (state.settings.blocklist.includes(domain)) {
    $('add-error').textContent = `${domain} is already on your list.`;
    return;
  }
  // Ask for access to just this site (inside the click/submit, as Chrome requires).
  const permission = chrome.permissions.request({ origins: originsFor(domain) }).catch(() => false);
  await saveSettings({ blocklist: [...state.settings.blocklist, domain] });
  await permission;
  $('add-input').value = '';
  refresh();
});

// ---------- timer settings ----------

const FIELDS = [
  ['s-focus', 'focusMinutes', LIMITS.minFocus, LIMITS.maxFocus],
  ['s-break', 'breakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
  ['s-long', 'longBreakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
  ['s-every', 'longBreakEvery', 2, 12],
];

function renderTimer() {
  for (const [id, key] of FIELDS) if (document.activeElement !== $(id)) $(id).value = state.settings[key];
  $('s-auto').checked = !!state.settings.autoStartBreak;
}

let savedTimer;
function flashSaved() {
  $('saved').textContent = 'Saved.';
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => ($('saved').textContent = ''), 1800);
}

for (const [id, key, lo, hi] of FIELDS) {
  $(id).addEventListener('change', async () => {
    let v = Math.round(Number($(id).value));
    if (!Number.isFinite(v)) v = state.settings[key];
    v = Math.min(hi, Math.max(lo, v));
    $(id).value = v;
    await saveSettings({ [key]: v });
    flashSaved();
  });
}
$('s-auto').addEventListener('change', async () => {
  await saveSettings({ autoStartBreak: $('s-auto').checked });
  flashSaved();
});

// ---------- data ----------

$('export').addEventListener('click', async () => {
  const data = await chrome.storage.local.get(null);
  const blob = new Blob([JSON.stringify({ app: 'Focus Garden', exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: `focus-garden-${dayKey(Date.now())}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('reset').addEventListener('click', () => $('reset-dialog').showModal());
$('reset-dialog').addEventListener('close', async () => {
  if ($('reset-dialog').returnValue === 'reset') {
    await chrome.storage.local.set({ history: [], cycle: 0, lastResult: null });
    refresh();
  }
});

// ---------- go ----------

chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
chrome.permissions.onAdded.addListener(refresh);
chrome.permissions.onRemoved.addListener(refresh);
refresh();
