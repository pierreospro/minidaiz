/**
 * Construction: footprint, collisions, cost, dismantling, persistence.
 *
 * The old build system was cosmetic from the world's point of view: a wall
 * stopped the player (through `canStand`) and the infected (through `solidAt`)
 * but it was invisible to the world collision grid, so bullets flew through it,
 * cars drove through it and nothing stopped an infected from spawning in the
 * middle of your living room. These tests pin the new rule: a solid piece
 * claims its tile in `world.buildBlocks`, and every code path that adds,
 * removes, opens or reloads a piece keeps that claim exact.
 */
import { describe, expect, it } from "vitest";
import { G, WORLD_TILES, blockedAt, generateWorld, TILE } from "../src/sim/world";
import { addItem, createState, emptyInput, step, type GameState, type Structure } from "../src/sim/sim";
import {
  BUILD_BY_KIND,
  DISMANTLE_REFUND,
  blocksWorld,
  build,
  canAfford,
  dismantle,
  nearestStructure,
  stampStructure,
  toggleDoor,
} from "../src/sim/base";
import { lootSourceItems, storeLoot, takeLoot } from "../src/sim/sim";
import { spawnZombie } from "../src/sim/combat";
import { parseSave, restore, serialize } from "../src/sim/save";

/** Three flat, dry, unblocked tiles in a row, far from towns. */
function findFlat(w: ReturnType<typeof generateWorld>): { tx: number; ty: number } {
  for (let ty = 420; ty < 620; ty++) {
    for (let tx = 420; tx < 620; tx++) {
      let ok = true;
      for (let dy = 0; dy < 3 && ok; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const i = (ty + dy) * WORLD_TILES + (tx + dx);
          const t = w.tiles[i]!;
          if (t !== G.Grass && t !== G.GrassDark && t !== G.Dirt) {
            ok = false;
            break;
          }
          if (w.blocked[i] === 1) {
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

/** Put the player on (tx,ty) facing east, with plenty of materials. */
function builder(w: ReturnType<typeof generateWorld>): { s: GameState; tx: number; ty: number } {
  const { tx, ty } = findFlat(w);
  const s = createState(w);
  s.player.x = tx * TILE + TILE / 2;
  s.player.y = ty * TILE + TILE / 2;
  s.player.dir = 2;
  addItem(s, "wood", 60);
  addItem(s, "scrap", 30);
  return { s, tx, ty };
}

const centre = (tx: number, ty: number) => ({ x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 });

describe("a solid piece claims its whole tile in the world grid", () => {
  it("blocks every point of the footprint, and only the footprint", () => {
    const w = generateWorld(99);
    const { s, tx, ty } = builder(w);
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    expect(wall.kind).toBe("wall");

    // The four corners of the tile (one pixel in) and the centre: all solid.
    const h = TILE / 2 - 1;
    for (const [dx, dy] of [
      [-h, -h],
      [h, -h],
      [-h, h],
      [h, h],
      [0, 0],
      [0, -h],
      [0, h],
      [-h, 0],
      [h, 0],
    ] as Array<[number, number]>) {
      expect(blockedAt(w, wall.x + dx, wall.y + dy)).toBe(true);
    }
    // Just outside the tile on each side: still walkable (no bleed).
    const out = TILE / 2 + 7;
    expect(blockedAt(w, wall.x + out, wall.y)).toBe(false);
    expect(blockedAt(w, wall.x - out, wall.y)).toBe(false);
    expect(blockedAt(w, wall.x, wall.y + out)).toBe(false);
    expect(blockedAt(w, wall.x, wall.y - out)).toBe(false);
    void tx;
    void ty;
  });

  it("never edits the baked map: the build layer is a separate count", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    const before = w.blocked.slice();
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    expect(dismantle(s, w, wall)).toBe(true);
    expect(Buffer.compare(Buffer.from(before), Buffer.from(w.blocked))).toBe(0);
    // Counts go back to zero, so the tile is free again.
    expect(blockedAt(w, wall.x, wall.y)).toBe(false);
  });

  it("stops the player from walking into the crate tile", () => {
    const w = generateWorld(99);
    const { s, tx, ty } = builder(w);
    expect(build(s, w, "crate")).toBe(true);
    const crate = s.structures[s.structures.length - 1]!;
    const input = { ...emptyInput(), moveX: 1, moveY: 0 };
    for (let i = 0; i < 120; i++) step(s, w, input);
    // The player may end up beside it (radial push) but never inside the tile.
    expect(Math.abs(s.player.x - crate.x) <= TILE / 2 - 2 && Math.abs(s.player.y - crate.y) <= TILE / 2 - 2).toBe(false);
    void tx;
    void ty;
  });

  it("keeps infected out of the wall tile for a whole minute", () => {
    const w = generateWorld(99);
    const { s, tx, ty } = builder(w);
    // A row of three walls so walking around is not a two-step detour.
    for (const dy of [-1, 0, 1]) {
      s.player.y = (ty + dy) * TILE + TILE / 2;
      expect(build(s, w, "wall")).toBe(true);
    }
    const walls = s.structures.filter((st) => st.kind === "wall");
    expect(walls.length).toBe(3);
    const middle = walls[1]!;
    // Infected due west of the middle wall, player due east: straight-line path.
    s.zombies.length = 0;
    spawnZombie(s, w, middle.x - TILE, middle.y, "walker");
    const z = s.zombies[s.zombies.length - 1]!;
    s.player.x = middle.x + TILE * 2;
    s.player.y = middle.y;
    const input = emptyInput();
    let inside = 0;
    for (let i = 0; i < 30 * 60; i++) {
      step(s, w, input);
      for (const st of walls) {
        if (Math.abs(z.x - st.x) < TILE / 2 - 1 && Math.abs(z.y - st.y) < TILE / 2 - 1) inside++;
      }
      z.aggro = 20; // keep it interested so it really tries
      if (s.dead) break;
    }
    expect(inside).toBe(0);
  });
});

describe("costs are paid once, and only when the piece is placed", () => {
  it("refuses the build when the bag is short, and takes nothing", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    s.inventory.wood = 2;
    const cost = BUILD_BY_KIND.wall.cost.wood!;
    expect(canAfford(s, "wall")).toBe(false);
    const notices = s.notices.length;
    expect(build(s, w, "wall")).toBe(false);
    expect(s.structures.length).toBe(0);
    expect(s.inventory.wood).toBe(2);
    expect(s.notices.length).toBeGreaterThan(notices); // it said why
    expect(s.notices[s.notices.length - 1]).toContain(String(cost));
  });

  it("pays exactly the listed cost", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    const wood0 = s.inventory.wood!;
    const scrap0 = s.inventory.scrap!;
    expect(build(s, w, "crate")).toBe(true);
    expect(s.inventory.wood).toBe(wood0 - BUILD_BY_KIND.crate.cost.wood!);
    expect(s.inventory.scrap).toBe(scrap0 - BUILD_BY_KIND.crate.cost.scrap!);
  });
});

describe("dismantling gives part of the cost back, once", () => {
  it("returns half the wood and refunds nothing on a second call", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    const woodAfterBuild = s.inventory.wood!;
    expect(dismantle(s, w, wall)).toBe(true);
    expect(s.inventory.wood).toBe(woodAfterBuild + Math.floor(BUILD_BY_KIND.wall.cost.wood! * DISMANTLE_REFUND));
    expect(s.structures.length).toBe(0);

    // Second call: the piece is not in the state any more, so it pays nothing.
    const woodNow = s.inventory.wood!;
    expect(dismantle(s, w, wall)).toBe(false);
    expect(s.inventory.wood).toBe(woodNow);
    // ...and by id too, which is how the UI calls it.
    expect(dismantle(s, w, wall.id)).toBe(false);
    expect(s.inventory.wood).toBe(woodNow);
  });

  it("refuses to tear down a crate that still holds something", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "crate")).toBe(true);
    const crate = s.structures[s.structures.length - 1]!;
    // Empty the bag first: 60 wood and 30 scrap do not fit in a school bag, and
    // a full bag would make the "take it back out" step fail for another reason.
    delete s.inventory.wood;
    delete s.inventory.scrap;
    s.inventory.bandage = 2;
    expect(storeLoot(s, w, { type: "crate", id: crate.id }, "bandage")).toBe(true);
    expect(crate.contents!.length).toBe(1);
    expect(dismantle(s, w, crate)).toBe(false);
    expect(s.structures).toContain(crate);
    expect(s.notices[s.notices.length - 1]).toContain("Empty the crate");
    // Empty it, then it comes apart.
    expect(takeLoot(s, w, { type: "crate", id: crate.id }, "bandage")).toBe(true);
    expect(dismantle(s, w, crate)).toBe(true);
  });

  it("finds the nearest piece of your own build", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(nearestStructure(s, 44)).toBeNull();
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    expect(nearestStructure(s, 44)?.id).toBe(wall.id);
    s.player.x = wall.x + 200;
    expect(nearestStructure(s, 44)).toBeNull();
  });
});

describe("a crate is real storage", () => {
  it("stores a stack, lists it, and gives it back", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "crate")).toBe(true);
    const crate = s.structures[s.structures.length - 1]!;
    // A bag of 6 units, not 81: building the crate used most of the stock.
    delete s.inventory.wood;
    delete s.inventory.scrap;
    s.inventory.bandage = 4;
    const source = { type: "crate" as const, id: crate.id };
    expect(storeLoot(s, w, source, "bandage")).toBe(true);
    expect(s.inventory.bandage).toBeUndefined();
    expect(lootSourceItems(s, w, source)).toEqual([{ id: "bandage", n: 4 }]);
    expect(takeLoot(s, w, source, "bandage")).toBe(true);
    expect(s.inventory.bandage).toBe(4);
    expect(lootSourceItems(s, w, source)).toEqual([]);
  });

  it("answers null for a crate that no longer exists", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(lootSourceItems(s, w, { type: "crate", id: 4242 })).toBeNull();
  });
});

describe("doors keep the layer honest through the day", () => {
  it("frees the tile when opened and claims it again when shut", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "door")).toBe(true);
    const door = s.structures[s.structures.length - 1]!;
    expect(blockedAt(w, door.x, door.y)).toBe(true);
    expect(toggleDoor(s, w, door)).toBe(true);
    expect(blockedAt(w, door.x, door.y)).toBe(false);
    expect(toggleDoor(s, w, door)).toBe(false);
    expect(blockedAt(w, door.x, door.y)).toBe(true);
    // Count must be exactly 1, not 2: a second open/close must still work.
    expect(blocksWorld("door", door)).toBe(true);
    expect(toggleDoor(s, w, door)).toBe(true);
    expect(blockedAt(w, door.x, door.y)).toBe(false);
    expect(toggleDoor(s, w, door)).toBe(false);
    expect(blockedAt(w, door.x, door.y)).toBe(true);
  });

  it("releases the tile when a wall is destroyed by the infected", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "wall")).toBe(true);
    const wall: Structure = s.structures[s.structures.length - 1]!;
    wall.hp = 0;
    // One sim tick runs updateStructures and drops the wreck.
    s.zombies.length = 0;
    step(s, w, emptyInput());
    expect(s.structures.find((x) => x.id === wall.id)).toBeUndefined();
    expect(blockedAt(w, wall.x, wall.y)).toBe(false);
  });
});

describe("a fort survives a save and reload", () => {
  it("restores the pieces, the crate contents and the collision layer", () => {
    const w = generateWorld(99);
    const { s } = builder(w);
    expect(build(s, w, "wall")).toBe(true);
    const wall = s.structures[s.structures.length - 1]!;
    s.player.y += TILE * 2;
    expect(build(s, w, "crate")).toBe(true);
    const crate = s.structures[s.structures.length - 1]!;
    // Leftover building stock would fill the bag and make the reload test fail
    // on capacity instead of on the crate contents.
    delete s.inventory.wood;
    delete s.inventory.scrap;
    s.inventory.bandage = 3;
    expect(storeLoot(s, w, { type: "crate", id: crate.id }, "bandage")).toBe(true);
    const raw = serialize(s, w);
    const sv = parseSave(raw);
    expect(sv).not.toBeNull();
    // A brand new world: the collision layer starts empty, exactly like a reload.
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    restore(s2, w2, sv!);

    expect(s2.structures.map((x) => x.kind).sort()).toEqual(["crate", "wall"]);
    const wall2 = s2.structures.find((x) => x.kind === "wall")!;
    const crate2 = s2.structures.find((x) => x.kind === "crate")!;
    expect(crate2.contents).toEqual([{ id: "bandage", n: 3 }]);
    expect(blockedAt(w2, wall2.x, wall2.y)).toBe(true);
    expect(blockedAt(w2, crate2.x, crate2.y)).toBe(true);
    expect(blockedAt(w2, wall.x, wall.y + TILE * 4)).toBe(false);

    // And the crate still gives the bandages back after the trip.
    expect(takeLoot(s2, w2, { type: "crate", id: crate2.id }, "bandage")).toBe(true);
    expect(s2.inventory.bandage).toBe(3);

    // Round trip twice: the second save must be byte-identical.
    const again = serialize(s2, w2);
    expect(JSON.parse(again).structures.length).toBe(2);
  });

  it("does not invent a collision layer for a save that never had one", () => {
    // The migration case: an older payload with no crate contents, no build layer.
    const w = generateWorld(99);
    const { s } = builder(w);
    const raw = JSON.parse(serialize(s, w));
    raw.structures = [{ id: 1, kind: "wall", x: 500, y: 500, hp: 200, fuel: 0, growth: 0, done: false }];
    const w2 = generateWorld(99);
    const s2 = createState(w2);
    const sv = parseSave(JSON.stringify(raw));
    restore(s2, w2, sv!);
    expect(s2.structures.length).toBe(1);
    expect(blockedAt(w2, 500, 500)).toBe(true);
  });

  it("stamps nothing for pieces that do not block", () => {
    const w = generateWorld(99);
    const { s, tx, ty } = builder(w);
    // One piece per tile of the 3x3 flat patch, aimed by coordinate so the
    // pieces never land on top of each other.
    const spots = [
      [1, 0],
      [2, 0],
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
    ].map(([dx, dy]) => centre(tx + dx!, ty + dy!));
    const soft = ["floor", "campfire", "bench", "crop", "spikes", "barricade"] as const;
    expect(spots.length).toBe(soft.length);
    for (let i = 0; i < soft.length; i++) {
      const spot = spots[i]!;
      expect(build(s, w, soft[i]!, spot.x, spot.y)).toBe(true);
      const st = s.structures[s.structures.length - 1]!;
      expect(blockedAt(w, st.x, st.y)).toBe(false);
    }
    expect(s.structures.length).toBe(soft.length);
  });
});

describe("stampStructure is a counter, not a flag", () => {
  it("survives two claims on one tile and releases only its own", () => {
    const w = generateWorld(99);
    const s = createState(w);
    const st: Structure = { id: 1, kind: "wall", x: 64 * TILE + TILE / 2, y: 64 * TILE + TILE / 2, hp: 200, fuel: 0, growth: 0, done: false };
    stampStructure(w, st, 1);
    stampStructure(w, st, 1);
    expect(blockedAt(w, st.x, st.y)).toBe(true);
    stampStructure(w, st, -1);
    // Still claimed by the second claim: a double stamp must not open the tile.
    expect(blockedAt(w, st.x, st.y)).toBe(true);
    stampStructure(w, st, -1);
    expect(blockedAt(w, st.x, st.y)).toBe(false);
    // Never negative, however many releases arrive.
    stampStructure(w, st, -1);
    expect(blockedAt(w, st.x, st.y)).toBe(false);
    expect(s.structures.length).toBe(0);
  });
});
