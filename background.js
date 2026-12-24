// Focus Garden service worker: owns the timer, the site blocking and the history.
// Pages talk to it with chrome.runtime.sendMessage and read state from chrome.storage.

import { loadAll, originsFor } from './lib/store.js';
import { newSeed, speciesName } from './lib/plants.js';
import { seedById, potById, levelInfo } from './lib/catalog.js';
import { petName, squishyById } from './lib/squishies.js';
import { dayKey } from './lib/stats.js';
import { bloomReward, addPetXp, helpersOf, plotsFor, areaOf, areaName, isDug, petSlotsFor, VARIANTS, dewLeft } from './lib/game.js';
import * as farmRules from './lib/farm.js';

const ALARM_END = 'phase-end';
const ALARM_TICK = 'badge-tick';
const ALARM_UNINSTALL = 'uninstall-wait';
const BLOCKED_PAGE = chrome.runtime.getURL('blocked.html');

// ---------- lifecycle ----------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const { settings } = await loadAll();
  await chrome.storage.local.set({ settings }); // write defaults on first run
  await reconcile();
  if (reason === 'install') chrome.tabs.create({ url: 'garden.html#welcome' });
});

chrome.runtime.onStartup.addListener(reconcile);

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_END) await oneAtATime(finishPhase);
  else if (alarm.name === ALARM_TICK) await updateBadge();
  else if (alarm.name === ALARM_UNINSTALL) await reconcile(); // "remove safely" was never finished
});

// Changing the block list or the allowed music sites mid-session takes effect right away.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = changes.settings.oldValue || {};
  const after = changes.settings.newValue || {};
  const same = (k) => JSON.stringify(before[k] || []) === JSON.stringify(after[k] || []);
  if (same('blocklist') && same('musicSites')) return;
  const { session } = await loadAll();
  if (session?.kind === 'focus') await applyBlocking(session);
});

// Granting the host permission for a site upgrades its rule from "block" to the friendly page.
chrome.permissions.onAdded.addListener(async () => {
  const { session } = await loadAll();
  if (session?.kind === 'focus') await applyBlocking(session);
});

/** Bring rules, alarms and badge in line with what storage says (after a restart or update). */
async function reconcile() {
  const { session, music } = await loadAll();
  // After a browser restart the sound player is gone, so forget that anything was playing.
  if (music.playing) {
    const players = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (!players.length) await chrome.storage.local.set({ music: { playing: null } });
  }
  if (session && Date.now() >= session.endsAt) {
    await oneAtATime(finishPhase);
    return;
  }
  await applyBlocking(session);
  if (session) {
    chrome.alarms.create(ALARM_END, { when: session.endsAt });
    chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  } else {
    await chrome.alarms.clearAll();
  }
  await updateBadge();
}

// ---------- messages from the popup / pages ----------

// Actions that spend or earn run one at a time, so quick taps can't overwrite each other.
let queue = Promise.resolve();
function oneAtATime(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

const FARM_ACTIONS = ['plantCrop', 'plantAgain', 'digCrop', 'harvest', 'gather', 'buyAnimal', 'collect', 'keepAsPet', 'renameAnimal', 'toKitchen', 'cook', 'eat'];
const QUEUED = new Set([...FARM_ACTIONS, 'start', 'giveUp', 'buy', 'equip', 'renamePet', 'collectDew', 'digUp', 'putBack', 'repot']);

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handlers = { start, giveUp, dismissResult, buy, equip, renamePet, musicPlay, musicStop, musicVolume, restoreTabs, prepareUninstall, cancelUninstall, backToWork, collectDew, digUp, putBack, repot };
  const fn = FARM_ACTIONS.includes(msg?.type) ? farmAction : handlers[msg?.type];
  if (!fn || msg.target === 'offscreen') return false;
  (QUEUED.has(msg.type) ? oneAtATime(() => fn(msg, _sender)) : fn(msg, _sender))
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // keep the channel open for the async reply
});

async function start({ kind = 'focus', minutes, seed, pot }) {
  const { session } = await loadAll();
  if (session) throw new Error('A session is already running.');
  minutes = Math.round(Number(minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) throw new Error('Pick between 1 and 180 minutes.');
  const { choice, unlocked } = await loadAll();
  if (seed === 'surprise' || unlocked.seeds.includes(seed)) choice.seed = seed;
  if (unlocked.pots.includes(pot)) choice.pot = pot;
  await startPhase(kind === 'break' ? 'break' : 'focus', minutes, choice);
}

/** What to plant: the seed and pot you picked (a random one of your seeds for "Surprise me"). */
async function plantFor(choice) {
  const { unlocked } = await loadAll();
  const species = choice.seed === 'surprise'
    ? unlocked.seeds[Math.floor(Math.random() * unlocked.seeds.length)]
    : choice.seed;
  return { species, pot: choice.pot, seed: newSeed() };
}

async function startPhase(kind, minutes, choice) {
  const now = Date.now();
  const plant = kind === 'focus' ? await plantFor(choice) : {};
  const next = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    minutes,
    startedAt: now,
    endsAt: now + minutes * 60_000,
    ...plant,
  };
  // Next time you get to pick a flower again.
  await chrome.storage.local.set({ session: next, lastResult: null, ...(kind === 'focus' ? { choice: { ...choice, picked: false } } : {}) });
  chrome.alarms.create(ALARM_END, { when: next.endsAt });
  chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  await applyBlocking(next);
  await updateBadge();
  await musicForPhase(kind);
  return next;
}

/** Stop the current phase early. Giving up on focus wilts the plant; ending a break is free. */
async function giveUp() {
  const { session, history } = await loadAll();
  if (!session) return null;
  const now = Date.now();
  let lastResult = { status: 'breakOver', at: now };
  if (session.kind === 'focus') {
    history.push({
      id: session.id,
      species: session.species,
      seed: session.seed,
      pot: session.pot,
      startedAt: session.startedAt,
      endedAt: now,
      minutes: session.minutes,
      focusedMinutes: Math.round((now - session.startedAt) / 60_000),
      status: 'wilted',
    });
    lastResult = { status: 'wilted', id: session.id, at: now };
  }
  await chrome.storage.local.set({ session: null, history, lastResult });
  await endPhaseCleanup('stopped');
  return lastResult;
}

/** Tap a dewdrop in the garden: one coin, up to five a day, never during focus. */
async function collectDew() {
  const today = dayKey(Date.now());
  const { session, coins } = await loadAll();
  const { dew } = await chrome.storage.local.get('dew');
  if (session?.kind === 'focus') throw new Error('Dewdrops come back when your focus session is over.');
  const left = dewLeft(dew, today);
  if (!left) throw new Error('That was the last dewdrop today. More tomorrow!');
  const total = coins + 1;
  await chrome.storage.local.set({ coins: total, dew: { day: today, count: (dew?.day === today ? dew.count : 0) + 1 } });
  return { coins: total, left: left - 1 };
}

/** The shovel takes a plant out of the garden. It stays in your journal and still counts for your level. */
async function digUp({ id }) {
  const { history, farm, level } = await loadAll();
  const plant = history.find((h) => h.id === id && h.status === 'grown');
  if (!plant || isDug(plant)) throw new Error('That plant is not in your garden any more.');
  // Its leaves go on the farm's compost heap, the first time only.
  const compost = !plant.moves && level >= farmRules.FARM_LEVEL && farm.compost < farmRules.MAX_COMPOST ? 1 : 0;
  farm.compost += compost;
  plant.moves = [...(plant.moves || []), Date.now()];
  await chrome.storage.local.set({ history, ...(compost ? { farm } : {}) });
  return { compost };
}

/** Put a plant you dug up back in the garden. `undo` is the digUp result, when it was only just dug up by mistake. */
async function putBack({ id, undo }) {
  const { history, farm } = await loadAll();
  const plant = history.find((h) => h.id === id && h.status === 'grown');
  if (!plant || !isDug(plant)) throw new Error('That plant is in your garden already.');
  if (undo) { // as if it never happened: the same spot, and the compost goes back too
    plant.moves.pop();
    if (!plant.moves.length) delete plant.moves;
    farm.compost = Math.max(0, farm.compost - (undo.compost ? 1 : 0));
  } else {
    plant.moves.push(Date.now());
  }
  await chrome.storage.local.set({ history, farm });
}

/** Move a plant (or the one that's growing right now) to another one of your pots. */
async function repot({ id, pot }) {
  const { history, session, unlocked } = await loadAll();
  if (!unlocked.pots.includes(pot)) throw new Error('You don\'t have that pot yet.');
  if (id === 'growing') {
    if (session?.kind !== 'focus') throw new Error('Nothing is growing right now.');
    session.pot = pot;
    await chrome.storage.local.set({ session });
    return { pot };
  }
  const plant = history.find((h) => h.id === id && h.status === 'grown');
  if (!plant || isDug(plant)) throw new Error('That plant is not in your garden any more.');
  plant.pot = pot;
  await chrome.storage.local.set({ history });
  return { pot };
}

/**
 * Everything on the farm and in the kitchen. The rules live in lib/farm.js; this pays and saves. All of it
 * works while you focus except cooking, and even then a dish you had already started can be finished.
 */
async function farmAction(msg) {
  const { session, coins, farm, level } = await loadAll();
  const now = Date.now();
  if (level < farmRules.FARM_LEVEL) throw new Error(`The farm opens at garden level ${farmRules.FARM_LEVEL}. Grow a few flowers first!`);
  if (msg.type === 'cook' && session?.kind === 'focus' && !(msg.began < session.startedAt)) throw new Error(farmRules.cookingWaits(session, now));
  const result = farmRules[msg.type](farm, msg, { coins, level, now, today: dayKey(now), id: `a${newSeed().toString(36)}` });
  await chrome.storage.local.set({ farm, ...(result.cost ? { coins: coins - result.cost } : {}) });
  return result;
}

/** Spend coins on a seed, pot or pet. A new seed or pot is also picked for the next session. */
async function buy({ kind, id }) {
  const { coins, unlocked, choice, pets, slots } = await loadAll();
  if (kind === 'pet' || kind === 'squishy') {
    const sq = squishyById(id);
    if (!sq) throw new Error('That pet does not exist.');
    if (pets.owned.includes(id)) throw new Error(`You already have ${sq.name}.`);
    if (coins < sq.price) throw new Error(`You need ${sq.price - coins} more coins.`);
    pets.owned.push(id);
    // A new pet starts helping straight away if there's a free slot.
    const equipped = pets.equipped.length < slots;
    if (equipped) pets.equipped.push(id);
    await chrome.storage.local.set({ coins: coins - sq.price, pets });
    return { coins: coins - sq.price, equipped };
  }
  const item = kind === 'seed' ? seedById(id) : kind === 'pot' ? potById(id) : null;
  if (!item) throw new Error('That item does not exist.');
  const list = kind === 'seed' ? unlocked.seeds : unlocked.pots;
  if (list.includes(id)) throw new Error(`You already have the ${item.name.toLowerCase()}.`);
  if (coins < item.price) throw new Error(`You need ${item.price - coins} more coins.`);
  list.push(id);
  await chrome.storage.local.set({
    coins: coins - item.price,
    unlocked,
    choice: { ...choice, [kind]: id, ...(kind === 'seed' ? { picked: true } : {}) },
  });
  return { coins: coins - item.price };
}

/** Choose which pets help. Only as many as your garden level has slots for. */
async function equip({ id, on }) {
  const { pets, slots } = await loadAll();
  const sq = squishyById(id);
  if (!sq || !pets.owned.includes(id)) throw new Error('Adopt that pet first.');
  if (on && !pets.equipped.includes(id)) {
    if (pets.equipped.length >= slots) {
      throw new Error(`All ${slots} pet slot${slots === 1 ? ' is' : 's are'} full. Unequip a pet first.`);
    }
    pets.equipped.push(id);
  } else if (!on) {
    pets.equipped = pets.equipped.filter((x) => x !== id);
  }
  await chrome.storage.local.set({ pets });
  return pets;
}

/** Call a pet something else. Without a name, it goes by its own again. */
async function renamePet({ id, name }) {
  const { pets } = await loadAll();
  if (!pets.owned.includes(id)) throw new Error('Adopt that pet first.');
  pets.names[id] = farmRules.cleanName(name);
  if (!pets.names[id] || pets.names[id] === squishyById(id).name) delete pets.names[id];
  await chrome.storage.local.set({ pets });
  return { name: petName(pets, id) };
}

async function dismissResult() {
  await chrome.storage.local.set({ lastResult: null });
}

/** Called when the timer runs out (alarm) or on startup if it ran out while Chrome was closed. */
async function finishPhase() {
  const { session, history, settings, cycle, coins, pets, farm } = await loadAll();
  if (!session) {
    await endPhaseCleanup();
    return;
  }
  const now = Date.now();
  if (session.kind === 'focus') {
    const grownBefore = history.filter((h) => h.status === 'grown');
    const firstToday = !grownBefore.some((h) => dayKey(h.endedAt) === dayKey(now));
    const newSticker = !grownBefore.some((h) => h.species === session.species);
    const levelBefore = levelInfo(grownBefore.length);
    const levelAfter = levelInfo(grownBefore.length + 1);
    const plots = plotsFor(grownBefore.length + 1);
    const newPlot = plots > plotsFor(grownBefore.length) ? plots : 0;
    const bloomedAt = Math.min(now, session.endsAt);
    const farmOpen = levelBefore.level >= farmRules.FARM_LEVEL;
    const farmPerks = farmOpen ? {
      food: farm.boosts.map((b) => ({ kind: b.kind, v: b.v, label: farmRules.recipeById(b.recipe)?.name || 'Tasty food' })),
      mood: farmRules.moodFor(farmRules.happyNow(farm.happy, dayKey(now))),
    } : {};
    const petBoost = farmOpen ? farmRules.boostOf(farm, 'petxp') : 0;
    const farmNews = farmOpen ? farmRules.growFarm(farm, session.minutes) : null; // crops and animals grow while you focus
    const reward = bloomReward({ minutes: session.minutes, firstToday, pets: helpersOf(pets), date: new Date(bloomedAt), ...farmPerks });
    const earned = reward.coins;
    const grew = addPetXp(pets, session.minutes, petBoost); // pets learn from every minute they helped
    history.push({
      id: session.id,
      species: session.species,
      seed: session.seed,
      pot: session.pot,
      startedAt: session.startedAt,
      endedAt: bloomedAt,
      minutes: session.minutes,
      focusedMinutes: session.minutes,
      status: 'grown',
      ...(reward.variant ? { variant: reward.variant } : {}),
    });
    const nextCycle = cycle + 1;
    const long = nextCycle % settings.longBreakEvery === 0;
    const nextBreak = long ? settings.longBreakMinutes : settings.breakMinutes;
    const leveled = levelAfter.level > levelBefore.level;
    await chrome.storage.local.set({
      session: null,
      history,
      cycle: long ? 0 : nextCycle,
      coins: coins + earned,
      pets: grew.pets,
      ...(farmOpen ? { farm } : {}),
      lastResult: {
        status: 'grown',
        id: session.id,
        nextBreak,
        long,
        earned,
        lines: reward.lines,
        variant: reward.variant,
        lucky: reward.lucky,
        newSticker,
        levelUp: leveled ? levelAfter.title : null,
        newPlot,
        newArea: newPlot && areaOf(plots) > areaOf(plots - 1) ? areaName(areaOf(plots)) : null,
        newSlot: leveled && petSlotsFor(levelAfter.level) > petSlotsFor(levelBefore.level),
        petUps: grew.ups,
        farm: farmNews,
        farmOpened: !farmOpen && levelAfter.level >= farmRules.FARM_LEVEL,
        at: now,
      },
    });
    await endPhaseCleanup('focus');
    const rare = reward.variant ? `${VARIANTS[reward.variant].name.toLowerCase()} ` : '';
    notify(
      `Your ${rare}${speciesName(session.species).toLowerCase()} has grown!`,
      `+${earned} coins! ${session.minutes} minutes of focus done. Time for a ${nextBreak}-minute ${long ? 'long ' : ''}break.`,
    );
    if (settings.autoStartBreak) await startPhase('break', nextBreak);
  } else {
    await chrome.storage.local.set({ session: null, lastResult: { status: 'breakOver', at: now } });
    await endPhaseCleanup('break');
    notify('Break is over', 'Ready to grow another plant?');
  }
}

/** ended: 'focus' (bloomed), 'break' (break over), 'stopped' (given up / ended early) or nothing. */
async function endPhaseCleanup(ended) {
  await musicAfterPhase(ended);
  await chrome.alarms.clearAll();
  await applyBlocking(null);
  await restoreTabs(); // every napping tab goes back to the page it was on
  await updateBadge();
}

// ---------- napping tabs ----------
// A blocked tab shows blocked.html#<original address>. Chrome closes extension pages when the
// extension is removed, so napping tabs must always be put back before that can happen.

const originalFrom = (url) => {
  if (!url?.startsWith(BLOCKED_PAGE)) return null;
  const raw = url.slice(url.indexOf('#') + 1);
  let original = raw;
  try { original = decodeURIComponent(raw); } catch { /* already plain */ }
  return /^https?:\/\//i.test(original) ? original : null;
};

/** Send every tab showing the blocked page back to its original address. Returns how many. */
async function restoreTabs() {
  const targets = new Map(); // tabId -> original url
  const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'] }).catch(() => []);
  for (const p of pages) {
    const original = originalFrom(p.documentUrl);
    if (original && p.tabId >= 0) targets.set(p.tabId, original);
  }
  // Also catch napping tabs Chrome has put to sleep (they have no running page).
  const tabs = await chrome.tabs.query({ url: `${BLOCKED_PAGE}*` }).catch(() => []);
  for (const t of tabs) {
    const original = originalFrom(t.url || t.pendingUrl);
    if (original && !targets.has(t.id)) targets.set(t.id, original);
  }
  await Promise.all([...targets].map(([tabId, url]) => chrome.tabs.update(tabId, { url }).catch(() => {})));
  await chrome.storage.session.set({ napped: [] });
  return targets.size;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Napping tabs (by id) that still show the napping page. */
async function stillNapping() {
  const ids = new Set();
  const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'] }).catch(() => []);
  for (const p of pages) if (p.documentUrl?.startsWith(BLOCKED_PAGE) && p.tabId >= 0) ids.add(p.tabId);
  const tabs = await chrome.tabs.query({ url: `${BLOCKED_PAGE}*` }).catch(() => []);
  for (const t of tabs) ids.add(t.id);
  return [...ids];
}

/**
 * Before removing the extension: lift the blocks and bring every napping tab back, then WAIT
 * until each one has really left the napping page. Chrome closes any tab still showing an
 * extension page when the extension is removed, so the "Remove" button only appears after this.
 */
async function prepareUninstall() {
  await applyBlocking(null);
  await musicStop().catch(() => {});
  // If the remove step is never finished, switch blocking back on after a few minutes.
  chrome.alarms.create(ALARM_UNINSTALL, { delayInMinutes: 3 });
  const restored = await restoreTabs();
  let left = await stillNapping();
  for (let i = 0; left.length && i < 60; i++) {
    await sleep(250);
    if (i === 20) await restoreTabs(); // nudge any tab that hasn't moved after 5 seconds
    left = await stillNapping();
  }
  return { restored, stuck: left.length };
}

/** The user cancelled Chrome's "Remove extension?" dialog (or never finished): carry on as before. */
async function cancelUninstall() {
  await chrome.alarms.clear(ALARM_UNINSTALL);
  await reconcile();
}

// ---------- focus sounds ----------
// Sound plays in an offscreen document (scripts/offscreen.js) so it carries on when the popup closes.

async function ensureOffscreen() {
  const url = chrome.runtime.getURL('offscreen.html');
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (contexts.length) return;
  try {
    await chrome.offscreen.createDocument({
      url,
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Plays the calming focus sounds the user picked.',
    });
  } catch (err) {
    if (!String(err?.message).includes('single offscreen')) throw err; // already being created
  }
}

async function toOffscreen(msg) {
  const res = await chrome.runtime.sendMessage({ ...msg, target: 'offscreen' });
  if (!res?.ok) throw new Error(res?.error || 'Sound player did not answer.');
  return res.result;
}

/** Play a sound (or the last one picked). auto=true means it started with a focus session. */
async function musicPlay({ sound, auto = false } = {}) {
  const { settings } = await loadAll();
  const music = { ...settings.music, ...(sound ? { sound } : {}) };
  if (sound && sound !== settings.music.sound) {
    await chrome.storage.local.set({ settings: { ...settings, music } });
  }
  await ensureOffscreen();
  await toOffscreen({ type: 'osPlay', sound: music.sound, volume: music.volume });
  await chrome.storage.local.set({ music: { playing: music.sound, auto } });
  return music.sound;
}

async function musicStop() {
  const { music } = await loadAll();
  await chrome.storage.local.set({ music: { playing: null } });
  if (!music.playing) return;
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!contexts.length) return;
  await toOffscreen({ type: 'osStop' }).catch(() => {});
  await chrome.offscreen.closeDocument().catch(() => {});
}

async function musicVolume({ volume }) {
  const { settings, music } = await loadAll();
  const v = Math.min(1, Math.max(0, Number(volume)));
  await chrome.storage.local.set({ settings: { ...settings, music: { ...settings.music, volume: v } } });
  if (music.playing) await toOffscreen({ type: 'osVolume', volume: v }).catch(() => {});
}

/** Start sound with a focus session if the user asked for that. */
async function musicForPhase(kind) {
  const { settings, music } = await loadAll();
  if (kind !== 'focus' || !settings.music.withFocus || music.playing) return;
  await musicPlay({ auto: true }).catch((err) => console.warn('Focus Garden: sound', err));
}

/** Sound that started on its own stops when focus ends, unless the user wants it through the break. */
async function musicAfterPhase(ended) {
  const { settings, music } = await loadAll();
  if (!music.playing || !music.auto) return;
  if (ended === 'focus' && settings.music.duringBreaks) return;
  await musicStop().catch(() => {});
}

// ---------- blocking ----------

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Session rules (cleared automatically if Chrome restarts, then rebuilt by reconcile()).
 * For sites the user has granted access to, the request is redirected to our blocked page.
 * Without that permission Chrome only lets us cancel the request, so those get a plain block.
 */
async function applyBlocking(session) {
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const removeRuleIds = existing.map((r) => r.id);
  const addRules = [];
  const redirected = [];

  if (session?.kind === 'focus') {
    const { settings } = await loadAll();
    let id = 1;
    for (const domain of settings.blocklist) {
      const granted = await chrome.permissions.contains({ origins: originsFor(domain) });
      if (granted) {
        redirected.push(domain);
        addRules.push({
          id: id++,
          priority: 1,
          action: { type: 'redirect', redirect: { regexSubstitution: `${BLOCKED_PAGE}#\\0` } },
          condition: {
            regexFilter: `^https?://([^/?#@]*\\.)?${escapeRe(domain)}([:/?#].*)?$`,
            resourceTypes: ['main_frame'],
          },
        });
      } else {
        addRules.push({
          id: id++,
          priority: 1,
          action: { type: 'block' },
          condition: { requestDomains: [domain], resourceTypes: ['main_frame'] },
        });
      }
    }
    // Music sites the user allowed stay reachable, even if they're under a blocked domain
    // (music.youtube.com while youtube.com is blocked). Higher priority beats the block.
    for (const domain of settings.musicSites) {
      addRules.push({
        id: id++,
        priority: 2,
        action: { type: 'allow' },
        condition: { requestDomains: [domain], resourceTypes: ['main_frame'] },
      });
    }
  }

  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });

  // Only the tab you're looking at naps right away. Other open tabs on blocked sites are left
  // alone until you switch to them (see napIfBlocked), so starting a session doesn't reload
  // your whole browser. Opening a blocked site is caught by the rules above.
  if (redirected.length) {
    const tabs = await chrome.tabs.query({ active: true }).catch(() => []);
    for (const tab of tabs) await napIfBlocked(tab, session);
  }
}

/** Is this address on the block list (with access granted) and not an allowed music site? */
async function shouldNap(url, settings) {
  if (!/^https?:/i.test(url || '')) return false;
  const host = new URL(url).hostname;
  const on = (d) => host === d || host.endsWith(`.${d}`);
  if (settings.musicSites.some(on)) return false;
  const domain = settings.blocklist.find(on);
  return !!domain && chrome.permissions.contains({ origins: originsFor(domain) });
}

/** Put one tab to sleep if it's on a blocked site during focus. Reloading lets the redirect rule show the napping page. */
async function napIfBlocked(tab, session) {
  if (!tab?.url || session?.kind !== 'focus') return;
  const { settings } = await loadAll();
  if (!(await shouldNap(tab.url, settings))) return;
  const { napped = [] } = await chrome.storage.session.get('napped');
  await chrome.storage.session.set({ napped: [...new Set([...napped, tab.id])] });
  await chrome.tabs.reload(tab.id).catch(() => {});
}

// Switching to a tab that's on a blocked site puts it to sleep then.
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const { active = {}, prev = {} } = await chrome.storage.session.get(['active', 'prev']);
  if (active[windowId] !== tabId) {
    if (active[windowId] !== undefined) prev[windowId] = active[windowId];
    active[windowId] = tabId;
    await chrome.storage.session.set({ active, prev });
  }
  const { session } = await loadAll();
  if (session?.kind !== 'focus') return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  await napIfBlocked(tab, session);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { napped = [] } = await chrome.storage.session.get('napped');
  if (napped.includes(tabId)) await chrome.storage.session.set({ napped: napped.filter((id) => id !== tabId) });
});

/**
 * "Back to studying" on the napping page. A tab that was napping because you switched to it
 * stays asleep and you go back to the tab you were on before. A blocked site you just opened
 * goes back a page (or, in a brand-new tab, closes and returns you to your last tab).
 */
async function backToWork({ canGoBack }, sender) {
  const tab = sender?.tab;
  if (!tab) return 'none';
  const { napped = [], prev = {} } = await chrome.storage.session.get(['napped', 'prev']);
  let keep = napped.includes(tab.id);
  // Never go "back" to another blocked site: it would only fall asleep too.
  const { settings } = await loadAll();
  const awake = async (x) => !(x.url || '').startsWith(BLOCKED_PAGE) && !(await shouldNap(x.url, settings));
  if (!keep && canGoBack) {
    // Look at where "back" leads. If that's a blocked site as well (or Chrome won't go back), the tab
    // stays, asleep, and we carry on below. Only a brand-new tab with no history gets closed.
    keep = true;
    const went = await chrome.tabs.goBack(tab.id).then(() => true, () => false);
    for (let i = 0; went && i < 8; i++) {
      await sleep(250);
      const now = await chrome.tabs.get(tab.id).catch(() => null);
      if (!now || (await awake({ url: now.pendingUrl || now.url }))) return 'back';
      if (now.url !== tab.url && now.status === 'complete') break;
    }
    const { session } = await loadAll();
    await napIfBlocked(await chrome.tabs.get(tab.id).catch(() => null), session);
  }
  const target = prev[tab.windowId];
  const t = target !== undefined && target !== tab.id ? await chrome.tabs.get(target).catch(() => null) : null;
  if (t && (await awake(t))) await chrome.tabs.update(t.id, { active: true });
  else {
    // No earlier tab to go back to: pick the nearest tab that isn't napping, or open a new one.
    const others = (await chrome.tabs.query({ windowId: tab.windowId })).filter((x) => x.id !== tab.id);
    others.sort((a, b) => Math.abs(a.index - tab.index) - Math.abs(b.index - tab.index));
    let near = null;
    for (const x of others) if (!near && (await awake(x))) near = x;
    if (near) await chrome.tabs.update(near.id, { active: true });
    else await chrome.tabs.create({ windowId: tab.windowId, active: true });
  }
  if (!keep) await chrome.tabs.remove(tab.id).catch(() => {});
  return 'switched';
}

// ---------- badge & notifications ----------

async function updateBadge() {
  const { session } = await loadAll();
  if (!session) {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Focus Garden' });
    return;
  }
  const min = Math.max(0, Math.ceil((session.endsAt - Date.now()) / 60_000));
  await chrome.action.setBadgeText({ text: `${min}m` });
  await chrome.action.setBadgeBackgroundColor({ color: session.kind === 'focus' ? '#2f6b3a' : '#3a5f8a' });
  await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  await chrome.action.setTitle({
    title: `Focus Garden: ${session.kind === 'focus' ? 'focusing' : 'on a break'}, ${min} min left`,
  });
}

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title,
    message,
    priority: 1,
  });
}
