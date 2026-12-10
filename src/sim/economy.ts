import { ITEMS, itemCategory, itemTier } from "./loot";

/**
 * Gold is a physical thing you carry or stack in a crate, never a number in a
 * wallet. Three denominations keep the inventory readable: a pocket of coins,
 * a bar worth a hundred, a brick worth ten thousand.
 */
export const GOLD_COIN = "goldCoin";
export const GOLD_BAR = "goldBar";
export const GOLD_BRICK = "goldBrick";

export const GOLD_DENOMS: Array<{ id: string; value: number }> = [
  { id: GOLD_BRICK, value: 10000 },
  { id: GOLD_BAR, value: 100 },
  { id: GOLD_COIN, value: 1 },
];

const GOLD_VALUE: Record<string, number> = {
  [GOLD_COIN]: 1,
  [GOLD_BAR]: 100,
  [GOLD_BRICK]: 10000,
};

export function isGold(id: string): boolean {
  return id in GOLD_VALUE;
}

/** Total buying power of a bag, in coins. */
export function goldTotal(inv: Record<string, number>): number {
  let total = 0;
  for (const d of GOLD_DENOMS) total += (inv[d.id] ?? 0) * d.value;
  return total;
}

export function stripGold(inv: Record<string, number>): void {
  for (const d of GOLD_DENOMS) delete inv[d.id];
}

/** Lay coins out in the fewest physical pieces: bricks, then bars, then coins. */
export function addGold(inv: Record<string, number>, amount: number): void {
  // Gold is physical: a NaN/Infinity amount (a corrupted save, a bad price)
  // must never create NaN coin counts. Refuse the deposit instead of writing
  // `goldCoin: NaN`, which would poison goldTotal() and every trade after it.
  if (!Number.isFinite(amount)) return;
  let left = Math.max(0, Math.floor(amount));
  for (const d of GOLD_DENOMS) {
    const n = Math.floor(left / d.value);
    if (n > 0) {
      inv[d.id] = (inv[d.id] ?? 0) + n;
      left -= n * d.value;
    }
  }
}

/** Spend from the bag and hand the change back as smaller pieces. */
export function payGold(inv: Record<string, number>, amount: number): boolean {
  // A non-finite price (NaN from a broken formula, Infinity from a bad save)
  // used to compare false against `held` and then empty the whole purse while
  // reporting success. Money moves only for a finite, non-negative amount.
  if (!Number.isFinite(amount)) return false;
  const cost = Math.max(0, Math.floor(amount));
  const held = goldTotal(inv);
  if (held < cost) return false;
  stripGold(inv);
  addGold(inv, held - cost);
  return true;
}

const CATEGORY_PRICE: Record<string, number> = {
  food: 3,
  water: 2,
  med: 9,
  ammo: 1,
  tool: 14,
  material: 4,
  rare: 22,
  gun: 130,
  melee: 18,
  armor: 40,
  clothing: 12,
  backpack: 30,
  attachment: 45,
};

/** Hand-tuned prices; everything else falls back to category x tier. */
const PRICE_OVERRIDE: Record<string, number> = {
  pistolAmmo: 1,
  rifleAmmo: 2,
  shells: 2,
  bandage: 4,
  medkit: 38,
  cannedBeans: 3,
  waterBottle: 2,
  wood: 1,
  scrap: 2,
  cloth: 1,
  fuel: 4,
  ductTape: 5,
  rawMeat: 4,
  cookedMeat: 7,
  freshVegetables: 4,
  wheat: 2,
  seeds: 3,
  fish: 4,
  apple: 3,
  berries: 2,
  knife: 26,
  hatchet: 34,
  rifle: 340,
  shotgun: 280,
  // Shelf clutter added to the shop catalogues, priced by hand so it reads as
  // a shopkeeper's judgement rather than "category x tier".
  cereal: 4,
  cannedPeaches: 3,
  juice: 2,
  energyDrink: 4,
  proteinBar: 5,
  jerky: 5,
  matches: 2,
  lighter: 3,
  canOpener: 3,
  sandbag: 2,
  electricalParts: 12,
  sparkPlug: 8,
  carBattery: 60,
  tire: 45,
  bloodBag: 55,
  bat: 30,
  crowbar: 32,
  machete: 55,
};

/** What a trader asks for one unit, in gold. */
export function priceOf(id: string): number {
  const override = PRICE_OVERRIDE[id];
  if (override != null) return override;
  const def = ITEMS[id];
  if (!def) return 1;
  const base = CATEGORY_PRICE[def.category] ?? 5;
  const tier = itemTier(id);
  return Math.max(1, Math.round(base * (1 + (tier - 1) * 0.55)));
}

/** What a trader pays for one unit. Shops need a margin to stay open. */
export function sellPriceOf(id: string, rate = 0.5): number {
  return Math.max(1, Math.floor(priceOf(id) * rate));
}

export type Season = "spring" | "summer" | "autumn" | "winter";

export const SEASON_DAYS = 30;

export function seasonOf(day: number): Season {
  // Day 0, a negative day or a NaN day (from a hand-edited save) used to
  // produce `undefined` and blow up every caller that indexes by season.
  // A broken day reads as the opening spring day instead.
  if (!Number.isFinite(day)) return "spring";
  const i = Math.floor((Math.max(1, day) - 1) / SEASON_DAYS) % 4;
  return (["spring", "summer", "autumn", "winter"] as Season[])[i]!;
}

export function seasonLabel(season: Season): string {
  return season[0]!.toUpperCase() + season.slice(1);
}

/** Deterministic 0..1 from a couple of integers — keeps stock stable per day. */
export function hash01(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function categoryOf(id: string): string {
  return itemCategory(id);
}
