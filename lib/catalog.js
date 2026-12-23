// Everything you can grow, buy and unlock. Prices are in coins, earned by finishing focus sessions.

export const SEEDS = [
  { id: 'daisy', name: 'Daisy', price: 0, blurb: 'Cheerful and easy to grow.', tint: '#fff3c4' },
  { id: 'tulip', name: 'Tulip', price: 0, blurb: 'Comes in five sweet colours.', tint: '#ffdbe4' },
  { id: 'poppy', name: 'Poppy', price: 30, blurb: 'Nods off as a bud, then pops wide open.', tint: '#ffdccf' },
  { id: 'sunflower', name: 'Sunflower', price: 40, blurb: 'Always looks on the bright side.', tint: '#ffe8a3' },
  { id: 'lavender', name: 'Lavender', price: 50, blurb: 'Smells like a deep breath.', tint: '#e8defc' },
  { id: 'cactus', name: 'Cactus', price: 60, blurb: 'Spiky outside, soft inside.', tint: '#d6f0d9' },
  { id: 'fern', name: 'Fern', price: 60, blurb: 'Calm and leafy, like a library.', tint: '#d4efe0' },
  { id: 'bluebell', name: 'Bluebell', price: 70, blurb: 'Rings very softly when you finish.', tint: '#dbe6ff' },
  { id: 'succulent', name: 'Succulent', price: 80, blurb: 'Round, plump and never in a rush.', tint: '#d9f3e6' },
  { id: 'toadstool', name: 'Toadstool', price: 90, blurb: 'A tiny house for tiny thoughts.', tint: '#ffdcd6' },
  { id: 'strawberry', name: 'Strawberry', price: 100, blurb: 'Sweet berries for sweet focus.', tint: '#ffd8d8' },
  { id: 'rose', name: 'Rose', price: 120, blurb: 'Takes its time, and it shows.', tint: '#ffd9e6' },
  { id: 'bamboo', name: 'Bamboo', price: 130, blurb: 'Shoots up while you look away.', tint: '#e0f3c8' },
  { id: 'blossom', name: 'Blossom tree', price: 150, blurb: 'A tiny cherry tree in full bloom.', tint: '#fde0ea' },
  { id: 'pineapple', name: 'Pineapple', price: 170, blurb: 'Wears a crown. Earned it.', tint: '#fff0bd' },
  { id: 'lemon', name: 'Lemon tree', price: 190, blurb: 'Turns sour days sunny.', tint: '#fff8b8' },
  { id: 'flytrap', name: 'Flytrap', price: 220, blurb: 'Eats distractions for breakfast.', tint: '#e2f6cf' },
  { id: 'bonsai', name: 'Bonsai', price: 280, blurb: 'A small tree with big patience.', tint: '#dcefd6' },
  { id: 'startree', name: 'Star tree', price: 400, blurb: 'Grows real stars. Nobody knows how.', tint: '#e2dcff' },
];

export const POTS = [
  { id: 'terracotta', name: 'Terracotta', price: 0 },
  { id: 'cream', name: 'Cream', price: 0 },
  { id: 'mint', name: 'Mint', price: 30 },
  { id: 'pink', name: 'Bubblegum', price: 30 },
  { id: 'sky', name: 'Sky', price: 40 },
  { id: 'lavender', name: 'Lavender', price: 50 },
  { id: 'polka', name: 'Polka dot', price: 80 },
  { id: 'gold', name: 'Golden', price: 200 },
];

export const SEED_IDS = SEEDS.map((s) => s.id);
export const POT_IDS = POTS.map((p) => p.id);
export const seedById = (id) => SEEDS.find((s) => s.id === id);
export const potById = (id) => POTS.find((p) => p.id === id);

export const STARTER = { seeds: ['daisy', 'tulip'], pots: ['terracotta', 'cream'] };

// Coins for a finished session (one per minute, +5 for the first plant of the day, plus pet
// boosts and rare blooms) are worked out by bloomReward in game.js.

// Garden levels go up with the number of plants you've grown.
const LEVELS = [
  [0, 'Seed Sitter'],
  [3, 'Sprout Scout'],
  [8, 'Leaf Lover'],
  [15, 'Bloom Buddy'],
  [25, 'Petal Pal'],
  [40, 'Garden Keeper'],
  [60, 'Greenhouse Hero'],
  [85, 'Flower Whisperer'],
  [120, 'Master Botanist'],
];

/** How many plants it takes to reach a level (never, past the last one). */
export const levelStart = (level) => LEVELS[level - 1]?.[0] ?? Infinity;

export function levelInfo(grown) {
  let i = 0;
  while (i + 1 < LEVELS.length && grown >= LEVELS[i + 1][0]) i++;
  const [start, title] = LEVELS[i];
  const next = LEVELS[i + 1]?.[0] ?? null;
  return {
    level: i + 1,
    title,
    next,
    toNext: next === null ? 0 : next - grown,
    progress: next === null ? 1 : (grown - start) / (next - start),
  };
}

/** Plants grown before pots existed get a pot picked from their seed, so old gardens still look varied. */
export function legacyPot(seed) {
  return ['terracotta', 'cream', 'mint', 'sky'][Math.abs(seed | 0) % 4];
}
