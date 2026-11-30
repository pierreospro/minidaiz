import { describe, expect, it } from "vitest";
import { mulberry32 } from "../src/engine/rng";
import { createState, emptyInput, nightAmount, SIM_DT, step, clockString, type InputState } from "../src/sim/sim";
import { blockedAt, generateWorld, TILE, tilesHash, WORLD_PX, WORLD_TILES } from "../src/sim/world";
import { parseSave, restore, serialize } from "../src/sim/save";

describe("world generation", () => {
  it("is deterministic for a seed", () => {
    const a = generateWorld(12345);
    const b = generateWorld(12345);
    expect(tilesHash(a)).toBe(tilesHash(b));
    expect(a.spawn).toEqual(b.spawn);
    expect(a.props.length).toBe(b.props.length);
  });

  it("differs between seeds", () => {
    const a = generateWorld(1);
    const b = generateWorld(2);
    expect(tilesHash(a)).not.toBe(tilesHash(b));
  });

  it("spawns on walkable ground", () => {
    for (const seed of [1, 7, 99, 424242, 0xdeadbeef]) {
      const w = generateWorld(seed);
      expect(blockedAt(w, w.spawn.x, w.spawn.y)).toBe(false);
      expect(w.spawn.x).toBeGreaterThan(0);
      expect(w.spawn.y).toBeGreaterThan(0);
      expect(w.spawn.x).toBeLessThan(WORLD_PX);
      expect(w.spawn.y).toBeLessThan(WORLD_PX);
    }
  });

  it("blocks water, rock and props", () => {
    const w = generateWorld(4242);
    let water = false;
    for (let i = 0; i < w.tiles.length && !water; i++) {
      if (w.tiles[i] === 4 || w.tiles[i] === 5 || w.tiles[i] === 6) water = true;
    }
    expect(water).toBe(true);
    const propTiles = w.props.filter((p) => p.kind === "tree" || p.kind === "tent" || p.kind === "crate");
    expect(propTiles.length).toBeGreaterThan(0);
    for (const p of propTiles.slice(0, 50)) {
      const tx = Math.floor(p.x / TILE);
      const ty = Math.floor(p.y / TILE);
      expect(w.blocked[ty * WORLD_TILES + tx]).toBe(1);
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
      const rnd = mulberry32(seed ^ 0xabcdef);
      for (let i = 0; i < 6000; i++) {
        const inp: InputState = {
          up: rnd() < 0.3,
          down: rnd() < 0.3,
          left: rnd() < 0.3,
          right: rnd() < 0.3,
          sprint: rnd() < 0.4,
        };
        step(s, w, inp);
        expect(Number.isFinite(s.player.x)).toBe(true);
        expect(Number.isFinite(s.player.y)).toBe(true);
        expect(blockedAt(w, s.player.x, s.player.y)).toBe(false);
      }
      expect(s.player.x).toBeGreaterThanOrEqual(8);
      expect(s.player.x).toBeLessThanOrEqual(WORLD_PX - 8);
    }
  });

  it("keeps the clock inside a day", () => {
    const w = generateWorld(8);
    const s = createState(w);
    for (let i = 0; i < 24 * 60 * 5; i++) step(s, w, emptyInput());
    expect(s.clock).toBeGreaterThanOrEqual(0);
    expect(s.clock).toBeLessThan(24 * 60);
    expect(s.day).toBe(6);
    expect(clockString(0)).toBe("00:00");
    expect(clockString(13 * 60 + 5)).toBe("13:05");
  });

  it("darkens at night", () => {
    expect(nightAmount(13 * 60)).toBeLessThan(0.02);
    expect(nightAmount(1 * 60)).toBeGreaterThan(0.9);
    expect(nightAmount(6 * 60)).toBeGreaterThan(0.2);
  });
});

describe("saves", () => {
  it("round trips without loss", () => {
    const w = generateWorld(99);
    const s = createState(w);
    const inp: InputState = { ...emptyInput(), down: true, right: true, sprint: true };
    for (let i = 0; i < 400; i++) step(s, w, inp);
    const raw = serialize(s);
    const parsed = parseSave(raw);
    expect(parsed).not.toBeNull();
    const s2 = createState(generateWorld(99));
    restore(s2, parsed!);
    expect(serialize(s2)).toBe(raw);
  });

  it("rejects junk and clamps bad numbers", () => {
    expect(parseSave(null)).toBeNull();
    expect(parseSave("not json")).toBeNull();
    expect(parseSave('{"v":2}')).toBeNull();
    expect(parseSave('{"v":1}')).toBeNull();
    const bad = parseSave(
      JSON.stringify({
        v: 1,
        seed: 5,
        ticks: -10,
        clock: 99999,
        day: 0,
        player: { x: -5000, y: 1e9, dir: 9, anim: 3 },
      }),
    );
    expect(bad).not.toBeNull();
    expect(bad!.ticks).toBe(0);
    expect(bad!.day).toBe(1);
    expect(bad!.clock).toBeLessThan(24 * 60);
    expect(bad!.player.x).toBe(8);
    expect(bad!.player.y).toBeLessThan(WORLD_PX);
    expect(bad!.player.dir).toBe(0);
  });

  it("simulates a long run without corruption", () => {
    const w = generateWorld(5150);
    const s = createState(w);
    const rnd = mulberry32(9);
    for (let i = 0; i < 20000; i++) {
      const inp: InputState = {
        up: rnd() < 0.25,
        down: rnd() < 0.25,
        left: rnd() < 0.25,
        right: rnd() < 0.25,
        sprint: rnd() < 0.3,
      };
      step(s, w, inp);
    }
    expect(s.ticks).toBe(20000);
    expect(Number.isFinite(s.clock)).toBe(true);
    expect(Number.isFinite(s.player.anim)).toBe(true);
    expect(SIM_DT * 20000).toBeCloseTo(666.67, 1);
  });
});
