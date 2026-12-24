// The garden's game rules: plots that keep opening as you grow, pets that boost your coins, rare
// blooms, and a sky that follows your clock. Pure functions only (no chrome.* calls), so the
// service worker and every page always agree on the numbers.

import { levelInfo, levelStart } from './catalog.js';
import { petName, squishyById } from './squishies.js';

// ---------- plots ----------

/**
 * Each plot holds six plants. There is no last plot: a new one opens for every six plants you grow (and a
 * little sooner on your first levels), so there is always room for the next one.
 */
export const PLOT_SIZE = 6;
/** How many plots are open once you have grown this many plants. Plants you dug up still count. */
export const plotsFor = (grown) => Math.max(levelInfo(grown).level, Math.floor(grown / PLOT_SIZE) + 1);
/** How many plants you need to have grown for plot number `n` (counting from 1) to open. */
export const plotOpensAt = (n) => Math.min(levelStart(n), (n - 1) * PLOT_SIZE);

/** Six plots make one part of the garden. When it's full, the next part opens beyond the fence. */
export const AREA_PLOTS = 6;
export const AREAS = [
  { id: 'meadow', name: 'Meadow' },
  { id: 'pond', name: 'Lily Pond' },
  { id: 'blossom', name: 'Blossom Hill' },
  { id: 'lavender', name: 'Lavender Field' },
  { id: 'maple', name: 'Maple Wood' },
  { id: 'snow', name: 'Snowy Hill' },
];
/** Which part of the garden a plot is in (0 is the Meadow). */
export const areaOf = (plot) => Math.floor((plot - 1) / AREA_PLOTS);
/** After the last scenery they start over: "Meadow 2", "Lily Pond 2"… */
export const areaName = (i) => AREAS[i % AREAS.length].name + (i < AREAS.length ? '' : ` ${Math.floor(i / AREAS.length) + 1}`);

/** Is this plant dug up right now? `moves` holds the times it left the garden and came back: out, in, out… */
export const isDug = (h) => (h.moves?.length || 0) % 2 === 1;

/**
 * Where every plant stands, worked out from your history. A plant takes the first free spot there was when
 * you planted it, and keeps it. Digging one up frees its spot for the next plant; the others never move.
 * @param {object[]} history
 * @param {number|null} [growingSince]  when the seed that's growing now was planted
 * @returns {(object|'growing'|null)[]} what is on each spot, in order; null is a free one
 */
export function gardenSpots(history, growingSince = null) {
  const events = [];
  for (const h of history) {
    if (h.status !== 'grown') continue;
    let at = h.startedAt ?? h.endedAt;
    events.push({ at, plant: h, arrives: true });
    (h.moves || []).forEach((t, i) => {
      at = Math.max(at, t);
      events.push({ at, plant: h, arrives: i % 2 === 1 });
    });
  }
  if (growingSince !== null) events.push({ at: growingSince, plant: 'growing', arrives: true });
  events.sort((a, b) => a.at - b.at);
  const spots = [];
  const spotOf = new Map();
  for (const { plant, arrives } of events) {
    if (arrives) {
      const free = spots.indexOf(null);
      const i = free < 0 ? spots.length : free;
      spots[i] = plant;
      spotOf.set(plant, i);
    } else {
      spots[spotOf.get(plant)] = null;
    }
  }
  return spots;
}

// ---------- pets ----------

/** How many pets can help at once: one to start, a second at level 3, a third at level 5. */
export const PET_SLOT_LEVELS = [1, 3, 5];
export const petSlotsFor = (level) => PET_SLOT_LEVELS.filter((l) => level >= l).length;

/** Pets grow by helping: every focus minute with a pet equipped is one XP for it. */
export const PET_XP = [0, 60, 180, 360, 600];
export const PET_MAX_LEVEL = PET_XP.length;

export function petLevel(xp = 0) {
  let i = 0;
  while (i + 1 < PET_XP.length && xp >= PET_XP[i + 1]) i++;
  const next = PET_XP[i + 1] ?? null;
  return {
    level: i + 1,
    next,
    toNext: next === null ? 0 : next - xp,
    progress: next === null ? 1 : (xp - PET_XP[i]) / (next - PET_XP[i]),
  };
}

/**
 * What each pet does for you. Boosts only ever change coins or the chance of a rare bloom:
 * no pet can shorten a session or unblock a site. `min` is the boost at pet level 1, `max` at 5.
 */
export const PET_BOOSTS = {
  bunny: { name: 'Hoppy Harvest', kind: 'flat', min: 2, max: 6, describe: (v) => `+${v} coins every time a plant blooms` },
  chick: { name: 'Early Bird', kind: 'morning', min: 20, max: 40, describe: (v) => `+${v}% coins for plants that bloom before noon` },
  bear: { name: 'Big Hug', kind: 'percent', min: 10, max: 30, describe: (v) => `+${v}% coins on every bloom` },
  frog: { name: 'Lucky Leap', kind: 'lucky', min: 8, max: 16, describe: (v) => `${v}% chance to double a bloom's coins` },
  cloud: { name: 'Morning Dew', kind: 'daily', min: 5, max: 15, describe: (v) => `+${v} coins on your first plant each day` },
  cat: { name: 'Night Owl', kind: 'evening', min: 20, max: 40, describe: (v) => `+${v}% coins for plants that bloom after 6 pm` },
  bee: { name: 'Pollinator', kind: 'golden', min: 3, max: 7, describe: (v) => `+${v}% chance of a Golden plant` },
  star: { name: 'Wishing Light', kind: 'rainbow', min: 1, max: 3, describe: (v) => `+${v}% chance of a Rainbow plant` },
};

export function boostValue(id, level = 1) {
  const b = PET_BOOSTS[id];
  if (!b) return 0;
  const t = (Math.min(PET_MAX_LEVEL, Math.max(1, level)) - 1) / (PET_MAX_LEVEL - 1);
  return Math.round(b.min + (b.max - b.min) * t);
}

export const boostText = (id, level = 1) => PET_BOOSTS[id]?.describe(boostValue(id, level)) || '';

/** The equipped pets with their levels, the shape bloomReward wants. */
export const helpersOf = (pets) => pets.equipped.map((id) => ({ id, name: petName(pets, id), level: petLevel(pets.xp[id] || 0).level }));

/** Every equipped pet earns XP for a finished session. Returns the new pets and who levelled up. */
export function addPetXp(pets, minutes, faster = 0) {
  const gain = Math.round(minutes * (1 + faster / 100));
  const xp = { ...pets.xp };
  const ups = [];
  for (const id of pets.equipped) {
    const before = petLevel(xp[id] || 0).level;
    xp[id] = (xp[id] || 0) + gain;
    const after = petLevel(xp[id]).level;
    if (after > before) ups.push({ id, level: after });
  }
  return { pets: { ...pets, xp }, ups };
}

// ---------- rare blooms ----------

/** Chances are percentages. Moonlit plants only appear at night. */
export const VARIANTS = {
  rainbow: { name: 'Rainbow', mult: 3, chance: 1 },
  golden: { name: 'Golden', mult: 2, chance: 4 },
  moonlit: { name: 'Moonlit', mult: 1.5, chance: 20 },
};

// ---------- sky ----------

export const SKY_PREFS = ['clock', 'day', 'night'];

/** The sky by the local clock: dawn 5–7, day 7–17:30, dusk 17:30–19:30, night the rest. */
export function skyPhase(date = new Date(), pref = 'clock') {
  if (pref === 'day' || pref === 'night') return pref;
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 17.5) return 'day';
  if (h >= 17.5 && h < 19.5) return 'dusk';
  return 'night';
}

/** How far the sun (or, at night, the moon) is along its arc: 0 rising on the left, 1 setting. */
export function skyArc(date = new Date(), pref = 'clock') {
  if (pref === 'day' || pref === 'night') return 0.62;
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 19.5) return (h - 5) / 14.5;
  return ((h - 19.5 + 24) % 24) / 9.5;
}

// ---------- coins for a bloom ----------

/**
 * Coins for a plant that just bloomed, with the line-by-line breakdown the popup shows.
 * @param {object} o
 * @param {number} o.minutes      length of the focus session
 * @param {boolean} o.firstToday  first plant of the day
 * @param {{id: string, name?: string, level: number}[]} [o.pets]  pets that were equipped
 * @param {{kind: string, v: number, label: string}[]} [o.food]  food boosts from the kitchen
 * @param {{name: string, percent: number}} [o.mood]  how happy the garden is
 * @param {Date} [o.date]         when it bloomed (for the morning, evening and night bonuses)
 * @param {() => number} [o.rand] random numbers in [0, 1); tests pass their own
 * @returns {{coins: number, lines: {label: string, amount: string, pet?: string}[], variant: string|null, lucky: boolean}}
 */
export function bloomReward({ minutes, firstToday, pets = [], food = [], mood = null, date = new Date(), rand = Math.random }) {
  const lines = [];
  const boost = (kind) => {
    const p = pets.find((x) => PET_BOOSTS[x.id]?.kind === kind);
    return p ? { id: p.id, v: boostValue(p.id, p.level), label: `${p.name || squishyById(p.id)?.name || p.id} · ${PET_BOOSTS[p.id].name}` } : null;
  };

  let coins = minutes;
  lines.push({ label: `${minutes} min of focus`, amount: `+${minutes}` });
  if (firstToday) {
    coins += 5;
    lines.push({ label: 'First plant today', amount: '+5' });
    const dew = boost('daily');
    if (dew) {
      coins += dew.v;
      lines.push({ label: dew.label, amount: `+${dew.v}`, pet: dew.id });
    }
  }
  const flat = boost('flat');
  if (flat) {
    coins += flat.v;
    lines.push({ label: flat.label, amount: `+${flat.v}`, pet: flat.id });
  }

  const snack = (kind) => food.find((x) => x.kind === kind);
  const treat = snack('flat');
  if (treat) {
    coins += treat.v;
    lines.push({ label: treat.label, amount: `+${treat.v}`, food: true });
  }

  const hour = date.getHours();
  let percent = 0;
  if (snack('percent')) {
    percent += snack('percent').v;
    lines.push({ label: snack('percent').label, amount: `+${snack('percent').v}%`, food: true });
  }
  if (mood?.percent) {
    percent += mood.percent;
    lines.push({ label: `${mood.name} garden`, amount: `+${mood.percent}%`, food: true });
  }
  for (const kind of ['percent', 'morning', 'evening']) {
    const b = boost(kind);
    if (!b || (kind === 'morning' && hour >= 12) || (kind === 'evening' && hour < 18)) continue;
    percent += b.v;
    lines.push({ label: b.label, amount: `+${b.v}%`, pet: b.id });
  }
  if (percent) coins = Math.round(coins * (1 + percent / 100));

  const chance = {
    rainbow: VARIANTS.rainbow.chance + (boost('rainbow')?.v || 0) + (snack('rainbow')?.v || 0),
    golden: VARIANTS.golden.chance + (boost('golden')?.v || 0) + (snack('golden')?.v || 0),
    moonlit: skyPhase(date) === 'night' ? VARIANTS.moonlit.chance : 0,
  };
  let roll = rand() * 100;
  let variant = null;
  for (const id of ['rainbow', 'golden', 'moonlit']) {
    if (roll < chance[id]) {
      variant = id;
      break;
    }
    roll -= chance[id];
  }
  if (variant) {
    coins = Math.round(coins * VARIANTS[variant].mult);
    lines.push({ label: `${VARIANTS[variant].name} plant`, amount: `×${VARIANTS[variant].mult}` });
  }

  const luck = boost('lucky');
  const lucky = !!luck && rand() * 100 < luck.v;
  if (lucky) {
    coins *= 2;
    lines.push({ label: luck.label, amount: '×2', pet: luck.id });
  }
  return { coins, lines, variant, lucky };
}

// ---------- dewdrops ----------

/**
 * Between sessions, dewdrops sometimes appear on your plants. Tap one for a coin, up to five a
 * day. They never appear while a seed is growing, so they can't pull you away from focusing.
 */
export const DEW_PER_DAY = 5;
export const dewLeft = (dew, today) => (dew?.day === today ? Math.max(0, DEW_PER_DAY - (dew.count || 0)) : DEW_PER_DAY);
