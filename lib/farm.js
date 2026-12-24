// The farm and the kitchen: crops, animals, recipes, food boosts and how happy the garden is.
// Pure rules only (no chrome.* calls), so the service worker and the pages share the same numbers.
//
// The three places feed each other: flowers bring honey for the kitchen, the farm brings the other
// ingredients, cooking leaves compost for the farm, and eating makes the garden happier.
//
// Everything here runs on focus minutes: crops ripen and animals grow up when you finish a focus
// session. The farm stays open while you focus, so you can plant crops next to your flower and let them
// grow together. Only the cooking game waits for your break, so it can't pull you off task.

/** Flowers come first: the farm and kitchen open at garden level 2 (after three plants). */
export const FARM_LEVEL = 2;

const sum = (list, fn) => list.reduce((t, x) => t + fn(x), 0);
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));

// ---------- crops ----------

/** price: coins per seed. minutes: focus minutes until it's ripe. gives: how many you harvest. */
export const CROPS = [
  { id: 'carrot', name: 'Carrot', price: 0, minutes: 15, gives: 2, level: 2 },
  { id: 'lettuce', name: 'Lettuce', price: 2, minutes: 15, gives: 2, level: 2 },
  { id: 'wheat', name: 'Wheat', price: 2, minutes: 25, gives: 3, level: 2 },
  { id: 'tomato', name: 'Tomato', price: 3, minutes: 25, gives: 3, level: 2 },
  { id: 'potato', name: 'Potato', price: 3, minutes: 25, gives: 3, level: 3 },
  { id: 'rice', name: 'Rice', price: 3, minutes: 30, gives: 3, level: 3 },
  { id: 'strawberry', name: 'Strawberries', price: 4, minutes: 40, gives: 3, level: 3 },
  { id: 'corn', name: 'Corn', price: 4, minutes: 40, gives: 3, level: 4 },
  { id: 'mushroom', name: 'Mushroom', price: 5, minutes: 40, gives: 3, level: 4 },
  { id: 'blueberry', name: 'Blueberries', price: 5, minutes: 50, gives: 4, level: 4 },
  { id: 'pumpkin', name: 'Pumpkin', price: 7, minutes: 75, gives: 2, level: 5 },
  { id: 'cocoa', name: 'Cocoa', price: 8, minutes: 75, gives: 4, level: 5 },
];
export const cropById = (id) => CROPS.find((c) => c.id === id);

/** Soil tiles: four when the farm opens, two more with each garden level, up to twelve. */
export const MAX_TILES = 12;
export const tilesFor = (level) => (level < FARM_LEVEL ? 0 : Math.min(MAX_TILES, 4 + (level - FARM_LEVEL) * 2));

// ---------- animals ----------

/**
 * grow: focus minutes until a baby is grown up. every: focus minutes per product.
 * Grown animals make `product` for as long as you keep them, or can go to the kitchen for `meat`.
 */
export const ANIMALS = [
  { id: 'chicken', name: 'Chicken', baby: 'Chick', price: 30, level: 2, grow: 50, every: 25, product: 'egg', meat: 'chicken' },
  { id: 'fish', name: 'Pond fish', baby: 'Tiny fish', price: 35, level: 2, grow: 50, every: 25, product: 'seaweed', meat: 'fish' },
  { id: 'cow', name: 'Cow', baby: 'Calf', price: 80, level: 3, grow: 75, every: 25, product: 'milk', meat: 'beef' },
  { id: 'sheep', name: 'Sheep', baby: 'Lamb', price: 65, level: 3, grow: 75, every: 40, product: 'cheese', meat: 'lamb' },
  { id: 'pig', name: 'Pig', baby: 'Piglet', price: 70, level: 4, grow: 75, every: 50, product: 'truffle', meat: 'bacon' },
];
export const animalById = (id) => ANIMALS.find((a) => a.id === id);

export const MEAT_PER_ANIMAL = 3;
export const MAX_WAITING = 6; // products an animal holds until you collect them
export const MAX_FARM_PETS = 3; // animals that can live on the garden lawn
export const barnFor = (level) => (level < FARM_LEVEL ? 0 : Math.min(8, 2 + (level - FARM_LEVEL)));

export const isGrown = (a) => a.age >= animalById(a.kind).grow;

export const NAMES = ['Nugget', 'Waffles', 'Pudding', 'Biscuit', 'Mochi', 'Button', 'Clover', 'Peanut', 'Dumpling', 'Pickle', 'Marble', 'Toffee',
  'Bubbles', 'Noodle', 'Maple', 'Pepper', 'Tofu', 'Sprinkle', 'Olive', 'Pancake', 'Bean', 'Cocoa', 'Muffin', 'Poppy'];

export const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);

// ---------- ingredients ----------

export const INGREDIENTS = {
  ...Object.fromEntries(CROPS.map((c) => [c.id, { name: c.name, from: 'Grow it on your farm' }])),
  honey: { name: 'Honey', from: 'Bees make it when a flower blooms in your garden' },
  egg: { name: 'Egg', from: 'Chickens lay these' },
  milk: { name: 'Milk', from: 'Cows make this' },
  cheese: { name: 'Cheese', from: 'From sheep’s milk' },
  truffle: { name: 'Truffle', from: 'Pigs sniff these out' },
  seaweed: { name: 'Seaweed', from: 'Pond fish bring this up' },
  chicken: { name: 'Chicken', from: 'Send a grown chicken to the kitchen' },
  fish: { name: 'Fish', from: 'Send a grown fish to the kitchen' },
  beef: { name: 'Beef', from: 'Send a grown cow to the kitchen' },
  lamb: { name: 'Lamb', from: 'Send a grown sheep to the kitchen' },
  bacon: { name: 'Bacon', from: 'Send a grown pig to the kitchen' },
};

// ---------- food boosts ----------

/** Like pet boosts, food only changes the game's rewards: never your timer or your block list. */
export const FOOD_BOOSTS = {
  percent: { name: 'Coin boost', describe: (v) => `+${v}% coins` },
  flat: { name: 'Pocket money', describe: (v) => `+${v} coins per bloom` },
  golden: { name: 'Golden glow', describe: (v) => `+${v}% chance of a Golden plant` },
  rainbow: { name: 'Rainbow luck', describe: (v) => `+${v}% chance of a Rainbow plant` },
  grow: { name: 'Super soil', describe: (v) => `Crops grow ${v}% faster` },
  harvest: { name: 'Big harvest', describe: (v) => `+${v} from every crop` },
  produce: { name: 'Happy animals', describe: (v) => `Animals work ${v}% faster` },
  petxp: { name: 'Pet treats', describe: (v) => `Pets learn ${v}% faster` },
};
export const foodBoostText = (kind, v) => FOOD_BOOSTS[kind]?.describe(v) || '';
export const MAX_BOOSTS = 3;
export const MAX_BOOST_SESSIONS = 6;

// ---------- recipes ----------

/**
 * steps: which cooking mini-games it takes (chop, mix, stir, heat), in order.
 * boost: what eating it does; it lasts one focus session per star. happy: how much it cheers up the garden.
 */
export const RECIPES = [
  { id: 'toast', name: 'Sunny Egg Toast', needs: { wheat: 1, egg: 1 }, steps: ['heat', 'mix'], boost: ['flat', 4], happy: 8 },
  { id: 'blossomtea', name: 'Blossom Tea', needs: { honey: 1 }, steps: ['heat', 'stir'], boost: ['petxp', 40], happy: 7 },
  { id: 'salad', name: 'Garden Salad', needs: { lettuce: 1, tomato: 1, carrot: 1 }, steps: ['chop', 'mix'], boost: ['grow', 30], happy: 8 },
  { id: 'fries', name: 'Happy Fries', needs: { potato: 2 }, steps: ['chop', 'heat'], boost: ['flat', 5], happy: 9 },
  { id: 'onigiri', name: 'Onigiri Pal', needs: { rice: 1, seaweed: 1 }, steps: ['stir', 'mix'], boost: ['percent', 10], happy: 9 },
  { id: 'popcorn', name: 'Pop-Pop Corn', needs: { corn: 1 }, steps: ['heat', 'mix'], boost: ['petxp', 50], happy: 9 },
  { id: 'carrotsoup', name: 'Cozy Carrot Soup', needs: { carrot: 2, milk: 1 }, steps: ['chop', 'stir'], boost: ['grow', 40], happy: 10 },
  { id: 'grilledcheese', name: 'Melty Grilled Cheese', needs: { wheat: 1, cheese: 1 }, steps: ['mix', 'heat'], boost: ['percent', 12], happy: 10 },
  { id: 'smoothie', name: 'Berry Smoothie', needs: { strawberry: 1, blueberry: 1, milk: 1 }, steps: ['mix', 'stir'], boost: ['harvest', 1], happy: 11 },
  { id: 'hotcocoa', name: 'Hot Cocoa', needs: { cocoa: 1, milk: 1 }, steps: ['heat', 'stir'], boost: ['petxp', 75], happy: 12 },
  { id: 'honeycake', name: 'Busy Bee Cake', needs: { honey: 2, wheat: 1, egg: 1 }, steps: ['stir', 'mix', 'heat'], boost: ['golden', 5], happy: 14 },
  { id: 'pancakes', name: 'Fluffy Pancakes', needs: { wheat: 1, egg: 1, milk: 1 }, steps: ['stir', 'heat'], boost: ['percent', 15], happy: 12 },
  { id: 'baconeggs', name: 'Bacon and Eggs', needs: { bacon: 1, egg: 1 }, steps: ['heat', 'mix'], boost: ['flat', 9], happy: 12 },
  { id: 'omurice', name: 'Sleepy Omurice', needs: { egg: 1, rice: 1, tomato: 1 }, steps: ['stir', 'heat'], boost: ['produce', 40], happy: 12 },
  { id: 'cookies', name: 'Choco Cookies', needs: { cocoa: 1, wheat: 1, egg: 1 }, steps: ['stir', 'mix', 'heat'], boost: ['petxp', 100], happy: 13 },
  { id: 'muffins', name: 'Blueberry Muffin', needs: { blueberry: 1, wheat: 1, milk: 1 }, steps: ['stir', 'mix', 'heat'], boost: ['harvest', 1], happy: 13 },
  { id: 'pizza', name: 'Smiley Pizza', needs: { wheat: 1, tomato: 1, cheese: 1 }, steps: ['stir', 'mix', 'heat'], boost: ['percent', 20], happy: 14 },
  { id: 'tacos', name: 'Taco Buddy', needs: { corn: 1, beef: 1, tomato: 1 }, steps: ['chop', 'heat', 'mix'], boost: ['flat', 12], happy: 14 },
  { id: 'burger', name: 'Chubby Burger', needs: { wheat: 1, beef: 1, lettuce: 1 }, steps: ['chop', 'heat', 'mix'], boost: ['percent', 22], happy: 15 },
  { id: 'roast', name: 'Roast Chicken', needs: { chicken: 1, potato: 1 }, steps: ['chop', 'heat'], boost: ['produce', 60], happy: 14 },
  { id: 'curry', name: 'Teddy Curry', needs: { chicken: 1, rice: 1, carrot: 1 }, steps: ['chop', 'stir', 'heat'], boost: ['grow', 75], happy: 15 },
  { id: 'ramen', name: 'Midnight Ramen', needs: { wheat: 1, egg: 1, bacon: 1, seaweed: 1 }, steps: ['chop', 'heat', 'mix'], boost: ['percent', 25], happy: 16 },
  { id: 'sushi', name: 'Sushi Friends', needs: { rice: 1, fish: 1, seaweed: 1 }, steps: ['stir', 'chop', 'mix'], boost: ['golden', 6], happy: 15 },
  { id: 'risotto', name: 'Mushroom Risotto', needs: { rice: 1, mushroom: 1, cheese: 1 }, steps: ['chop', 'stir', 'heat'], boost: ['golden', 5], happy: 14 },
  { id: 'stew', name: 'Shepherd’s Stew', needs: { lamb: 1, carrot: 1, potato: 1 }, steps: ['chop', 'stir', 'heat'], boost: ['produce', 75], happy: 15 },
  { id: 'steak', name: 'Steak Dinner', needs: { beef: 1, potato: 1, mushroom: 1 }, steps: ['chop', 'heat'], boost: ['flat', 15], happy: 15 },
  { id: 'carrotcake', name: 'Bunny Carrot Cake', needs: { carrot: 2, wheat: 1, egg: 1 }, steps: ['chop', 'stir', 'heat'], boost: ['rainbow', 2], happy: 16 },
  { id: 'pumpkinpie', name: 'Pumpkin Pie', needs: { pumpkin: 1, wheat: 1, egg: 1 }, steps: ['chop', 'stir', 'heat'], boost: ['golden', 8], happy: 17 },
  { id: 'pasta', name: 'Truffle Pasta', needs: { truffle: 1, wheat: 1, mushroom: 1 }, steps: ['chop', 'heat', 'stir'], boost: ['rainbow', 3], happy: 18 },
  { id: 'shortcake', name: 'Strawberry Shortcake', needs: { strawberry: 2, wheat: 1, egg: 1, milk: 1 }, steps: ['stir', 'heat', 'mix'], boost: ['rainbow', 4], happy: 20 },
];
export const recipeById = (id) => RECIPES.find((r) => r.id === id);
export const canCook = (recipe, pantry) => Object.entries(recipe.needs).every(([id, n]) => (pantry[id] || 0) >= n);

/** The first ingredient a recipe is still short of, or null when you can cook it. */
export const missingFor = (recipe, pantry) => Object.keys(recipe.needs).find((id) => (pantry[id] || 0) < recipe.needs[id]) || null;

/** Turn mini-game scores (0..1 each) into one to three stars. */
export function starsFor(scores) {
  if (!scores.length) return 1;
  const avg = sum(scores, (s) => s) / scores.length;
  return avg >= 0.78 ? 3 : avg >= 0.48 ? 2 : 1;
}
export const happyFrom = (recipe, stars) => recipe.happy + (stars - 1) * 4;

// ---------- how happy the garden is ----------

export const HAPPY_FADE = 8; // points a day
export const MOODS = [
  { at: 0, name: 'Calm', percent: 0 },
  { at: 25, name: 'Cheerful', percent: 5 },
  { at: 50, name: 'Happy', percent: 10 },
  { at: 80, name: 'Overjoyed', percent: 15 },
];

/** Happiness fades a little each day and never goes below zero. Nothing bad happens when it's low. */
export function happyNow(happy, today) {
  if (!happy?.v) return 0;
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${happy.day}T12:00:00`)) / 86_400_000);
  return Math.max(0, Math.min(100, happy.v - Math.max(0, days || 0) * HAPPY_FADE));
}
export function moodFor(v) {
  let i = 0;
  while (i + 1 < MOODS.length && v >= MOODS[i + 1].at) i++;
  return { ...MOODS[i], index: i, next: MOODS[i + 1] || null };
}

// ---------- the farm in storage ----------

/**
 * patch: [null | { crop, min, bonus, rich, at }]   min: focus minutes grown so far; rich: planted with
 *   compost; at: when it was planted
 * animals: [{ id, kind, name, age, work, waiting, pet }]
 * pantry: { ingredient: n }   fridge: { 'recipe:stars': n }   cooked: { recipe: best stars }
 * boosts: [{ recipe, kind, v, left }]   happy: { v, day }   compost: scoops saved from cooking
 * met: true once an animal has moved in. A new farm is empty, and the first chick is free.
 * whose: { meat: [names] }   who the meat in the pantry came from, one name for each piece
 * credit: { 'recipe:stars': [names] }   who the dishes in the fridge are courtesy of
 */
export function newFarm() {
  return {
    patch: [],
    animals: [],
    pantry: { wheat: 1, egg: 1 },
    fridge: {},
    cooked: {},
    boosts: [],
    happy: { v: 0, day: '2020-01-01' },
    compost: 0,
    met: false,
    whose: {},
    credit: {},
  };
}

const counts = (obj, ok) => Object.fromEntries(Object.entries(obj || {}).filter(([k, n]) => ok(k) && Number.isFinite(n) && n > 0).map(([k, n]) => [k, Math.floor(n)]));

const names = (obj, ok) => Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => ok(k) && Array.isArray(v) && v.length).map(([k, v]) => [k, v.map((n) => String(n).slice(0, 40))]));

/** Fill in anything missing and drop anything this version doesn't know. */
export function normalizeFarm(raw, level) {
  const src = { ...newFarm(), ...(raw || {}) };
  const tiles = tilesFor(level);
  const old = Array.isArray(src.patch) ? src.patch : [];
  const size = Math.max(tiles, old.findLastIndex((t) => t) + 1);
  return {
    patch: Array.from({ length: size }, (_, i) => (old[i] && cropById(old[i].crop) ? { crop: old[i].crop, min: Number(old[i].min) || 0, bonus: Number(old[i].bonus) || 0, rich: !!old[i].rich, at: Number(old[i].at) || 0 } : null)),
    animals: (Array.isArray(src.animals) ? src.animals : []).filter((a) => animalById(a?.kind)).map((a) => ({
      id: String(a.id), kind: a.kind, name: cleanName(a.name) || animalById(a.kind).name,
      age: Number(a.age) || 0, work: Number(a.work) || 0, waiting: clampInt(a.waiting, 0, MAX_WAITING), pet: !!a.pet,
    })),
    pantry: counts(src.pantry, (k) => k in INGREDIENTS),
    fridge: counts(src.fridge, (k) => /^\w+:[123]$/.test(k) && recipeById(k.split(':')[0])),
    cooked: counts(src.cooked, (k) => recipeById(k)),
    boosts: (Array.isArray(src.boosts) ? src.boosts : []).filter((b) => FOOD_BOOSTS[b?.kind] && b.left > 0).slice(0, MAX_BOOSTS),
    happy: Number.isFinite(src.happy?.v) ? src.happy : newFarm().happy,
    compost: clampInt(src.compost, 0, MAX_COMPOST),
    met: !!src.met || src.animals?.length > 0,
    whose: names(src.whose, (k) => ANIMALS.some((a) => a.meat === k)),
    credit: names(src.credit, (k) => recipeById(k.split(':')[0])),
  };
}

/** Your very first chick is free, so an empty farm can always get going. */
export const animalPrice = (farm, kind) => (kind === 'chicken' && !farm.met ? 0 : animalById(kind).price);

export const MAX_COMPOST = 12;

export const isRipe = (t) => !!t && t.min >= cropById(t.crop).minutes;
export const boostOf = (farm, kind) => farm.boosts.find((b) => b.kind === kind)?.v || 0;

// ---------- while you focus ----------

/** Minutes until the running session ends, rounded up so it never says 0. */
export const minutesLeft = (session, now) => Math.max(1, Math.ceil((session.endsAt - now) / 60_000));

/** The one thing that has to wait for your break, and when to come back for it. */
export const cookingWaits = (session, now) => {
  const n = minutesLeft(session, now);
  return `Cooking waits while you focus. Come back when your focus session is over, in ${n} minute${n === 1 ? '' : 's'}!`;
};

/**
 * How a planted tile looks right now. Crops only really grow when the session is finished, but while your
 * flower grows you can watch them grow with it: each one reaches its new size just as the flower blooms.
 * min: focus minutes so far. left: minutes still to wait. after: how many of those are left once this
 * session is over (0: it will be ripe by then).
 */
export function cropLook(farm, t, session, now) {
  const { minutes } = cropById(t.crop);
  if (session?.kind !== 'focus' || isRipe(t)) {
    const left = Math.max(0, Math.ceil(minutes - t.min));
    return { min: t.min, left, after: left };
  }
  const goal = Math.min(minutes, t.min + session.minutes * (1 + boostOf(farm, 'grow') / 100));
  const from = Math.max(session.startedAt, t.at || 0); // seeds planted halfway through still get the whole session
  const p = Math.min(1, Math.max(0, (now - from) / Math.max(1, session.endsAt - from)));
  const min = t.min + (goal - t.min) * p;
  const after = Math.ceil(minutes - goal);
  return { min, left: after ? Math.ceil(minutes - min) : minutesLeft(session, now), after };
}

// ---------- actions (each changes the farm it's given, and throws with a friendly reason if it can't) ----------

const need = (ok, why) => { if (!ok) throw new Error(why); };
const add = (map, id, n) => { map[id] = (map[id] || 0) + n; if (map[id] <= 0) delete map[id]; };

/** Plant one tile, or every empty tile when `tile` is null. Returns what it cost. */
export function plantCrop(farm, { tile = null, crop: id }, { coins, level, now = 0 }) {
  const crop = cropById(id);
  need(crop, 'That seed does not exist.');
  need(level >= crop.level, `${crop.name} seeds open at garden level ${crop.level}.`);
  let spots;
  if (tile === null) {
    spots = farm.patch.map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
    need(spots.length, 'Every spot is planted already.');
    if (crop.price) spots = spots.slice(0, Math.floor(coins / crop.price));
  } else {
    need(Number.isInteger(tile) && tile >= 0 && tile < farm.patch.length, 'That spot is not open yet.');
    need(!farm.patch[tile], 'Something is already growing there.');
    spots = [tile];
  }
  const cost = crop.price * spots.length;
  need(spots.length && coins >= cost, `You need ${crop.price - coins} more coin${crop.price - coins === 1 ? '' : 's'} for ${crop.name.toLowerCase()} seeds.`);
  let rich = 0; // compost from the kitchen goes in with the seeds: one more to harvest
  for (const i of spots) {
    const scoop = farm.compost > 0;
    if (scoop) { farm.compost -= 1; rich += 1; }
    farm.patch[i] = { crop: id, min: 0, bonus: 0, rich: scoop, at: now };
  }
  return { cost, planted: spots.length, rich };
}

/** The shovel takes out a crop you don't want. If it hasn't grown at all yet, you get what the seed cost back. */
export function digCrop(farm, { tile }) {
  const t = farm.patch[tile];
  need(t, 'There is nothing to dig up there.');
  need(!isRipe(t), 'That one is ripe. Pick it instead!');
  farm.patch[tile] = null;
  if (t.min) return { crop: t.crop, back: 0 };
  if (t.rich) farm.compost = Math.min(MAX_COMPOST, farm.compost + 1);
  const { price } = cropById(t.crop);
  return { crop: t.crop, back: price, cost: -price };
}

/** Pick one ripe crop, or all of them when `tile` is null. Returns { got: { crop: n } }. */
export function harvest(farm, { tile = null }) {
  const spots = tile === null ? farm.patch.map((t, i) => (isRipe(t) ? i : -1)).filter((i) => i >= 0) : [tile];
  need(spots.length && spots.every((i) => isRipe(farm.patch[i])), 'Nothing is ripe there yet. Crops grow while you focus.');
  const got = {};
  const was = spots.map((i) => ({ tile: i, crop: farm.patch[i].crop })); // so you can plant the same again
  for (const i of spots) {
    const t = farm.patch[i];
    const n = cropById(t.crop).gives + t.bonus + (t.rich ? 1 : 0);
    add(got, t.crop, n);
    add(farm.pantry, t.crop, n);
    farm.patch[i] = null;
  }
  return { got, was };
}

/** Pick everything that's ripe and collect everything the animals made, in one go. */
export function gather(farm) {
  const ripe = farm.patch.some(isRipe) ? harvest(farm, {}) : { got: {}, was: [] };
  const made = farm.animals.some((a) => a.waiting) ? collect(farm, {}) : { got: {} };
  const got = { ...ripe.got };
  for (const [k, n] of Object.entries(made.got)) add(got, k, n);
  need(Object.keys(got).length, 'Nothing is ready yet. Everything here grows while you focus.');
  return { got, was: ripe.was };
}

/** Plant what you just harvested all over again, as far as your coins go. `was` comes from `harvest`. */
export function plantAgain(farm, { was }, { coins, level, now = 0 }) {
  let [cost, planted, rich] = [0, 0, 0];
  for (const { tile, crop } of was) {
    const { price, level: opens } = cropById(crop);
    if (farm.patch[tile] !== null || opens > level || coins - cost < price) continue;
    const r = plantCrop(farm, { tile, crop }, { coins: coins - cost, level, now });
    cost += r.cost;
    rich += r.rich;
    planted += 1;
  }
  need(planted, 'Those seeds cost a few more coins than you have.');
  return { cost, planted, rich };
}

export function buyAnimal(farm, { kind }, { coins, level, id, rand = Math.random }) {
  const a = animalById(kind);
  need(a, 'That animal does not exist.');
  need(level >= a.level, `${a.name} moves in at garden level ${a.level}.`);
  need(farm.animals.length < barnFor(level), 'The barnyard is full. Level up for more room.');
  const price = animalPrice(farm, kind);
  need(coins >= price, `You need ${price - coins} more coins.`);
  const free = NAMES.filter((n) => !farm.animals.some((x) => x.name === n));
  const animal = { id, kind, name: (!farm.met && 'Nugget') || free[Math.floor(rand() * free.length)] || a.name, age: 0, work: 0, waiting: 0, pet: false };
  farm.animals.push(animal);
  farm.met = true;
  return { cost: price, animal };
}

const findAnimal = (farm, id) => {
  const a = farm.animals.find((x) => x.id === id);
  need(a, 'That animal has moved out.');
  return a;
};

/** Collect what one animal made, or what all of them made when `id` is null. */
export function collect(farm, { id = null }) {
  const list = (id === null ? farm.animals : [findAnimal(farm, id)]).filter((a) => a.waiting > 0);
  need(list.length, 'Nothing to collect yet. Animals work while you focus.');
  const got = {};
  for (const a of list) {
    const { product } = animalById(a.kind);
    add(got, product, a.waiting);
    add(farm.pantry, product, a.waiting);
    a.waiting = 0;
  }
  return { got };
}

/** Pets live on the garden lawn, make 25% more, and can't be sent to the kitchen. */
export function keepAsPet(farm, { id, on }) {
  const a = findAnimal(farm, id);
  if (on && !a.pet) need(farm.animals.filter((x) => x.pet).length < MAX_FARM_PETS, `You can keep ${MAX_FARM_PETS} farm animals as pets. Move one back to the barnyard first.`);
  a.pet = !!on;
  return { animal: a };
}

export function renameAnimal(farm, { id, name }) {
  const a = findAnimal(farm, id);
  need(cleanName(name), 'Give it a name with at least one letter.');
  a.name = cleanName(name);
  return { animal: a };
}

/** Send a grown animal to the kitchen. It leaves for good; anything it made is kept. */
export function toKitchen(farm, { id }) {
  const a = findAnimal(farm, id);
  const info = animalById(a.kind);
  need(!a.pet, `${a.name} is your pet. Pets never go to the kitchen.`);
  need(isGrown(a), `Patience! ${a.name} is still growing.`);
  const got = {};
  add(got, info.meat, MEAT_PER_ANIMAL);
  if (a.waiting) add(got, info.product, a.waiting);
  for (const [k, n] of Object.entries(got)) add(farm.pantry, k, n);
  (farm.whose[info.meat] ||= []).push(...Array(MEAT_PER_ANIMAL).fill(a.name));
  farm.animals = farm.animals.filter((x) => x !== a);
  return { got, name: a.name };
}

/** The animal a recipe has meat from, if any. */
export const starOf = (recipe) => ANIMALS.find((a) => recipe.needs[a.meat]);
/** Whose name comes next on one of the lists of names above. '' if it's from before anybody kept track. */
const nextName = (lists, key) => {
  const name = lists[key]?.shift() || '';
  if (!lists[key]?.length) delete lists[key];
  return name;
};

export function cook(farm, { recipe: id, stars }) {
  const r = recipeById(id);
  need(r, 'That recipe does not exist.');
  need(canCook(r, farm.pantry), `You're missing something for ${r.name}.`);
  const s = clampInt(stars, 1, 3);
  for (const [k, n] of Object.entries(r.needs)) add(farm.pantry, k, -n);
  add(farm.fridge, `${id}:${s}`, 1);
  const { meat } = starOf(r) || {};
  const thanks = meat ? nextName(farm.whose, meat) : '';
  if (thanks) (farm.credit[`${id}:${s}`] ||= []).push(thanks);
  const first = !farm.cooked[id];
  farm.cooked[id] = Math.max(farm.cooked[id] || 0, s);
  const compost = farm.compost < MAX_COMPOST ? 1 : 0; // the peelings go back to the farm
  farm.compost += compost;
  return { stars: s, first, compost, thanks };
}

export function eat(farm, { recipe: id, stars }, { today }) {
  const r = recipeById(id);
  const key = `${id}:${stars}`;
  need(r && farm.fridge[key], 'That one is all gone.');
  const [kind, v] = r.boost;
  const has = farm.boosts.find((b) => b.kind === kind);
  if (has) {
    // The same kind of boost again: keep the stronger one and add the time.
    if (v >= has.v) Object.assign(has, { v, recipe: id });
    has.left = Math.min(MAX_BOOST_SESSIONS, has.left + stars);
  } else {
    need(farm.boosts.length < MAX_BOOSTS, `So full! ${MAX_BOOSTS} food boosts at a time. Finish a focus session first.`);
    farm.boosts.push({ recipe: id, kind, v, left: stars });
  }
  add(farm.fridge, key, -1);
  const thanks = nextName(farm.credit, key);
  const before = happyNow(farm.happy, today);
  farm.happy = { v: Math.min(100, before + happyFrom(r, stars)), day: today };
  return { before, after: farm.happy.v, kind, v, left: farm.boosts.find((b) => b.kind === kind).left, thanks };
}

/** A focus session finished: crops ripen, animals grow and work, and food boosts use up one session. */
export function growFarm(farm, minutes) {
  const speed = 1 + boostOf(farm, 'grow') / 100;
  const extra = boostOf(farm, 'harvest');
  const work = 1 + boostOf(farm, 'produce') / 100;
  let ripe = 0;
  let made = 0;
  const grownUp = [];
  for (const t of farm.patch) {
    if (!t) continue;
    const was = isRipe(t);
    if (!was) {
      t.min += minutes * speed;
      t.bonus = Math.max(t.bonus, extra);
      if (isRipe(t)) ripe++;
    }
  }
  for (const a of farm.animals) {
    const info = animalById(a.kind);
    const wasBaby = !isGrown(a);
    a.age += minutes;
    if (!isGrown(a)) continue;
    if (wasBaby) grownUp.push(a.name);
    const mins = wasBaby ? a.age - info.grow : minutes;
    a.work += mins * work * (a.pet ? 1.25 : 1);
    const n = Math.min(MAX_WAITING - a.waiting, Math.floor(a.work / info.every));
    a.work %= info.every;
    a.waiting += n;
    made += n;
  }
  add(farm.pantry, 'honey', 1); // the flower you just grew fed the bees
  for (const b of farm.boosts) b.left -= 1;
  farm.boosts = farm.boosts.filter((b) => b.left > 0);
  return { ripe, made, grownUp, honey: 1 };
}
