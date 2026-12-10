/**
 * Regression tests for the systems that were fixed after a playtest pass:
 * economy, shops, townsfolk, housing, vehicles and the vehicle artwork.
 *
 * Every test states the invariant it protects, because these are the rules a
 * later balance change is most likely to break silently (money that cannot go
 * negative, shelves that cannot hold more than their cap, one friendship
 * record per person, a car you are not driving that is not "your" car).
 */
import { describe, expect, it } from "vitest";
import { createCanvas } from "@napi-rs/canvas";
import {
  addGold,
  goldTotal,
  hash01,
  payGold,
  priceOf,
  seasonOf,
  sellPriceOf,
} from "../src/sim/economy";
import { ITEMS } from "../src/sim/loot";
import {
  SHOP_DEFS,
  buyGood,
  buyPrice,
  createShops,
  sellGood,
  sellRows,
  shopNear,
  shelfCap,
  shopRows,
  supplyFactor,
  syncShops,
  syncShop,
  upgradeOffer,
  upgradeShop,
} from "../src/sim/shops";
import { CHATTER, addFriendship, chatter, createFolk, folkPose, friendKey, friendTitle, friendship } from "../src/sim/townsfolk";
import { addFriendship as _unused } from "../src/sim/townsfolk";
import {
  canRentRoom,
  canStayWith,
  claimPlot,
  claimWild,
  giftItem,
  homeIsCurrent,
  homeLabel,
  rentRoom,
  stayWith,
} from "../src/sim/housing";
import { blockedAt, generateWorld, WORLD_PX } from "../src/sim/world";
import { createState, fitCarriedAttachment, stowCarriedWeapon } from "../src/sim/sim";
import {
  VEHICLE_ARMOR_MAX,
  enterVehicle,
  exitVehicle,
  nearestVehicle,
  refuel,
  updateVehicle,
  upgradeVehicle,
  vehicleName,
  vehicleNear,
} from "../src/sim/vehicles";
import { drawVehicleArt } from "../src/render/vehicles";
import { WEAPONS, createWeapon } from "../src/sim/weapons";

void _unused;

const world = generateWorld(2024);

/* ------------------------------------------------------------------ gold */

describe("gold never corrupts the purse", () => {
  it("refuses a non-finite price instead of emptying the bag", () => {
    // Regression: `payGold(inv, NaN)` compared `held < NaN` (false), stripped
    // every coin and returned true. A NaN price must be a failed payment that
    // leaves the purse exactly as it was.
    const inv: Record<string, number> = { goldBar: 2, goldCoin: 7 };
    expect(payGold(inv, NaN)).toBe(false);
    expect(goldTotal(inv)).toBe(207);
    expect(payGold(inv, Infinity)).toBe(false);
    expect(goldTotal(inv)).toBe(207);
    expect(payGold(inv, -5)).toBe(true);
    expect(goldTotal(inv)).toBe(207);
  });

  it("ignores non-finite deposits rather than writing NaN coins", () => {
    // A NaN coin count is unrecoverable: goldTotal() turns NaN and every
    // later comparison (`held < cost`) is false, so the purse is unusable.
    const inv: Record<string, number> = { goldCoin: 3 };
    addGold(inv, NaN);
    addGold(inv, Infinity);
    expect(inv.goldCoin).toBe(3);
    expect(Object.keys(inv)).toEqual(["goldCoin"]);
    expect(goldTotal(inv)).toBe(3);
  });

  it("lays out large sums in the fewest pieces and round-trips them", () => {
    const inv: Record<string, number> = {};
    addGold(inv, 23456);
    expect(inv.goldBrick).toBe(2);
    expect(inv.goldBar).toBe(34);
    expect(inv.goldCoin).toBe(56);
    expect(goldTotal(inv)).toBe(23456);
    expect(payGold(inv, 456)).toBe(true);
    expect(goldTotal(inv)).toBe(23000);
    expect(inv.goldBrick).toBe(2);
    expect(inv.goldBar).toBe(30);
  });
});

/* ----------------------------------------------------------------- season */

describe("calendar and prices stay defined", () => {
  it("reads a broken day as spring instead of returning undefined", () => {
    // seasonOf(NaN) used to return undefined, which crashed every caller that
    // indexed a seasonal table by season.
    expect(seasonOf(NaN)).toBe("spring");
    expect(seasonOf(Infinity)).toBe("spring");
    expect(seasonOf(0)).toBe("spring");
    expect(seasonOf(-9)).toBe("spring");
    expect(seasonOf(1)).toBe("spring");
    expect(seasonOf(31)).toBe("summer");
    expect(seasonOf(61)).toBe("autumn");
    expect(seasonOf(91)).toBe("winter");
    expect(seasonOf(121)).toBe("spring");
  });

  it("keeps prices positive for known and unknown items", () => {
    expect(priceOf("pistolAmmo")).toBe(1);
    expect(priceOf("rifle")).toBe(340);
    expect(priceOf("notAnItem")).toBe(1);
    // A phantom id (no ITEMS entry) reads as 1 gold, which is exactly the
    // cheap tell that caught `huntingRifle` in the gun-shop catalogue.
    expect(priceOf("huntingRifle")).toBe(1);
    expect(sellPriceOf("rifle")).toBe(170);
    expect(sellPriceOf("bandage")).toBe(2);
    expect(hash01(3, 7)).toBeCloseTo(hash01(3, 7), 10);
    expect(hash01(3, 7)).not.toBe(hash01(4, 7));
  });
});

/* ------------------------------------------------------------------ shops */

describe("shops respect their shelf capacity", () => {
  const shops = createShops(world);
  const hardware = shops.find((s) => s.kind === "hardware")!;
  const general = shops.find((s) => s.kind === "general")!;

  it("never stuffs a shelf past its cap when the player sells", () => {
    // Regression: 40 scrap went onto a 20-unit shelf ("48 of 20 left") and the
    // shop kept the overflow forever. Stock must stay inside [0, cap].
    syncShop(hardware, 1);
    const cap = shelfCap(hardware, "scrap", 1);
    const before = hardware.stock.scrap ?? 0;
    expect(cap).toBeGreaterThan(before);
    const inv: Record<string, number> = { scrap: 40 };
    const r = sellGood(hardware, inv, "scrap", 40, 1);
    expect(r.ok).toBe(true);
    const shelved = hardware.stock.scrap ?? 0;
    expect(shelved).toBeLessThanOrEqual(cap);
    expect(shelved).toBeGreaterThanOrEqual(0);
    // What did not fit stays in the bag: the keeper does not buy what he
    // cannot shelve, and nothing is silently destroyed.
    expect(shelved).toBe(cap);
    expect(inv.scrap).toBe(40 - (shelved - before));
    expect(shopRows(hardware, 1).find((row) => row.id === "scrap")!.stock).toBeLessThanOrEqual(cap);
  });

  it("says no and pays nothing when the shelf is already full", () => {
    syncShop(hardware, 1);
    const cap = shelfCap(hardware, "scrap", 1);
    hardware.stock.scrap = cap;
    const gold = hardware.gold;
    const inv: Record<string, number> = { scrap: 5 };
    const r = sellGood(hardware, inv, "scrap", 5, 1);
    expect(r.ok).toBe(false);
    expect(r.msg).toContain("room");
    expect(hardware.stock.scrap).toBe(cap);
    expect(hardware.gold).toBe(gold);
    expect(inv.scrap).toBe(5);
  });

  it("still buys oddities the shop does not stock, without a shelf limit", () => {
    // The old "any trader buys anything" rule must survive: the general store
    // has no rope shelf, so rope is bought freely.
    const inv: Record<string, number> = { rope: 4 };
    const r = sellGood(general, inv, "rope", 4, 1);
    expect(r.ok).toBe(true);
    expect(inv.rope).toBeUndefined();
    expect(general.stock.rope).toBeGreaterThanOrEqual(4);
  });

  it("refuses a purchase of zero, a negative or a fractional count", () => {
    // Regression: `buyGood(..., -3)` paid -3 gold, wrote -3 wood into the bag
    // and pushed the shelf 3 units past its cap.
    const inv: Record<string, number> = {};
    addGold(inv, 500);
    syncShop(hardware, 1);
    const stock = hardware.stock.wood ?? 0;
    const shelfGold = hardware.gold;
    for (const n of [-3, 0, 0.4, NaN, -Infinity]) {
      const r = buyGood(hardware, inv, "wood", n, 1);
      expect(r.ok).toBe(false);
    }
    expect(inv.wood).toBeUndefined();
    expect(goldTotal(inv)).toBe(500);
    expect(hardware.stock.wood ?? 0).toBe(stock);
    expect(hardware.gold).toBe(shelfGold);
  });

  it("caps a purchase at what the bag can carry", () => {
    // Buying used to ignore carry capacity, so a full bag could be overfilled
    // through the trade panel while free loot refused the same thing.
    const inv: Record<string, number> = {};
    addGold(inv, 5000);
    syncShop(general, 1);
    const r = buyGood(general, inv, "cannedBeans", 5, 1, 2);
    expect(r.ok).toBe(true);
    expect(inv.cannedBeans).toBe(2);
    const full = buyGood(general, inv, "cannedBeans", 5, 1, 0);
    expect(full.ok).toBe(false);
    expect(full.msg).toContain("bag is full");
    expect(inv.cannedBeans).toBe(2);
  });

  it("stocks a shop the player has only ever sold to", () => {
    // Regression: the "first visit" test looked at any stock key, so selling
    // one rope to a fresh shop made it think it was already stocked today and
    // its own shelves stayed empty until tomorrow.
    const fresh = createShops(world).find((s) => s.kind === "general")!;
    sellGood(fresh, { rope: 1 }, "rope", 1, 1);
    syncShop(fresh, 1);
    const beans = shopRows(fresh, 1).find((row) => row.id === "cannedBeans")!;
    expect(beans.stock).toBeGreaterThan(0);
  });

  it("clamps a shelf that shrank with the season", () => {
    // Winter caps the farm stand far below autumn. A full autumn shelf has to
    // come down to the winter cap on the first winter sync.
    const farm = createShops(world).find((s) => s.kind === "farm")!;
    syncShop(farm, 60); // autumn, full shelves
    const autumn = shelfCap(farm, "wheat", 60);
    farm.stock.wheat = autumn;
    syncShop(farm, 91); // winter
    const winter = shelfCap(farm, "wheat", 91);
    expect(winter).toBeLessThan(autumn);
    expect(farm.stock.wheat).toBeLessThanOrEqual(winter);
  });

  it("prices above cost so the shop keeps a margin", () => {
    for (const shop of shops.slice(0, 6)) {
      const id = SHOP_DEFS[shop.kind].goods[0]!.id;
      expect(buyPrice(shop, id)).toBeGreaterThanOrEqual(sellPriceOf(id));
    }
  });

  it("only charges what it can pay out and never goes into debt", () => {
    const shop = shops.find((s) => s.kind === "fish")!;
    syncShop(shop, 1);
    shop.gold = 3;
    const inv: Record<string, number> = { rope: 20 };
    const r = sellGood(shop, inv, "rope", 20, 1);
    // rope sells for 2: one unit is affordable with 3 coin, nineteen stay.
    expect(r.ok).toBe(true);
    expect(shop.gold).toBe(1);
    expect(inv.rope).toBe(19);
    expect(sellGood(shop, inv, "rope", 1, 1).ok).toBe(false);
  });

  it("grows supply with hired hands and refuses upgrades it cannot afford", () => {
    const shop = createShops(world).find((s) => s.kind === "farm")!;
    const before = supplyFactor(shop);
    const inv: Record<string, number> = {};
    expect(upgradeOffer(shop)!.kind).toBe("staff");
    expect(upgradeShop(shop, inv).ok).toBe(false);
    addGold(inv, 10000);
    expect(upgradeShop(shop, inv).ok).toBe(true);
    expect(supplyFactor(shop)).toBeGreaterThan(before);
    expect(shop.staff).toBe(1);
    // Hands first, then land, then nothing: the offer ladder is monotonic.
    const kinds: string[] = [];
    for (let i = 0; i < 8; i++) {
      const offer = upgradeOffer(shop);
      if (!offer) break;
      kinds.push(offer.kind);
      expect(upgradeShop(shop, inv).ok).toBe(true);
    }
    expect(kinds.join(",")).toBe("staff,staff,land,land,land");
  });
});

/* -------------------------------------------------------------- townsfolk */

describe("townsfolk have one identity each", () => {
  it("never hands two people in a town the same key", () => {
    // Regression: a fish market keeper and the town fisher both roll from the
    // same first-name pool; a collision made `town:name` describe two people,
    // so gifting one warmed the other and both shared one friendship record.
    for (const seed of [1, 7, 4242, 99999, 2024, 31337, 5, 88, 123456, 777]) {
      const w = generateWorld(seed);
      const shops = createShops(w);
      const folk = createFolk(w, shops);
      const byTown = new Map<string, Set<string>>();
      for (const f of folk) {
        const set = byTown.get(f.town) ?? new Set<string>();
        expect(set.has(friendKey(f)), `duplicate ${friendKey(f)} (seed ${seed})`).toBe(false);
        set.add(friendKey(f));
        byTown.set(f.town, set);
      }
      expect(byTown.size).toBeGreaterThan(0);
    }
  });

  it("keeps names and homes deterministic for a seed", () => {
    const a = createFolk(world, createShops(world));
    const b = createFolk(world, createShops(world));
    expect(a.map((f) => `${f.name}@${f.home.x},${f.home.y}`)).toEqual(b.map((f) => `${f.name}@${f.home.x},${f.home.y}`));
  });

  it("gives every keeper a home and a workplace", () => {
    const shops = createShops(world);
    const folk = createFolk(world, shops);
    for (const shop of shops) {
      const keeper = folk.find((f) => f.shop === shop.id);
      expect(keeper, `no keeper for ${shop.name}`).toBeTruthy();
      expect(Number.isFinite(keeper!.home.x)).toBe(true);
      expect(Number.isFinite(keeper!.work.y)).toBe(true);
    }
  });

  it("refuses a non-finite friendship change", () => {
    const f = createFolk(world, createShops(world))[0]!;
    const state = { friendship: {} as Record<string, number> };
    expect(addFriendship(state, f, 10)).toBe(10);
    expect(addFriendship(state, f, NaN)).toBe(10);
    expect(addFriendship(state, f, Infinity)).toBe(10);
    expect(friendship(state, f)).toBe(10);
  });

  it("clamps friendship to [-50, 100]", () => {
    const f = createFolk(world, createShops(world))[0]!;
    const state = { friendship: {} as Record<string, number> };
    expect(addFriendship(state, f, 500)).toBe(100);
    expect(addFriendship(state, f, -900)).toBe(-50);
  });

  it("keeps poses finite through the whole day and a broken clock", () => {
    const folk = createFolk(world, createShops(world));
    for (const f of folk.slice(0, 12)) {
      for (const clock of [0, 380, 500, 720, 1080, 1140, 1439, NaN]) {
        const p = folkPose(f, clock, world);
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.dx) && Number.isFinite(p.dy)).toBe(true);
      }
      const night = folkPose(f, 120, world);
      expect(night.inside).toBe(true);
      const noon = folkPose(f, 600, world);
      expect(noon.inside).toBe(false);
    }
  });

  it("always has a line to say, whichever hour it is", () => {
    const folk = createFolk(world, createShops(world));
    for (const f of folk.slice(0, 8)) {
      for (const clock of [0, 300, 720, 1100, 1439]) {
        const line = chatter(f, clock);
        expect(typeof line).toBe("string");
        expect(line.length).toBeGreaterThan(3);
      }
    }
  });
});

/* ---------------------------------------------------------------- housing */

describe("housing protects the bed you paid for", () => {
  it("will not rent a room over a lot you own", () => {
    // Regression: a 22 gold night at the inn replaced a 3000 gold lot in the
    // home slot with no warning. Ownership wins until the lot is give up.
    const w = generateWorld(2024);
    const s = createState(w);
    addGold(s.inventory, 4000);
    const town = w.pois.find((p) => p.kind === "town")!;
    s.player.x = town.x;
    s.player.y = town.y;
    expect(claimPlot(s, w).ok).toBe(true);
    const home = s.home;
    const inn = s.folk.find((f) => f.prof === "innkeeper")!;
    expect(canRentRoom(s, inn).ok).toBe(false);
    const gold = goldTotal(s.inventory);
    expect(rentRoom(s, inn).ok).toBe(false);
    expect(goldTotal(s.inventory)).toBe(gold);
    expect(s.home).toEqual(home);
    expect(homeIsCurrent(s)).toBe(true);
  });

  it("will not put you up with a friend over a lot you own", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.player.x = WORLD_PX / 2;
    s.player.y = WORLD_PX / 2;
    expect(claimWild(s, w).ok).toBe(true);
    const farmer = s.folk.find((f) => f.prof === "farmer")!;
    addFriendship(s, farmer, 60);
    expect(canStayWith(s, farmer).ok).toBe(false);
    expect(stayWith(s, farmer).ok).toBe(false);
    expect(s.home?.kind).toBe("owned");
  });

  it("still rents to someone with no bed, and expires the morning after", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const inn = s.folk.find((f) => f.prof === "innkeeper")!;
    s.inventory.goldCoin = 0; // no coin, no room
    expect(canRentRoom(s, inn).ok).toBe(false);
    addGold(s.inventory, 100);
    const r = rentRoom(s, inn);
    expect(r.ok).toBe(true);
    expect(s.home?.kind).toBe("rented");
    expect(homeIsCurrent(s)).toBe(true);
    const until = s.home!.until;
    s.day = until;
    expect(homeIsCurrent(s)).toBe(true); // last covered day
    s.day = until + 1;
    expect(homeIsCurrent(s)).toBe(false);
  });

  it("consumes one gift even when the price is not a number", () => {
    // Regression: a NaN value wrote NaN into the friendship record, after
    // which every gate compared false forever.
    const w = generateWorld(2024);
    const s = createState(w);
    const farmer = s.folk.find((f) => f.prof === "farmer")!;
    s.inventory.cloth = 2;
    const r = giftItem(s, farmer, "cloth", NaN);
    expect(r.ok).toBe(true);
    expect(s.inventory.cloth).toBe(1);
    expect(friendship(s, farmer)).toBe(1);
    expect(Number.isFinite(friendship(s, farmer))).toBe(true);
    expect(giftItem(s, farmer, "cloth", 30).ok).toBe(true);
    expect(s.inventory.cloth).toBeUndefined();
    expect(friendship(s, farmer)).toBe(11);
  });

  it("refuses to gift what the bag does not hold", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const farmer = s.folk.find((f) => f.prof === "farmer")!;
    const r = giftItem(s, farmer, "cloth", 12);
    expect(r.ok).toBe(false);
    expect(friendship(s, farmer)).toBe(0);
  });
});

/* --------------------------------------------------------------- vehicles */

describe("vehicles stop honestly", () => {
  /** A vehicle placed just left of the first blocked tile, ready to crash. */
  function crashRig() {
    const w = generateWorld(31);
    const s = createState(w);
    let spot: { x: number; y: number } | null = null;
    outer: for (let y = 200; y < WORLD_PX - 200; y += 16) {
      for (let x = 200; x < WORLD_PX - 200; x += 16) {
        if (!blockedAt(w, x, y) && blockedAt(w, x + 24, y)) {
          spot = { x, y };
          break outer;
        }
      }
    }
    expect(spot).not.toBeNull();
    const v = s.vehicles[0]!;
    v.x = spot!.x;
    v.y = spot!.y;
    v.angle = 0; // nose pointing at +x, i.e. at the obstacle
    v.speed = 60;
    v.hp = 2;
    s.player.x = v.x;
    s.player.y = v.y;
    expect(enterVehicle(s, v)).toBe(true);
    return { w, s, v };
  }

  it("throws the player clear and clears `vehicle` when the car is wrecked", () => {
    // Regression: a wreck left `driving: false` with `state.vehicle` still set,
    // so the HUD, refuel and the save pointed at a car that was no longer live.
    const { w, s, v } = crashRig();
    for (let i = 0; i < 120 && s.driving; i++) updateVehicle(s, w, 1 / 30, true, false, false, false);
    expect(v.hp).toBe(0);
    expect(s.driving).toBe(false);
    expect(s.vehicle).toBe(null);
    expect(s.notices.some((n) => n.includes("wrecked"))).toBe(true);
    // The player is standing beside the wreck, not inside it.
    expect(Math.hypot(s.player.x - v.x, s.player.y - v.y)).toBeGreaterThan(10);
  });

  it("does not silently wipe the message queue when the tank runs dry", () => {
    // Regression: `s.notices.length = 0` ran every tick with an empty tank,
    // erasing loot/level/damage messages and never explaining the stall.
    const w = generateWorld(4242);
    const s = createState(w);
    const v = s.vehicles[0]!;
    s.player.x = v.x;
    s.player.y = v.y;
    expect(enterVehicle(s, v)).toBe(true);
    v.fuel = 0.05;
    s.notices.push("keep this message");
    for (let i = 0; i < 200; i++) updateVehicle(s, w, 1 / 30, true, false, false, false);
    expect(v.fuel).toBe(0);
    expect(s.notices).toContain("keep this message");
    expect(s.notices.filter((n) => n.startsWith("Out of fuel"))).toHaveLength(1);
    // Coasting to a stop, not teleporting or freezing mid-speed.
    expect(Math.abs(v.speed)).toBeLessThan(1);
  });

  it("warns again after a refill and never overfills the tank", () => {
    const w = generateWorld(4242);
    const s = createState(w);
    const v = s.vehicles[0]!;
    s.player.x = v.x;
    s.player.y = v.y;
    enterVehicle(s, v);
    v.fuel = 0;
    v.ranDry = true;
    s.inventory.fuel = 2;
    expect(refuel(s)).toBe(true);
    expect(v.fuel).toBe(35);
    expect(v.ranDry).toBe(false);
    expect(s.inventory.fuel).toBe(1);
    v.fuel = 90;
    expect(refuel(s)).toBe(true);
    expect(v.fuel).toBe(100);
    expect(refuel(s)).toBe(false); // no can left
    expect(v.fuel).toBe(100);
  });

  it("armours the car up to the cap and spends the scrap once", () => {
    const w = generateWorld(4242);
    const s = createState(w);
    const v = s.vehicles[0]!;
    s.player.x = v.x + 4;
    s.player.y = v.y + 4;
    s.inventory.scrap = 3 * VEHICLE_ARMOR_MAX;
    s.inventory.wood = 2 * VEHICLE_ARMOR_MAX;
    for (let i = 0; i < VEHICLE_ARMOR_MAX; i++) expect(upgradeVehicle(s)).toBe(true);
    expect(v.armor).toBe(VEHICLE_ARMOR_MAX);
    expect(upgradeVehicle(s)).toBe(false);
    expect(s.inventory.scrap).toBeUndefined();
    expect(s.inventory.wood).toBeUndefined();
  });

  it("enters the nearest car, exits beside it and forgets the drive", () => {
    const w = generateWorld(4242);
    const s = createState(w);
    const v = nearestVehicle({ ...s, player: { ...s.player, x: s.vehicles[1]!.x, y: s.vehicles[1]!.y } })!;
    s.player.x = v.x;
    s.player.y = v.y;
    expect(enterVehicle(s)).toBe(true);
    expect(enterVehicle(s)).toBe(false); // already driving
    expect(exitVehicle(s)).toBe(true);
    expect(s.driving).toBe(false);
    expect(s.vehicle).toBe(null);
    expect(Math.hypot(s.player.x - v.x, s.player.y - v.y)).toBeLessThan(40);
  });
});

/* ------------------------------------------------------------ car artwork */

describe("vehicle artwork paints something", () => {
  const render = (kind: "camper" | "pickup" | "hatch", opts: { armor?: number; hp?: number } = {}) => {
    const canvas = createCanvas(160, 120);
    // @napi-rs/canvas implements the 2D subset the artwork uses (roundRect,
    // gradients, ellipses); the DOM type has a couple of members it lacks.
    const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 160, 120);
    drawVehicleArt(ctx, kind, 0.3, 40, opts.hp ?? 100, opts.armor ?? 0, 80, 70, false);
    return (ctx as unknown as { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } })
      .getImageData(0, 0, 160, 120).data;
  };

  /** Mean absolute difference of two RGBA buffers, 0..255. */
  const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
    // Crop to the sprite (a 100x80 box around the anchor) so the empty black
    // canvas does not dilute the signal of a small plate or dent.
    let sum = 0;
    let px = 0;
    for (let y = 30; y < 110; y++) {
      for (let x = 30; x < 130; x++) {
        const i = (y * 160 + x) * 4;
        sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0)) + Math.abs((a[i + 1] ?? 0) - (b[i + 1] ?? 0)) + Math.abs((a[i + 2] ?? 0) - (b[i + 2] ?? 0));
        px++;
      }
    }
    return sum / px / 3;
  };

  it("draws all three bodies inside the canvas", () => {
    for (const kind of ["camper", "pickup", "hatch"] as const) {
      const px = render(kind);
      let lit = 0;
      for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 0) + (px[i + 1] ?? 0) + (px[i + 2] ?? 0) > 30) lit++;
      expect(lit, kind).toBeGreaterThan(500);
    }
  });

  it("shows welded plates when armour is fitted", () => {
    const bare = render("camper");
    const armoured = render("camper", { armor: 3 });
    expect(diff(bare, armoured)).toBeGreaterThan(0.3);
  });

  it("shows the dent once the body is beaten up", () => {
    const clean = render("pickup", { hp: 100 });
    const dented = render("pickup", { hp: 20 });
    expect(diff(clean, dented)).toBeGreaterThan(0.03);
  });

  it("is not blank for a zero-speed, parked car", () => {
    const canvas = createCanvas(160, 120);
    const ctx = canvas.getContext("2d") as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 160, 120);
    drawVehicleArt(ctx, "hatch", 0, 0, 100, 0, 80, 70, false);
    const px = (ctx as unknown as { getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray } })
      .getImageData(0, 0, 160, 120).data;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 0) + (px[i + 1] ?? 0) + (px[i + 2] ?? 0) > 30) lit++;
    expect(lit).toBeGreaterThan(500);
  });
});
/* ------------------------------------------------------- shop catalogues */

describe("shop catalogues only list things that exist", () => {
  // A typo in SHOP_DEFS would still build a shelf (stock under an unknown id),
  // and the player would buy an item the bag knows nothing about. Guard the
  // catalogue against the item table itself.
  it("every good on every shelf is a real item", () => {
    for (const def of Object.values(SHOP_DEFS)) {
      expect(def.goods.length, def.kind).toBeGreaterThanOrEqual(3);
      for (const good of def.goods) {
        expect(ITEMS[good.id], `${def.kind} sells unknown ${good.id}`).toBeTruthy();
        expect(good.cap).toBeGreaterThanOrEqual(good.perDay);
        expect(good.perDay).toBeGreaterThan(0);
      }
    }
  });

  it("prices every good above one coin, and buys it back for at least one", () => {
    for (const def of Object.values(SHOP_DEFS)) {
      for (const good of def.goods) {
        expect(priceOf(good.id), good.id).toBeGreaterThanOrEqual(1);
        expect(sellPriceOf(good.id), good.id).toBeGreaterThanOrEqual(1);
        expect(sellPriceOf(good.id)).toBeLessThanOrEqual(priceOf(good.id));
      }
    }
  });

  it("fills the new general-store clutter on the first visit", () => {
    const shop = createShops(world).find((s) => s.kind === "general")!;
    syncShop(shop, 1);
    for (const id of ["matches", "lighter", "cereal", "canOpener", "jerky"]) {
      const row = shopRows(shop, 1).find((r) => r.id === id);
      expect(row, id).toBeTruthy();
      expect(row!.stock, id).toBeGreaterThan(0);
      expect(row!.stock).toBeLessThanOrEqual(row!.capped);
    }
  });

  it("sells a melee weapon on the gun-shop rack", () => {
    // Not every town rolls a gun shop: walk a few seeds until one does.
    let shop = createShops(world).find((s) => s.kind === "guns");
    for (const seed of [11, 12, 13, 14, 15, 16, 17, 18]) {
      if (shop) break;
      shop = createShops(generateWorld(seed)).find((s) => s.kind === "guns");
    }
    expect(shop, "no seed produced a gun shop").toBeTruthy();
    syncShop(shop!, 1);
    const rows = shopRows(shop!, 1).filter((r) => ["bat", "crowbar", "machete"].includes(r.id));
    expect(rows.length).toBe(3);
    expect(rows.every((r) => r.stock > 0 && r.price > 0)).toBe(true);
  });
});

/* ------------------------------------------- bought / crafted gear lands */

describe("bought or crafted gear reaches a slot", () => {
  it("moves a gun carried in the bag into a weapon slot", () => {
    // Regression: a gun bought at the counter stayed an inert inventory row
    // because only the loot path called carryWeapon().
    const s = createState(world);
    s.inventory = { pistol: 1 };
    s.weapons = [null, null, null];
    s.slot = 0;
    expect(stowCarriedWeapon(s, "pistol")).toBe(true);
    expect(s.inventory.pistol).toBeUndefined();
    expect(s.weapons[0]?.id).toBe("pistol");
    expect(s.slot).toBe(0);
    expect(s.weapons[0]?.mag).toBe(WEAPONS.pistol.mag);
  });

  it("keeps the gun in the bag when every slot is taken", () => {
    const s = createState(world);
    s.inventory = { shotgun: 2 };
    s.weapons = [createWeapon("pistol"), createWeapon("pistol"), createWeapon("pistol")];
    expect(stowCarriedWeapon(s, "shotgun")).toBe(false);
    expect(s.inventory.shotgun).toBe(2);
    expect(s.notices.some((n) => n.includes("stays in your bag"))).toBe(true);
    // One call must consume at most one gun even on failure.
    expect(s.weapons.every((w) => w?.id === "pistol")).toBe(true);
  });

  it("fits a crafted suppressor onto the carried pistol", () => {
    // Regression: crafting a suppressor consumed the parts and left the part
    // in the bag; attachItem() was unreachable from the craft panel.
    const s = createState(world);
    s.weapons = [createWeapon("pistol"), null, null];
    s.inventory = { suppressor: 1 };
    expect(fitCarriedAttachment(s, "suppressor")).toBe(true);
    expect(s.inventory.suppressor).toBeUndefined();
    expect(s.weapons[0]?.attachments).toContain("suppressor");
  });

  it("leaves an attachment in the bag when no gun can take it", () => {
    const s = createState(world);
    s.weapons = [null, null, null];
    s.inventory = { scope: 1 };
    expect(fitCarriedAttachment(s, "scope")).toBe(false);
    expect(s.inventory.scope).toBe(1);
    expect(s.notices.some((n) => n.includes("No gun can take"))).toBe(true);
  });

  it("ignores ids that are not weapons or attachments", () => {
    const s = createState(world);
    s.inventory = { cloth: 1 };
    expect(stowCarriedWeapon(s, "cloth")).toBe(false);
    expect(fitCarriedAttachment(s, "cloth")).toBe(false);
    expect(s.inventory.cloth).toBe(1);
  });

  it("sells a real pistol over the gun-shop counter, and it can be fired", () => {
    // The catalogue used to list `pipePistol`, an id with no item definition:
    // the buyer paid gold for a phantom. Buying the real pistol must put a
    // working gun in a slot.
    let shop = createShops(world).find((s) => s.kind === "guns");
    for (const seed of [11, 12, 13, 14, 15, 16, 17, 18]) {
      if (shop) break;
      shop = createShops(generateWorld(seed)).find((s) => s.kind === "guns");
    }
    expect(shop).toBeTruthy();
    syncShop(shop!, 1);
    const s = createState(world);
    s.weapons = [null, null, null];
    s.inventory = {};
    addGold(s.inventory, 400);
    const before = goldTotal(s.inventory);
    const r = buyGood(shop!, s.inventory, "pistol", 1, 1);
    expect(r.ok).toBe(true);
    expect(goldTotal(s.inventory)).toBeLessThan(before);
    expect(stowCarriedWeapon(s, "pistol")).toBe(true);
    expect(s.weapons[0]?.id).toBe("pistol");
    expect(ITEMS.pipePistol).toBeUndefined(); // the phantom id is gone
    expect(Object.values(SHOP_DEFS).some((d) => d.goods.some((g) => g.id === "pipePistol"))).toBe(false);
  });
});

/* ------------------------------------------- remaining public surface */

describe("shop helpers", () => {
  it("finds the closest shop inside the radius and nothing outside it", () => {
    const shops = createShops(world);
    const shop = shops[2]!;
    const hit = shopNear(shops, shop.x + 10, shop.y + 4, 52);
    expect(hit?.id).toBe(shop.id);
    expect(shopNear(shops, shop.x + 5000, shop.y, 52)).toBe(null);
    // A tighter radius than the offset must miss.
    expect(shopNear([shop], shop.x + 60, shop.y, 52)).toBe(null);
  });

  it("refreshes every shop in one pass", () => {
    const shops = createShops(world);
    syncShops(shops, 5);
    expect(shops.every((sh) => sh.day === 5)).toBe(true);
    expect(shops.every((sh) => Object.values(sh.stock).every((n) => n >= 0))).toBe(true);
  });

  it("lists only sellable goods by price, highest first, never gold", () => {
    const shop = createShops(world).find((s) => s.kind === "general")!;
    const inv: Record<string, number> = { scrap: 2, cloth: 5, goldCoin: 30, goldBar: 1, bandage: 1 };
    const rows = sellRows(shop, inv);
    expect(rows.some((r) => r.id.startsWith("gold"))).toBe(false);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1]!.price).toBeGreaterThanOrEqual(rows[i]!.price);
    expect(rows.find((r) => r.id === "cloth")?.have).toBe(5);
  });

  it("describes the next upgrade in a way a player can read", () => {
    const shop = createShops(world).find((s) => s.kind === "farm")!;
    const first = upgradeOffer(shop)!;
    expect(first.label).toContain("0/3");
    expect(first.cost).toBeGreaterThan(0);
    shop.staff = 3;
    const land = upgradeOffer(shop)!;
    expect(land.kind).toBe("land");
    expect(land.label.toLowerCase()).toContain("land");
    shop.land = 3;
    expect(upgradeOffer(shop)).toBe(null);
  });
});

describe("housing labels", () => {
  it("names every kind of bed and marks the expired ones", () => {
    const s = createState(world);
    expect(homeLabel(s)).toBe("no bed");
    s.home = { x: 0, y: 0, town: "", kind: "owned", until: 0 };
    expect(homeLabel(s)).toBe("homestead in the wild");
    s.home = { x: 0, y: 0, town: "Tarn", kind: "owned", until: 0 };
    expect(homeLabel(s)).toBe("lot in Tarn");
    s.day = 3;
    s.home = { x: 0, y: 0, town: "Tarn", kind: "rented", until: 4 };
    expect(homeLabel(s)).toBe("room in Tarn");
    s.day = 9;
    expect(homeLabel(s)).toContain("expired");
    s.home = { x: 0, y: 0, town: "Tarn", kind: "friend", until: 9 };
    expect(homeLabel(s)).toContain("staying with a friend");
    s.day = 10;
    expect(homeLabel(s)).toContain("over");
  });
});

describe("townsfolk helpers", () => {
  it("ranks friendship titles by threshold", () => {
    expect(friendTitle(-10)).toBe("stranger");
    expect(friendTitle(0)).toBe("stranger");
    expect(friendTitle(5)).toBe("stranger who knows your name");
    expect(friendTitle(20)).toBe("acquaintance");
    expect(friendTitle(50)).toBe("friend");
    expect(friendTitle(80)).toBe("close friend");
    expect(friendTitle(100)).toBe("close friend");
  });

  it("repeats a line for two hours, then moves on", () => {
    const folk = createFolk(world, createShops(world));
    // The apothecary only ever says one thing, so check the trades that have a
    // real line pool.
    for (const f of folk.filter((x) => x.prof === "farmer" || x.prof === "shopkeeper").slice(0, 4)) {
      expect(chatter(f, 600)).toBe(chatter(f, 600 + 119));
      const lines = new Set([chatter(f, 0), chatter(f, 120), chatter(f, 240), chatter(f, 360), chatter(f, 480)]);
      expect(lines.size).toBeGreaterThan(1);
    }
  });
});

describe("vehicle helpers", () => {
  it("names a missing vehicle instead of crashing", () => {
    expect(vehicleName(null)).toBe("vehicle");
    expect(vehicleName(undefined)).toBe("vehicle");
    expect(vehicleName({ kind: "pickup" } as never)).toBe("Pickup");
  });

  it("only claims a car is at hand inside 56 px", () => {
    const s = createState(world);
    const v = s.vehicles[0]!;
    s.player.x = v.x + 40;
    s.player.y = v.y;
    expect(vehicleNear(s)).toBe(true);
    s.player.x = v.x + 200;
    expect(vehicleNear(s)).toBe(false);
  });

  it("moves one gun out of a stack of two", () => {
    const s = createState(world);
    s.weapons = [null, null, null];
    s.inventory = { pistol: 2 };
    expect(stowCarriedWeapon(s, "pistol")).toBe(true);
    expect(s.inventory.pistol).toBe(1);
    expect(s.weapons.filter(Boolean)).toHaveLength(1);
  });
});

describe("dialogue variety", () => {
  // A profession with a single line repeats it every two hours, which reads as
  // a broken NPC. Two lines is the floor for every trade in town.
  it("gives every trade at least two things to say", () => {
    const professions = Object.keys(CHATTER) as Array<keyof typeof CHATTER>;
    expect(professions.length).toBeGreaterThanOrEqual(10);
    for (const prof of professions) {
      expect(CHATTER[prof].length, prof).toBeGreaterThanOrEqual(2);
      expect(CHATTER[prof].every((line) => line.trim().length > 10), prof).toBe(true);
    }
  });
});
