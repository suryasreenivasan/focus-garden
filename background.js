// Focus Garden service worker: owns the timer, the site blocking and the history.
// Pages talk to it with chrome.runtime.sendMessage and read state from chrome.storage.

import { loadAll, originsFor } from './lib/store.js';
import { newSeed, speciesName } from './lib/plants.js';
import { seedById, potById, levelInfo } from './lib/catalog.js';
import { squishyById } from './lib/squishies.js';
import { dayKey } from './lib/stats.js';
import { bloomReward, addPetXp, helpersOf, plotsFor, petSlotsFor, VARIANTS } from './lib/game.js';

const ALARM_END = 'phase-end';
const ALARM_TICK = 'badge-tick';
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
  if (alarm.name === ALARM_END) await finishPhase();
  else if (alarm.name === ALARM_TICK) await updateBadge();
});

// If the block list changes mid-session, rebuild the rules straight away.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = changes.settings.oldValue?.blocklist || [];
  const after = changes.settings.newValue?.blocklist || [];
  if (before.join() === after.join()) return;
  const { session } = await loadAll();
  if (session?.kind === 'focus') await applyBlocking(session);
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
    await finishPhase();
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handlers = { start, giveUp, dismissResult, buy, equip, musicPlay, musicStop, musicVolume, restoreTabs, prepareUninstall, cancelUninstall };
  const fn = handlers[msg?.type];
  if (!fn || msg.target === 'offscreen') return false;
  fn(msg)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // keep the channel open for the async reply
});

async function start({ kind = 'focus', minutes }) {
  const { session } = await loadAll();
  if (session) throw new Error('A session is already running.');
  minutes = Math.round(Number(minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) throw new Error('Pick between 1 and 180 minutes.');
  await startPhase(kind === 'break' ? 'break' : 'focus', minutes);
}

/** What to plant: the seed and pot picked in the popup (a random unlocked seed for "Surprise me"). */
async function nextPlant() {
  const { choice, unlocked } = await loadAll();
  const species = choice.seed === 'surprise'
    ? unlocked.seeds[Math.floor(Math.random() * unlocked.seeds.length)]
    : choice.seed;
  return { species, pot: choice.pot, seed: newSeed() };
}

async function startPhase(kind, minutes) {
  const now = Date.now();
  const plant = kind === 'focus' ? await nextPlant() : {};
  const next = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    minutes,
    startedAt: now,
    endsAt: now + minutes * 60_000,
    ...plant,
  };
  await chrome.storage.local.set({ session: next, lastResult: null });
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
    choice: { ...choice, [kind]: id },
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

async function dismissResult() {
  await chrome.storage.local.set({ lastResult: null });
}

/** Called when the timer runs out (alarm) or on startup if it ran out while Chrome was closed. */
async function finishPhase() {
  const { session, history, settings, cycle, coins, pets } = await loadAll();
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
    const bloomedAt = Math.min(now, session.endsAt);
    const reward = bloomReward({ minutes: session.minutes, firstToday, pets: helpersOf(pets), date: new Date(bloomedAt) });
    const earned = reward.coins;
    const grew = addPetXp(pets, session.minutes); // pets learn from every minute they helped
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
        newPlot: leveled && plotsFor(levelAfter.level) > plotsFor(levelBefore.level),
        newSlot: leveled && petSlotsFor(levelAfter.level) > petSlotsFor(levelBefore.level),
        petUps: grew.ups,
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
  return targets.size;
}

/** Before removing the extension: lift the blocks and bring every napping tab back. */
async function prepareUninstall() {
  await applyBlocking(null);
  const restored = await restoreTabs();
  await musicStop().catch(() => {});
  return { restored };
}

/** The user cancelled Chrome's "Remove extension?" dialog: carry on as before. */
async function cancelUninstall() {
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

  // Tabs already sitting on a blocked site get reloaded so the block takes effect now.
  if (redirected.length) {
    const tabs = await chrome.tabs.query({ url: redirected.flatMap(originsFor) }).catch(() => []);
    const { settings } = await loadAll();
    const allowed = (url) => {
      const host = new URL(url).hostname;
      return settings.musicSites.some((d) => host === d || host.endsWith(`.${d}`));
    };
    for (const tab of tabs) if (tab.url && !allowed(tab.url)) chrome.tabs.reload(tab.id).catch(() => {});
  }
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
