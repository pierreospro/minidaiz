import { itemName } from "./loot";
import { gainXp } from "./progression";
import type { GameState } from "./sim";

export interface Recipe {
  id: string;
  label: string;
  need: Array<[string, number]>;
  give: [string, number];
  xp: number;
}

export const RECIPES: Recipe[] = [
  {
    id: "bandage",
    label: "Bandage",
    need: [["cloth", 2]],
    give: ["bandage", 1],
    xp: 4,
  },
];

export function recipeById(id: string): Recipe | undefined {
  return RECIPES.find((r) => r.id === id);
}

export function canCraft(s: GameState, id: string): boolean {
  const r = recipeById(id);
  if (!r) return false;
  return r.need.every(([item, n]) => (s.inventory[item] ?? 0) >= n);
}

export function craft(s: GameState, id: string): boolean {
  const r = recipeById(id);
  if (!r || !canCraft(s, id)) return false;
  for (const [item, n] of r.need) {
    const have = s.inventory[item] ?? 0;
    if (have - n <= 0) delete s.inventory[item];
    else s.inventory[item] = have - n;
  }
  const [out, outN] = r.give;
  s.inventory[out] = (s.inventory[out] ?? 0) + outN;
  gainXp(s, r.xp);
  s.notices.push(`Crafted ${outN}x ${itemName(out)}`);
  return true;
}
