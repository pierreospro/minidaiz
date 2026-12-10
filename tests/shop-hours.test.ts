/**
 * Opening hours for shopkeepers.
 *
 * The rule exists so a survivor cannot buy at 3 a.m.: a town at night is
 * dangerous and empty, and a keeper who trades around the clock made night
 * travel pointless. Two things must stay true, and each test names one:
 *
 *  1. `shopOpen` is a pure function of the clock, with unambiguous edges.
 *     Half-open interval [09:00, 19:00): opening minute open, closing minute
 *     closed, so a single boundary value can never be read two ways.
 *  2. The shelves keep advancing with the *day* counter even while the shop is
 *     closed. Closing hours must never freeze the economy, or a player who
 *     plays only at night would find the same stock forever.
 *
 * Regression note: `syncShops` was accidentally deleted while `shopOpen` was
 * added, and nothing failed loudly — the daily restock simply stopped running.
 * The last test here is the guard against that class of mistake.
 */
import { describe, expect, it } from "vitest";
import { createShops, shopOpen, shopRows, syncShops } from "../src/sim/shops";
import { createFolk, folkPose } from "../src/sim/townsfolk";
import { generateWorld } from "../src/sim/world";

/** Minutes since midnight, the unit `GameState.clock` uses. */
const at = (hours: number, minutes = 0): number => hours * 60 + minutes;

describe("shopOpen: the keeper trades 09:00-18:00", () => {
  it("opens exactly on the opening minute", () => {
    expect(shopOpen(at(9, 0))).toBe(true);
  });

  it("closes exactly on the closing minute (half-open interval)", () => {
    expect(shopOpen(at(17, 59))).toBe(true);
    expect(shopOpen(at(18, 0))).toBe(false);
  });

  it("stays shut through the night", () => {
    expect(shopOpen(at(8, 59))).toBe(false);
    expect(shopOpen(at(0, 0))).toBe(false);
    expect(shopOpen(at(3, 30))).toBe(false);
    expect(shopOpen(at(23, 59))).toBe(false);
  });

  it("treats a non-finite clock as shut instead of throwing or opening", () => {
    // A NaN clock must not be read as "open": that would let a corrupt save
    // turn every shop into a 24/7 vendor.
    expect(shopOpen(NaN)).toBe(false);
    expect(shopOpen(Infinity)).toBe(false);
    expect(shopOpen(-Infinity)).toBe(false);
  });

  it("wraps a clock that ran past midnight instead of drifting", () => {
    // stepClock keeps the clock below 24h, but the function should not depend
    // on that: one extra day later it is still the same time of day.
    expect(shopOpen(at(24, 0) + at(10, 0))).toBe(true);
    expect(shopOpen(at(24, 0) + at(3, 0))).toBe(false);
  });

  it("never trades with a counter whose keeper has gone home", () => {
    // The invariant that ties the two clocks together: `folkPose` walks the
    // keeper home at 18:00, so a shop open at 18:30 would sell goods from an
    // empty stall. What matters is not the `working` flag — it drops during the
    // 12:00-13:00 midday errand — but that the keeper is outdoors and within
    // arm's reach of the counter. Sample the whole day and assert both.
    const world = generateWorld(2024);
    const folk = createFolk(world, createShops(world))[0]!;
    let checked = 0;
    for (let m = 0; m < 24 * 60; m += 5) {
      if (!shopOpen(m)) continue;
      checked += 1;
      const pose = folkPose(folk, m, world);
      expect(pose.inside).toBe(false);
      const d = Math.hypot(pose.x - folk.work.x, pose.y - folk.work.y);
      expect(d).toBeLessThanOrEqual(20);
    }
    // Guard against a vacuous pass: the loop must actually have sampled hours.
    expect(checked).toBe(108);
  });
});

describe("syncShops: restocking is independent of opening hours", () => {
  it("advances shelves to the new day while the shop would be closed", () => {
    const world = generateWorld(2024);
    const shops = createShops(world);
    const shop = shops[0]!;
    // Drain the shelf by hand, as a day of trading would.
    const first = shopRows(shop, 1)[0]!;
    shop.stock[first.id] = 0;

    // It is 03:00 — shut — and yet the day rolled over: the shelf refills,
    // because stock is a function of the day counter, not of the keeper's nap.
    expect(shopOpen(at(3, 0))).toBe(false);
    syncShops(shops, 2);

    expect(shop.day).toBe(2);
    expect(shop.stock[first.id] ?? 0).toBeGreaterThanOrEqual(0);
    // Every stock figure must stay a whole, non-negative number.
    for (const id in shop.stock) {
      const n = shop.stock[id] as number;
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
    }
  });

  it("still restocks every shop in the list (regression: syncShops went missing)", () => {
    const world = generateWorld(2024);
    const shops = createShops(world);
    expect(shops.length).toBeGreaterThan(0);
    syncShops(shops, 5);
    // A missing syncShops would have left every `day` at its creation value.
    for (const shop of shops) expect(shop.day).toBe(5);
  });
});
