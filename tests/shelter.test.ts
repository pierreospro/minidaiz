/**
 * Shelter invariants: the clock, the body and the roof.
 *
 * These tests exist because the camper interior used to be a time capsule —
 * `stepCamper` advanced neither the clock nor the vitals, so a player could
 * sleep out a winter night for free by standing in the van. They also pin the
 * warmth rule that replaced the single outdoor formula: a roof stops the loss
 * and sets a floor, it does not generate heat.
 */
import { describe, expect, it } from "vitest";
import { generateWorld, TILE } from "../src/sim/world";
import { createState, emptyInput, step, stepCamper, type GameState } from "../src/sim/sim";
import {
  SHELTER_PROFILE,
  SHELTER_WARMTH_FLOOR,
  SHELTER_WARMUP_PER_HOUR,
  buildingAt,
  shelterAt,
  shelteredWarmth,
} from "../src/sim/shelter";
import { parseSave, restore, serialize } from "../src/sim/save";

const world = generateWorld(424242);

/** A state standing in the middle of the first building's floor. */
function insideHouse(w = world): { s: GameState; w: typeof world } {
  const s = createState(w);
  const b = w.buildings[0]!;
  s.player.x = (b.x + b.w / 2) * TILE;
  s.player.y = (b.y + b.h / 2) * TILE;
  // No world fire in reach: this is about the roof, not about a campfire.
  w.fires.length = 0;
  return { s, w };
}

/** The same state standing on open ground, with every fire removed. */
function outside(w = world): { s: GameState; w: typeof world } {
  const s = createState(w);
  s.player.x = w.spawn.x;
  s.player.y = w.spawn.y;
  w.fires.length = 0;
  return { s, w };
}

describe("shelterAt classifies the map", () => {
  it("reads a point inside a building as interior and one outside as open", () => {
    const b = world.buildings[0]!;
    const inside = { x: (b.x + b.w / 2) * TILE, y: (b.y + b.h / 2) * TILE };
    expect(buildingAt(world, inside.x, inside.y)?.id).toBe(b.id);
    // The spawn street is the reference "outdoors" point: asserted by design in
    // world generation, and used by the rest of this file.
    expect(buildingAt(world, world.spawn.x, world.spawn.y)).toBeNull();

    const s = createState(world);
    s.player.x = inside.x;
    s.player.y = inside.y;
    expect(shelterAt(s, world)).toBe("interior");

    s.player.x = world.spawn.x;
    s.player.y = world.spawn.y;
    // The spawn point is deliberately beside the camper, not inside a house.
    expect(buildingAt(world, s.player.x, s.player.y)).toBeNull();
    expect(shelterAt(s, world)).toBe("open");
  });

  it("counts the camper interior and a moving car as vehicle shelter", () => {
    const s = createState(world);
    expect(shelterAt(s, world)).toBe("open");
    s.camper.inside = true;
    expect(shelterAt(s, world)).toBe("vehicle");
    s.camper.inside = false;
    s.driving = true;
    expect(shelterAt(s, world)).toBe("vehicle");
    // The camper wins over the map even parked inside a garage footprint.
    s.camper.inside = true;
    const b = world.buildings[0]!;
    s.player.x = (b.x + b.w / 2) * TILE;
    s.player.y = (b.y + b.h / 2) * TILE;
    expect(shelterAt(s, world)).toBe("vehicle");
  });
});

describe("warmth under a roof", () => {
  it("stops the fall at the shelter floor instead of freezing you indoors", () => {
    // Night, winter, no fire, no coat: the worst case the old formula punished.
    const { s, w } = insideHouse();
    s.clock = 22 * 60;
    s.day = 4;
    s.vitals.warmth = 70;
    for (let i = 0; i < 30 * 60; i++) step(s, w, emptyInput()); // one quiet minute
    expect(s.vitals.warmth).toBeGreaterThanOrEqual(SHELTER_PROFILE.interior.floor);
    expect(s.vitals.warmth).toBeLessThan(70);
    expect(s.player.hp).toBe(s.player.maxHp); // no hypothermia indoors
  });

  it("drains the same body faster in the open than under a roof", () => {
    const indoor = insideHouse();
    const outdoor = outside(indoor.w);
    for (const st of [indoor.s, outdoor.s]) {
      st.clock = 22 * 60;
      st.day = 4;
      st.vitals.warmth = 70;
    }
    const input = emptyInput();
    for (let i = 0; i < 30 * 20; i++) {
      step(indoor.s, indoor.w, input);
      step(outdoor.s, outdoor.w, input);
    }
    expect(indoor.s.vitals.warmth).toBeGreaterThan(outdoor.s.vitals.warmth);
  });

  it("climbs slowly towards the floor when you walk in already freezing", () => {
    // A body at 5 warmth does not snap to 46 on the doorstep.
    const oneHour = shelteredWarmth("interior", 5, 40, 1);
    expect(oneHour).toBeCloseTo(5 + SHELTER_WARMUP_PER_HOUR, 6);
    expect(oneHour).toBeLessThan(SHELTER_PROFILE.interior.floor);
    // ...but a few hours later it is at the floor and no colder.
    expect(shelteredWarmth("interior", 5, 40, 12)).toBe(SHELTER_PROFILE.interior.floor);
    expect(shelteredWarmth("interior", 80, 40, 12)).toBe(SHELTER_PROFILE.interior.floor);
  });

  it("keeps the open-air rule untouched and never returns NaN", () => {
    expect(shelteredWarmth("open", 50, 12, 1)).toBeCloseTo(38, 6);
    expect(shelteredWarmth("open", 50, -30, 1)).toBeCloseTo(80, 6);
    for (const kind of ["open", "interior", "vehicle"] as const) {
      for (const drain of [-100, 0, 5, 1e6]) {
        const v = shelteredWarmth(kind, 50, drain, 0.0333);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe("the camper interior keeps time", () => {
  it("advances the clock and the tick counter while you stand inside", () => {
    const s = createState(world);
    const w = generateWorld(424242);
    s.camper.inside = true;
    const clock0 = s.clock;
    const ticks0 = s.ticks;
    const input = emptyInput();
    for (let i = 0; i < 300; i++) stepCamper(s, w, input);
    expect(s.ticks).toBe(ticks0 + 300);
    // 300 ticks at 30 Hz = 10 s of play = 20 in-game minutes at 2 min/s.
    expect(s.clock - clock0).toBeCloseTo(20, 4);
  });

  it("rolls the day over when the clock passes midnight inside", () => {
    const s = createState(world);
    const w = generateWorld(424242);
    s.camper.inside = true;
    s.clock = 24 * 60 - 0.5;
    const day0 = s.day;
    const input = emptyInput();
    for (let i = 0; i < 30; i++) stepCamper(s, w, input);
    expect(s.day).toBe(day0 + 1);
    expect(s.clock).toBeGreaterThanOrEqual(0);
    expect(s.clock).toBeLessThan(24 * 60);
    expect(s.notices.some((n) => n.startsWith("You survived day"))).toBe(true);
  });

  it("tires the body at half rate, and never freezes it", () => {
    const w = generateWorld(424242);
    const indoor = createState(w);
    indoor.camper.inside = true;
    indoor.clock = 22 * 60;
    indoor.day = 4;
    indoor.vitals.warmth = 80;
    const outdoor = createState(w);
    outdoor.clock = 22 * 60;
    outdoor.day = 4;
    outdoor.vitals.warmth = 80;
    w.fires.length = 0;
    const input = emptyInput();
    for (let i = 0; i < 600; i++) {
      stepCamper(indoor, w, input);
      step(outdoor, w, input);
    }
    const insideFood = indoor.vitals.food;
    const outsideFood = outdoor.vitals.food;
    expect(insideFood).toBeLessThan(100); // the body still lives
    expect(insideFood).toBeGreaterThan(outsideFood); // but half as fast
    expect(indoor.vitals.warmth).toBeGreaterThanOrEqual(SHELTER_PROFILE.vehicle.floor);
    expect(outdoor.vitals.warmth).toBeLessThan(indoor.vitals.warmth);
  });

  it("never wipes the notice queue and never ejects the player twice", () => {
    // Regression guard for the two campaign bugs: `s.notices.length = 0` inside
    // a tick, and the crash path clearing `vehicle`/`driving` on every frame.
    const w = generateWorld(424242);
    const s = createState(w);
    s.camper.inside = true;
    s.notices.push("Something you must still read");
    const input = emptyInput();
    for (let i = 0; i < 300; i++) stepCamper(s, w, input);
    expect(s.notices).toContain("Something you must still read");
    expect(s.driving).toBe(false);
    expect(s.vehicle).toBeNull();
  });

  it("keeps every vital finite through a long night inside", () => {
    const w = generateWorld(777);
    const s = createState(w);
    s.camper.inside = true;
    s.clock = 21 * 60;
    const input = emptyInput();
    for (let i = 0; i < 30 * 60 * 3; i++) stepCamper(s, w, input); // three in-game hours
    for (const v of [s.vitals.food, s.vitals.water, s.vitals.warmth, s.vitals.stamina, s.clock]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(s.vitals.warmth).toBeGreaterThanOrEqual(SHELTER_PROFILE.vehicle.floor);
    expect(s.player.hp).toBeGreaterThan(0);
  });

  it("keeps the clock and the vitals across a save and reload", () => {
    const w = generateWorld(424242);
    const s = createState(w);
    s.camper.inside = true;
    s.clock = 20 * 60;
    const input = emptyInput();
    for (let i = 0; i < 200; i++) stepCamper(s, w, input);
    const before = { clock: s.clock, day: s.day, food: s.vitals.food, warmth: s.vitals.warmth };

    const sv = parseSave(serialize(s, w));
    expect(sv).not.toBeNull();
    const fresh = createState(generateWorld(424242));
    restore(fresh, generateWorld(424242), sv!);
    expect(fresh.clock).toBeCloseTo(before.clock, 6);
    expect(fresh.day).toBe(before.day);
    expect(fresh.vitals.food).toBeCloseTo(before.food, 6);
    expect(fresh.vitals.warmth).toBeCloseTo(before.warmth, 6);
    // Reloading never teleports the player into the vans' separate scene.
    expect(fresh.camper.inside).toBe(false);
    expect(Number.isFinite(fresh.vitals.warmth)).toBe(true);
  });
});

describe("the shelter floor is a floor, not a heater", () => {
  it("still lets a fire warm you past the floor", () => {
    // A campfire beside the bunk: the roof must not cap the fire's output.
    const warm = shelteredWarmth("interior", SHELTER_WARMTH_FLOOR, -30, 2);
    expect(warm).toBeGreaterThan(SHELTER_WARMTH_FLOOR);
    expect(warm).toBeLessThanOrEqual(100);
    expect(SHELTER_WARMTH_FLOOR).toBe(SHELTER_PROFILE.interior.floor);
  });
});
