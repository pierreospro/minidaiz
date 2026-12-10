import { beforeEach, describe, expect, it } from "vitest";
import { mulberry32 } from "../src/engine/rng";
import {
  addItem,
  affordable,
  clockString,
  createState,
  discoveredCount,
  dropItem,
  dropWeapon,
  emptyInput,
  GAME_MIN_PER_SEC,
  itemTotal,
  nearestContainer,
  nearestDrop,
  nightAmount,
  openContainer,
  pickupDrop,
  CAMPER,
  SIM_DT,
  step,
  solidAt,
  stepCamper,
  storeLoot,
  takeAllLoot,
  takeLoot,
  type InputState,
} from "../src/sim/sim";
import { seasonOf } from "../src/sim/economy";
import {
  FRIEND_GATE,
  canStayWith,
  claimPlot,
  claimWild,
  homeIsCurrent,
  rentRoom,
  stayWith,
} from "../src/sim/housing";
import {
  biomeAt,
  biomeHash,
  blockedAt,
  G,
  generateWorld,
  homeTown,
  MAX_POIS,
  TILE,
  tilesHash,
  WORLD_PX,
  WORLD_TILES,
} from "../src/sim/world";
import { parseSave, restore, serialize } from "../src/sim/save";

/** Towns are zombie-free, so combat tests step just outside the safe ring. */
function outOfTown(s: { player: { x: number; y: number } }, w: ReturnType<typeof generateWorld>): void {
  const t = homeTown(w);
  if (!t) return;
  for (let d = t.r * TILE + 90; d < t.r * TILE + 700; d += 40) {
    for (const [dx, dy] of [
      [d, 0],
      [0, d],
      [-d, 0],
      [0, -d],
    ] as const) {
      const x = t.x + dx;
      const y = t.y + dy;
      if (x < 80 || y < 80 || x > WORLD_PX - 80 || y > WORLD_PX - 80) continue;
      if (blockedAt(w, x, y)) continue;
      s.player.x = x;
      s.player.y = y;
      return;
    }
  }
}
import { RECIPES, blockReason, canCraft, craft } from "../src/sim/craft";
import { addGold, goldTotal, payGold } from "../src/sim/economy";
import {
  buyGood,
  createShops,
  sellGood,
  shopRows,
  supplyFactor,
  syncShop,
  upgradeOffer,
  upgradeShop,
} from "../src/sim/shops";
import { addFriendship, createFolk, folkPose } from "../src/sim/townsfolk";
import { BIOME } from "../src/sim/biomes";
import { ITEMS, rollLoot, type ContainerKind } from "../src/sim/loot";
import {
  armorOf,
  carriedSize,
  capacityOf,
  equipItem,
  equipKnifeToShoe,
  meleeBonusOf,
  shoesAllowKnife,
  unequipSlot,
  warmthOf,
} from "../src/sim/equipment";
import {
  aliveZombies,
  damagePlayer,
  MELEE_DAMAGE,
  PLAYER_MAX_HP,
  spawnZombie,
  useBandage,
} from "../src/sim/combat";
import {
  build,
  canAfford,
  canPlace,
  gather,
  gatherableAt,
  canStand,
  repairStructure,
  structureMaxHp,
  updateSupport,
  toggleDoor,
  updateStructures,
} from "../src/sim/base";
import { enterVehicle, exitVehicle, nearestVehicle, refuel, updateVehicle, upgradeVehicle, vehicleNear } from "../src/sim/vehicles";
import { acceptQuest, claimQuest, recruitDog, townTraders, trade, updateDog } from "../src/sim/people";
import { RECRUIT_REP, createVillagers, recruitVillager, reputationLine, talkTo, updateVillagers } from "../src/sim/villagers";
import { MAX_LEVEL, carryBonus, gainXp, levelForXp, maxHpBonus, meleeMul, xpProgress } from "../src/sim/progression";
import { gainProficiency, profDamageMul, profLevel } from "../src/sim/proficiency";
import {
  WEAPONS,
  activeWeapon,
  attachItem,
  createWeapon,
  magCapacity,
  repairWeapon,
  startReload,
  switchWeapon,
} from "../src/sim/weapons";
import {
  addBleeding,
  addInfection,
  SEASONS,
  addWound,
  applyTourniquet,
  bandage,
  bloodLitres,
  updateVitals,
  canSleep,
  cook,
  fireNear,
  seasonName,
  sleepUntilMorning,
  takeAntibiotics,
  useFood,
  useWater,
  weatherAt,
} from "../src/sim/survival";

const SEEDS = [20261130, 12345, 777, 424242, 8, 99];

beforeEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("world generation", () => {
  it("is deterministic for a seed", () => {
    const a = generateWorld(12345);
    const b = generateWorld(12345);
    expect(tilesHash(a)).toBe(tilesHash(b));
    expect(biomeHash(a)).toBe(biomeHash(b));
    expect(a.spawn).toEqual(b.spawn);
    expect(a.props.length).toBe(b.props.length);
    expect(a.containers.length).toBe(b.containers.length);
    expect(a.pois.length).toBe(b.pois.length);
    expect(a.containers.map((c) => c.loot)).toEqual(b.containers.map((c) => c.loot));
  });

  it("differs between seeds", () => {
    const a = generateWorld(1);
    const b = generateWorld(2);
    expect(tilesHash(a)).not.toBe(tilesHash(b));
    expect(biomeHash(a)).not.toBe(biomeHash(b));
  });

  it("spawns on walkable ground", () => {
    for (const seed of SEEDS) {
      const w = generateWorld(seed);
      expect(blockedAt(w, w.spawn.x, w.spawn.y)).toBe(false);
      expect(w.spawn.x).toBeGreaterThan(0);
      expect(w.spawn.y).toBeGreaterThan(0);
      expect(w.spawn.x).toBeLessThan(WORLD_PX);
      expect(w.spawn.y).toBeLessThan(WORLD_PX);
    }
  });

  it("covers every biome on a map", () => {
    for (const seed of SEEDS) {
      const w = generateWorld(seed);
      const seen = new Set<number>();
      for (let i = 0; i < w.biome.length; i++) seen.add(w.biome[i] as number);
      for (const b of [BIOME.Meadow, BIOME.Forest, BIOME.Marsh, BIOME.Highlands, BIOME.Farmland]) {
        expect(seen.has(b), `seed ${seed} missing biome ${b}`).toBe(true);
      }
      expect(biomeAt(w, -1, -1)).toBe(BIOME.Meadow);
      expect(biomeAt(w, WORLD_TILES, WORLD_TILES)).toBe(BIOME.Meadow);
    }
  });

  it("blocks water, rock and solid props", () => {
    const w = generateWorld(4242);
    let water = false;
    for (let i = 0; i < w.tiles.length && !water; i++) {
      if (w.tiles[i] === 4 || w.tiles[i] === 5 || w.tiles[i] === 6) water = true;
    }
    expect(water).toBe(true);
    const solid = w.props.filter((p) =>
      ["tree", "pine", "rock", "deadTree", "log", "wall", "fence", "hayBale", "well"].includes(p.kind),
    );
    expect(solid.length).toBeGreaterThan(0);
    for (const p of solid.slice(0, 120)) {
      const tx = Math.floor(p.x / TILE);
      const ty = Math.floor(p.y / TILE);
      expect(w.blocked[ty * WORLD_TILES + tx]).toBe(1);
    }
  });

  it("always raises at least one town, whatever the seed", () => {
    for (const seed of [...SEEDS, 68567378, 1, 999, 424242, 7]) {
      const w = generateWorld(seed);
      expect(w.pois.filter((p) => p.kind === "town").length).toBeGreaterThanOrEqual(1);
      expect(w.buildings.length).toBeGreaterThan(12);
    }
  });

  it("places spaced points of interest with containers", () => {
    for (const seed of SEEDS) {
      const w = generateWorld(seed);
      expect(w.pois.length).toBeGreaterThanOrEqual(5);
      expect(w.pois.length).toBeLessThanOrEqual(MAX_POIS);
      expect(w.containers.length).toBeGreaterThanOrEqual(15);

      for (let i = 0; i < w.pois.length; i++) {
        for (let j = i + 1; j < w.pois.length; j++) {
          const a = w.pois[i]!;
          const b = w.pois[j]!;
          const d = Math.hypot(a.x - b.x, a.y - b.y) / TILE;
          expect(d).toBeGreaterThanOrEqual(24);
        }
      }

      for (const poi of w.pois) {
        expect(poi.r).toBeGreaterThan(0);
        expect(poi.discovered).toBe(false);
        const tx = Math.floor(poi.x / TILE);
        const ty = Math.floor(poi.y / TILE);
        expect(w.blocked[ty * WORLD_TILES + tx]).toBe(0);
        expect(tx).toBeGreaterThan(0);
        expect(ty).toBeGreaterThan(0);
        expect(tx).toBeLessThan(WORLD_TILES);
        expect(ty).toBeLessThan(WORLD_TILES);
      }
    }
  });

  it("gives every container valid deterministic loot", () => {
    const w = generateWorld(20261130);
    const ids = new Set<number>();
    for (const c of w.containers) {
      expect(ids.has(c.id)).toBe(false);
      ids.add(c.id);
      expect(c.loot.length).toBeGreaterThanOrEqual(1);
      expect(c.loot.length).toBeLessThanOrEqual(3);
      for (const s of c.loot) {
        expect(ITEMS[s.id], `unknown item ${s.id}`).toBeTruthy();
        expect(s.n).toBeGreaterThan(0);
      }
      const tx = Math.floor(c.x / TILE);
      const ty = Math.floor(c.y / TILE);
      expect(w.blocked[ty * WORLD_TILES + tx]).toBe(1);
      expect(c.loot).toEqual(rollLoot(w.seed, c.id, c.kind, c.lootType, c.lootTier));
    }
    expect(w.containers.some((c) => c.kind === "crate")).toBe(true);
    expect(w.containers.some((c) => c.kind === "backpack")).toBe(true);
  });

  it("builds towns with enterable loot buildings", () => {
    for (const seed of [SEEDS[0]!, SEEDS[2]!, SEEDS[5]!]) {
      const w = generateWorld(seed);
      const towns = w.pois.filter((p) => p.kind === "town");
      expect(towns.length).toBeGreaterThanOrEqual(3);
      expect(w.buildings.length).toBeGreaterThanOrEqual(towns.length * 5);
      expect(w.props.some((p) => p.kind === "well")).toBe(true);
      for (const b of w.buildings) {
        const dtx = Math.floor(b.doorX / TILE);
        const dty = Math.floor(b.doorY / TILE);
        expect(w.blocked[dty * WORLD_TILES + dtx]).toBe(0);
        expect(w.tiles[dty * WORLD_TILES + dtx]).toBe(G.Wood);
        for (let y = b.y + 1; y < b.y + b.h - 1; y++) {
          for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
            expect(w.tiles[y * WORLD_TILES + x]).toBe(G.Wood);
          }
        }
      }
      expect(w.containers.some((c) => c.lootType && (c.lootTier ?? 0) > 0)).toBe(true);
    }
  });

  it("rolls loot for every container kind", () => {
    const kinds: ContainerKind[] = ["crate", "barrel", "car", "backpack", "locker"];
    for (const kind of kinds) {
      for (let id = 0; id < 20; id++) {
        const a = rollLoot(1234, id, kind);
        const b = rollLoot(1234, id, kind);
        expect(a).toEqual(b);
        expect(a.length).toBeGreaterThanOrEqual(1);
        for (const s of a) expect(ITEMS[s.id]).toBeTruthy();
      }
    }
  });
});

describe("movement", () => {
  it("walks and turns on open ground", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const startX = s.player.x;
    const inp: InputState = { ...emptyInput(), right: true };
    for (let i = 0; i < 30; i++) step(s, w, inp);
    expect(s.player.x).toBeGreaterThan(startX);
    expect(s.player.dir).toBe(2);
  });

  it("never enters a blocked tile", () => {
    for (const seed of [3, 55, 777]) {
      const w = generateWorld(seed);
      const s = createState(w);
      s.spawnTimer = 1e9;
      const rnd = mulberry32(seed ^ 0xabcdef);
      for (let i = 0; i < 2500; i++) {
        const inp: InputState = {
          up: rnd() < 0.3,
          down: rnd() < 0.3,
          left: rnd() < 0.3,
          right: rnd() < 0.3,
          sprint: rnd() < 0.4,
          attack: false,
          melee: false,
        };
        step(s, w, inp);
        expect(Number.isFinite(s.player.x)).toBe(true);
        expect(Number.isFinite(s.player.y)).toBe(true);
        expect(blockedAt(w, s.player.x, s.player.y)).toBe(false);
      }
      expect(s.player.x).toBeGreaterThanOrEqual(8);
      expect(s.player.x).toBeLessThanOrEqual(WORLD_PX - 8);
    }
  }, 30000);

  it("keeps the clock inside a day and advances days", () => {
    const w = generateWorld(8);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.day = 2;
    s.clock = 24 * 60 - 0.001;
    for (let i = 0; i < 2000; i++) {
      s.vitals.food = 100;
      s.vitals.water = 100;
      s.vitals.warmth = 100;
      step(s, w, emptyInput());
    }
    expect(s.clock).toBeGreaterThanOrEqual(0);
    expect(s.clock).toBeLessThan(24 * 60);
    expect(s.day).toBe(3);
    expect(clockString(0)).toBe("00:00");
    expect(clockString(13 * 60 + 5)).toBe("13:05");
  }, 30000);

  it("darkens at night", () => {
    expect(nightAmount(13 * 60)).toBeLessThan(0.02);
    expect(nightAmount(1 * 60)).toBeGreaterThan(0.9);
    expect(nightAmount(6 * 60)).toBeGreaterThan(0.2);
  });
});

describe("loot and inventory", () => {
  it("opens a container without auto-taking loot", () => {
    const w = generateWorld(4321);
    const s = createState(w);
    const c = w.containers[0]!;
    s.player.x = c.x;
    s.player.y = c.y;
    expect(nearestContainer(s, w)).toBe(0);

    const before = itemTotal(s);
    const firstId = c.loot[0]!.id;
    const firstN = c.loot[0]!.n;
    expect(openContainer(s, w, 0)).toBe(true);
    expect(c.looted).toBe(true);
    expect(itemTotal(s)).toBe(before);
    expect(takeLoot(s, w, { type: "container", index: 0 }, firstId)).toBe(true);
    expect(itemTotal(s)).toBe(before + firstN);
    expect(c.loot.some((x) => x.id === firstId)).toBe(false);

    const scrapBefore = c.loot.find((x) => x.id === "scrap")?.n ?? 0;
    s.inventory.scrap = 3;
    expect(storeLoot(s, w, { type: "container", index: 0 }, "scrap")).toBe(true);
    expect(s.inventory.scrap).toBeUndefined();
    expect(c.loot.find((x) => x.id === "scrap")?.n).toBe(scrapBefore + 3);
  });

  it("can take everything from an opened container", () => {
    const w = generateWorld(4321);
    const s = createState(w);
    const c = w.containers[0]!;
    s.player.x = c.x;
    s.player.y = c.y;
    const total = c.loot.reduce((n, x) => n + x.n, 0);
    const before = itemTotal(s);
    expect(openContainer(s, w, 0)).toBe(true);
    expect(takeAllLoot(s, w, { type: "container", index: 0 })).toBe(total);
    expect(c.loot).toEqual([]);
    expect(itemTotal(s)).toBe(before + total);
  });

  it("refuses a container out of reach", () => {
    const w = generateWorld(55);
    const s = createState(w);
    const c = w.containers[0]!;
    s.player.x = 8;
    s.player.y = 8;
    expect(openContainer(s, w, 0)).toBe(false);
    expect(c.looted).toBe(false);
  });

  it("moves with an analog direction instead of snapping to an axis", () => {
    const w = generateWorld(12);
    const s = createState(w);
    s.player.x = w.spawn.x;
    s.player.y = w.spawn.y;
    const x0 = s.player.x;
    const y0 = s.player.y;
    const inp = { ...emptyInput(), moveX: 0.7071, moveY: 0.7071 };
    for (let i = 0; i < 6; i++) step(s, w, inp);
    expect(s.player.x).toBeGreaterThan(x0 + 3);
    expect(s.player.y).toBeGreaterThan(y0 + 3);
  });

  it("drops items into the world and picks them back up", () => {
    const w = generateWorld(77);
    const s = createState(w);
    s.inventory.waterBottle = 8;
    expect(dropItem(s, "waterBottle", 8)).toBe(true);
    expect(s.inventory.waterBottle).toBeUndefined();
    const d = nearestDrop(s);
    expect(d?.item).toBe("waterBottle");
    expect(d?.n).toBe(8);
    expect(pickupDrop(s, d!.id)).toBe(true);
    expect(s.inventory.waterBottle).toBe(8);
    expect(s.drops).toHaveLength(0);
  });

  it("counts inventory safely", () => {
    const w = generateWorld(7);
    const s = createState(w);
    s.inventory = {};
    addItem(s, "scrap", 3);
    addItem(s, "scrap", 2);
    addItem(s, "waterBottle", -4);
    addItem(s, "bandage", Number.NaN);
    expect(s.inventory.scrap).toBe(5);
    expect(s.inventory.waterBottle).toBeUndefined();
    expect(itemTotal(s)).toBe(5);
  });
});

describe("exploration", () => {
  it("reveals a point of interest when the player gets close", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    const poi = w.pois[0]!;
    expect(poi.discovered).toBe(false);
    s.player.x = poi.x;
    s.player.y = poi.y;
    step(s, w, emptyInput());
    expect(poi.discovered).toBe(true);
    expect(discoveredCount(w)).toBe(1);
  });
});

describe("saves", () => {
  it("round trips world state without loss", () => {
    const w = generateWorld(99);
    const s = createState(w);
    const inp: InputState = { ...emptyInput(), down: true, right: true, sprint: true };
    for (let i = 0; i < 400; i++) step(s, w, inp);

    const c = w.containers[0]!;
    s.player.x = c.x;
    s.player.y = c.y;
    openContainer(s, w, 0);
    takeLoot(s, w, { type: "container", index: 0 }, c.loot[0]!.id);
    dropItem(s, "bandage", 1);
    dropWeapon(s, 0);
    const poi = w.pois[0]!;
    s.player.x = poi.x;
    s.player.y = poi.y;
    step(s, w, emptyInput());

    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();

    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(serialize(s2, w2)).toBe(raw);
    expect(w2.containers[0]!.looted).toBe(true);
    expect(w2.containers[0]!.loot).toEqual(w.containers[0]!.loot);
    expect(s2.drops).toHaveLength(2);
    expect(w2.pois[0]!.discovered).toBe(true);
  });

  it("migrates a v1 save", () => {
    const raw = JSON.stringify({
      v: 1,
      seed: 42,
      ticks: 120,
      clock: 600,
      day: 2,
      player: { x: 100, y: 200, dir: 2, anim: 3 },
    });
    const sv = parseSave(raw);
    expect(sv).not.toBeNull();
    expect(sv!.v).toBe(12);
    expect(sv!.vitals.food).toBe(100);
    expect(sv!.inventory).toEqual([]);
    expect(sv!.looted).toEqual([]);
    expect(sv!.discovered).toEqual([]);
    expect(sv!.player.x).toBe(100);
    expect(sv!.player.hp).toBe(PLAYER_MAX_HP);
    expect(sv!.kills).toBe(0);
  });

  it("migrates a v2 save with full health", () => {
    const raw = JSON.stringify({
      v: 2,
      seed: 42,
      ticks: 120,
      clock: 600,
      day: 2,
      player: { x: 100, y: 200, dir: 2, anim: 3 },
      inventory: [["scrap", 2]],
      looted: [1],
      discovered: [0],
    });
    const sv = parseSave(raw);
    expect(sv).not.toBeNull();
    expect(sv!.v).toBe(12);
    expect(sv!.player.hp).toBe(PLAYER_MAX_HP);
    expect(sv!.kills).toBe(0);
    expect(sv!.inventory).toEqual([["scrap", 2]]);
  });

  it("rejects junk and clamps bad numbers", () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave("not json")).toBeNull();
    expect(parseSave('{"v":3}')).toBeNull();
    expect(parseSave('{"v":4}')).toBeNull();
    expect(parseSave('{"v":2}')).toBeNull();
    const bad = parseSave(
      JSON.stringify({
        v: 2,
        seed: 5,
        ticks: -10,
        clock: 99999,
        day: 0,
        player: { x: -5000, y: 1e9, dir: 9, anim: 3 },
        inventory: [["scrap", 4], ["bad"], [3, 4], ["cloth", -2], ["wood", 2.9]],
        looted: [1, -1, "x", 2.4],
        discovered: [0, "y"],
      }),
    );
    expect(bad).not.toBeNull();
    expect(bad!.ticks).toBe(0);
    expect(bad!.day).toBe(1);
    expect(bad!.clock).toBeLessThan(24 * 60);
    expect(bad!.player.x).toBe(8);
    expect(bad!.player.y).toBeLessThan(WORLD_PX);
    expect(bad!.player.dir).toBe(0);
    expect(bad!.inventory).toEqual([["scrap", 4], ["wood", 2]]);
    expect(bad!.looted).toEqual([1, 2]);
    expect(bad!.discovered).toEqual([0]);
    expect(bad!.kills).toBe(0);
    expect(bad!.player.hp).toBe(PLAYER_MAX_HP);
  });

  it("simulates a long run without corruption", () => {
    const w = generateWorld(5150);
    const s = createState(w);
    s.spawnTimer = 1e9;
    const rnd = mulberry32(9);
    for (let i = 0; i < 20000; i++) {
      const inp: InputState = {
        up: rnd() < 0.25,
        down: rnd() < 0.25,
        left: rnd() < 0.25,
        right: rnd() < 0.25,
        sprint: rnd() < 0.3,
        attack: false,
        melee: false,
      };
      step(s, w, inp);
    }
    expect(s.ticks).toBe(20000);
    expect(Number.isFinite(s.clock)).toBe(true);
    expect(Number.isFinite(s.player.anim)).toBe(true);
    expect(SIM_DT * 20000).toBeCloseTo(666.67, 1);
    expect(Object.keys(s.inventory).length).toBe(7);
    expect(s.inventory.bandage).toBe(2);
    expect(s.inventory.goldCoin).toBe(40);
  });
});

describe("gold as an item", () => {
  it("pays out in the fewest pieces and gives change back", () => {
    const inv: Record<string, number> = {};
    addGold(inv, 10250);
    expect(inv.goldBrick).toBe(1);
    expect(inv.goldBar).toBe(2);
    expect(inv.goldCoin).toBe(50);
    expect(goldTotal(inv)).toBe(10250);
    expect(payGold(inv, 157)).toBe(true);
    expect(goldTotal(inv)).toBe(10093);
    expect(inv.goldBrick).toBe(1);
    expect((inv.goldBar ?? 0) * 100 + (inv.goldCoin ?? 0)).toBe(93);
  });

  it("refuses a purchase it cannot cover", () => {
    const inv: Record<string, number> = { goldCoin: 5 };
    expect(payGold(inv, 12)).toBe(false);
    expect(goldTotal(inv)).toBe(5);
  });
});

describe("shops and stock", () => {
  it("opens shops in every town with real shelves", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const towns = w.pois.filter((p) => p.kind === "town").length;
    expect(s.shops.length).toBeGreaterThanOrEqual(towns);
    const general = s.shops.find((sh) => sh.kind === "general")!;
    syncShop(general, 1);
    expect(general.stock.cannedBeans ?? 0).toBeGreaterThan(0);
  });

  it("sells a unit, takes the gold and runs the shelf down", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const shop = s.shops.find((sh) => sh.kind === "general")!;
    syncShop(shop, 1);
    addGold(s.inventory, 200);
    const before = shop.stock.cannedBeans ?? 0;
    const r = buyGood(shop, s.inventory, "cannedBeans", 2, 1);
    expect(r.ok).toBe(true);
    expect(shop.stock.cannedBeans).toBe(before - 2);
    expect(s.inventory.cannedBeans).toBe(4);
    shop.stock.cannedBeans = 0;
    expect(buyGood(shop, s.inventory, "cannedBeans", 1, 1).ok).toBe(false);
  });

  it("only brings back what one keeper can produce per day", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const shop = s.shops.find((sh) => sh.kind === "general")!;
    syncShop(shop, 1);
    shop.stock.cannedBeans = 0;
    syncShop(shop, 2);
    expect(shop.stock.cannedBeans).toBe(5);
    syncShop(shop, 3);
    expect(shop.stock.cannedBeans).toBe(10);
    // it tops out at the shelf space, not at infinity
    syncShop(shop, 90);
    expect(shop.stock.cannedBeans).toBe(12);
  });

  it("has less on the farm stand in winter", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const farm = s.shops.find((sh) => sh.kind === "farm")!;
    syncShop(farm, 5);
    const springWheat = shopRows(farm, 5).find((r) => r.id === "wheat")!.capped;
    farm.day = 100;
    const winterWheat = shopRows(farm, 100).find((r) => r.id === "wheat")!.capped;
    expect(winterWheat).toBeLessThan(springWheat);
    expect(seasonOf(100)).toBe("winter");
  });

  it("pays gold for what you haul back", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const shop = s.shops.find((sh) => sh.kind === "general")!;
    syncShop(shop, 1);
    s.inventory.scrap = 4;
    const before = goldTotal(s.inventory);
    const r = sellGood(shop, s.inventory, "scrap", 4, 1);
    expect(r.ok).toBe(true);
    expect(goldTotal(s.inventory)).toBeGreaterThan(before);
    expect(s.inventory.scrap).toBeUndefined();
  });
});

describe("growing a shop", () => {
  it("hires hands that bring in more stock", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const shop = s.shops.find((sh) => sh.kind === "hardware")!;
    syncShop(shop, 1);
    const before = shop.stock.wood ?? 0;
    expect(upgradeOffer(shop)?.kind).toBe("staff");
    s.inventory.goldCoin = 0;
    addGold(s.inventory, 2000);
    const r = upgradeShop(shop, s.inventory);
    expect(r.ok).toBe(true);
    expect(shop.staff).toBe(1);
    shop.stock.wood = 0;
    syncShop(shop, 2);
    expect(shop.stock.wood ?? 0).toBeGreaterThan(before);
  });

  it("won't hire without the gold", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const shop = s.shops.find((sh) => sh.kind === "hardware")!;
    syncShop(shop, 1);
    s.inventory.goldCoin = 0;
    expect(upgradeShop(shop, s.inventory).ok).toBe(false);
    expect(shop.staff).toBe(0);
  });

  it("lets a farm work more ground once the hands are hired", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const farm = s.shops.find((sh) => sh.kind === "farm")!;
    farm.staff = 3;
    expect(upgradeOffer(farm)?.kind).toBe("land");
    addGold(s.inventory, 5000);
    expect(upgradeShop(farm, s.inventory).ok).toBe(true);
    expect(farm.land).toBe(1);
  });
});

describe("townsfolk keep hours", () => {
  it("puts a keeper in every shop and a few other trades in town", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    expect(s.folk.length).toBeGreaterThanOrEqual(s.shops.length);
    expect(s.folk.some((f) => f.prof === "farmer")).toBe(true);
    expect(s.folk.some((f) => f.prof === "fisher")).toBe(true);
    expect(s.folk.some((f) => f.prof === "innkeeper")).toBe(true);
  });

  it("is at work at nine and home at two in the morning", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const farmer = s.folk.find((f) => f.prof === "farmer")!;
    const morning = folkPose(farmer, 9 * 60);
    const night = folkPose(farmer, 2 * 60);
    expect(morning.working).toBe(true);
    expect(morning.inside).toBe(false);
    expect(night.inside).toBe(true);
    expect(Math.hypot(night.x - farmer.home.x, night.y - farmer.home.y)).toBeLessThan(1);
    // and the commute legs off the street instead of crossing rooftops
    const mid = folkPose(farmer, 6.7 * 60, w);
    expect(mid.inside).toBe(false);
    const town = w.pois.find((p) => p.name === farmer.town)!;
    expect(Math.abs(mid.x - town.x)).toBeLessThan(Math.abs(farmer.work.x - farmer.home.x) + 1);
  });
});

describe("housing", () => {
  it("lets you stake a claim in the wild for free", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.player.x = WORLD_PX / 2;
    s.player.y = WORLD_PX / 2;
    const r = claimWild(s, w);
    expect(r.ok).toBe(true);
    expect(s.home?.kind).toBe("owned");
    expect(homeIsCurrent(s)).toBe(true);
  });

  it("charges for a lot inside a town", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const town = w.pois.find((p) => p.kind === "town")!;
    s.player.x = town.x;
    s.player.y = town.y;
    expect(claimPlot(s, w).ok).toBe(false);
    addGold(s.inventory, 3000);
    const r = claimPlot(s, w);
    expect(r.ok).toBe(true);
    expect(s.home?.kind).toBe("owned");
    expect(s.home?.town).toBe(town.name);
  });

  it("rents a room for the night and expires the next day", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const inn = s.folk.find((f) => f.prof === "innkeeper")!;
    s.inventory.goldCoin = 0;
    expect(rentRoom(s, inn).ok).toBe(false);
    addGold(s.inventory, 60);
    const r = rentRoom(s, inn);
    expect(r.ok).toBe(true);
    expect(s.home?.kind).toBe("rented");
    expect(homeIsCurrent(s)).toBe(true);
    s.day = (s.home?.until ?? 0) + 1;
    expect(homeIsCurrent(s)).toBe(false);
  });

  it("only puts you up once you are actually friends", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const farmer = s.folk.find((f) => f.prof === "farmer")!;
    expect(canStayWith(s, farmer).ok).toBe(false);
    addFriendship(s, farmer, FRIEND_GATE);
    expect(canStayWith(s, farmer).ok).toBe(true);
    expect(stayWith(s, farmer).ok).toBe(true);
    expect(s.home?.kind).toBe("friend");
  });
});


describe("infected and combat", () => {
  const attackInput = (): InputState => ({ ...emptyInput(), attack: true, melee: true });

  it("takes two melee hits to down a walker", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    outOfTown(s, w);
    s.player.dir = 2;
    const z = spawnZombie(s, w, s.player.x + 20, s.player.y, "walker");
    expect(z.hp).toBe(66);
    expect(z.dead).toBe(false);

    step(s, w, attackInput());
    expect(z.hp).toBe(66 - MELEE_DAMAGE);
    expect(s.kills).toBe(0);
    expect(s.player.attackT).toBeGreaterThan(0);

    step(s, w, attackInput());
    expect(z.hp).toBe(66 - MELEE_DAMAGE);

    for (let i = 0; i < 16; i++) step(s, w, emptyInput());
    step(s, w, attackInput());
    expect(z.dead).toBe(true);
    expect(s.kills).toBe(1);
    expect(aliveZombies(s)).toBe(0);
  });

  it("only hits infected the player is facing", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.player.dir = 2;
    const behind = spawnZombie(s, w, s.player.x - 20, s.player.y, "walker");
    step(s, w, attackInput());
    expect(behind.hp).toBe(66);
  });

  it("hurts the player, then kills at zero health", () => {
    const w = generateWorld(55);
    const s = createState(w);
    expect(s.player.hp).toBe(PLAYER_MAX_HP);
    expect(damagePlayer(s, 25, s.player.x + 10, s.player.y)).toBe(true);
    expect(s.player.hp).toBe(75);
    expect(s.player.iframe).toBeGreaterThan(0);
    expect(damagePlayer(s, 25, s.player.x + 10, s.player.y)).toBe(false);
    expect(s.player.hp).toBe(75);

    s.player.iframe = 0;
    expect(damagePlayer(s, 999, s.player.x + 10, s.player.y)).toBe(true);
    expect(s.player.hp).toBe(0);
    expect(s.dead).toBe(true);
    const ticks = s.ticks;
    step(s, w, emptyInput());
    expect(s.ticks).toBe(ticks);
  });

  it("bandages heal and get used up", () => {
    const w = generateWorld(7);
    const s = createState(w);
    expect(s.inventory.bandage).toBe(2);
    expect(useBandage(s)).toBe(false);
    s.player.hp = 40;
    expect(useBandage(s)).toBe(true);
    expect(s.player.hp).toBe(60);
    expect(s.inventory.bandage).toBe(1);
    expect(useBandage(s)).toBe(true);
    expect(s.player.hp).toBe(80);
    expect(s.inventory.bandage).toBeUndefined();
    expect(useBandage(s)).toBe(false);
    expect(s.player.hp).toBe(80);
  });

  it("keeps every infected on walkable ground", () => {
    const w = generateWorld(424242);
    const s = createState(w);
    s.player.maxHp = 1e9;
    s.player.hp = 1e9;
    const rnd = mulberry32(77);
    for (let i = 0; i < 1200; i++) {
      step(s, w, {
        up: rnd() < 0.2,
        down: rnd() < 0.2,
        left: rnd() < 0.2,
        right: rnd() < 0.2,
        sprint: rnd() < 0.2,
        attack: rnd() < 0.5,
        melee: false,
      });
      for (const z of s.zombies) {
        if (z.dead) continue;
        expect(Number.isFinite(z.x)).toBe(true);
        expect(Number.isFinite(z.y)).toBe(true);
        expect(blockedAt(w, z.x, z.y)).toBe(false);
      }
    }
    expect(s.zombies.length).toBeGreaterThan(0);
  });

  it("spawns the same infected for the same seed and inputs", () => {
    const run = (): string => {
      const w = generateWorld(777);
      const s = createState(w);
      s.player.maxHp = 1e9;
      s.player.hp = 1e9;
      for (let i = 0; i < 600; i++) step(s, w, emptyInput());
      return JSON.stringify(
        s.zombies.map((z) => [z.id, z.kind, Math.round(z.x), Math.round(z.y), z.state, z.hp]),
      );
    };
    expect(run()).toBe(run());
  });

  it("puts more infected out at night", () => {
    const count = (clock: number): number => {
      const w = generateWorld(20261130);
      const s = createState(w);
      s.clock = clock;
      s.player.maxHp = 1e9;
      s.player.hp = 1e9;
      for (let i = 0; i < 900; i++) step(s, w, emptyInput());
      return aliveZombies(s);
    };
    const day = count(13 * 60);
    const night = count(1 * 60);
    expect(day).toBeGreaterThan(0);
    expect(night).toBeGreaterThan(day);
  });

  it("keeps the killed count and health across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.player.hp = 61;
    s.kills = 4;
    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(s2.player.hp).toBe(61);
    expect(s2.kills).toBe(4);
    expect(serialize(s2, w2)).toBe(raw);
  });

  it("keeps survival vitals across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.vitals.food = 41;
    s.vitals.water = 52;
    s.vitals.warmth = 23;
    s.vitals.stamina = 64;
    s.vitals.bleeding = 2;
    s.player.wounds = [{ zone: 1, sev: 2, tourniquet: 0 }];
    s.vitals.infection = 37;
    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(s2.vitals.food).toBe(41);
    expect(s2.vitals.water).toBe(52);
    expect(s2.vitals.warmth).toBe(23);
    expect(s2.vitals.stamina).toBe(64);
    expect(s2.vitals.bleeding).toBe(2);
    expect(s2.vitals.infection).toBe(37);
    expect(serialize(s2, w2)).toBe(raw);
  });

  it("keeps structures and gathered props across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.structures.push({ id: 1, kind: "campfire", x: 120, y: 140, hp: 42, fuel: 20, growth: 0, done: false });
    s.structures.push({ id: 2, kind: "crop", x: 140, y: 140, hp: 40, fuel: 0, growth: 0.55, done: false });
    s.gathered[7] = 9999;
    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(s2.structures.length).toBe(2);
    expect(s2.structures[0]!.kind).toBe("campfire");
    expect(s2.structures[0]!.hp).toBe(42);
    expect(s2.structures[1]!.growth).toBe(0.55);
    expect(s2.gathered[7]).toBe(9999);
    expect(serialize(s2, w2)).toBe(raw);
  });

  it("keeps guns, magazines and attachments across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.weapons[0] = { id: "rifle", mag: 3, condition: 62, attachments: ["scope", "extMag"] };
    s.weapons[1] = { id: "shotgun", mag: 2, condition: 91, attachments: ["suppressor"] };
    s.slot = 1;
    s.inventory.rifleAmmo = 14;
    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(s2.weapons[0]).toEqual({ id: "rifle", mag: 3, condition: 62, attachments: ["scope", "extMag"] });
    expect(s2.weapons[1]).toEqual({ id: "shotgun", mag: 2, condition: 91, attachments: ["suppressor"] });
    expect(s2.slot).toBe(1);
    expect(serialize(s2, w2)).toBe(raw);
  });
});

describe("guns", () => {
  it("shoots a walker down with the starting pistol", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.player.dir = 2;
    const z = spawnZombie(s, w, s.player.x + 70, s.player.y, "walker");
    const inp = (): InputState => ({ ...emptyInput(), attack: true });
    let shots = 0;
    for (let i = 0; i < 150 && !z.dead; i++) {
      const mag = activeWeapon(s)?.mag ?? 0;
      step(s, w, inp());
      if ((activeWeapon(s)?.mag ?? 0) < mag) shots++;
    }
    expect(z.dead).toBe(true);
    expect(shots).toBeGreaterThanOrEqual(3);
    expect(s.kills).toBe(1);
  });

  it("reloads from reserve ammunition", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.weapons[0]!.mag = 1;
    s.inventory.pistolAmmo = 10;
    expect(startReload(s)).toBe(true);
    for (let i = 0; i < 50; i++) step(s, w, emptyInput());
    expect(activeWeapon(s)!.mag).toBe(8);
    expect(s.inventory.pistolAmmo).toBe(3);
    expect(startReload(s)).toBe(false);
  });

  it("switches carried guns and attaches scopes and extended mags", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.weapons[1] = createWeapon("rifle");
    expect(switchWeapon(s, 1)).toBe(true);
    expect(activeWeapon(s)!.id).toBe("rifle");
    expect(switchWeapon(s, 2)).toBe(false);
    const rifle = s.weapons[1]!;
    attachItem(s, "extMag", rifle);
    expect(magCapacity(rifle)).toBe(Math.round(WEAPONS.rifle.mag * 1.6));
    attachItem(s, "scope", rifle);
    expect(rifle.attachments).toContain("scope");
  });

  it("loud guns pull infected from further than a pistol", () => {
    const quiet = generateWorld(2024);
    const a = createState(quiet);
    a.spawnTimer = 1e9;
    a.player.dir = 2;
    const zq = spawnZombie(a, quiet, a.player.x + 700, a.player.y, "walker");
    step(a, quiet, { ...emptyInput(), attack: true });
    expect(zq.state).toBe("wander");

    const loud = generateWorld(2024);
    const b = createState(loud);
    b.spawnTimer = 1e9;
    b.player.dir = 2;
    b.weapons[0] = createWeapon("rifle");
    const zl = spawnZombie(b, loud, b.player.x + 700, b.player.y, "walker");
    step(b, loud, { ...emptyInput(), attack: true });
    expect(zl.state).toBe("chase");
  });
});

describe("people", () => {
  it("recruits the dog with cooked meat and it bites infected", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    const d = s.dog!;
    s.player.x = d.x;
    s.player.y = d.y;
    s.inventory.cookedMeat = 1;
    expect(recruitDog(s)).toBe(true);
    expect(s.dog!.recruited).toBe(true);
    expect(s.inventory.cookedMeat).toBeUndefined();

    const z = spawnZombie(s, w, d.x + 24, d.y, "walker");
    const before = z.hp;
    for (let i = 0; i < 40; i++) updateDog(s, w, 1 / 30);
    expect(z.hp).toBeLessThan(before);
  });

  it("crafts bandages from cloth", () => {
    const w = generateWorld(2032);
    const s = createState(w);
    s.inventory.cloth = 3;
    expect(canCraft(s, "bandage")).toBe(true);
    const before = s.inventory.bandage ?? 0;
    expect(craft(s, "bandage")).toBe(true);
    expect(s.inventory.cloth).toBe(1);
    expect(s.inventory.bandage).toBe(before + 1);
    expect(canCraft(s, "bandage")).toBe(false);
    expect(craft(s, "bandage")).toBe(false);
  });

  it("trades resources and completes the cloth quest", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.inventory.cloth = 4;
    s.inventory.scrap = 3;
    expect(trade(s, 0)).toBe(true);
    expect(s.inventory.bandage).toBe(4);
    expect(s.inventory.cloth).toBe(2);
    expect(trade(s, 1)).toBe(true);
    expect(s.inventory.pistolAmmo).toBe(160);
    acceptQuest(s);
    s.inventory.cloth = 3;
    expect(claimQuest(s)).toBe(true);
    expect(s.questStage).toBe(2);
    expect(s.inventory.scope).toBe(1);
    expect(s.inventory.cloth).toBeUndefined();
  });

  it("runs the full trader quest chain", () => {
    const w = generateWorld(2031);
    const s = createState(w);
    acceptQuest(s);
    expect(s.questStage).toBe(1);
    s.inventory.cloth = 3;
    expect(claimQuest(s)).toBe(true);
    expect(s.questStage).toBe(2);
    expect(s.inventory.scope).toBe(1);
    s.inventory.scrap = 4;
    expect(claimQuest(s)).toBe(true);
    expect(s.questStage).toBe(3);
    expect(s.inventory.rifleAmmo).toBe(102);
    s.inventory.cookedMeat = 2;
    expect(claimQuest(s)).toBe(true);
    expect(s.questStage).toBe(4);
    expect(s.inventory.militaryPack).toBe(1);
    expect(claimQuest(s)).toBe(false);
  });

  it("spawns bandits when the player reaches a ruin", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    const ruin = w.pois.find((p) => p.kind === "ruin");
    expect(ruin).toBeTruthy();
    s.player.x = ruin!.x + 40;
    s.player.y = ruin!.y;
    for (let i = 0; i < 3; i++) step(s, w, emptyInput());
    expect(s.zombies.some((z) => z.kind === "bandit" && !z.dead)).toBe(true);
  });
});

describe("vehicles", () => {
  it("enters a nearby truck, drives it and burns fuel", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    const v = s.vehicles[0]!;
    s.player.x = v.x;
    s.player.y = v.y;
    expect(nearestVehicle(s)).not.toBeNull();
    expect(enterVehicle(s)).toBe(true);
    const x0 = v.x;
    const fuel0 = v.fuel;
    for (let i = 0; i < 90; i++) updateVehicle(s, w, 1 / 30, true, false, false, false);
    expect(v.fuel).toBeLessThan(fuel0);
    expect(Math.abs(v.x - x0) + Math.abs(v.y - (s.player.y))).toBeGreaterThan(0);
    expect(s.player.x).toBe(v.x);
    expect(exitVehicle(s)).toBe(true);
    expect(s.driving).toBe(false);
  });

  it("refuels from a fuel can", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.vehicles[0]!.fuel = 10;
    s.player.x = s.vehicles[0]!.x;
    s.player.y = s.vehicles[0]!.y;
    s.inventory.fuel = 1;
    expect(refuel(s)).toBe(true);
    expect(s.vehicles[0]!.fuel).toBe(45);
    expect(s.inventory.fuel).toBeUndefined();
    expect(refuel(s)).toBe(false);
  });

  it("runs down infected at speed", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    const v = s.vehicles[0]!;
    outOfTown(s, w);
    v.x = s.player.x;
    v.y = s.player.y;
    s.vehicle = v;
    s.driving = true;
    s.player.x = v.x;
    s.player.y = v.y;
    v.angle = 0;
    v.speed = 110;
    const z = spawnZombie(s, w, v.x + 18, v.y, "walker");
    updateVehicle(s, w, 1 / 30, true, false, false, false);
    expect(z.hp).toBeLessThan(66);
    expect(z.stagger).toBeGreaterThan(0);
  });
});

describe("base building", () => {
  function openSpot(w: ReturnType<typeof generateWorld>): { x: number; y: number; dir: 0 | 2 } {
    for (let ty = 40; ty < 280; ty += 2) {
      for (let tx = 40; tx < 280; tx += 2) {
        if (w.blocked[ty * 320 + tx] === 1 || w.blocked[ty * 320 + tx + 1] === 1) continue;
        if (w.blocked[(ty + 1) * 320 + tx] === 1) continue;
        return { x: tx * 16 + 8, y: ty * 16 + 15, dir: 2 };
      }
    }
    return { x: w.spawn.x, y: w.spawn.y, dir: 2 };
  }

  it("builds a campfire and spends the materials", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const spot = openSpot(w);
    s.player.x = spot.x;
    s.player.y = spot.y;
    s.player.dir = spot.dir;
    s.inventory.wood = 10;
    s.inventory.scrap = 5;
    expect(canAfford(s, "campfire")).toBe(true);
    expect(build(s, w, "campfire")).toBe(true);
    expect(s.structures.length).toBe(1);
    expect(s.structures[0]!.kind).toBe("campfire");
    expect(s.inventory.wood).toBe(5);
    expect(s.inventory.scrap).toBe(3);
    expect(build(s, w, "campfire")).toBe(false);
    s.inventory.wood = 0;
    s.inventory.scrap = 0;
    expect(canAfford(s, "barricade")).toBe(false);
  });

  it("gathers wood from a nearby tree and puts it on cooldown", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    let idx = -1;
    for (let i = 0; i < w.props.length; i++) {
      const p = w.props[i]!;
      if (p.kind === "tree" || p.kind === "pine" || p.kind === "deadTree" || p.kind === "log") {
        idx = i;
        s.player.x = p.x - 20;
        s.player.y = p.y;
        break;
      }
    }
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(gatherableAt(s, w)).toBe(idx);
    expect(gather(s, w, idx)).toBe(true);
    const wood = s.inventory.wood ?? 0;
    expect(wood).toBeGreaterThan(0);
    expect(gather(s, w, idx)).toBe(false);
    s.ticks += 1801;
    expect(gather(s, w, idx)).toBe(true);
  });

  it("refuses to gather when the bag is full", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    let idx = -1;
    for (let i = 0; i < w.props.length; i++) {
      const p = w.props[i]!;
      if (p.kind === "tree") {
        idx = i;
        s.player.x = p.x - 20;
        s.player.y = p.y;
        break;
      }
    }
    s.inventory.water = 60;
    expect(gather(s, w, idx)).toBe(false);
    expect(s.gathered[idx]).toBeUndefined();
  });

  it("spikes bleed infected that stand on them", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.structures.push({ id: 1, kind: "spikes", x: s.player.x + 60, y: s.player.y, hp: 90, fuel: 0, growth: 0, done: false });
    const z = spawnZombie(s, w, s.player.x + 60, s.player.y, "walker");
    const before = z.hp;
    for (let i = 0; i < 30; i++) updateStructures(s, w, 1 / 30);
    expect(z.hp).toBeLessThan(before);
  });
});

describe("survival", () => {
  it("drains food, water and warmth over half a day", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.player.x = w.spawn.x + 900;
    s.player.y = w.spawn.y + 700;
    for (let i = 0; i < 5400; i++) step(s, w, emptyInput());
    expect(s.vitals.food).toBeGreaterThan(60);
    expect(s.vitals.food).toBeLessThan(85);
    expect(s.vitals.water).toBeGreaterThan(50);
    expect(s.vitals.water).toBeLessThan(75);
    expect(s.vitals.warmth).toBeGreaterThan(40);
    expect(s.vitals.warmth).toBeLessThan(100);
  });

  it("starves to death with no food", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.vitals.food = 0;
    s.player.hp = 4;
    for (let i = 0; i < 3000 && !s.dead; i++) step(s, w, emptyInput());
    expect(s.dead).toBe(true);
    expect(s.deathCause).toBe("Starvation");
  });

  it("eats and drinks what is in the bag", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.vitals.food = 20;
    s.vitals.water = 20;
    expect(useFood(s)).toBe(true);
    expect(s.vitals.food).toBeGreaterThan(60);
    expect(s.inventory.cannedBeans).toBe(1);
    expect(useWater(s)).toBe(true);
    expect(s.vitals.water).toBeGreaterThan(70);
    expect(s.inventory.waterBottle).toBe(1);
    s.inventory = {};
    expect(useFood(s)).toBe(false);
    expect(useWater(s)).toBe(false);
  });

  it("bandages stop bleeding and antibiotics clear infection", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.player.hp = 40;
    addBleeding(s, 2);
    expect(s.vitals.bleeding).toBe(2);
    expect(bandage(s)).toBe(true);
    expect(s.vitals.bleeding).toBe(0);
    expect(s.player.hp).toBe(60);
    expect(s.inventory.bandage).toBe(1);

    addInfection(s, 80);
    expect(s.vitals.infection).toBe(80);
    s.inventory.antibiotics = 1;
    expect(takeAntibiotics(s)).toBe(true);
    expect(s.vitals.infection).toBe(30);
    expect(takeAntibiotics(s)).toBe(false);
  });

  it("warms up next to a fire and cools away from it", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    const fire = w.fires[0]!;
    s.player.x = fire.x + 20;
    s.player.y = fire.y + 10;
    expect(fireNear(s, w, 92)).toBe(true);
    s.vitals.warmth = 40;
    for (let i = 0; i < 600; i++) step(s, w, emptyInput());
    const warm = s.vitals.warmth;
    expect(warm).toBeGreaterThan(40);

    s.player.x = w.spawn.x + 900;
    s.player.y = w.spawn.y + 700;
    expect(fireNear(s, w, 92)).toBe(false);
    s.vitals.warmth = 40;
    for (let i = 0; i < 1800; i++) step(s, w, emptyInput());
    expect(s.vitals.warmth).toBeLessThan(warm);
  });

  it("sleeps to morning only when it is safe", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.spawnTimer = 1e9;
    s.clock = 22 * 60;
    s.player.hp = 50;
    const day = s.day;
    expect(canSleep(s).ok).toBe(true);
    expect(sleepUntilMorning(s)).toBe(true);
    expect(s.clock).toBe(7 * 60);
    expect(s.day).toBe(day + 1);
    expect(s.player.hp).toBeGreaterThan(50);
    expect(s.vitals.food).toBeLessThan(100);

    spawnZombie(s, w, s.player.x + 20, s.player.y, "walker");
    expect(canSleep(s).ok).toBe(false);
    expect(sleepUntilMorning(s)).toBe(false);
  });

  it("cooks raw meat at a fire", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.inventory.rawMeat = 2;
    expect(cook(s)).toBe(true);
    expect(s.inventory.cookedMeat).toBe(1);
    expect(s.inventory.rawMeat).toBe(1);
    s.inventory.rawMeat = 0;
    expect(cook(s)).toBe(false);
  });

  it("is deterministic weather by seed and day", () => {
    expect(weatherAt(1234, 1)).toBe(weatherAt(1234, 1));
    const seen = new Set<string>();
    for (let day = 1; day < 30; day++) seen.add(weatherAt(20261130, day));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("campervan", () => {
  it("walks inside the camper and clamps to the room", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.camper.inside = true;
    const x0 = s.camper.x;
    const right: InputState = { ...emptyInput(), right: true };
    for (let i = 0; i < 600; i++) stepCamper(s, w, right);
    expect(s.camper.x).toBeGreaterThan(x0);
    expect(s.camper.x).toBeLessThanOrEqual(CAMPER.maxX);
    const up: InputState = { ...emptyInput(), up: true };
    for (let i = 0; i < 600; i++) stepCamper(s, w, up);
    expect(s.camper.y).toBeGreaterThanOrEqual(CAMPER.minY);
    expect(s.camper.y).toBeLessThanOrEqual(CAMPER.maxY);
  });

  it("welds armour plates onto the camper and keeps them in the save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    expect(s.vehicles.length).toBeGreaterThan(0);
    s.player.x = s.vehicles[0]!.x;
    s.player.y = s.vehicles[0]!.y + 10;
    expect(vehicleNear(s)).toBe(true);
    expect(upgradeVehicle(s)).toBe(false);
    s.inventory.scrap = 9;
    s.inventory.wood = 6;
    expect(upgradeVehicle(s)).toBe(true);
    expect(s.vehicles[0]!.armor).toBe(1);
    expect(s.inventory.scrap).toBe(6);
    expect(s.inventory.wood).toBe(4);
    const raw = serialize(s, w);
    const s2 = createState(generateWorld(99));
    restore(s2, generateWorld(99), parseSave(raw)!);
    expect(s2.vehicles[0]!.armor).toBe(1);
  });

  it("keeps camper storage across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.camper.stash.push({ id: "bandage", n: 3 }, { id: "waterBottle", n: 2 });
    const raw = serialize(s, w);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, parsed!);
    expect(s2.camper.inside).toBe(false);
    expect(s2.camper.stash).toEqual([
      { id: "bandage", n: 3 },
      { id: "waterBottle", n: 2 },
    ]);
  });
});

describe("equipment and item catalog", () => {
  it("gives every item a category and a tier", () => {
    for (const id of Object.keys(ITEMS)) {
      const def = ITEMS[id]!;
      expect(def.category, `${id} category`).toBeTruthy();
      expect(def.tier, `${id} tier`).toBeGreaterThanOrEqual(1);
    }
  });

  it("equips clothing and increases carry capacity", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const base = capacityOf(s.equipment);
    s.inventory.hikingPack = 1;
    const r = equipItem(s.equipment, s.inventory, "hikingPack");
    expect(r.ok).toBe(true);
    expect(r.slot).toBe("backpack");
    expect(s.equipment.backpack).toBe("hikingPack");
    expect(s.inventory.hikingPack).toBeUndefined();
    expect(s.inventory.schoolBag).toBe(1);
    expect(capacityOf(s.equipment)).toBe(base - 6 + 12);
  });

  it("unequips back into the bag", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    expect(unequipSlot(s.equipment, s.inventory, "top")).toBe(true);
    expect(s.equipment.top).toBeNull();
    expect(s.inventory.tshirt).toBe(1);
  });

  it("lets shoes hold one knife and nothing else", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    expect(shoesAllowKnife(s.equipment)).toBe(true);
    s.inventory.knife = 1;
    s.inventory.machete = 1;
    expect(equipKnifeToShoe(s.equipment, s.inventory, "machete")).toBe(false);
    expect(equipKnifeToShoe(s.equipment, s.inventory, "knife")).toBe(true);
    expect(s.equipment.shoeKnife).toBe("knife");
    expect(s.inventory.knife).toBeUndefined();
  });

  it("applies armor, warmth and melee bonuses from gear", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    expect(armorOf(s.equipment)).toBe(0);
    expect(meleeBonusOf(s.equipment)).toBe(0);
    s.equipment.vest = "plateCarrier";
    s.equipment.melee = "sledgehammer";
    s.equipment.top = "winterCoat";
    expect(armorOf(s.equipment)).toBeGreaterThan(0.3);
    expect(meleeBonusOf(s.equipment)).toBe(28);
    expect(warmthOf(s.equipment)).toBeGreaterThan(0.3);
    expect(carriedSize({ scrap: 5, bandage: 10, pistolAmmo: 20 })).toBeCloseTo(2 + 3, 5); // ammo is weightless
    expect(carriedSize({ rifle: 1 })).toBe(3);
  });

  it("round-trips equipment through a v11 save", () => {
    const w = generateWorld(321);
    const s = createState(w);
    s.equipment.backpack = "militaryPack";
    s.equipment.vest = "policeVest";
    s.equipment.shoeKnife = "knife";
    const raw = serialize(s, w);
    const sv = parseSave(raw);
    expect(sv!.equipment.backpack).toBe("militaryPack");
    expect(sv!.equipment.vest).toBe("policeVest");
    expect(sv!.equipment.shoeKnife).toBe("knife");
    const t = createState(w);
    restore(t, w, sv!);
    expect(t.equipment.backpack).toBe("militaryPack");
    expect(t.equipment.vest).toBe("policeVest");
  });
});

describe("progression and carry limits", () => {
  it("levels up from xp and raises max health", () => {
    const w = generateWorld(77);
    const s = createState(w);
    expect(levelForXp(0)).toBe(1);
    expect(s.player.maxHp).toBe(PLAYER_MAX_HP);
    gainXp(s, 60);
    expect(levelForXp(s.xp)).toBe(2);
    expect(s.player.maxHp).toBe(PLAYER_MAX_HP + maxHpBonus(2));
    expect(s.player.hp).toBeGreaterThan(PLAYER_MAX_HP);
    expect(s.notices.some((n) => n.startsWith("Level 2"))).toBe(true);
    gainXp(s, 5);
    expect(levelForXp(s.xp)).toBe(2);
    expect(xpProgress(s.xp).level).toBe(2);
    expect(MAX_LEVEL).toBeGreaterThanOrEqual(10);
    expect(meleeMul(10)).toBeGreaterThan(meleeMul(1));
    expect(carryBonus(4)).toBeGreaterThan(0);
  });

  it("saves xp and recomputes level health", () => {
    const w = generateWorld(78);
    const s = createState(w);
    s.xp = 500;
    const raw = serialize(s, w);
    const sv = parseSave(raw);
    expect(sv!.xp).toBe(500);
    const t = createState(w);
    restore(t, w, sv!);
    expect(t.xp).toBe(500);
    expect(t.player.maxHp).toBe(PLAYER_MAX_HP + maxHpBonus(levelForXp(500)));
  });

  it("refuses loot when the bag is full and keeps the rest in the container", () => {
    const w = generateWorld(79);
    const s = createState(w);
    let idx = -1;
    for (let i = 0; i < w.containers.length; i++) {
      if (w.containers[i]!.loot.length > 0) {
        idx = i;
        break;
      }
    }
    expect(idx).toBeGreaterThanOrEqual(0);
    const c = w.containers[idx]!;
    s.player.x = c.x;
    s.player.y = c.y;
    const id = c.loot[0]!.id;
    const before = c.loot.find((x) => x.id === id)!.n;
    expect(openContainer(s, w, idx)).toBe(true);
    s.inventory = { wood: 42 };
    const cap = capacityOf(s.equipment, carryBonus(levelForXp(s.xp)));
    expect(carriedSize(s.inventory)).toBeGreaterThan(cap - 0.3);
    expect(affordable(s, id, before)).toBe(0);
    expect(takeLoot(s, w, { type: "container", index: idx }, id)).toBe(false);
    expect(c.loot.find((x) => x.id === id)!.n).toBe(before);
  });

  it("takes only what fits and leaves the overflow", () => {
    const w = generateWorld(80);
    const s = createState(w);
    let idx = -1;
    for (let i = 0; i < w.containers.length; i++) {
      if (w.containers[i]!.loot.some((x) => x.id === "scrap" && x.n >= 4)) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return;
    const c = w.containers[idx]!;
    s.player.x = c.x;
    s.player.y = c.y;
    const stack = c.loot.find((x) => x.id === "scrap")!;
    const before = stack.n;
    s.equipment.backpack = "schoolBag";
    s.inventory = { wood: 41 };
    const moved = takeAllLoot(s, w, { type: "container", index: idx });
    expect(moved).toBeGreaterThanOrEqual(0);
    const left = c.loot.find((x) => x.id === "scrap");
    expect((left?.n ?? 0) + (s.inventory.scrap ?? 0)).toBe(before);
  });
});

describe("weapon care and variety", () => {
  it("repairs a worn gun with duct tape", () => {
    const w = generateWorld(81);
    const s = createState(w);
    s.weapons[0]!.condition = 30;
    s.inventory.ductTape = 2;
    expect(repairWeapon(s, 0)).toBe(true);
    expect(s.weapons[0]!.condition).toBeCloseTo(70, 5);
    expect(s.inventory.ductTape).toBe(1);
    s.weapons[0]!.condition = 100;
    expect(repairWeapon(s, 0)).toBe(false);
  });

  it("offers an SMG and carbine with their own stats", () => {
    expect(WEAPONS.smg.ammo).toBe("pistolAmmo");
    expect(WEAPONS.carbine.ammo).toBe("rifleAmmo");
    expect(WEAPONS.smg.mag).toBeGreaterThan(WEAPONS.pistol.mag);
    expect(WEAPONS.carbine.damage).toBeGreaterThan(WEAPONS.pistol.damage);
    expect(ITEMS.smg!.category).toBe("gun");
    expect(ITEMS.carbine!.category).toBe("gun");
  });
});

describe("wounds, blood and proficiency", () => {
  it("starts with a full blood volume and reports it in litres", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    expect(s.player.blood).toBe(5500);
    expect(bloodLitres(s)).toBe("5.5");
  });

  it("a limb wound bleeds until a tourniquet stops it", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    addWound(s, 4, 2);
    expect(s.vitals.bleeding).toBe(2);
    const before = s.player.hp;
    for (let i = 0; i < 120; i++) updateVitals(s, w, SIM_DT);
    expect(s.player.hp).toBeLessThan(before);
    s.inventory.tourniquet = 1;
    expect(applyTourniquet(s, 4)).toBe(true);
    expect(s.vitals.bleeding).toBe(0);
    const stable = s.player.hp;
    for (let i = 0; i < 60; i++) updateVitals(s, w, SIM_DT);
    expect(s.player.hp).toBeGreaterThanOrEqual(stable - 0.01);
  });

  it("a leg wound slows the player down", () => {
    const w = generateWorld(20261130);
    const a = createState(w);
    const b = createState(w);
    addWound(b, 4, 2);
    addWound(b, 5, 2);
    const inp: InputState = { ...emptyInput(), moveX: 1, moveY: 0 };
    const ax = a.player.x;
    const bx = b.player.x;
    for (let i = 0; i < 30; i++) {
      step(a, w, inp);
      step(b, w, inp);
    }
    expect(a.player.x - ax).toBeGreaterThan(b.player.x - bx + 4);
  });

  it("weapon proficiency levels up, boosts damage and saves", () => {
    const w = generateWorld(99);
    const s = createState(w);
    gainProficiency(s, "pistol", 70);
    expect(profLevel(s, "pistol")).toBe(2);
    expect(profDamageMul(2)).toBeGreaterThan(1);
    const raw = serialize(s, w);
    const s2 = createState(generateWorld(99));
    restore(s2, generateWorld(99), parseSave(raw)!);
    expect(profLevel(s2, "pistol")).toBe(2);
  });

  it("a badly hurt bandit breaks off instead of fighting to the death", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    outOfTown(s, w);
    const p = s.player;
    const z = spawnZombie(s, w, p.x + 24, p.y, "bandit");
    z.hp = z.maxHp * 0.2;
    z.aggro = 4;
    const start = z.x;
    for (let i = 0; i < 20; i++) step(s, w, emptyInput());
    expect(z.state).toBe("flee");
    expect(z.x).toBeGreaterThan(start);
    expect(s.player.hp).toBe(PLAYER_MAX_HP);
  });
});

describe("seasons", () => {
  it("cycles spring, summer, autumn and winter", () => {
    expect(seasonName(1)).toBe("Spring");
    expect(seasonName(2)).toBe("Summer");
    expect(seasonName(3)).toBe("Autumn");
    expect(seasonName(4)).toBe("Winter");
    expect(seasonName(5)).toBe("Spring");
    expect(SEASONS.length).toBe(4);
  });

  it("winter bites harder than summer", () => {
    const w = generateWorld(20261130);
    const cold = createState(w);
    const warm = createState(w);
    cold.day = 4;
    warm.day = 2;
    cold.player.x = w.spawn.x + 900;
    warm.player.x = w.spawn.x + 900;
    cold.clock = 12 * 60;
    warm.clock = 12 * 60;
    cold.vitals.warmth = 60;
    warm.vitals.warmth = 60;
    for (let i = 0; i < 3000; i++) {
      updateVitals(cold, w, SIM_DT);
      updateVitals(warm, w, SIM_DT);
    }
    expect(cold.vitals.warmth).toBeLessThan(warm.vitals.warmth - 1);
  });
});

describe("villagers and reputation", () => {
  it("places named settlers in every town, deterministically", () => {
    const a = generateWorld(20261130);
    const b = generateWorld(20261130);
    const va = createVillagers(a);
    const vb = createVillagers(b);
    const towns = a.pois.filter((p) => p.kind === "town").length;
    expect(towns).toBeGreaterThan(3);
    expect(va.length).toBe(towns * 6);
    expect(va.map((v) => v.name)).toEqual(vb.map((v) => v.name));
    expect(va.map((v) => v.x)).toEqual(vb.map((v) => v.x));
  });

  it("refuses to join without reputation, then follows and fights", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    s.player.x = s.villagers[0]!.x;
    s.player.y = s.villagers[0]!.y + 10;
    expect(recruitVillager(s, s.villagers[0]!)).toBe(false);
    s.reputation = RECRUIT_REP;
    expect(recruitVillager(s, s.villagers[0]!)).toBe(true);
    expect(s.villagers[0]!.recruited).toBe(true);
    expect(reputationLine(s)).toBe("Trusted");
    const z = spawnZombie(s, w, s.player.x + 60, s.player.y, "walker");
    z.hp = 30;
    for (let i = 0; i < 60; i++) updateVillagers(s, w, SIM_DT);
    expect(z.hp).toBeLessThan(30);
  });

  it("keeps reputation and the follower through a save", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    s.reputation = 7;
    s.villagers[2]!.recruited = true;
    const raw = serialize(s, w);
    const s2 = createState(generateWorld(20261130));
    restore(s2, generateWorld(20261130), parseSave(raw)!);
    expect(s2.reputation).toBe(7);
    expect(s2.villagers.find((v) => v.id === 3)?.recruited).toBe(true);
  });

  it("talks with a rotating line", () => {
    const w = generateWorld(20261130);
    const s = createState(w);
    const v = s.villagers[0]!;
    const before = v.line;
    talkTo(s, v);
    expect(v.line).toBe(before + 1);
    expect(s.notices[s.notices.length - 1]).toContain(v.name);
  });
});
describe("walls, doors and floors", () => {
  function findFlat(w: ReturnType<typeof generateWorld>): { tx: number; ty: number } {
    for (let ty = 420; ty < 620; ty++) {
      for (let tx = 420; tx < 620; tx++) {
        let ok = true;
        for (let dy = 0; dy < 3 && ok; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            const t = w.tiles[(ty + dy) * WORLD_TILES + (tx + dx)]!;
            if (t !== G.Grass && t !== G.GrassDark && t !== G.Dirt) {
              ok = false;
              break;
            }
          }
        }
        if (ok) return { tx, ty };
      }
    }
    throw new Error("no flat ground found");
  }

  it("snaps a wall to the tile in front of the player and blocks it", () => {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 40);
    const { tx, ty } = findFlat(w);
    s.player.x = tx * TILE + TILE / 2;
    s.player.y = ty * TILE + TILE / 2;
    s.player.dir = 2;
    expect(build(s, w, "wall")).toBe(true);
    const st = s.structures[s.structures.length - 1]!;
    expect(st.kind).toBe("wall");
    expect(st.x).toBe((tx + 1) * TILE + TILE / 2);
    expect(st.y).toBe(ty * TILE + TILE / 2);
    expect(st.z).toBe(0);
    expect(solidAt(s, st.x, st.y)).toBe(true);
    expect(solidAt(s, st.x, st.y + TILE)).toBe(false);
    // one structure per tile
    expect(canPlace(s, w, "wall").ok).toBe(false);
  });

  it("stops the player walking into a wall", () => {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 40);
    const { tx, ty } = findFlat(w);
    s.player.x = tx * TILE + TILE / 2;
    s.player.y = ty * TILE + TILE / 2;
    s.player.dir = 2;
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    const startX = s.player.x;
    for (let i = 0; i < 90; i++) {
      step(s, w, { ...emptyInput(), moveX: 1, moveY: 0 });
    }
    expect(s.player.x).toBeGreaterThan(startX);
    expect(s.player.x).toBeLessThan(wall.x);
  });

  it("opens and closes a door, and opening clears the block", () => {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 40);
    addItem(s, "scrap", 10);
    const { tx, ty } = findFlat(w);
    s.player.x = tx * TILE + TILE / 2;
    s.player.y = ty * TILE + TILE / 2;
    s.player.dir = 2;
    expect(build(s, w, "door")).toBe(true);
    const door = s.structures[s.structures.length - 1]!;
    expect(solidAt(s, door.x, door.y)).toBe(true);
    expect(toggleDoor(s, w, door)).toBe(true);
    expect(solidAt(s, door.x, door.y)).toBe(false);
    expect(toggleDoor(s, w, door)).toBe(false);
    expect(solidAt(s, door.x, door.y)).toBe(true);
  });

  it("keeps an open door open across a save", () => {
    const w = generateWorld(99);
    const s = createState(w);
    s.structures.push({ id: 5, kind: "door", x: 300, y: 300, hp: 120, fuel: 0, growth: 0, done: true, z: 0, open: true, support: 1 });
    const raw = serialize(s, w);
    const restored = createState(generateWorld(99));
    const w2 = generateWorld(99);
    restore(restored, w2, parseSave(raw)!);
    expect(restored.structures[0]!.kind).toBe("door");
    expect(restored.structures[0]!.open).toBe(true);
    expect(serialize(restored, w2)).toBe(raw);
  });
});
describe("upper storeys and repair", () => {
  function setup() {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 80);
    addItem(s, "scrap", 20);
    s.player.x = 512 * TILE + 8;
    s.player.y = 512 * TILE + 8;
    s.player.dir = 2;
    s.structures.length = 0;
    s.ticks = 20;
    return { w, s };
  }

  it("refuses an upper floor with nothing underneath", () => {
    const { w, s } = setup();
    const res = canPlace(s, w, "floor", 513 * TILE + 8, 512 * TILE + 8, 1);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/below|floor/i);
  });

  it("builds an upper floor once a wall stands under it", () => {
    const { w, s } = setup();
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    expect(canPlace(s, w, "floor", wall.x, wall.y, 1).ok).toBe(true);
    expect(build(s, w, "floor", wall.x, wall.y, 1)).toBe(true);
    const slab = s.structures[s.structures.length - 1]!;
    expect(slab.z).toBe(1);
    expect(slab.support).toBe(1);
    // a wall upstairs needs the slab under it
    expect(canPlace(s, w, "wall", wall.x + TILE, wall.y, 1).ok).toBe(false);
    expect(build(s, w, "wall", wall.x, wall.y, 1)).toBe(true);
  });

  it("collapses an upper floor when its support is destroyed", () => {
    const { w, s } = setup();
    build(s, w, "wall");
    const wall = s.structures[s.structures.length - 1]!;
    build(s, w, "floor", wall.x, wall.y, 1);
    const slab = s.structures[s.structures.length - 1]!;
    expect(slab.support).toBe(1);
    wall.hp = 0;
    for (let i = 0; i < 6; i++) updateStructures(s, w, 1);
    expect(s.structures.find((q) => q.id === slab.id)).toBeUndefined();
    expect(s.notices.some((n) => /gave way/i.test(n))).toBe(true);
  });

  it("repairs a battered wall with wood", () => {
    const { w, s } = setup();
    build(s, w, "wall");
    const wall = s.structures[s.structures.length - 1]!;
    const max = structureMaxHp(wall);
    wall.hp = max * 0.3;
    const wood = s.inventory.wood ?? 0;
    expect(repairStructure(s, wall)).toBe(true);
    expect(wall.hp).toBeGreaterThan(max * 0.3);
    expect(s.inventory.wood).toBe(wood - 2);
    expect(repairStructure(s, wall)).toBe(true);
    wall.hp = max;
    expect(repairStructure(s, wall)).toBe(false);
  });

  it("lets infected chew through a wall", () => {
    const { w, s } = setup();
    build(s, w, "wall");
    const wall = s.structures[s.structures.length - 1]!;
    s.zombies.push({
      id: 1, kind: "walker", x: wall.x - 10, y: wall.y, hp: 50, dir: 2, seed: 3, aggro: 5,
      stagger: 0, flash: 0, dead: false, corpse: 0, anim: 0, attackT: 0,
    } as never);
    const before = wall.hp;
    for (let i = 0; i < 10; i++) updateStructures(s, w, 0.1);
    expect(wall.hp).toBeLessThan(before);
  });
});
describe("stairs and upper floors", () => {
  function deck() {
    const w = generateWorld(99);
    const s = createState(w);
    addItem(s, "wood", 120);
    addItem(s, "scrap", 40);
    s.structures.length = 0;
    s.ticks = 20;
    s.player.pz = 0;
    s.player.stairsId = 0;
    s.player.x = 511 * TILE + 8;
    s.player.y = 512 * TILE + 8;
    s.player.dir = 2;
    // wall at 513 with a slab on it, a second slab beside it, stairs under that slab
    const wx = 513 * TILE + 8;
    const wy = 512 * TILE + 8;
    const mk = (id: number, kind: string, x: number, y: number, z: number) =>
      ({ id, kind, x, y, hp: 200, fuel: 0, growth: 0, done: false, z, open: false, support: 1, noSupportT: 0 }) as never;
    s.structures.push(mk(1, "wall", wx, wy, 0));
    s.structures.push(mk(2, "floor", wx, wy, 1));
    s.structures.push(mk(3, "floor", wx + TILE, wy, 1));
    updateSupport(s);
    return { w, s, wx, wy };
  }

  it("builds stairs once there is an upper floor above them", () => {
    const { w, s, wx, wy } = deck();
    // the player's own tile has no slab above it -> refused
    expect(canPlace(s, w, "stairs", s.player.x, s.player.y).ok).toBe(false);
    expect(canPlace(s, w, "stairs", wx + TILE, wy).ok).toBe(true);
    expect(build(s, w, "stairs", wx + TILE, wy)).toBe(true);
    const stairs = s.structures[s.structures.length - 1]!;
    expect(stairs.kind).toBe("stairs");
    expect(stairs.z).toBe(0);
  });

  it("takes the player up and back down", () => {
    const { w, s, wx, wy } = deck();
    expect(build(s, w, "stairs", wx + TILE, wy)).toBe(true);
    s.player.x = wx + TILE;
    s.player.y = wy;
    step(s, w, emptyInput());
    expect(s.player.pz).toBe(1);
    // step off onto the deck and back
    s.player.x = wx + TILE / 2;
    step(s, w, emptyInput());
    expect(s.player.pz).toBe(1);
    s.player.x = wx;
    step(s, w, emptyInput());
    expect(s.player.pz).toBe(1);
    s.player.x = wx + TILE;
    step(s, w, emptyInput());
    expect(s.player.pz).toBe(0);
  });

  it("only lets you walk where there is a slab upstairs", () => {
    const { s, wx, wy } = deck();
    expect(canStand(s, wx, wy, 1)).toBe(true);
    expect(canStand(s, wx + TILE, wy, 1)).toBe(true);
    expect(canStand(s, wx, wy + TILE, 1)).toBe(false);
    // ground walls do not block you on the upper storey
    expect(canStand(s, wx, wy, 0)).toBe(false);
    expect(canStand(s, wx, wy, 1)).toBe(true);
  });

  it("drops the player when the slab under them goes", () => {
    const { w, s, wx, wy } = deck();
    s.player.pz = 1;
    s.player.x = wx;
    s.player.y = wy;
    s.structures.find((st) => st.kind === "floor" && (st.z ?? 0) === 1 && st.x === wx)!.support = 0;
    const hp = s.player.hp;
    step(s, w, emptyInput());
    expect(s.player.pz).toBe(0);
    expect(s.player.hp).toBeLessThan(hp);
  });
});

describe("town start", () => {
  it("wakes you up inside a town with a full load of ammo", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const town = homeTown(w);
    expect(town).not.toBeNull();
    const d = Math.hypot(town!.x - s.player.x, town!.y - s.player.y);
    expect(d).toBeLessThan(town!.r * TILE);
    expect(s.inventory.pistolAmmo).toBeGreaterThanOrEqual(100);
    expect(s.inventory.rifleAmmo).toBeGreaterThanOrEqual(60);
  });

  it("parks three different cars around the spawn town", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    expect(s.vehicles).toHaveLength(3);
    expect(new Set(s.vehicles.map((v) => v.kind)).size).toBe(3);
    for (const v of s.vehicles) {
      expect(Math.hypot(v.x - w.spawn.x, v.y - w.spawn.y)).toBeLessThan(220);
    }
  });

  it("puts a trader in every town", () => {
    const w = generateWorld(2024);
    const towns = w.pois.filter((p) => p.kind === "town");
    const traders = townTraders(w);
    expect(traders.length).toBe(towns.length);
    for (const t of traders) {
      const inside = towns.some((p) => Math.hypot(p.x - t.x, p.y - t.y) < p.r * TILE);
      expect(inside).toBe(true);
    }
  });

  it("walks infected back out of town instead of letting them in", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    const town = homeTown(w)!;
    s.spawnTimer = 1e9;
    const z = spawnZombie(s, w, town.x + 20, town.y + 20, "walker");
    const before = Math.hypot(z.x - town.x, z.y - town.y);
    for (let i = 0; i < 40; i++) step(s, w, emptyInput());
    const after = Math.hypot(z.x - town.x, z.y - town.y);
    expect(after).toBeGreaterThan(before);
  });
});

describe("crafting stations", () => {
  it("refuses bench recipes until a workbench is beside you", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.inventory.scrap = 6;
    s.inventory.fuel = 3;
    s.inventory.knife = 1;
    expect(canCraft(s, "pistolAmmo", w)).toBe(false);
    expect(blockReason(s, w, "pistolAmmo")).toMatch(/workbench/i);
    s.structures.push({
      id: 900,
      kind: "bench",
      x: s.player.x + 20,
      y: s.player.y,
      hp: 120,
      fuel: 0,
      growth: 0,
      done: true,
      z: 0,
      open: false,
      support: 1,
      noSupportT: 0,
    });
    expect(blockReason(s, w, "pistolAmmo")).toBe("");
    const before = s.inventory.pistolAmmo ?? 0;
    expect(craft(s, "pistolAmmo", w)).toBe(true);
    expect(s.inventory.pistolAmmo).toBe(before + 12);
    expect(s.inventory.scrap).toBe(4);
    expect(s.inventory.fuel).toBe(2);
  });

  it("gates tool recipes on carrying the knife", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.inventory.scrap = 8;
    s.inventory.electricalParts = 3;
    s.inventory.ductTape = 2;
    s.structures.push({
      id: 901,
      kind: "bench",
      x: s.player.x + 18,
      y: s.player.y,
      hp: 120,
      fuel: 0,
      growth: 0,
      done: true,
      z: 0,
      open: false,
      support: 1,
      noSupportT: 0,
    });
    expect(blockReason(s, w, "scope")).toMatch(/knife/i);
    s.inventory.knife = 1;
    expect(blockReason(s, w, "scope")).toBe("");
    expect(craft(s, "scope", w)).toBe(true);
    expect(s.inventory.scope).toBe(1);
    expect(s.inventory.knife).toBe(1);
  });

  it("cooks meat only beside a fire", () => {
    const w = generateWorld(2024);
    const s = createState(w);
    s.inventory.rawMeat = 2;
    expect(blockReason(s, w, "cookedMeat")).toMatch(/fire/i);
    s.structures.push({
      id: 902,
      kind: "campfire",
      x: s.player.x + 16,
      y: s.player.y,
      hp: 60,
      fuel: 80,
      growth: 0,
      done: true,
      z: 0,
      open: false,
      support: 1,
      noSupportT: 0,
    });
    expect(blockReason(s, w, "cookedMeat")).toBe("");
    expect(craft(s, "cookedMeat", w)).toBe(true);
    expect(s.inventory.cookedMeat).toBe(1);
    expect(s.inventory.rawMeat).toBe(1);
  });

  it("lists a full recipe book across three stations", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(RECIPES.map((r) => r.station)).size).toBe(3);
  });
});

describe("gold as physical money", () => {
  it("lays out change in the fewest pieces", () => {
    const inv: Record<string, number> = {};
    addGold(inv, 10123);
    expect(inv.goldBrick).toBe(1);
    expect(inv.goldBar).toBe(1);
    expect(inv.goldCoin).toBe(23);
    expect(goldTotal(inv)).toBe(10123);
  });

  it("breaks a bar when paying a small price", () => {
    const inv: Record<string, number> = { goldBar: 1 };
    expect(payGold(inv, 40)).toBe(true);
    expect(goldTotal(inv)).toBe(60);
    expect(inv.goldBar).toBeUndefined();
    expect(inv.goldCoin).toBe(60);
  });

  it("refuses when the bag is short", () => {
    const inv: Record<string, number> = { goldCoin: 5 };
    expect(payGold(inv, 9)).toBe(false);
    expect(goldTotal(inv)).toBe(5);
  });
});

describe("shops and their stock", () => {
  const world = generateWorld(2024);
  const shops = createShops(world);
  const farm = shops.find((s) => s.kind === "farm")!;

  it("puts a shop of every kind in the towns", () => {
    const towns = world.pois.filter((p) => p.kind === "town").length;
    expect(shops.length).toBeGreaterThanOrEqual(towns * 2);
    expect(shops.every((s) => s.town.length > 0)).toBe(true);
  });

  it("sells only what the keeper could bring in, and runs dry", () => {
    const inv: Record<string, number> = {};
    addGold(inv, 5000);
    const rows = shopRows(farm, 1);
    const wheat = rows.find((r) => r.id === "wheat");
    if (!wheat) return;
    let bought = 0;
    for (let i = 0; i < 200; i++) {
      const r = buyGood(farm, inv, "wheat", 1, 1);
      if (!r.ok) break;
      bought++;
    }
    expect(bought).toBeGreaterThan(0);
    expect(bought).toBeLessThanOrEqual(wheat.capped);
    expect(shopRows(farm, 1).find((r) => r.id === "wheat")!.stock).toBe(0);
    expect(buyGood(farm, inv, "wheat", 1, 1).ok).toBe(false);
  });

  it("tops the shelves back up as days pass, but not instantly", () => {
    const shelf = shopRows(farm, 3).find((r) => r.id === "wheat")!;
    expect(shelf.stock).toBeGreaterThan(0);
    expect(shelf.stock).toBeLessThanOrEqual(shelf.capped);
  });

  it("pays out for what you sell, until the keeper's coin runs out", () => {
    const inv: Record<string, number> = { scrap: 40 };
    const shop = shops[0]!;
    addGold(inv, 0);
    syncShop(shop, 1);
    const before = shop.gold;
    expect(sellGood(shop, inv, "scrap", 4, 1).ok).toBe(true);
    expect(shop.gold).toBeLessThan(before);
    expect(goldTotal(inv)).toBeGreaterThan(0);
  });

  it("empties the stalls when winter shuts the farm down", () => {
    const w2 = generateWorld(777);
    const shops2 = createShops(w2);
    const farm2 = shops2.find((s) => s.kind === "farm")!;
    const winterDay = 91;
    syncShop(farm2, winterDay);
    const veg = shopRows(farm2, winterDay).find((r) => r.id === "freshVegetables");
    if (veg) expect(veg.stock).toBe(0);
  });
});

describe("townsfolk routines", () => {
  const world = generateWorld(2024);
  const shops = createShops(world);
  const folk = createFolk(world, shops);

  it("gives every town a farmer, a fisher and a guard", () => {
    expect(folk.some((f) => f.prof === "farmer")).toBe(true);
    expect(folk.some((f) => f.prof === "fisher")).toBe(true);
    expect(folk.some((f) => f.prof === "guard")).toBe(true);
  });

  it("sends them to work by day and home at night", () => {
    const f = folk.find((x) => x.prof === "farmer")!;
    const morning = folkPose(f, 9 * 60);
    const night = folkPose(f, 23 * 60);
    expect(morning.x).toBeCloseTo(f.work.x, 0);
    expect(night.x).toBeCloseTo(f.home.x, 0);
    expect(night.inside).toBe(true);
    expect(morning.inside).toBe(false);
  });

  it("walks between the two rather than teleporting", () => {
    const f = folk.find((x) => x.prof === "shopkeeper")!;
    const a = folkPose(f, 6.5 * 60);
    const b = folkPose(f, 6.8 * 60);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5);
  });
});
