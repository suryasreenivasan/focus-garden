import { loadAll, saveSettings, sendMessage, PRESETS, LIMITS } from '../lib/store.js';
import { plantSVG, speciesName } from '../lib/plants.js';
import { computeStats, formatClock, spokenTimeLeft, formatMinutes } from '../lib/stats.js';

const $ = (id) => document.getElementById(id);
const views = { idle: $('view-idle'), running: $('view-running'), result: $('view-result') };

let state = null;
let currentView = null;
let lastPlantKey = '';
let lastSpokenMinute = null;
let confirming = false;

// ---------- helpers ----------

function openPage(path) {
  chrome.tabs.create({ url: chrome.runtime.getURL(path) });
  window.close();
}

async function act(msg) {
  $('error').hidden = true;
  const res = await sendMessage(msg);
  if (!res?.ok) {
    $('error').textContent = res?.error || 'Something went wrong.';
    $('error').hidden = false;
  }
  return res;
}

function setPlant(key, opts) {
  if (key === lastPlantKey) return;
  lastPlantKey = key;
  $('plant').innerHTML = plantSVG(opts);
}

function showView(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  const changed = currentView !== name;
  currentView = name;
  return changed;
}

function selectedDurations() {
  const { settings } = state;
  return { focus: settings.focusMinutes, brk: settings.breakMinutes };
}

// ---------- idle ----------

function buildChips() {
  const chips = $('chips');
  const items = [...PRESETS, { id: 'custom', label: 'Custom' }];
  chips.innerHTML = items
    .map(
      (p) => `<div class="chip">
        <input type="radio" name="preset" id="preset-${p.id}" value="${p.id}">
        <label for="preset-${p.id}">${
          p.id === 'custom'
            ? `<strong aria-hidden="true">&#9998;</strong>Custom<span>your call</span>`
            : `<strong>${p.focus}</strong>${p.label}<span>${p.break} min break</span>`
        }</label>
      </div>`,
    )
    .join('');
  chips.addEventListener('change', async (e) => {
    const id = e.target.value;
    $('custom-row').hidden = id !== 'custom';
    const preset = PRESETS.find((p) => p.id === id);
    if (preset) await updateSettings({ focusMinutes: preset.focus, breakMinutes: preset.break });
    else $('custom-focus').focus();
  });
}

function clampInput(el, lo, hi) {
  const v = Math.round(Number(el.value));
  if (!Number.isFinite(v)) return null;
  return Math.min(hi, Math.max(lo, v));
}

for (const [id, key, lo, hi] of [
  ['custom-focus', 'focusMinutes', LIMITS.minFocus, LIMITS.maxFocus],
  ['custom-break', 'breakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
]) {
  $(id).addEventListener('change', async () => {
    const v = clampInput($(id), lo, hi);
    if (v === null) return;
    $(id).value = v;
    await updateSettings({ [key]: v });
  });
}

/** Apply a settings change locally right away (so a quick click on Start uses it), then save. */
async function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  render();
  await saveSettings(patch);
}

function renderIdle(changed) {
  const { focus, brk } = selectedDurations();
  const preset = PRESETS.find((p) => p.focus === focus && p.break === brk);
  if (changed) {
    const id = preset ? preset.id : 'custom';
    $(`preset-${id}`).checked = true;
    $('custom-row').hidden = id !== 'custom';
  }
  if (document.activeElement !== $('custom-focus')) $('custom-focus').value = focus;
  if (document.activeElement !== $('custom-break')) $('custom-break').value = brk;
  $('start').textContent = `Start focusing · ${focus} min`;
  const n = state.settings.blocklist.length;
  $('block-hint').innerHTML = `${n ? `${n} site${n === 1 ? '' : 's'} blocked while you focus` : 'No sites blocked yet'} · <button type="button" id="edit-sites">Edit list</button>`;
  $('edit-sites').addEventListener('click', () => openPage('garden.html#settings'));
  $('stage').dataset.kind = 'idle';
  $('ring-fill').style.strokeDasharray = '0 100';
  setPlant('idle', { species: 'daisy', seed: 7, growth: 0.04, state: 'growing', label: 'An empty pot with a tiny sprout, waiting for your next session' });
}

$('start').addEventListener('click', async () => {
  await act({ type: 'start', kind: 'focus', minutes: selectedDurations().focus });
});

// ---------- running ----------

function renderRunning(changed) {
  const { session } = state;
  const now = Date.now();
  const total = session.endsAt - session.startedAt;
  const left = Math.max(0, session.endsAt - now);
  const progress = Math.min(1, (now - session.startedAt) / total);
  const focus = session.kind === 'focus';

  $('stage').dataset.kind = session.kind;
  $('ring-fill').style.strokeDasharray = `${(progress * 100).toFixed(2)} 100`;
  $('clock').textContent = formatClock(left);

  const minute = Math.ceil(left / 60000);
  if (minute !== lastSpokenMinute) {
    lastSpokenMinute = minute;
    $('clock-sr').textContent = spokenTimeLeft(left);
  }

  if (focus) {
    const name = speciesName(session.species);
    $('phase-label').textContent = `Focusing · growing a ${name.toLowerCase()}`;
    const growth = Math.round(progress * 200) / 200;
    setPlant(`run-${session.id}-${growth}`, {
      species: session.species,
      seed: session.seed,
      growth,
      state: 'growing',
      label: `Your ${name.toLowerCase()} is ${Math.round(progress * 100)}% grown`,
    });
  } else {
    $('phase-label').textContent = 'On a break · stretch, drink water';
    const last = [...state.history].reverse().find((h) => h.status === 'grown');
    setPlant(`break-${last?.id || 'none'}`, last
      ? { species: last.species, seed: last.seed, growth: 1, state: 'grown', label: `Your ${speciesName(last.species).toLowerCase()}, fully grown` }
      : { species: 'daisy', seed: 7, growth: 0.04, state: 'growing' });
  }

  if (changed) {
    confirming = false;
    $('stop').textContent = focus ? 'Give up' : 'End break early';
  }
  $('confirm').hidden = !confirming;
  $('stop-area').hidden = confirming;
}

$('stop').addEventListener('click', async () => {
  if (state.session?.kind === 'focus') {
    confirming = true;
    $('confirm-text').textContent = `Give up now? Your ${speciesName(state.session.species).toLowerCase()} will wilt.`;
    render();
    $('keep-going').focus();
  } else {
    await act({ type: 'giveUp' });
  }
});
$('keep-going').addEventListener('click', () => {
  confirming = false;
  render();
  $('stop').focus();
});
$('confirm-stop').addEventListener('click', async () => {
  confirming = false;
  await act({ type: 'giveUp' });
});

// ---------- result ----------

let resultActions = { primary: null, secondary: null };

function renderResult(changed) {
  const { lastResult, history } = state;
  const item = history.find((h) => h.id === lastResult.id);
  const { focus } = selectedDurations();
  $('stage').dataset.kind = 'idle';
  $('ring-fill').style.strokeDasharray = '0 100';

  let title, text, primary, secondary;
  if (lastResult.status === 'grown' && item) {
    const name = speciesName(item.species).toLowerCase();
    title = `Your ${name} has grown!`;
    text = `${formatMinutes(item.minutes)} of focus. It's been planted in your garden.`;
    primary = { label: `Start ${lastResult.nextBreak}-min ${lastResult.long ? 'long ' : ''}break`, run: () => act({ type: 'start', kind: 'break', minutes: lastResult.nextBreak }) };
    secondary = { label: 'Skip the break', run: () => act({ type: 'dismissResult' }) };
    setPlant(`res-${item.id}`, { species: item.species, seed: item.seed, growth: 1, state: 'grown', label: `Your fully grown ${name}` });
  } else if (lastResult.status === 'wilted' && item) {
    const name = speciesName(item.species).toLowerCase();
    title = `Your ${name} wilted`;
    text = item.focusedMinutes
      ? `You still focused for ${formatMinutes(item.focusedMinutes)}. Every gardener loses a few.`
      : `That's okay. Every gardener loses a few.`;
    primary = { label: `Plant another · ${focus} min`, run: () => act({ type: 'start', kind: 'focus', minutes: focus }) };
    secondary = { label: 'Done for now', run: () => act({ type: 'dismissResult' }) };
    const growth = Math.min(1, (item.endedAt - item.startedAt) / (item.minutes * 60000));
    setPlant(`res-${item.id}`, { species: item.species, seed: item.seed, growth: Math.max(0.6, growth), state: 'wilted', label: `A wilted ${name}` });
  } else {
    title = 'Break is over';
    text = 'Ready to grow another plant?';
    primary = { label: `Start focusing · ${focus} min`, run: () => act({ type: 'start', kind: 'focus', minutes: focus }) };
    secondary = { label: 'Not now', run: () => act({ type: 'dismissResult' }) };
    setPlant('idle', { species: 'daisy', seed: 7, growth: 0.04, state: 'growing', label: 'An empty pot with a tiny sprout' });
  }
  $('result-title').textContent = title;
  $('result-text').textContent = text;
  $('result-primary').textContent = primary.label;
  $('result-secondary').textContent = secondary.label;
  resultActions = { primary: primary.run, secondary: secondary.run };
  if (changed) $('result-title').focus();
}

$('result-primary').addEventListener('click', () => resultActions.primary?.());
$('result-secondary').addEventListener('click', () => resultActions.secondary?.());

// ---------- footer ----------

function renderFooter() {
  const stats = computeStats(state.history);
  const t = stats.today;
  $('today').innerHTML = `
    <div><strong>${t.sessions}</strong>plant${t.sessions === 1 ? '' : 's'} today</div>
    <div><strong>${formatMinutes(t.minutes)}</strong>focused today</div>
    <div><strong>${stats.streak}</strong>day streak</div>`;
}

// ---------- main loop ----------

function render() {
  if (!state) return;
  const name = state.session ? 'running' : state.lastResult ? 'result' : 'idle';
  const changed = showView(name);
  if (name === 'running') renderRunning(changed);
  else if (name === 'result') renderResult(changed);
  else renderIdle(changed);
  renderFooter();
}

async function refresh() {
  state = await loadAll();
  render();
}

$('open-garden').addEventListener('click', () => openPage('garden.html'));
buildChips();
chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
refresh();
setInterval(() => state?.session && renderRunning(false), 250);
