// Moving a garden: out of a saved file, or straight over from an older copy of Focus Garden.
// Everything here only reads, checks and tidies up what comes in. background.js does the saving,
// and the helper's page in the folder above this one (moving/) uses it to show what's in your garden.

import { upgrade, normalizeDomain, DEFAULT_BLOCKLIST, DEFAULT_SETTINGS, LIMITS } from './store.js';
import { SEED_IDS, POT_IDS } from './catalog.js';
import { FOOD_BOOSTS, MAX_BOOST_SESSIONS, recipeById } from './farm.js';
import { VARIANTS } from './game.js';

/**
 * Focus Garden's id in every browser. The "key" in manifest.json keeps it the same from any folder,
 * and your garden belongs to this id. That's why a new version finds it, wherever you put the files.
 */
export const GARDEN_ID = 'hlopmmjelmkpimagfbfohooapngpgaej';

/** What makes up a garden. Anything else in storage belongs to this copy only. */
export const GARDEN_KEYS = ['settings', 'session', 'history', 'cycle', 'coins', 'unlocked', 'choice', 'pets', 'decor', 'farm', 'dew', 'gardenSound', 'welcomeDismissed', 'introSeen'];

// ---------- checking ----------

const list = (v) => (Array.isArray(v) ? v : []);
const dict = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const int = (v, lo, hi, or) => Math.round(num(v, lo, hi, or));
const isTime = (v) => Number.isFinite(v) && v > 0 && v < 4e12; // until the year 2096
const isDay = (v) => /^\d{4}-\d\d-\d\d$/.test(v);
const sites = (v) => [...new Set(list(v).map(normalizeDomain).filter(Boolean))].slice(0, 500);

/** Ids end up in web addresses and in the page, so only plain ones get in, and each only once. */
function idKeeper() {
  const seen = new Set();
  return (id) => {
    let plain = /^[\w-]{1,40}$/.test(id) ? String(id) : '';
    while (!plain || seen.has(plain)) plain = `m${seen.size}-${Math.random().toString(36).slice(2, 8)}`;
    seen.add(plain);
    return plain;
  };
}

function tidySettings(raw) {
  const s = dict(raw);
  const d = DEFAULT_SETTINGS;
  const music = dict(s.music);
  return {
    focusMinutes: int(s.focusMinutes, LIMITS.minFocus, LIMITS.maxFocus, d.focusMinutes),
    breakMinutes: int(s.breakMinutes, LIMITS.minBreak, LIMITS.maxBreak, d.breakMinutes),
    longBreakMinutes: int(s.longBreakMinutes, LIMITS.minBreak, LIMITS.maxBreak, d.longBreakMinutes),
    longBreakEvery: int(s.longBreakEvery, 2, 12, d.longBreakEvery),
    autoStartBreak: !!s.autoStartBreak,
    blocklist: Array.isArray(s.blocklist) ? sites(s.blocklist) : DEFAULT_BLOCKLIST,
    musicSites: sites(s.musicSites),
    sky: s.sky, // upgrade() knows which ones there are, and the same goes for the sound
    music: { sound: music.sound, volume: num(music.volume, 0, 1, d.music.volume), withFocus: !!music.withFocus, duringBreaks: !!music.duringBreaks },
  };
}

function tidyHistory(raw) {
  const keep = idKeeper();
  return list(raw).filter((h) => SEED_IDS.includes(h?.species) && ['grown', 'wilted'].includes(h.status) && isTime(h.endedAt)).map((h) => {
    const minutes = int(h.minutes, LIMITS.minFocus, LIMITS.maxFocus, DEFAULT_SETTINGS.focusMinutes);
    const moves = list(h.moves).filter(isTime);
    return {
      id: keep(h.id),
      species: h.species,
      seed: Number.isFinite(h.seed) ? h.seed : 1,
      ...(POT_IDS.includes(h.pot) ? { pot: h.pot } : {}),
      startedAt: isTime(h.startedAt) ? h.startedAt : h.endedAt - minutes * 60_000,
      endedAt: h.endedAt,
      minutes,
      focusedMinutes: int(h.focusedMinutes, 0, 100_000, minutes),
      status: h.status,
      ...(Object.hasOwn(VARIANTS, h.variant) ? { variant: h.variant } : {}),
      ...(moves.length ? { moves } : {}),
    };
  });
}

/** A flower that was still growing carries on growing, and it always ends when its own time is up. */
function tidySession(raw, now) {
  const s = dict(raw);
  const focus = s.kind === 'focus';
  if (!(focus && SEED_IDS.includes(s.species)) && s.kind !== 'break') return null;
  if (!isTime(s.startedAt) || s.startedAt > now + 60_000) return null;
  const minutes = int(s.minutes, LIMITS.minFocus, LIMITS.maxFocus, DEFAULT_SETTINGS.focusMinutes);
  return {
    id: idKeeper()(s.id),
    kind: s.kind,
    minutes,
    startedAt: s.startedAt,
    endsAt: s.startedAt + minutes * 60_000,
    ...(focus ? { species: s.species, seed: Number.isFinite(s.seed) ? s.seed : 1, ...(POT_IDS.includes(s.pot) ? { pot: s.pot } : {}) } : {}),
  };
}

/** Most of the farm is looked after by normalizeFarm() every time it loads. This does the rest. */
function tidyFarm(raw) {
  const keep = idKeeper();
  return {
    ...raw,
    patch: list(raw.patch).slice(0, 100),
    animals: list(raw.animals).filter(Boolean).slice(0, 1000).map((a) => ({ ...a, id: keep(a.id) })),
    pantry: dict(raw.pantry),
    fridge: dict(raw.fridge),
    cooked: dict(raw.cooked),
    boosts: list(raw.boosts).filter((b) => recipeById(b?.recipe) && Object.hasOwn(FOOD_BOOSTS, b.kind) && b.v > 0 && b.left > 0)
      .map((b) => ({ recipe: b.recipe, kind: b.kind, v: num(b.v, 0, 500, 0), left: int(b.left, 1, MAX_BOOST_SESSIONS, 1) })),
    happy: { v: num(raw.happy?.v, 0, 100, 0), day: isDay(raw.happy?.day) ? raw.happy.day : '2020-01-01' },
    whose: dict(raw.whose),
    credit: dict(raw.credit),
  };
}

/**
 * A garden from outside, reduced to what Focus Garden knows and can trust. Parts that an older version
 * didn't have yet stay out: loadAll() fills those in, just like it does after an update.
 */
export function tidy(raw, now = Date.now()) {
  const d = dict(raw);
  const has = (key) => d[key] && typeof d[key] === 'object';
  return {
    settings: tidySettings(d.settings),
    session: tidySession(d.session, now),
    history: tidyHistory(d.history),
    cycle: int(d.cycle, 0, 100, 0),
    ...(Number.isFinite(d.coins) ? { coins: int(d.coins, 0, 1e9, 0) } : {}),
    ...(has('unlocked') ? { unlocked: { seeds: list(d.unlocked.seeds), pots: list(d.unlocked.pots) } } : {}),
    ...(has('choice') ? { choice: { seed: String(d.choice.seed), pot: String(d.choice.pot), picked: !!d.choice.picked } } : {}),
    ...(has('pets') ? { pets: { owned: list(d.pets.owned), equipped: list(d.pets.equipped), xp: dict(d.pets.xp), names: dict(d.pets.names) } } : {}),
    ...(has('decor') ? { decor: { owned: list(d.decor.owned), placed: dict(d.decor.placed) } } : {}),
    ...(has('farm') ? { farm: tidyFarm(d.farm) } : {}),
    ...(isDay(d.dew?.day) ? { dew: { day: d.dew.day, count: int(d.dew.count, 0, 100, 0) } } : {}),
    ...(typeof d.gardenSound === 'boolean' ? { gardenSound: d.gardenSound } : {}),
    welcomeDismissed: true, // whoever has a garden already knows how it works
    introSeen: true,
  };
}

// ---------- what's in a garden ----------

/** The numbers people recognise their garden by, with its newest plants and the pets that help for a picture. */
export function summary(data) {
  const g = upgrade(data);
  const grown = g.history.filter((h) => h.status === 'grown');
  return {
    plants: grown.length,
    coins: g.coins,
    pets: g.pets.owned.length,
    animals: g.farm.animals.length,
    growing: g.session?.kind === 'focus',
    latest: grown.slice(-5).map(({ species, seed, pot, variant }) => ({ species, seed, pot, variant })),
    friends: g.pets.equipped.slice(0, 2),
    empty: !g.history.length && !g.coins && !g.pets.owned.length && !g.session && !g.farm.met,
  };
}

const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** "7 plants, 365 coins and 2 pets" */
export function inWords(s) {
  const parts = [count(s.plants, 'plant'), count(s.coins, 'coin')];
  if (s.pets) parts.push(count(s.pets, 'pet'));
  if (s.animals) parts.push(count(s.animals, 'farm animal'));
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// ---------- saved files ----------

/** Is version a newer than version b? */
export const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  const i = [0, 1, 2].find((k) => (x[k] || 0) !== (y[k] || 0));
  return i !== undefined && (x[i] || 0) > (y[i] || 0);
};

/** Everything that goes into the file you can download in Settings. */
export const savedFile = (data, version) => JSON.stringify({ app: 'Focus Garden', version, exportedAt: new Date().toISOString(), ...data }, null, 2);

const NOT_OURS = 'That isn\'t a saved garden. The name of the right file starts with "focus-garden-". It\'s probably in your Downloads.';

/**
 * Open a saved garden. Files from version 1.0 on work; before 1.8 they didn't say which version made them.
 * Throws an Error with a message that's meant to be read when the file is no use.
 */
export function readSaved(text, version) {
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(text.slice(0, 200).includes('"Focus Garden"')
      ? 'Part of this file is missing. Download it from your old garden once more, then try again.'
      : NOT_OURS);
  }
  if (raw?.app !== 'Focus Garden') throw new Error(NOT_OURS);
  if (/^\d+(\.\d+){1,3}$/.test(raw.version) && newer(raw.version, version)) {
    throw new Error(`This garden was saved by Focus Garden ${raw.version}, and this is ${version}. Update this one first, then load it again.`);
  }
  const data = tidy(raw);
  const s = summary(data);
  if (s.empty) throw new Error('The garden in that file is still empty. Did you save it from your old garden, and not from this one?');
  const saved = Date.parse(raw.exportedAt);
  return { data, summary: s, savedAt: isTime(saved) ? saved : null };
}
