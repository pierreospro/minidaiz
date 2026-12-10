import type { World } from "./world";
import {
  addGold,
  goldTotal,
  hash01,
  payGold,
  priceOf,
  seasonOf,
  sellPriceOf,
  type Season,
} from "./economy";

export type ShopKind = "general" | "farm" | "fish" | "pharmacy" | "hardware" | "guns" | "clinic";

export interface ShopGood {
  id: string;
  /** How much the shop can hold — its shelf space. */
  cap: number;
  /** How many units the keeper can actually bring in per day. */
  perDay: number;
  /** Seasons the good is available at all. */
  seasons?: Season[];
}

export interface ShopDef {
  kind: ShopKind;
  label: string;
  keeper: string;
  /** Markup over the town-wide base price. */
  margin: number;
  goods: ShopGood[];
}

const G = (id: string, cap: number, perDay: number, seasons?: Season[]): ShopGood => ({
  id,
  cap,
  perDay,
  seasons,
});

export const SHOP_DEFS: Record<ShopKind, ShopDef> = {
  general: {
    kind: "general",
    label: "General Store",
    keeper: "shopkeeper",
    margin: 1.2,
    goods: [
      G("cannedBeans", 12, 5),
      G("cannedTuna", 10, 3),
      G("cannedCorn", 8, 3),
      G("bread", 8, 4),
      G("flour", 6, 2),
      G("riceBag", 4, 1),
      G("waterBottle", 14, 6),
      G("soda", 8, 2),
      G("energyBar", 6, 2),
      G("chocolate", 5, 1),
      G("dogFood", 6, 2),
      // Everyday shelf clutter that used to exist only as loot: a survivor
      // wants a light, a way into a can and something sweet. Small stacks,
      // so the counter still feels like a shop and not a warehouse.
      G("cereal", 6, 2),
      G("cannedPeaches", 8, 3),
      G("juice", 8, 3),
      G("energyDrink", 6, 2),
      G("proteinBar", 4, 2),
      G("jerky", 4, 1),
      G("matches", 10, 4),
      G("lighter", 6, 2),
      G("canOpener", 4, 2),
    ],
  },
  farm: {
    kind: "farm",
    label: "Farm Stand",
    keeper: "farmer",
    margin: 1.0,
    goods: [
      G("wheat", 50, 20),
      G("freshVegetables", 14, 6, ["spring", "summer", "autumn"]),
      G("apple", 16, 8, ["summer", "autumn"]),
      G("berries", 12, 6, ["spring", "summer"]),
      G("pumpkin", 8, 3, ["autumn"]),
      G("mushrooms", 8, 4, ["autumn", "winter"]),
      G("herbs", 6, 3, ["spring", "summer"]),
      G("eggs", 12, 6),
      G("cheese", 5, 2),
      G("milk", 8, 4),
      G("seeds", 10, 5, ["spring", "summer"]),
    ],
  },
  fish: {
    kind: "fish",
    label: "Fish Market",
    keeper: "fisher",
    margin: 1.05,
    goods: [
      G("fish", 16, 8, ["spring", "summer", "autumn"]),
      G("cannedTuna", 8, 2),
      G("rope", 4, 1),
    ],
  },
  pharmacy: {
    kind: "pharmacy",
    label: "Pharmacy",
    keeper: "apothecary",
    margin: 1.3,
    goods: [
      G("bandage", 14, 6),
      G("painkillers", 8, 3),
      G("antibiotics", 4, 1),
      G("antiseptic", 6, 2),
      G("vitamins", 6, 2),
      G("splint", 4, 1),
      G("tourniquet", 4, 1),
      G("bloodBag", 2, 1),
    ],
  },
  hardware: {
    kind: "hardware",
    label: "Hardware Store",
    keeper: "handyman",
    margin: 1.15,
    goods: [
      G("wood", 40, 20),
      G("nails", 30, 15),
      G("scrap", 20, 8),
      G("ductTape", 6, 2),
      G("rope", 6, 2),
      G("fuel", 8, 3),
      G("hatchet", 2, 1),
      G("knife", 3, 1),
      G("matches", 8, 4),
      G("sandbag", 12, 6),
      G("electricalParts", 8, 2),
      G("sparkPlug", 6, 2),
      G("carBattery", 3, 1),
      G("tire", 4, 1),
    ],
  },
  guns: {
    kind: "guns",
    label: "Gun Shop",
    keeper: "gunsmith",
    margin: 1.45,
    goods: [
      G("pistolAmmo", 60, 30),
      G("rifleAmmo", 40, 15),
      G("shells", 30, 12),
      G("knife", 3, 1),
      G("pistol", 2, 1),
      G("shotgun", 1, 1),
      G("rifle", 1, 1),
      // Melee on the rack: not everyone can afford a gun on day one.
      G("bat", 3, 1),
      G("crowbar", 3, 1),
      G("machete", 2, 1),
    ],
  },
  clinic: {
    kind: "clinic",
    label: "Clinic",
    keeper: "medic",
    margin: 1.25,
    goods: [
      G("bandage", 16, 8),
      G("medkit", 3, 1),
      G("surgicalKit", 2, 1),
      G("morphine", 3, 1),
      G("adrenaline", 2, 1),
      G("antibiotics", 5, 2),
      G("bloodBag", 3, 1),
    ],
  },
};

export interface Shop {
  id: number;
  town: string;
  kind: ShopKind;
  name: string;
  x: number;
  y: number;
  stock: Record<string, number>;
  /** How much gold the keeper can pay out today. */
  gold: number;
  /** Day the stock was last topped up. */
  day: number;
  /** Hired hands: each one raises what the shop can bring in and hold. */
  staff: number;
  /** Extra plots of land worked for this shop. */
  land: number;
}

export const STAFF_MAX = 3;
export const LAND_MAX = 3;
const STAFF_COST = 300;
const LAND_COST = 500;

/** The next upgrade a keeper will sell you, and what it costs. */
export function upgradeOffer(shop: Shop): { kind: "staff" | "land"; cost: number; label: string } | null {
  if (shop.staff < STAFF_MAX) {
    return {
      kind: "staff",
      cost: STAFF_COST + shop.staff * 220,
      label: `Hire a hand (${shop.staff}/${STAFF_MAX})`,
    };
  }
  if (shop.land < LAND_MAX && (shop.kind === "farm" || shop.kind === "fish")) {
    return {
      kind: "land",
      cost: LAND_COST + shop.land * 400,
      label: `Work more land (${shop.land}/${LAND_MAX})`,
    };
  }
  return null;
}

/** Paid for out of the bag; supply is something you can actually change. */
export function upgradeShop(shop: Shop, inv: Record<string, number>): TradeResult {
  const offer = upgradeOffer(shop);
  if (!offer) return { ok: false, msg: `${shop.name} has no more hands to hire` };
  if (goldTotal(inv) < offer.cost) {
    return { ok: false, msg: `That costs ${offer.cost} gold, you have ${goldTotal(inv)}` };
  }
  payGold(inv, offer.cost);
  shop.gold += Math.floor(offer.cost * 0.4);
  if (offer.kind === "staff") shop.staff += 1;
  else shop.land += 1;
  return {
    ok: true,
    msg: offer.kind === "staff"
      ? `A new hand starts at ${shop.name}. Supply is up.`
      : `${shop.name} works more ground now. Supply is up.`,
  };
}

/** 1.0 with no help; every hand and every plot adds to the daily haul. */
export function supplyFactor(shop: Shop): number {
  return 1 + shop.staff * 0.45 + shop.land * 0.35;
}

const SHOP_ORDER: ShopKind[] = ["general", "farm", "pharmacy", "hardware", "guns", "fish", "clinic"];

export function shopDef(kind: ShopKind): ShopDef {
  return SHOP_DEFS[kind];
}

export function createShops(w: World): Shop[] {
  const shops: Shop[] = [];
  const towns = w.pois.filter((p) => p.kind === "town");
  towns.forEach((town, ti) => {
    const roll = hash01(ti + 1, Math.floor(town.x) + Math.floor(town.y));
    const kinds: ShopKind[] = ["general", "farm"];
    const extra = SHOP_ORDER[2 + Math.floor(roll * (SHOP_ORDER.length - 2))] ?? "pharmacy";
    kinds.push(extra);
    if (roll > 0.72) kinds.push(SHOP_ORDER[(3 + Math.floor(roll * 9)) % SHOP_ORDER.length]!);
    const near = w.buildings
      .filter((b) => Math.hypot(b.doorX - town.x, b.doorY - town.y) < 460)
      .sort((a, b) => a.id - b.id);
    kinds.forEach((kind, ki) => {
      const def = SHOP_DEFS[kind];
      const b = near[ki];
      const x = b ? b.doorX : town.x + (ki - 1) * 46;
      const y = b ? b.doorY + 18 : town.y + 40;
      shops.push({
        id: shops.length,
        town: town.name,
        kind,
        name: `${town.name} ${def.label}`,
        x,
        y,
        stock: {},
        gold: 600 + Math.floor(roll * 900),
        day: 1,
        staff: 0,
        land: 0,
      });
    });
  });
  return shops;
}

function volumeFactor(kind: ShopKind, season: Season): number {
  switch (kind) {
    case "farm":
      return season === "winter" ? 0.22 : season === "autumn" ? 1.15 : season === "summer" ? 1.3 : 0.85;
    case "fish":
      return season === "winter" ? 0.35 : 1;
    case "general":
      return season === "winter" ? 0.8 : 1;
    default:
      return 1;
  }
}

/** Shop shelves refill by what the keeper can produce, not by magic. */
export function syncShop(shop: Shop, day: number): void {
  // A shop you have never visited still has a shelf, not an empty void.
  // "Visited" means one of its own goods is on the shelf: selling the keeper a
  // spare rope must not make the shop look stocked and skip its first refill.
  const def = SHOP_DEFS[shop.kind];
  const fresh = !def.goods.some((g) => (shop.stock[g.id] ?? 0) > 0);
  const days = fresh ? Math.max(1, Math.min(60, day - shop.day)) : Math.max(0, Math.min(60, day - shop.day));
  if (days === 0) return;
  const season = seasonOf(day);
  const vol = volumeFactor(shop.kind, season) * supplyFactor(shop);
  for (const good of def.goods) {
    const inSeason = !good.seasons || good.seasons.includes(season);
    if (!inSeason) {
      shop.stock[good.id] = 0;
      continue;
    }
    // One source of truth for shelf space, so a refill, a purchase and a
    // resale all agree on what the shop can hold.
    const cap = shelfCap(shop, good.id, day);
    const perDay = Math.max(1, Math.round(good.perDay * vol));
    const cur = shop.stock[good.id] ?? 0;
    shop.stock[good.id] = Math.min(cap, cur + perDay * days);
  }
  shop.gold = Math.min(2400, shop.gold + 260 * days);
  shop.day = day;
}

/**
 * How many units of one good the shelf holds today.
 *
 * This is the ceiling every trade path has to respect: a keeper cannot shelve
 * more than the shop has room for, and a refill cannot exceed it either.
 * Returns 0 for goods the shop does not sell or that are out of season.
 */
export function shelfCap(shop: Shop, id: string, day: number): number {
  const good = SHOP_DEFS[shop.kind].goods.find((g) => g.id === id);
  if (!good) return 0;
  const season = seasonOf(day);
  if (good.seasons && !good.seasons.includes(season)) return 0;
  const vol = volumeFactor(shop.kind, season) * supplyFactor(shop);
  return Math.max(0, Math.round(good.cap * vol));
}

/**
 * Opening hours: a keeper trades 09:00-18:00. Outside that window the shop
 * stays stocked but refuses business, so a night raid on a trader's shelves
 * is not possible and the player must come back in the morning.
 *
 * The closing time is 18:00, not 19:00, because that is when `folkPose` sends
 * the keeper walking home: a shop open past its keeper's shift would let the
 * player trade with an empty counter. The two clocks are tested together.
 */
export function shopOpen(clock: number): boolean {
  const h = (Number.isFinite(clock) ? clock : 0) / 60;
  const hh = ((h % 24) + 24) % 24;
  return hh >= 9 && hh < 18;
}

/**
 * Restock every shop to the current day. Kept separate from `shopOpen` on
 * purpose: shelves advance on the day counter even while the keeper is
 * asleep, so a shop that closes at night reopens with fresh stock.
 */
export function syncShops(shops: Shop[], day: number): void {
  for (const shop of shops) syncShop(shop, day);
}

export function buyPrice(shop: Shop, id: string): number {
  return Math.max(1, Math.round(priceOf(id) * shopDef(shop.kind).margin));
}

export function shopSellPrice(shop: Shop, id: string): number {
  return sellPriceOf(id, 0.5);
}

export function shopNear(shops: Shop[], x: number, y: number, radius = 52): Shop | null {
  let best: Shop | null = null;
  let bestD = radius * radius;
  for (const shop of shops) {
    const dx = shop.x - x;
    const dy = shop.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = shop;
    }
  }
  return best;
}

export interface TradeResult {
  ok: boolean;
  msg: string;
}

export function buyGood(
  shop: Shop,
  inv: Record<string, number>,
  id: string,
  n = 1,
  day = 1,
  /**
   * How many units the buyer can physically carry (the caller derives it from
   * bag capacity). Math.min() with Infinity keeps the sim usable without a
   * GameState, while the game passes a real limit so a purchase cannot stuff
   * an over-full bag the way free loot cannot be over-collected.
   */
  room = Infinity,
): TradeResult {
  // A fractional, zero, negative or NaN count used to slip through: `n = -3`
  // paid negative gold, added -3 to the bag and pushed the shelf past its cap.
  // Only a whole, positive number of units is a purchase.
  const count = Number.isFinite(n) ? Math.floor(n) : 0;
  if (count <= 0) return { ok: false, msg: "That is not a number of things you can buy" };
  syncShop(shop, day);
  const have = shop.stock[id] ?? 0;
  if (have <= 0) return { ok: false, msg: `${shop.name} is out of that` };
  const carry = Number.isFinite(room) ? Math.max(0, Math.floor(room)) : Infinity;
  if (carry <= 0) return { ok: false, msg: "Your bag is full" };
  const want = Math.min(count, have, carry);
  const unit = buyPrice(shop, id);
  const cost = unit * want;
  if (goldTotal(inv) < cost) {
    return { ok: false, msg: `Needs ${cost} gold, you have ${goldTotal(inv)}` };
  }
  payGold(inv, cost);
  shop.stock[id] = have - want;
  shop.gold += cost;
  inv[id] = (inv[id] ?? 0) + want;
  return { ok: true, msg: `Bought ${want}x ${id} for ${cost} gold` };
}

export function sellGood(
  shop: Shop,
  inv: Record<string, number>,
  id: string,
  n = 1,
  day = 1,
): TradeResult {
  syncShop(shop, day);
  const have = inv[id] ?? 0;
  if (have <= 0) return { ok: false, msg: "You have none of that" };
  const want = Math.min(Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1, have);
  const unit = shopSellPrice(shop, id);
  if (unit <= 0) return { ok: false, msg: `${shop.name} will not take that` };
  // The keeper can only shelve what fits: selling used to push stock past the
  // shelf cap ("48 of 20 left"), which broke every cap check downstream.
  // Goods this shop does not stock have no shelf to fill, so they are bought
  // freely (the old "any trader buys anything" rule survives for oddities).
  const stocked = SHOP_DEFS[shop.kind].goods.some((g) => g.id === id);
  const cap = stocked ? shelfCap(shop, id, day) : Infinity;
  const room = Math.max(0, cap - (shop.stock[id] ?? 0));
  if (room <= 0) return { ok: false, msg: `${shop.name} has no more room on the shelf` };
  // Pay exactly unit * sold, and only as long as the keeper still has coin.
  const sold = Math.min(want, room, Math.floor(shop.gold / unit));
  if (sold <= 0) return { ok: false, msg: `${shop.name} has no coin left today` };
  const payout = sold * unit;
  if (have - sold <= 0) delete inv[id];
  else inv[id] = have - sold;
  shop.stock[id] = (shop.stock[id] ?? 0) + sold;
  shop.gold -= payout;
  addGold(inv, payout);
  return { ok: true, msg: `Sold ${sold}x ${id} for ${payout} gold` };
}

export interface ShopRow {
  id: string;
  stock: number;
  price: number;
  capped: number;
}

export function shopRows(shop: Shop, day: number): ShopRow[] {
  syncShop(shop, day);
  const def = SHOP_DEFS[shop.kind];
  const season = seasonOf(day);
  const vol = volumeFactor(shop.kind, season) * supplyFactor(shop);
  return def.goods.map((g) => ({
    id: g.id,
    stock: shop.stock[g.id] ?? 0,
    price: buyPrice(shop, g.id),
    capped: Math.round(g.cap * vol),
  }));
}

export function sellRows(
  shop: Shop,
  inv: Record<string, number>,
): Array<{ id: string; have: number; price: number }> {
  const rows: Array<{ id: string; have: number; price: number }> = [];
  for (const id in inv) {
    const have = inv[id] as number;
    if (have <= 0) continue;
    if (id === "goldCoin" || id === "goldBar" || id === "goldBrick") continue;
    rows.push({ id, have, price: shopSellPrice(shop, id) });
  }
  rows.sort((a, b) => b.price - a.price || a.id.localeCompare(b.id));
  return rows;
}
