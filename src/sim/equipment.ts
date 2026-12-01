import { ITEMS, itemSize as lootItemSize, type ItemCategory } from "./loot";

export type EquipSlot = "head" | "top" | "vest" | "backpack" | "pants" | "shoes" | "melee";

export const EQUIP_SLOTS: EquipSlot[] = ["head", "top", "vest", "backpack", "pants", "shoes", "melee"];

export const SLOT_LABEL: Record<EquipSlot, string> = {
  head: "Head",
  top: "Top",
  vest: "Vest",
  backpack: "Backpack",
  pants: "Pants",
  shoes: "Shoes",
  melee: "Melee",
};

export interface Equipment {
  head: string | null;
  top: string | null;
  vest: string | null;
  backpack: string | null;
  pants: string | null;
  shoes: string | null;
  melee: string | null;
  shoeKnife: string | null;
}

export const POCKET_CAPACITY = 6;

export function createEquipment(): Equipment {
  return {
    head: null,
    top: "tshirt",
    vest: null,
    backpack: "schoolBag",
    pants: "jeans",
    shoes: "sneakers",
    melee: null,
    shoeKnife: null,
  };
}

export function slotForCategory(category: ItemCategory): EquipSlot | null {
  switch (category) {
    case "headwear":
      return "head";
    case "top":
      return "top";
    case "vest":
      return "vest";
    case "backpack":
      return "backpack";
    case "pants":
      return "pants";
    case "shoes":
      return "shoes";
    case "melee":
      return "melee";
    default:
      return null;
  }
}

export function capacityOf(eq: Equipment, bonus = 0): number {
  let cap = POCKET_CAPACITY + Math.max(0, bonus);
  for (const slot of ["head", "top", "vest", "backpack", "pants", "shoes"] as const) {
    const id = eq[slot];
    if (!id) continue;
    cap += ITEMS[id]?.capacity ?? 0;
  }
  return cap;
}

export function itemSize(id: string): number {
  return lootItemSize(id);
}

export function carriedSize(inventory: Record<string, number>): number {
  let total = 0;
  for (const id in inventory) {
    const n = inventory[id] as number;
    if (n > 0) total += n * itemSize(id);
  }
  return total;
}

export function freeCapacity(eq: Equipment, inventory: Record<string, number>): number {
  return Math.max(0, capacityOf(eq) - carriedSize(inventory));
}

export function canCarry(eq: Equipment, inventory: Record<string, number>, id: string, n = 1): boolean {
  return carriedSize(inventory) + itemSize(id) * n <= capacityOf(eq);
}

export function armorOf(eq: Equipment): number {
  let armor = 0;
  for (const slot of ["head", "vest", "top"] as const) {
    const id = eq[slot];
    if (id) armor += ITEMS[id]?.armor ?? 0;
  }
  return Math.min(0.6, armor);
}

export function warmthOf(eq: Equipment): number {
  let warmth = 0;
  for (const slot of ["head", "top", "pants", "shoes"] as const) {
    const id = eq[slot];
    if (id) warmth += ITEMS[id]?.warmth ?? 0;
  }
  return Math.min(0.65, warmth);
}

export function meleeBonusOf(eq: Equipment): number {
  return (eq.melee && ITEMS[eq.melee]?.melee) || 0;
}

export function shoesAllowKnife(eq: Equipment): boolean {
  return !!(eq.shoes && ITEMS[eq.shoes]?.knifeSlot);
}

function addToInventory(inventory: Record<string, number>, id: string): void {
  inventory[id] = (inventory[id] ?? 0) + 1;
}

function takeFromInventory(inventory: Record<string, number>, id: string): boolean {
  const n = inventory[id] ?? 0;
  if (n <= 0) return false;
  if (n === 1) delete inventory[id];
  else inventory[id] = n - 1;
  return true;
}

export interface EquipResult {
  ok: boolean;
  slot?: EquipSlot;
  replaced?: string | null;
  reason?: string;
}

export function equipItem(eq: Equipment, inventory: Record<string, number>, id: string): EquipResult {
  const def = ITEMS[id];
  if (!def) return { ok: false, reason: "Unknown item" };
  const slot = slotForCategory(def.category);
  if (!slot) return { ok: false, reason: "Not equipment" };
  if ((inventory[id] ?? 0) <= 0) return { ok: false, reason: "Not in bag" };
  const previous = eq[slot];
  takeFromInventory(inventory, id);
  eq[slot] = id;
  if (previous) addToInventory(inventory, previous);
  return { ok: true, slot, replaced: previous };
}

export function unequipSlot(eq: Equipment, inventory: Record<string, number>, slot: EquipSlot): boolean {
  const id = eq[slot];
  if (!id) return false;
  eq[slot] = null;
  addToInventory(inventory, id);
  return true;
}

export function equipKnifeToShoe(eq: Equipment, inventory: Record<string, number>, id: string): boolean {
  if (id !== "knife") return false;
  if (!shoesAllowKnife(eq)) return false;
  if ((inventory[id] ?? 0) <= 0) return false;
  const previous = eq.shoeKnife;
  takeFromInventory(inventory, id);
  eq.shoeKnife = id;
  if (previous) addToInventory(inventory, previous);
  return true;
}

export function unequipShoeKnife(eq: Equipment, inventory: Record<string, number>): boolean {
  if (!eq.shoeKnife) return false;
  addToInventory(inventory, eq.shoeKnife);
  eq.shoeKnife = null;
  return true;
}
