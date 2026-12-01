import { mulberry32 } from "../engine/rng";

export type ItemKind = "food" | "water" | "med" | "ammo" | "tool" | "material" | "rare" | "weapon";

export interface ItemDef {
  id: string;
  name: string;
  kind: ItemKind;
}

export const ITEMS: Record<string, ItemDef> = {
  cannedBeans: { id: "cannedBeans", name: "Canned Beans", kind: "food" },
  driedMeat: { id: "driedMeat", name: "Dried Meat", kind: "food" },
  energyBar: { id: "energyBar", name: "Energy Bar", kind: "food" },
  berries: { id: "berries", name: "Wild Berries", kind: "food" },
  rawMeat: { id: "rawMeat", name: "Raw Meat", kind: "food" },
  cookedMeat: { id: "cookedMeat", name: "Cooked Meat", kind: "food" },
  waterBottle: { id: "waterBottle", name: "Water Bottle", kind: "water" },
  soda: { id: "soda", name: "Soda Can", kind: "water" },
  bandage: { id: "bandage", name: "Bandage", kind: "med" },
  painkillers: { id: "painkillers", name: "Painkillers", kind: "med" },
  antibiotics: { id: "antibiotics", name: "Antibiotics", kind: "med" },
  pistolAmmo: { id: "pistolAmmo", name: "9mm Rounds", kind: "ammo" },
  rifleAmmo: { id: "rifleAmmo", name: "5.56 Rounds", kind: "ammo" },
  shells: { id: "shells", name: "Shotgun Shells", kind: "ammo" },
  knife: { id: "knife", name: "Hunting Knife", kind: "tool" },
  flashlight: { id: "flashlight", name: "Flashlight", kind: "tool" },
  lighter: { id: "lighter", name: "Lighter", kind: "tool" },
  scrap: { id: "scrap", name: "Scrap Metal", kind: "material" },
  cloth: { id: "cloth", name: "Cloth", kind: "material" },
  wood: { id: "wood", name: "Wood", kind: "material" },
  fuel: { id: "fuel", name: "Fuel Can", kind: "material" },
  radio: { id: "radio", name: "Radio", kind: "rare" },
  keycard: { id: "keycard", name: "Keycard", kind: "rare" },
  pistol: { id: "pistol", name: "Makarov", kind: "weapon" },
  rifle: { id: "rifle", name: "Hunting Rifle", kind: "weapon" },
  shotgun: { id: "shotgun", name: "Pump Shotgun", kind: "weapon" },
  scope: { id: "scope", name: "Scope", kind: "tool" },
  suppressor: { id: "suppressor", name: "Suppressor", kind: "tool" },
  extMag: { id: "extMag", name: "Extended Mag", kind: "tool" },
};

export type ContainerKind = "crate" | "barrel" | "car" | "backpack" | "locker";

export const CONTAINER_NAME: Record<ContainerKind, string> = {
  crate: "Supply Crate",
  barrel: "Drum",
  car: "Wrecked Car",
  backpack: "Backpack",
  locker: "Locker",
};

export interface LootStack {
  id: string;
  n: number;
}

interface Roll {
  id: string;
  w: number;
  min: number;
  max: number;
}

const TABLES: Record<ContainerKind, Roll[]> = {
  crate: [
    { id: "cannedBeans", w: 3, min: 1, max: 2 },
    { id: "waterBottle", w: 3, min: 1, max: 2 },
    { id: "bandage", w: 2, min: 1, max: 2 },
    { id: "pistolAmmo", w: 2, min: 4, max: 12 },
    { id: "scrap", w: 2, min: 1, max: 3 },
    { id: "cloth", w: 2, min: 1, max: 3 },
    { id: "energyBar", w: 1, min: 1, max: 2 },
    { id: "berries", w: 1, min: 1, max: 3 },
    { id: "pistol", w: 1, min: 1, max: 1 },
    { id: "shotgun", w: 1, min: 1, max: 1 },
  ],
  barrel: [
    { id: "waterBottle", w: 3, min: 1, max: 3 },
    { id: "fuel", w: 2, min: 1, max: 2 },
    { id: "cannedBeans", w: 2, min: 1, max: 2 },
    { id: "soda", w: 2, min: 1, max: 2 },
    { id: "scrap", w: 1, min: 1, max: 2 },
  ],
  car: [
    { id: "fuel", w: 3, min: 1, max: 3 },
    { id: "scrap", w: 3, min: 1, max: 4 },
    { id: "cloth", w: 2, min: 1, max: 3 },
    { id: "flashlight", w: 1, min: 1, max: 1 },
    { id: "rifleAmmo", w: 1, min: 3, max: 8 },
    { id: "lighter", w: 1, min: 1, max: 1 },
    { id: "shotgun", w: 1, min: 1, max: 1 },
    { id: "scope", w: 1, min: 1, max: 1 },
  ],
  backpack: [
    { id: "energyBar", w: 3, min: 1, max: 2 },
    { id: "berries", w: 2, min: 1, max: 3 },
    { id: "waterBottle", w: 2, min: 1, max: 2 },
    { id: "bandage", w: 2, min: 1, max: 1 },
    { id: "pistolAmmo", w: 2, min: 4, max: 10 },
    { id: "knife", w: 1, min: 1, max: 1 },
    { id: "radio", w: 1, min: 1, max: 1 },
    { id: "suppressor", w: 1, min: 1, max: 1 },
    { id: "extMag", w: 1, min: 1, max: 1 },
  ],
  locker: [
    { id: "bandage", w: 3, min: 1, max: 2 },
    { id: "antibiotics", w: 2, min: 1, max: 1 },
    { id: "rawMeat", w: 1, min: 1, max: 1 },
    { id: "painkillers", w: 2, min: 1, max: 2 },
    { id: "pistolAmmo", w: 2, min: 6, max: 14 },
    { id: "shells", w: 1, min: 2, max: 6 },
    { id: "keycard", w: 1, min: 1, max: 1 },
    { id: "pistol", w: 2, min: 1, max: 1 },
    { id: "rifle", w: 1, min: 1, max: 1 },
    { id: "scope", w: 1, min: 1, max: 1 },
  ],
};

function pickRoll(table: Roll[], rng: () => number): Roll | undefined {
  let total = 0;
  for (const r of table) total += r.w;
  if (total <= 0) return table[0];
  let t = rng() * total;
  for (const r of table) {
    t -= r.w;
    if (t <= 0) return r;
  }
  return table[table.length - 1];
}

export function rollLoot(seed: number, id: number, kind: ContainerKind): LootStack[] {
  const rng = mulberry32((seed ^ Math.imul(id + 1, 2654435761)) >>> 0);
  const table = TABLES[kind];
  const count = 1 + Math.floor(rng() * 3);
  const out: LootStack[] = [];
  for (let i = 0; i < count; i++) {
    const roll = pickRoll(table, rng);
    if (!roll) break;
    const n = roll.min + Math.floor(rng() * (roll.max - roll.min + 1));
    const existing = out.find((x) => x.id === roll.id);
    if (existing) existing.n += n;
    else out.push({ id: roll.id, n });
  }
  if (out.length === 0 && table[0]) out.push({ id: table[0].id, n: table[0].min });
  return out;
}

export function itemName(id: string): string {
  return (ITEMS[id] as ItemDef | undefined)?.name ?? id;
}
