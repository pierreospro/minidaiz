import { itemName } from "./loot";
import { gainXp } from "./progression";
import { gainProficiency, profLevel } from "./proficiency";
import { fitCarriedAttachment, stowCarriedWeapon } from "./sim";
import { nearestStructureKind } from "./base";
import { fireNear } from "./survival";
import type { GameState } from "./sim";
import type { World } from "./world";

export type Station = "hand" | "campfire" | "bench";

export const STATION_LABEL: Record<Station, string> = {
  hand: "Anywhere",
  campfire: "Campfire",
  bench: "Workbench",
};

const STATION_NEED: Record<Station, string> = {
  hand: "",
  campfire: "a fire",
  bench: "a workbench",
};

/**
 * The skill that gates the second tier of the tree.
 *
 * Crafting is tracked in the same `proficiency` map as the weapons, so a
 * player who spends a day making bandages and rope is measurably better at it:
 * the map already saves, already shows a level, and already has thresholds in
 * one place (`PROF_XP`).
 */
export const CRAFT_SKILL = "crafting";

/** Proficiency gained per craft; a recipe's own xp value is a good proxy. */
export function craftProfGain(xp: number): number {
  return Math.max(2, Math.round(xp));
}

export type RecipeTier = 1 | 2;

export interface Recipe {
  id: string;
  label: string;
  desc: string;
  station: Station;
  /** 1 = known from the start, 2 = learned by making the prerequisites. */
  tier: RecipeTier;
  /**
   * Recipes that must have been crafted at least once. This is what makes the
   * tree a *tree*: the tier-1 item teaches the tier-2 one, and the knowledge
   * survives a reload because `state.crafted` is saved.
   */
  needs?: string[];
  /** Crafting proficiency level required (0 = none). */
  profLevel?: number;
  need: Array<[string, number]>;
  /** Items that must be carried but are not used up. */
  tools?: string[];
  give: [string, number];
  xp: number;
}

export const RECIPES: Recipe[] = [
  {
    id: "bandage",
    label: "Bandage",
    desc: "Torn cloth, wrapped tight.",
    station: "hand",
    tier: 1,
    need: [["cloth", 2]],
    give: ["bandage", 1],
    xp: 4,
  },
  {
    id: "splint",
    label: "Splint",
    desc: "Sticks and cloth to brace a limb.",
    station: "hand",
    tier: 1,
    need: [
      ["wood", 3],
      ["cloth", 1],
    ],
    give: ["splint", 1],
    xp: 6,
  },
  {
    id: "rope",
    label: "Rope",
    desc: "Braided cloth.",
    station: "hand",
    tier: 1,
    need: [["cloth", 4]],
    give: ["rope", 1],
    xp: 5,
  },
  {
    id: "cookedMeat",
    label: "Cooked Meat",
    desc: "Raw meat over the flames.",
    station: "campfire",
    tier: 1,
    need: [["rawMeat", 1]],
    give: ["cookedMeat", 1],
    xp: 5,
  },
  {
    id: "driedMeat",
    label: "Dried Meat",
    desc: "Smoked and salted. The dog wants it.",
    station: "campfire",
    tier: 1,
    need: [
      ["rawMeat", 1],
      ["cloth", 1],
    ],
    give: ["driedMeat", 1],
    xp: 7,
  },
  {
    id: "pistolAmmo",
    label: "9mm Rounds x12",
    desc: "Cases pressed back into shape and reloaded.",
    station: "bench",
    tier: 1,
    need: [
      ["scrap", 2],
      ["fuel", 1],
    ],
    give: ["pistolAmmo", 12],
    xp: 8,
  },
  {
    id: "rifleAmmo",
    label: "5.56 Rounds x8",
    desc: "Rifle brass, quietly reworked. Learn the 9mm press first.",
    station: "bench",
    tier: 2,
    needs: ["pistolAmmo"],
    need: [
      ["scrap", 3],
      ["fuel", 1],
    ],
    give: ["rifleAmmo", 8],
    xp: 10,
  },
  {
    id: "shells",
    label: "Shotgun Shells x6",
    desc: "Buck packed into fresh hulls.",
    station: "bench",
    tier: 1,
    need: [
      ["scrap", 2],
      ["ductTape", 1],
    ],
    give: ["shells", 6],
    xp: 9,
  },
  {
    id: "ductTape",
    label: "Duct Tape",
    desc: "Rope and cloth pressed into a sticky roll.",
    station: "bench",
    tier: 1,
    need: [
      ["rope", 1],
      ["cloth", 2],
    ],
    give: ["ductTape", 1],
    xp: 6,
  },
  {
    id: "hatchet",
    label: "Hatchet",
    desc: "Scrap head on a hardwood handle. Needs a knife.",
    station: "bench",
    tier: 1,
    need: [
      ["wood", 2],
      ["scrap", 2],
    ],
    tools: ["knife"],
    give: ["hatchet", 1],
    xp: 14,
  },
  {
    id: "medkit",
    label: "Medkit",
    desc: "Bandages and tape in a clean wrap. Learn both first.",
    station: "bench",
    tier: 2,
    needs: ["bandage", "ductTape"],
    need: [
      ["bandage", 3],
      ["cloth", 1],
    ],
    give: ["medkit", 1],
    xp: 12,
  },
  {
    id: "suppressor",
    label: "Suppressor",
    desc: "Baffles from electrical parts. Learn the hatchet first.",
    station: "bench",
    tier: 2,
    needs: ["hatchet"],
    need: [
      ["scrap", 2],
      ["electricalParts", 1],
    ],
    tools: ["knife"],
    give: ["suppressor", 1],
    xp: 16,
  },
  {
    id: "scope",
    label: "Scope",
    desc: "Lens and mount off a busted pair of binoculars.",
    station: "bench",
    tier: 2,
    needs: ["suppressor"],
    profLevel: 1,
    need: [
      ["scrap", 3],
      ["electricalParts", 1],
      ["ductTape", 1],
    ],
    tools: ["knife"],
    give: ["scope", 1],
    xp: 18,
  },
  {
    id: "hikingPack",
    label: "Hiking Pack",
    desc: "Canvas, straps and a frame. Learn the tape first.",
    station: "bench",
    tier: 2,
    needs: ["ductTape"],
    profLevel: 1,
    need: [
      ["cloth", 6],
      ["rope", 2],
      ["ductTape", 1],
    ],
    tools: ["sewingKit"],
    give: ["hikingPack", 1],
    xp: 20,
  },
];

export function recipeById(id: string): Recipe | undefined {
  return RECIPES.find((r) => r.id === id);
}

/** A fire counts if it is a world campfire or one of yours, still standing. */
export function fireInReach(s: GameState, w: World, radius = 78): boolean {
  if (fireNear(s, w, radius)) return true;
  const r2 = radius * radius;
  for (const st of s.structures) {
    if (st.kind !== "campfire") continue;
    if ((st.x - s.player.x) ** 2 + (st.y - s.player.y) ** 2 <= r2) return true;
  }
  return false;
}

export function stationReady(s: GameState, w: World, station: Station): boolean {
  if (station === "hand") return true;
  if (station === "campfire") return fireInReach(s, w);
  return nearestStructureKind(s, "bench", 64) !== null;
}

/** Recipes this player has already made at least once. */
export function knows(s: GameState, id: string): boolean {
  return (s.crafted[id] ?? 0) > 0;
}

/**
 * Empty string when the recipe can be made right now, otherwise the reason.
 *
 * Order is deliberate: station first (you cannot even try without a bench),
 * then knowledge, then skill, then the tool, then the materials. The player
 * reads the first thing that blocks them and fixes exactly that.
 */
export function blockReason(s: GameState, w: World, id: string): string {
  const r = recipeById(id);
  if (!r) return "Unknown recipe";
  if (!stationReady(s, w, r.station)) return `Needs ${STATION_NEED[r.station]}`;
  for (const needId of r.needs ?? []) {
    if (!knows(s, needId)) return `Learn ${recipeById(needId)?.label ?? needId} first`;
  }
  const need = r.profLevel ?? 0;
  if (need > 0 && profLevel(s, CRAFT_SKILL) < need) {
    return `Crafting ${need} needed (you are ${profLevel(s, CRAFT_SKILL)})`;
  }
  for (const tool of r.tools ?? []) {
    if ((s.inventory[tool] ?? 0) <= 0) return `Needs a ${itemName(tool).toLowerCase()}`;
  }
  for (const [item, n] of r.need) {
    if ((s.inventory[item] ?? 0) < n) {
      return `Need ${n - (s.inventory[item] ?? 0)} more ${itemName(item).toLowerCase()}`;
    }
  }
  return "";
}

export function canCraft(s: GameState, id: string, w?: World): boolean {
  if (!w) {
    const r = recipeById(id);
    if (!r) return false;
    if (r.station !== "hand") return false;
    if ((r.needs ?? []).some((n) => !knows(s, n))) return false;
    return (
      r.need.every(([item, n]) => (s.inventory[item] ?? 0) >= n) &&
      (r.tools ?? []).every((t) => (s.inventory[t] ?? 0) > 0)
    );
  }
  return blockReason(s, w, id) === "";
}

/**
 * Make one recipe.
 *
 * Side effects, all of them deliberate:
 * - materials are paid exactly once, only on success;
 * - the recipe is remembered in `crafted` (this is the tier-1 -> tier-2 link);
 * - crafting grants proficiency, so the skill gate is reachable by playing;
 * - a weapon goes straight into a weapon slot and an attachment is fitted to
 *   the gun in hand. Leaving them in the bag is how a crafted scope used to be
 *   dead weight forever (see `fitCarriedAttachment`).
 */
export function craft(s: GameState, id: string, w?: World): boolean {
  const r = recipeById(id);
  if (!r || !canCraft(s, id, w)) return false;
  for (const [item, n] of r.need) {
    const have = s.inventory[item] ?? 0;
    if (have - n <= 0) delete s.inventory[item];
    else s.inventory[item] = have - n;
  }
  const [out, outN] = r.give;
  s.inventory[out] = (s.inventory[out] ?? 0) + outN;
  s.crafted[id] = (s.crafted[id] ?? 0) + 1;
  gainXp(s, r.xp);
  gainProficiency(s, CRAFT_SKILL, craftProfGain(r.xp));
  s.notices.push(`Crafted ${outN}x ${itemName(out)}`);
  stowCarriedWeapon(s, out);
  fitCarriedAttachment(s, out);
  return true;
}

/** Recipes the player can see: everything tier 1, plus tier 2 once its gate opens. */
export function visibleRecipes(s: GameState): Recipe[] {
  return RECIPES.filter((r) => r.tier === 1 || (r.needs ?? []).some((n) => knows(s, n)));
}