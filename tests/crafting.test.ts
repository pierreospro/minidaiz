/**
 * The two-tier craft tree.
 *
 * The tree has to be a tree, not a list: a tier-2 recipe is unlocked by having
 * *made* its tier-1 prerequisite, and the harder rows also need a crafting
 * proficiency level, which is earned by crafting at all. These tests pin the
 * three gates (station, knowledge, skill), the tool gate, and the rule that a
 * crafted result is immediately usable rather than a dead row in the bag.
 */
import { describe, expect, it } from "vitest";
import { generateWorld } from "../src/sim/world";
import { addItem, createState, type GameState } from "../src/sim/sim";
import {
  CRAFT_SKILL,
  RECIPES,
  blockReason,
  canCraft,
  craft,
  craftProfGain,
  knows,
  recipeById,
  visibleRecipes,
} from "../src/sim/craft";
import { profLevel } from "../src/sim/proficiency";
import { ITEMS } from "../src/sim/loot";
import { parseSave, restore, serialize } from "../src/sim/save";

const world = generateWorld(31337);

/** A state standing beside a built workbench, with the bag emptied. */
function atBench(w = world): GameState {
  const s = createState(w);
  s.structures.push({
    id: 1,
    kind: "bench",
    x: s.player.x + 24,
    y: s.player.y,
    hp: 120,
    fuel: 0,
    growth: 0,
    done: false,
  });
  s.inventory = {};
  return s;
}

describe("tier 2 is learned, not bought", () => {
  it("keeps a tier-2 recipe locked until its tier-1 piece has been made", () => {
    const s = atBench();
    s.inventory.scrap = 4;
    s.inventory.electricalParts = 1;
    s.inventory.knife = 1;
    expect(blockReason(s, world, "suppressor")).toContain("Learn Hatchet first");
    expect(canCraft(s, "suppressor", world)).toBe(false);
    expect(craft(s, "suppressor", world)).toBe(false);
    // Nothing was paid for the failed attempt.
    expect(s.inventory.scrap).toBe(4);
    expect(s.inventory.electricalParts).toBe(1);
    expect(s.inventory.suppressor).toBeUndefined();
  });

  it("opens the tier-2 row as soon as the tier-1 piece has been made once", () => {
    const s = atBench();
    s.inventory.wood = 2;
    s.inventory.scrap = 4;
    s.inventory.electricalParts = 1;
    s.inventory.knife = 1;
    expect(canCraft(s, "hatchet", world)).toBe(true);
    expect(craft(s, "hatchet", world)).toBe(true);
    expect(knows(s, "hatchet")).toBe(true);
    expect(blockReason(s, world, "suppressor")).toBe("");
    expect(craft(s, "suppressor", world)).toBe(true);
    expect(s.inventory.suppressor ?? 0).toBe(0); // fitted to the pistol, not left loose
  });

  it("hides the tier-2 rows from the list until their gate opens", () => {
    const s = atBench();
    const before = visibleRecipes(s).map((r) => r.id);
    expect(before).not.toContain("suppressor");
    expect(before).toContain("hatchet");
    s.crafted.hatchet = 1;
    expect(visibleRecipes(s).map((r) => r.id)).toContain("suppressor");
  });

  it("never marks a recipe as known when it was never made", () => {
    const s = atBench();
    expect(knows(s, "hatchet")).toBe(false);
    expect(knows(s, "nonsense")).toBe(false);
    expect(blockReason(s, world, "nonsense")).toBe("Unknown recipe");
  });
});

describe("stations and tools gate the work", () => {
  it("refuses the bench recipes away from a bench", () => {
    const s = createState(world);
    s.inventory.wood = 2;
    s.inventory.scrap = 2;
    s.inventory.knife = 1;
    expect(blockReason(s, world, "hatchet")).toBe("Needs a workbench");
    expect(craft(s, "hatchet", world)).toBe(false);
  });

  it("refuses a recipe whose tool is missing, and names the tool", () => {
    const s = atBench();
    s.inventory.wood = 2;
    s.inventory.scrap = 2;
    expect(blockReason(s, world, "hatchet")).toBe("Needs a hunting knife");
    s.inventory.knife = 1;
    expect(blockReason(s, world, "hatchet")).toBe("");
    // The knife is a tool: it is required, never consumed.
    expect(craft(s, "hatchet", world)).toBe(true);
    expect(s.inventory.knife).toBe(1);
  });

  it("names the missing material and how many more are needed", () => {
    const s = atBench();
    s.inventory.wood = 2;
    s.inventory.knife = 1;
    s.inventory.scrap = 0;
    expect(blockReason(s, world, "hatchet")).toBe("Need 2 more scrap metal");
  });
});

describe("crafting proficiency opens the deeper rows", () => {
  it("starts at level 0 and blocks the scope until the skill is earned", () => {
    const s = atBench();
    expect(profLevel(s, CRAFT_SKILL)).toBe(0);
    s.inventory.scrap = 10;
    s.inventory.electricalParts = 3;
    s.inventory.ductTape = 2;
    s.inventory.knife = 1;
    s.crafted.suppressor = 1; // knowledge alone is not enough
    expect(blockReason(s, world, "scope")).toBe("Crafting 1 needed (you are 0)");
    expect(craft(s, "scope", world)).toBe(false);
  });

  it("earns the level by crafting, and then the scope can be made", () => {
    const s = atBench();
    s.inventory.wood = 2;
    s.inventory.scrap = 10;
    s.inventory.electricalParts = 3;
    s.inventory.ductTape = 2;
    s.inventory.knife = 1;
    expect(craft(s, "hatchet", world)).toBe(true); // +14
    expect(craft(s, "suppressor", world)).toBe(true); // +16 -> 30 xp
    expect(s.proficiency[CRAFT_SKILL]).toBe(craftProfGain(14) + craftProfGain(16));
    expect(profLevel(s, CRAFT_SKILL)).toBe(1);
    expect(blockReason(s, world, "scope")).toBe("");
    expect(craft(s, "scope", world)).toBe(true);
  });
});

describe("what you make is what you carry", () => {
  it("fits a crafted suppressor onto the pistol in hand", () => {
    const s = atBench();
    s.inventory.wood = 2;
    s.inventory.scrap = 4;
    s.inventory.electricalParts = 1;
    s.inventory.knife = 1;
    expect(craft(s, "hatchet", world)).toBe(true);
    expect(craft(s, "suppressor", world)).toBe(true);
    const pistol = s.weapons[0]!;
    expect(pistol.attachments).toContain("suppressor");
    expect(s.inventory.suppressor).toBeUndefined();
  });

  it("keeps a crafted medkit in the bag, counted", () => {
    const s = atBench();
    s.inventory.bandage = 3;
    s.inventory.cloth = 1;
    s.crafted.bandage = 1;
    s.crafted.ductTape = 1;
    expect(blockReason(s, world, "medkit")).toBe("");
    expect(craft(s, "medkit", world)).toBe(true);
    expect(s.inventory.medkit).toBe(1);
    expect(s.inventory.bandage).toBeUndefined(); // 3 used, exact
  });

  it("pays exactly the listed materials, once", () => {
    const s = atBench();
    s.inventory.wood = 5;
    s.inventory.scrap = 5;
    s.inventory.knife = 1;
    expect(craft(s, "hatchet", world)).toBe(true);
    expect(s.inventory.wood).toBe(3);
    expect(s.inventory.scrap).toBe(3);
    expect(s.inventory.hatchet).toBe(1);
    expect(s.crafted.hatchet).toBe(1);
  });
});

describe("the tree itself is coherent", () => {
  it("only names real items, real recipes, and cuts no corners", () => {
    const ids = new Set(RECIPES.map((r) => r.id));
    for (const r of RECIPES) {
      for (const [item] of r.need) expect(ITEMS[item], `${r.id} needs ${item}`).toBeDefined();
      for (const tool of r.tools ?? []) expect(ITEMS[tool], `${r.id} wants tool ${tool}`).toBeDefined();
      expect(ITEMS[r.give[0]], `${r.id} gives ${r.give[0]}`).toBeDefined();
      expect(r.give[1]).toBeGreaterThan(0);
      for (const need of r.needs ?? []) {
        expect(ids.has(need), `${r.id} requires unknown recipe ${need}`).toBe(true);
        expect(need).not.toBe(r.id);
      }
      if (r.tier === 2) {
        // A tier-2 row must be reachable through the tree, on a bench, with a
        // named prerequisite: that is the whole point of the second tier.
        expect(r.station).toBe("bench");
        expect((r.needs ?? []).length).toBeGreaterThan(0);
      } else {
        expect(r.needs ?? []).toHaveLength(0);
      }
    }
  });

  it("has no dependency cycle", () => {
    const state = new Map<string, 0 | 1 | 2>();
    const visit = (id: string, trail: string[]): void => {
      const mark = state.get(id) ?? 0;
      expect(mark).not.toBe(1); // 1 = on the current path: a cycle
      if (mark === 2) return;
      state.set(id, 1);
      for (const need of recipeById(id)?.needs ?? []) visit(need, [...trail, id]);
      state.set(id, 2);
    };
    for (const r of RECIPES) visit(r.id, []);
  });

  it("every tier-2 row has at least one tier-1 ancestor", () => {
    const tierOf = (id: string): number => recipeById(id)?.tier ?? 0;
    const ancestors = (id: string, seen = new Set<string>()): Set<string> => {
      for (const need of recipeById(id)?.needs ?? []) {
        if (seen.has(need)) continue;
        seen.add(need);
        ancestors(need, seen);
      }
      return seen;
    };
    for (const r of RECIPES.filter((x) => x.tier === 2)) {
      const anc = [...ancestors(r.id)];
      expect(anc.length).toBeGreaterThan(0);
      expect(anc.some((id) => tierOf(id) === 1)).toBe(true);
    }
  });
});

describe("knowledge survives a reload", () => {
  it("keeps the crafted counters and the unlocked rows", () => {
    const w = generateWorld(31337);
    const s = atBench(w);
    s.inventory.wood = 2;
    s.inventory.scrap = 4;
    s.inventory.electricalParts = 1;
    s.inventory.knife = 1;
    expect(craft(s, "hatchet", w)).toBe(true);
    expect(craft(s, "suppressor", w)).toBe(true);

    const sv = parseSave(serialize(s, w));
    expect(sv).not.toBeNull();
    const w2 = generateWorld(31337);
    const s2 = createState(w2);
    restore(s2, w2, sv!);
    expect(s2.crafted.hatchet).toBe(1);
    expect(s2.crafted.suppressor).toBe(1);
    expect(knows(s2, "hatchet")).toBe(true);
    // The bench is in the save too, so the gate is open again after the load.
    expect(s2.structures.some((st) => st.kind === "bench")).toBe(true);
    expect(blockReason(s2, w2, "scope")).not.toContain("Learn");
    expect(profLevel(s2, CRAFT_SKILL)).toBe(1);
  });

  it("gives a fresh run a clean tree", () => {
    const s = createState(generateWorld(31337));
    expect(s.crafted).toEqual({});
    expect(profLevel(s, CRAFT_SKILL)).toBe(0);
    expect(visibleRecipes(s).every((r) => r.tier === 1)).toBe(true);
  });
});

describe("crafting never invents materials", () => {
  it("refuses when a single unit of the output would overflow nothing but the stock", () => {
    const s = atBench();
    addItem(s, "wood", 2);
    addItem(s, "scrap", 2);
    addItem(s, "knife", 1);
    const wood = s.inventory.wood!;
    const scrap = s.inventory.scrap!;
    expect(craft(s, "hatchet", world)).toBe(true);
    expect(s.inventory.wood).toBeUndefined();
    expect(s.inventory.scrap).toBeUndefined();
    // Second craft with an empty stock is refused and pays nothing.
    expect(craft(s, "hatchet", world)).toBe(false);
    expect(s.inventory.wood).toBeUndefined();
    expect(s.inventory.scrap).toBeUndefined();
    expect(s.inventory.hatchet).toBe(1);
    expect(s.crafted.hatchet).toBe(1);
  });
});
