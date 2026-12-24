import { loadAll, saveSettings, saveChoice, sendMessage, reviveBackground, PRESETS, LIMITS } from '../lib/store.js';
import { plantSVG, potOnlySVG, speciesName } from '../lib/plants.js';
import { SEEDS, seedById, potById, levelInfo } from '../lib/catalog.js';
import { computeStats, formatClock, spokenTimeLeft, formatMinutes } from '../lib/stats.js';
import { coinSVG, esc, burst } from '../lib/ui.js';
import { petName, squishySVG } from '../lib/squishies.js';
import { SOUNDS, soundById, soundIcon } from '../lib/sounds.js';
import { listTracks } from '../lib/tracks.js';
import { FARM_LEVEL, isRipe } from '../lib/farm.js';
import { itemSVG, dishSVG } from '../lib/farm-art.js';
import { skyPhase, boostText, petLevel, PET_BOOSTS, VARIANTS } from '../lib/game.js';

const $ = (id) => document.getElementById(id);
const views = { idle: $('view-idle'), running: $('view-running'), result: $('view-result') };

let state = null;
let currentView = null;
let lastPlantKey = '';
let lastSpokenMinute = null;
let confirming = false;
let pendingBuy = null; // seed id the user is thinking of buying
let trayKey = '';
let celebrated = null;

const CHEERS = [
  'Your plant is soaking up the sunshine.',
  'Every minute is a little drop of water.',
  'Shh… something is sprouting.',
  'You are doing great. Keep going!',
  'Roots grow quietly. So does focus.',
];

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

const durations = () => ({ focus: state.settings.focusMinutes, brk: state.settings.breakMinutes });
const a = (name) => (/^[aeiou]/i.test(name) ? 'an' : 'a');

// ---------- header ----------

function renderHeader() {
  const grown = state.history.filter((h) => h.status === 'grown').length;
  const lvl = levelInfo(grown);
  const short = state.coins < 10000 ? state.coins : `${Math.floor(state.coins / 100) / 10}k`; // a big purse still fits next to the name
  $('coins').innerHTML = `${coinSVG}<span aria-hidden="true">${short}</span><span class="visually-hidden">${state.coins} coins</span>`;
  $('level').textContent = `Lv ${lvl.level}`;
  $('level').title = `${lvl.title}${lvl.next ? ` · ${lvl.toNext} more plant${lvl.toNext === 1 ? '' : 's'} to level ${lvl.level + 1}` : ''}`;
}

// ---------- idle: seed tray ----------

function renderTray() {
  const { unlocked, choice, coins } = state;
  const key = JSON.stringify([unlocked.seeds, choice, coins]);
  if (key === trayKey) return;
  trayKey = key;
  const items = [
    `<div class="seed" style="--tint:#efe6ff">
      <input type="radio" name="seed" id="seed-surprise" value="surprise" ${choice.picked && choice.seed === 'surprise' ? 'checked' : ''}>
      <label for="seed-surprise"><span class="surprise-q" aria-hidden="true">?</span>Surprise</label>
    </div>`,
    ...[...SEEDS].sort((a, b) => unlocked.seeds.includes(b.id) - unlocked.seeds.includes(a.id)).map((s) => { // yours first
      const owned = unlocked.seeds.includes(s.id);
      return `<div class="seed ${owned ? '' : 'locked'}" style="--tint:${s.tint}">
        <input type="radio" name="seed" id="seed-${s.id}" value="${s.id}" ${choice.picked && choice.seed === s.id ? 'checked' : ''}
          aria-label="${esc(s.name)}${owned ? '' : `, locked, costs ${s.price} coins`}">
        <label for="seed-${s.id}">
          ${plantSVG({ species: s.id, seed: 5, pot: choice.pot, growth: 1, state: 'grown' })}
          ${esc(s.name.replace(' tree', ''))}
          ${owned ? '' : `<span class="price" aria-hidden="true">${coinSVG}${s.price}</span>`}
        </label>
      </div>`;
    }),
  ];
  $('seed-tray').innerHTML = items.join('');
  const picked = $('seed-tray').querySelector('input:checked')?.parentElement;
  if (picked) {
    // Centre the picked seed in the tray (positions measured on screen, so layout changes can't throw it off).
    const tray = $('seed-tray');
    const t = tray.getBoundingClientRect();
    const r = picked.getBoundingClientRect();
    tray.scrollLeft += r.left - t.left - (t.width - r.width) / 2;
  }
}

$('seed-tray').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (id === 'surprise' || state.unlocked.seeds.includes(id)) {
    pendingBuy = null;
    state.choice = { ...state.choice, seed: id, picked: true };
    render();
    await saveChoice({ seed: id, picked: true });
    return;
  }
  // A locked seed: offer to buy it, and keep the current choice selected, if there is one.
  pendingBuy = id;
  e.target.checked = false;
  if (state.choice.picked) $(`seed-${state.choice.seed}`).checked = true;
  render();
  if ($('buy-yes').hidden) $('buy-no').focus();
  else $('buy-yes').focus();
});

function renderBuy() {
  const s = pendingBuy && seedById(pendingBuy);
  $('buy').hidden = !s;
  if (!s) return;
  const afford = state.coins >= s.price;
  $('buy-text').textContent = afford
    ? `Unlock the ${s.name.toLowerCase()} for ${s.price} coins? ${s.blurb}`
    : `The ${s.name.toLowerCase()} costs ${s.price} coins and you have ${state.coins}. Grow a few more plants to earn it!`;
  $('buy-yes').hidden = !afford;
  $('buy-yes').innerHTML = `Unlock for ${s.price} ${coinSVG}`;
  $('buy-no').textContent = afford ? 'Not now' : 'Okay';
}

$('buy-yes').addEventListener('click', async () => {
  const id = pendingBuy;
  pendingBuy = null;
  const res = await act({ type: 'buy', kind: 'seed', id });
  if (res?.ok) burst($('burst'));
});
$('buy-no').addEventListener('click', () => {
  pendingBuy = null;
  render();
  focusTray();
});

const focusTray = () => ($('seed-tray').querySelector('input:checked') || $('seed-tray').querySelector('input')).focus();

$('change-pot').addEventListener('click', () => openPage('garden.html#shop'));

// The seed tray scrolls sideways; let a normal mouse wheel do that too.
document.querySelector('.tray').addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  e.currentTarget.scrollLeft += e.deltaY;
  e.preventDefault();
}, { passive: false });

// ---------- idle: lengths ----------

function buildChips() {
  const items = [...PRESETS, { id: 'custom', label: 'Custom' }];
  $('chips').innerHTML = items
    .map(
      (p) => `<div class="chip">
        <input type="radio" name="preset" id="preset-${p.id}" value="${p.id}">
        <label for="preset-${p.id}">${p.id === 'custom' ? `<strong aria-hidden="true">&#9998;</strong>Custom` : `<strong>${p.focus}</strong>${p.label}`}</label>
      </div>`,
    )
    .join('');
  $('chips').addEventListener('change', async (e) => {
    const id = e.target.value;
    $('custom-row').hidden = id !== 'custom';
    const preset = PRESETS.find((p) => p.id === id);
    if (preset) await updateSettings({ focusMinutes: preset.focus, breakMinutes: preset.break });
    else $('custom-focus').focus();
  });
}

for (const [id, key, lo, hi] of [
  ['custom-focus', 'focusMinutes', LIMITS.minFocus, LIMITS.maxFocus],
  ['custom-break', 'breakMinutes', LIMITS.minBreak, LIMITS.maxBreak],
]) {
  $(id).addEventListener('change', async () => {
    const v = Math.round(Number($(id).value));
    if (!Number.isFinite(v)) return;
    const clamped = Math.min(hi, Math.max(lo, v));
    $(id).value = clamped;
    await updateSettings({ [key]: clamped });
  });
}

/** Apply a settings change locally right away (so a quick click on Start uses it), then save. */
async function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  render();
  await saveSettings(patch);
}

function renderIdle(changed) {
  const { focus, brk } = durations();
  const preset = PRESETS.find((p) => p.focus === focus && p.break === brk);
  if (changed) {
    const id = preset ? preset.id : 'custom';
    $(`preset-${id}`).checked = true;
    $('custom-row').hidden = id !== 'custom';
  }
  if (document.activeElement !== $('custom-focus')) $('custom-focus').value = focus;
  if (document.activeElement !== $('custom-break')) $('custom-break').value = brk;

  renderTray();
  renderBuy();
  $('idle-title').textContent = sky === 'night' ? 'What will you grow tonight?' : 'What will you grow?';
  const { choice } = state;
  const { picked } = choice;
  const surprise = choice.seed === 'surprise';
  const seedName = surprise ? 'mystery seed' : speciesName(choice.seed).toLowerCase();
  const potName = potById(choice.pot).name.toLowerCase();
  $('pot-name').textContent = `In ${a(potName)} ${potName} pot ·`;
  $('start').textContent = picked ? `Plant ${a(seedName)} ${seedName} · ${focus} min` : 'Pick a flower to plant';
  $('start').setAttribute('aria-disabled', String(!picked));
  const n = state.settings.blocklist.length;
  $('block-hint').innerHTML = `${n ? `${n} distracting site${n === 1 ? '' : 's'} nap while you focus` : 'No sites are blocked yet'} · <button type="button" class="link" id="edit-sites">Edit</button>`;
  $('edit-sites').addEventListener('click', () => openPage('garden.html#settings'));

  $('stage').dataset.kind = 'idle';
  $('ring-fill').style.strokeDasharray = '0 100';
  setPlant(`idle-${picked && choice.seed}-${choice.pot}`, {
    species: surprise || !picked ? 'none' : choice.seed,
    seed: 7,
    pot: choice.pot,
    growth: 0.04,
    state: 'idle',
    label: !picked ? `An empty ${potName} pot, waiting for you to pick a flower` : surprise ? `An empty ${potName} pot, waiting for a mystery seed` : `A sleepy ${seedName} seed in its pot, waiting to grow`,
  });
}

$('start').addEventListener('click', async () => {
  const { seed, pot, picked } = state.choice;
  if (!picked) { // the seeds wave: pick one of us first!
    const tray = $('seed-tray');
    tray.classList.remove('wave');
    void tray.offsetWidth;
    tray.classList.add('wave');
    focusTray();
    return;
  }
  pendingBuy = null;
  await act({ type: 'start', kind: 'focus', minutes: durations().focus, seed, pot });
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
  if (minute !== lastSpokenMinute || changed) {
    lastSpokenMinute = minute;
    $('clock-sr').textContent = spokenTimeLeft(left);
    // After dark the first cheer says moonlight instead of sunshine.
    const cheer = CHEERS[minute % CHEERS.length].replace('sunshine', sky === 'night' ? 'moonlight' : 'sunshine');
    $('cheer').textContent = focus ? cheer : 'Stretch, sip some water, look out a window.';
  }

  if (focus) {
    const name = speciesName(session.species).toLowerCase();
    $('phase-label').textContent = `Growing your ${name}`;
    const growth = Math.round(progress * 200) / 200;
    setPlant(`run-${session.id}-${growth}`, {
      species: session.species,
      seed: session.seed,
      pot: session.pot,
      growth,
      state: 'growing',
      label: `Your ${name} is ${Math.round(progress * 100)}% grown`,
    });
  } else {
    $('phase-label').textContent = 'Break time';
    const last = [...state.history].reverse().find((h) => h.status === 'grown');
    setPlant(`break-${last?.id || 'none'}`, last
      ? { species: last.species, seed: last.seed, pot: last.pot, growth: 1, state: 'grown', sparkle: true, variant: last.variant, label: `Your ${speciesName(last.species).toLowerCase()}, fully grown` }
      : { species: 'none', seed: 7, pot: state.choice.pot, growth: 0, state: 'idle' });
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
    $('confirm-text').textContent = `Give up now? Your little ${speciesName(state.session.species).toLowerCase()} will wilt.`;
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
  $('stage').dataset.kind = 'idle';
  $('ring-fill').style.strokeDasharray = '0 100';

  let title, text, primary, secondary;
  let rewards = '';
  if (lastResult.status === 'grown' && item) {
    const rare = item.variant && VARIANTS[item.variant];
    const name = `${rare ? `${rare.name.toLowerCase()} ` : ''}${speciesName(item.species).toLowerCase()}`;
    title = `Your ${name} bloomed!`;
    text = `${formatMinutes(item.minutes)} of focus. It's been planted in your garden.`;
    if (lastResult.earned) rewards += `<span class="reward pop-in">${coinSVG}+${lastResult.earned} coins</span>`;
    if (rare) rewards += `<span class="reward rare ${item.variant} pop-in">${rare.name} plant · ×${rare.mult} coins</span>`;
    if (lastResult.lucky) rewards += `<span class="reward pet pop-in">${esc(petName(state.pets, 'frog'))} doubled your coins!</span>`;
    if (lastResult.newSticker) rewards += `<span class="reward sticker pop-in">New sticker: ${esc(speciesName(item.species))}</span>`;
    if (lastResult.levelUp) rewards += `<span class="reward level pop-in">Level up: ${esc(lastResult.levelUp)}</span>`;
    if (lastResult.newArea) rewards += `<span class="reward level pop-in">New part of your garden: ${esc(lastResult.newArea)}</span>`;
    else if (lastResult.newPlot) rewards += '<span class="reward level pop-in">New plot unlocked</span>';
    if (lastResult.newSlot) rewards += `<span class="reward pet pop-in">New pet slot</span>`;
    if (lastResult.farmOpened) rewards += '<span class="reward level pop-in">The farm and kitchen are open!</span>';
    if (lastResult.farm?.ripe) rewards += `<span class="reward level pop-in">${lastResult.farm.ripe} crop${lastResult.farm.ripe === 1 ? '' : 's'} ready to harvest</span>`;
    if (lastResult.farm?.made) rewards += '<span class="reward level pop-in">Your animals made goodies</span>';
    if (lastResult.farm?.honey) rewards += `<span class="reward level pop-in">+${lastResult.farm.honey} honey from your bees</span>`;
    for (const up of lastResult.petUps || []) {
      rewards += `<span class="reward pet pop-in">${esc(petName(state.pets, up.id))} reached Lv ${up.level}</span>`;
    }
    primary = { label: `Take a ${lastResult.nextBreak}-min ${lastResult.long ? 'long ' : ''}break`, run: () => act({ type: 'start', kind: 'break', minutes: lastResult.nextBreak }) };
    secondary = { label: 'Skip the break', run: () => act({ type: 'dismissResult' }) };
    setPlant(`res-${item.id}`, { species: item.species, seed: item.seed, pot: item.pot, growth: 1, state: 'grown', sparkle: true, variant: item.variant, label: `Your fully grown ${name}, smiling` });
    if (celebrated !== item.id) {
      celebrated = item.id;
      burst($('burst'));
    }
  } else if (lastResult.status === 'wilted' && item) {
    const name = speciesName(item.species).toLowerCase();
    title = `Your ${name} wilted`;
    text = item.focusedMinutes
      ? `You still focused for ${formatMinutes(item.focusedMinutes)}. Every gardener loses a few. Try again?`
      : `That's okay, every gardener loses a few. Try again?`;
    primary = { label: 'Choose a new flower', run: () => act({ type: 'dismissResult' }) };
    const growth = Math.min(1, (item.endedAt - item.startedAt) / (item.minutes * 60000));
    setPlant(`res-${item.id}`, { species: item.species, seed: item.seed, pot: item.pot, growth: Math.max(0.6, growth), state: 'wilted', label: `A sad, wilted ${name}` });
  } else {
    title = 'Break is over';
    text = 'Ready to grow another one?';
    primary = { label: 'Choose your next flower', run: () => act({ type: 'dismissResult' }) };
    setPlant(`brk-${state.choice.pot}`, { species: 'none', seed: 7, pot: state.choice.pot, growth: 0, state: 'idle', label: 'An empty pot, ready for a seed' });
  }
  $('rewards').innerHTML = rewards;
  renderBreakdown(lastResult.status === 'grown' && item ? lastResult : null);
  $('result-title').textContent = title;
  $('result-text').textContent = text;
  $('result-primary').textContent = primary.label;
  $('result-secondary').textContent = secondary?.label || '';
  $('result-secondary').hidden = !secondary;
  resultActions = { primary: primary.run, secondary: secondary?.run };
  if (changed) $('result-title').focus();
}

/** How the coins for a bloom added up: focus minutes, the daily bonus, each pet's boost, a rare plant. */
function renderBreakdown(res) {
  const lines = res?.lines || [];
  $('breakdown').hidden = lines.length < 2;
  if (lines.length < 2) return;
  $('breakdown-sum').textContent = `How you earned ${res.earned} coins`;
  const rows = lines.map((l) => `<li${l.pet ? ' class="pet"' : ''}><span>${esc(l.label)}</span><b>${esc(l.amount)}</b></li>`);
  rows.push(`<li class="total"><span>Total</span><b>${coinSVG}${res.earned}</b></li>`);
  $('breakdown-list').innerHTML = rows.join('');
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
  if (state.level < FARM_LEVEL) return;
  // Once the farm and kitchen are open, the button splits into three.
  const { patch, animals } = state.farm;
  const ready = patch.filter(isRipe).length + animals.filter((a) => a.waiting).length;
  $('visit').classList.add('three');
  $('open-garden').innerHTML = `${potOnlySVG(state.choice.pot)}Garden`;
  $('open-farm').innerHTML = `${itemSVG('carrot')}Farm${ready ? `<b class="ready">${ready > 9 ? '9+' : ready}<span class="visually-hidden"> ready to collect</span></b>` : ''}`;
  $('open-kitchen').innerHTML = `${dishSVG('carrotsoup')}Kitchen`;
  $('open-farm').hidden = $('open-kitchen').hidden = false;
}

// ---------- main loop ----------

function render() {
  if (!state) return;
  renderSky();
  const name = state.session ? 'running' : state.lastResult ? 'result' : 'idle';
  const changed = showView(name);
  if (name === 'running') renderRunning(changed);
  else if (name === 'result') renderResult(changed);
  else renderIdle(changed);
  renderIntro();
  renderHeader();
  renderFooter();
  renderBuddy();
  renderSound();
}

// ---------- focus sounds ----------

const PLAY_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9.5-5.5Z" fill="#5a3f33" stroke="#5a3f33" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11" rx="1" fill="#5a3f33"/><rect x="9.5" y="2.5" width="3" height="11" rx="1" fill="#5a3f33"/></svg>';
let trackCount = null;
let soundKey = '';

function buildSoundChips() {
  $('sound-chips').insertAdjacentHTML('beforeend', SOUNDS.map((snd) => `
    <div class="sound-chip" style="--tint:${snd.tint}">
      <input type="radio" name="sound" id="sound-${snd.id}" value="${snd.id}">
      <label for="sound-${snd.id}">${soundIcon(snd.id)}${esc(snd.name)}</label>
    </div>`).join(''));
}

function renderSound() {
  const { music: m } = state.settings;
  const playing = state.music.playing;
  const key = `${m.sound}|${playing}|${m.withFocus}|${trackCount}`;
  if (key === soundKey) return;
  soundKey = key;
  const snd = soundById(m.sound);
  const mineEmpty = m.sound === 'mine' && trackCount === 0;
  $('sound-name').innerHTML = `${soundIcon(snd.id)}<span>${esc(snd.name)}${mineEmpty ? ' (add files first)' : ''}</span>${playing ? '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}`;
  $('sound-play').innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
  $('sound-play').setAttribute('aria-pressed', String(!!playing));
  $('sound-play').setAttribute('aria-label', playing ? `Pause ${snd.name}` : `Play ${snd.name}`);
  $(`sound-${m.sound}`).checked = true;
  $('sound-auto').checked = m.withFocus;
  if (document.activeElement !== $('sound-vol')) $('sound-vol').value = String(Math.round(m.volume * 100));
}

async function playSound(id) {
  if (id === 'mine' && !(await listTracks()).length) {
    openPage('garden.html#music');
    return;
  }
  await act({ type: 'musicPlay', sound: id });
}

$('sound-play').addEventListener('click', async () => {
  if (state.music.playing) await act({ type: 'musicStop' });
  else await playSound(state.settings.music.sound);
});
$('sound-toggle').addEventListener('click', () => {
  const open = $('sound-picker').hidden;
  $('sound-picker').hidden = !open;
  $('sound-toggle').setAttribute('aria-expanded', String(open));
});
$('sound-chips').addEventListener('change', async (e) => {
  const id = e.target.value;
  if (state.music.playing || id !== 'mine') await playSound(id);
  else await updateSettings({ music: { ...state.settings.music, sound: id } });
});
let volTimer;
$('sound-vol').addEventListener('input', () => {
  clearTimeout(volTimer);
  volTimer = setTimeout(() => sendMessage({ type: 'musicVolume', volume: Number($('sound-vol').value) / 100 }), 120);
});
$('sound-auto').addEventListener('change', () => updateSettings({ music: { ...state.settings.music, withFocus: $('sound-auto').checked } }));
$('sound-more').addEventListener('click', (e) => {
  e.preventDefault();
  openPage('garden.html#music');
});
listTracks().then((t) => { trackCount = t.length; if (state) render(); }).catch(() => { trackCount = 0; });
buildSoundChips();

// ---------- sky and pet buddy ----------

let sky = 'day';
let skyKey = '';
const SUN = '<svg viewBox="0 0 40 40"><g stroke="#e0a21a" stroke-width="2.6" stroke-linecap="round"><path d="M20 3v4M20 33v4M3 20h4M33 20h4M8 8l2.8 2.8M29.2 29.2 32 32M8 32l2.8-2.8M29.2 10.8 32 8"/></g><circle cx="20" cy="20" r="8.5" fill="#ffd54d" stroke="#e0a21a" stroke-width="2.4"/></svg>';
const MOON = '<svg viewBox="0 0 40 40"><path d="M25 6a14 14 0 1 0 9 22A11.5 11.5 0 0 1 25 6Z" fill="#fff1b8" stroke="#d9b65a" stroke-width="2.2" stroke-linejoin="round"/><g fill="#fff6cf"><circle cx="7" cy="9" r="1.4"/><circle cx="34" cy="6" r="1.1"/><circle cx="36" cy="16" r="1.3"/></g></svg>';

/** The popup follows the same sky as the garden: sunny by day, moon and stars after dark. */
function renderSky() {
  sky = skyPhase(new Date(), state.settings.sky);
  if (sky === skyKey) return;
  skyKey = sky;
  document.body.dataset.sky = sky;
  $('sky-deco').innerHTML = sky === 'night' ? MOON : SUN;
}

let buddyKey = '';
function renderBuddy() {
  // One of the pets helping in your garden keeps you company (a different one each day).
  const ids = state.pets.equipped;
  const id = ids.length ? ids[new Date().getDate() % ids.length] : '';
  const level = id ? petLevel(state.pets.xp[id] || 0).level : 0;
  const name = petName(state.pets, id);
  const key = `${id}|${level}|${name}`;
  if (key === buddyKey) return;
  buddyKey = key;
  const b = $('buddy');
  b.hidden = !id;
  if (!id) return;
  const tip = `${name} (Lv ${level}) is helping: ${PET_BOOSTS[id].name}, ${boostText(id, level)}`;
  b.innerHTML = squishySVG(id);
  b.title = tip;
  b.setAttribute('aria-label', `${tip}. Open pets`);
}
$('buddy').addEventListener('click', () => openPage('garden.html#pets'));
$('open-settings').addEventListener('click', () => openPage('garden.html#settings'));
$('open-help').addEventListener('click', () => openPage('garden.html#welcome'));

// ---------- first-time intro ----------

let introSeen = true;
function renderIntro() {
  // Only for brand-new gardens: once you've planted anything, you know how it works.
  $('intro').hidden = introSeen || state.history.length > 0;
}
$('intro-ok').addEventListener('click', () => {
  introSeen = true;
  chrome.storage.local.set({ introSeen: true });
  renderIntro();
});
$('intro-tour').addEventListener('click', () => {
  chrome.storage.local.set({ introSeen: true });
  openPage('garden.html#welcome');
});

async function refresh() {
  state = await loadAll();
  introSeen = !!(await chrome.storage.local.get('introSeen')).introSeen;
  render();
}

$('open-garden').addEventListener('click', () => openPage('garden.html'));
$('open-farm').addEventListener('click', () => openPage('garden.html#farm'));
$('open-kitchen').addEventListener('click', () => openPage('garden.html#kitchen'));
buildChips();
chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
refresh();
setInterval(() => state?.session && renderRunning(false), 250);
reviveBackground(4000);
