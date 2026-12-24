import { STARTER, SEED_IDS, POT_IDS, levelInfo } from './catalog.js';
import { SQUISHIES } from './squishies.js';
import { DEFAULT_MUSIC, SOUND_IDS } from './sounds.js';
import { petSlotsFor, SKY_PREFS } from './game.js';
import { normalizeFarm, cleanName } from './farm.js';

// Shared storage helpers. Everything Focus Garden knows lives in chrome.storage.local
// on this computer: there is no server, account or analytics of any kind.

/** The same number as in both manifest.json files. Pages use it to see if background.js is as new as they are. */
export const VERSION = '1.8.0';

export const DEFAULT_BLOCKLIST = [
  'youtube.com',
  'tiktok.com',
  'instagram.com',
  'reddit.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'netflix.com',
  'twitch.tv',
];

export const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
  autoStartBreak: false,
  blocklist: DEFAULT_BLOCKLIST,
  music: DEFAULT_MUSIC,
  musicSites: [], // sites allowed even during focus, e.g. music.youtube.com
  sky: 'clock', // 'clock' follows the time of day; 'day' or 'night' keeps it that way
};

export const PRESETS = [
  { id: 'sprint', label: 'Sprint', focus: 15, break: 3 },
  { id: 'classic', label: 'Classic', focus: 25, break: 5 },
  { id: 'deep', label: 'Deep', focus: 50, break: 10 },
];

export const LIMITS = { minFocus: 1, maxFocus: 180, minBreak: 1, maxBreak: 60 };

/**
 * Storage layout:
 *   settings   : DEFAULT_SETTINGS shape
 *   session    : null | { id, kind: 'focus'|'break', minutes, startedAt, endsAt, species, seed }
 *   history    : [{ id, species, seed, pot, startedAt, endedAt, minutes, focusedMinutes, status: 'grown'|'wilted', variant?, moves? }]
 *                variant: 'golden' | 'rainbow' | 'moonlit' for a rare bloom
 *                moves: when the shovel took it out of the garden and when it came back: [out, in, out, ...]
 *   cycle      : number of focus sessions finished since the last long break
 *   lastResult : null | { status: 'grown'|'wilted'|'breakOver', id?, nextBreak?, long?, earned?, lines?, variant?, lucky?,
 *                         newSticker?, levelUp?, newPlot?, newArea?, newSlot?, petUps?, at }
 *   coins      : number, earned by finishing sessions
 *   unlocked   : { seeds: [...ids], pots: [...ids] }
 *   choice     : { seed: seedId | 'surprise', pot: potId, picked: boolean }  what the next session will plant.
 *                Until you've picked a seed for it, `seed` is just the one you grew last.
 *   pets       : { owned: [squishyIds], equipped: [squishyIds], xp: { [id]: minutes helped }, names: { [id]: the name you gave it } }
 *   farm       : crops, animals, ingredients, dishes, food boosts and happiness (see lib/farm.js)
 *   decor      : (before v1.2) { owned, placed } squishies placed around the garden; read once to
 *                give older gardens their pets
 *   arrived    : { from: 'copy'|'file', at, songs }  a garden that just moved in, until you've seen the welcome (lib/move.js)
 *   movedFrom  : { [id of an old copy]: when its garden moved in, or 0 if you kept the one here }
 *   lastVersion: the version that ran last, to notice an update
 *   reopen     : [{ id, url }] napping tabs, a note that loadAnew() leaves for background.js
 */
export async function loadAll(also = []) { // `also`: anything else you need to know about the same moment
  const data = await chrome.storage.local.get(['settings', 'session', 'history', 'cycle', 'lastResult', 'coins', 'unlocked', 'choice', 'pets', 'decor', 'music', 'farm', ...also]);
  return { ...upgrade(data), ...Object.fromEntries(also.map((key) => [key, data[key]])) };
}

/** Whatever version saved this garden, fill in what it didn't know about yet. */
export function upgrade(data) {
  const history = Array.isArray(data.history) ? data.history : [];
  const unlocked = {
    seeds: [...new Set([...STARTER.seeds, ...(data.unlocked?.seeds || [])])].filter((id) => SEED_IDS.includes(id)),
    pots: [...new Set([...STARTER.pots, ...(data.unlocked?.pots || [])])].filter((id) => POT_IDS.includes(id)),
  };
  const choice = { seed: 'daisy', pot: 'terracotta', picked: false, ...(data.choice || {}) };
  if (choice.seed !== 'surprise' && !unlocked.seeds.includes(choice.seed)) Object.assign(choice, { seed: 'daisy', picked: false });
  if (!unlocked.pots.includes(choice.pot)) choice.pot = 'terracotta';
  // Gardens from before coins existed get credit for the minutes they already focused.
  const coins = Number.isFinite(data.coins)
    ? data.coins
    : history.filter((h) => h.status === 'grown').reduce((t, h) => t + h.minutes, 0);
  const level = levelInfo(history.filter((h) => h.status === 'grown').length).level;
  const slots = petSlotsFor(level);
  // Squishies that older gardens placed on the grass become their first pets.
  const ids = SQUISHIES.map((q) => q.id);
  const src = data.pets || { owned: data.decor?.owned || [], equipped: Object.keys(data.decor?.placed || {}), xp: {} };
  const owned = [...new Set(src.owned || [])].filter((id) => ids.includes(id));
  const pets = {
    owned,
    equipped: [...new Set(src.equipped || [])].filter((id) => owned.includes(id)).slice(0, slots),
    xp: Object.fromEntries(Object.entries(src.xp || {}).filter(([id, v]) => owned.includes(id) && Number.isFinite(v))),
    names: Object.fromEntries(Object.entries(src.names || {}).map(([id, name]) => [id, cleanName(name)]).filter(([id, name]) => owned.includes(id) && name)),
  };
  return {
    farm: normalizeFarm(data.farm, level),
    pets,
    slots,
    level,
    settings: (() => {
      const st = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
      st.music = { ...DEFAULT_MUSIC, ...(st.music || {}) };
      if (!SOUND_IDS.includes(st.music.sound)) st.music.sound = DEFAULT_MUSIC.sound;
      if (!SKY_PREFS.includes(st.sky)) st.sky = 'clock';
      return st;
    })(),
    music: data.music || { playing: null },
    session: data.session || null,
    history,
    cycle: data.cycle || 0,
    lastResult: data.lastResult || null,
    coins,
    unlocked,
    choice,
  };
}

export async function saveChoice(patch) {
  const { choice } = await loadAll();
  const next = { ...choice, ...patch };
  await chrome.storage.local.set({ choice: next });
  return next;
}

export async function saveSettings(patch) {
  const { settings } = await loadAll();
  const next = { ...settings, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

/** Turn whatever the user typed ("https://www.YouTube.com/watch?v=1") into a bare domain. */
export function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.replace(/:\d+$/, '');
  s = s.replace(/^www\./, '');
  s = s.replace(/\.$/, '');
  if (!/^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(s)) return null;
  return s;
}

/** Host-permission patterns that cover a domain and all of its subdomains. */
export function originsFor(domain) {
  return [`*://*.${domain}/*`];
}

export function sendMessage(msg) {
  return chrome.runtime.sendMessage(msg);
}

/** The page behind a napping tab. That tab shows blocked.html#<original address>, and the address is exactly as it was. */
export function originalFrom(url) {
  const nap = `${chrome.runtime.getURL('blocked.html')}#`;
  const original = url?.startsWith(nap) ? url.slice(nap.length) : '';
  return /^https?:\/\//i.test(original) ? original : null;
}

/**
 * Is background.js there, and as new as this page? Two things can go wrong after an update:
 * - Browsers sometimes start it a moment too early, while the old version is still being cleared away. Then nothing it
 *   does works. It ends after half a minute, and the next tab you switch to starts it properly.
 * - If you put in new files and only restart the browser, it goes on running the old one, which it has stored.
 * Loading everything once more helps in both cases, so our pages don't wait and do that.
 */
export async function reviveBackground(patience) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const end = Date.now() + patience; Date.now() < end; await wait(250)) {
    const answer = await Promise.race([chrome.runtime.sendMessage({ type: 'version' }).catch(() => null), wait(1000)]);
    if (answer === VERSION) return;
    if (answer) break; // it's an old one
  }
  const [version, at] = (localStorage.getItem('revived') || '').split(' ');
  if (version === VERSION && Date.now() - at < 60_000) return; // just tried that
  localStorage.setItem('revived', `${VERSION} ${Date.now()}`);
  await loadAnew();
}

/**
 * Load everything anew. That closes our tabs, also the ones that are napping, so background.js gets a note to open
 * those again. If there's a note already, it never got to it, and then those tabs still count.
 */
export async function loadAnew() {
  const { reopen = [] } = await chrome.storage.local.get('reopen');
  const tabs = await chrome.tabs.query({ url: `${chrome.runtime.getURL('blocked.html')}*` }).catch(() => []);
  const napping = tabs.map((t) => ({ id: t.id, url: originalFrom(t.url) })).filter((t) => t.url);
  await chrome.storage.local.set({ reopen: [...napping, ...reopen.filter((old) => !napping.some((t) => t.url === old.url))] });
  chrome.runtime.reload();
}
