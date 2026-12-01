import { itemName, ITEMS } from "./loot";
import type { World } from "./world";
import type { GameState } from "./sim";

export const FOOD_MAX = 100;
export const WATER_MAX = 100;
export const WARMTH_MAX = 100;
export const STAMINA_MAX = 100;

export interface Vitals {
  food: number;
  water: number;
  warmth: number;
  stamina: number;
  bleeding: number;
  infection: number;
  lastStaminaAt: number;
  warned: number;
}

export const createVitals = (): Vitals => ({
  food: FOOD_MAX,
  water: WATER_MAX,
  warmth: WARMTH_MAX,
  stamina: STAMINA_MAX,
  bleeding: 0,
  infection: 0,
  lastStaminaAt: 0,
  warned: 0,
});

export function nightNow(clock: number): number {
  const h = clock / 60;
  return (1 - Math.cos(((h - 13) / 24) * Math.PI * 2)) / 2;
}

export function weatherAt(seed: number, day: number): "clear" | "rain" | "fog" {
  let h = Math.imul(seed ^ 0x9e3779b9, 2654435761);
  h = Math.imul(h ^ (day * 374761393), 668265263);
  h = h ^ (h >>> 13);
  const r = (h >>> 0) / 4294967296;
  if (r < 0.22) return "rain";
  if (r < 0.36) return "fog";
  return "clear";
}

export function fireNear(s: GameState, w: World, radius = 92): boolean {
  const r2 = radius * radius;
  for (const p of w.props) {
    if (p.kind !== "fire") continue;
    const dx = p.x - s.player.x;
    const dy = p.y - s.player.y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  for (const st of s.structures) {
    if (st.kind !== "campfire" || st.done) continue;
    const dx = st.x - s.player.x;
    const dy = st.y - s.player.y;
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}

export function applyDamage(s: GameState, amount: number, cause: string): void {
  if (s.dead || amount <= 0) return;
  s.player.hp = Math.max(0, s.player.hp - amount);
  if (s.player.hp <= 0) {
    s.dead = true;
    s.deathCause = cause;
    s.notices.push(`You died: ${cause}`);
  }
}

export function spendStamina(s: GameState, amount: number): boolean {
  if (s.vitals.stamina < amount) return false;
  s.vitals.stamina = Math.max(0, s.vitals.stamina - amount);
  s.vitals.lastStaminaAt = s.ticks;
  return true;
}

export function addBleeding(s: GameState, n: number): void {
  s.vitals.bleeding = Math.max(0, Math.min(3, s.vitals.bleeding + n));
  if (n > 0) s.notices.push("You are bleeding");
}

export function addInfection(s: GameState, n: number): void {
  s.vitals.infection = Math.max(0, Math.min(100, s.vitals.infection + n));
  if (s.vitals.infection >= 60 && s.vitals.infection - n < 60) s.notices.push("The wound is infected");
}

const WARN_FOOD = 1;
const WARN_WATER = 2;
const WARN_WARMTH = 4;

function warn(s: GameState, bit: number, text: string, low: boolean): void {
  const has = (s.vitals.warned & bit) !== 0;
  if (low && !has) {
    s.vitals.warned |= bit;
    s.notices.push(text);
  } else if (!low && has) {
    s.vitals.warned &= ~bit;
  }
}

export function updateVitals(s: GameState, w: World, dt: number): void {
  const v = s.vitals;
  const hours = (dt * 2) / 60;
  const night = nightNow(s.clock);
  const weather = weatherAt(s.seed, s.day);

  v.food = Math.max(0, v.food - 4.2 * hours);
  v.water = Math.max(0, v.water - 6.4 * hours);

  const warming = fireNear(s, w) ? 34 : 0;
  const drain = 1.4 + night * 5.2 + (weather === "rain" ? 4.5 : 0) - warming;
  v.warmth = Math.max(0, Math.min(WARMTH_MAX, v.warmth - drain * hours));

  const sprinting = s.player.speed > 60;
  if (sprinting) {
    v.stamina = Math.max(0, v.stamina - 15 * dt);
    v.lastStaminaAt = s.ticks;
  } else if (s.ticks - v.lastStaminaAt > 18) {
    const regen = s.vitals.infection > 60 ? 5 : 13;
    v.stamina = Math.min(STAMINA_MAX, v.stamina + regen * dt);
  }

  if (v.bleeding > 0) {
    applyDamage(s, v.bleeding * 0.22 * dt, "Blood loss");
    if (s.ticks % 45 === 0) s.bloodDrops = Math.min(3, s.bloodDrops + 1);
  }
  if (v.infection > 55) {
    applyDamage(s, ((v.infection - 55) / 45) * 0.055 * dt, "Infection");
  }
  if (v.food <= 0) applyDamage(s, 2.2 * hours, "Starvation");
  if (v.water <= 0) applyDamage(s, 3.6 * hours, "Dehydration");
  if (v.warmth <= 8) applyDamage(s, 1.2 * hours * (1 + night), "Hypothermia");

  warn(s, WARN_FOOD, "You are hungry", v.food < 25);
  warn(s, WARN_WATER, "You are thirsty", v.water < 25);
  warn(s, WARN_WARMTH, "You are freezing", v.warmth < 25);
  if (s.bloodDrops > 0 && s.ticks % 120 === 0) s.bloodDrops--;
}

const FOOD_VALUE: Record<string, [number, number]> = {
  berries: [14, 4],
  energyBar: [30, 0],
  driedMeat: [38, 2],
  cookedMeat: [58, 8],
  cannedBeans: [46, 4],
};

const WATER_VALUE: Record<string, number> = {
  soda: 34,
  waterBottle: 64,
};

function take(s: GameState, id: string, n = 1): boolean {
  const have = s.inventory[id] ?? 0;
  if (have < n) return false;
  if (have === n) delete s.inventory[id];
  else s.inventory[id] = have - n;
  return true;
}

export function useFood(s: GameState, id?: string): boolean {
  if (s.dead) return false;
  const pick = id && (s.inventory[id] ?? 0) > 0 && FOOD_VALUE[id] ? id : bestFood(s);
  if (!pick) {
    s.notices.push("No food");
    return false;
  }
  const [food, hp] = FOOD_VALUE[pick] as [number, number];
  if (!take(s, pick)) return false;
  s.vitals.food = Math.min(FOOD_MAX, s.vitals.food + food);
  if (hp > 0) s.player.hp = Math.min(s.player.maxHp, s.player.hp + hp);
  s.notices.push(`Ate ${itemName(pick)}`);
  return true;
}

function bestFood(s: GameState): string | null {
  const order = ["cookedMeat", "cannedBeans", "driedMeat", "energyBar", "berries"];
  for (const id of order) if ((s.inventory[id] ?? 0) > 0) return id;
  return null;
}

export function bestFoodName(s: GameState): string | null {
  const id = bestFood(s);
  return id ? itemName(id) : null;
}

export function useWater(s: GameState, id?: string): boolean {
  if (s.dead) return false;
  const pick = id && (s.inventory[id] ?? 0) > 0 && WATER_VALUE[id] ? id : (s.inventory.waterBottle ? "waterBottle" : s.inventory.soda ? "soda" : null);
  if (!pick) {
    s.notices.push("No water");
    return false;
  }
  if (!take(s, pick)) return false;
  s.vitals.water = Math.min(WATER_MAX, s.vitals.water + (WATER_VALUE[pick] as number));
  s.notices.push(`Drank ${itemName(pick)}`);
  return true;
}

export function bandage(s: GameState): boolean {
  if (s.dead) return false;
  if ((s.inventory.bandage ?? 0) <= 0) {
    s.notices.push("No bandages");
    return false;
  }
  if (s.player.hp >= s.player.maxHp && s.vitals.bleeding === 0) {
    s.notices.push("Nothing to patch");
    return false;
  }
  take(s, "bandage");
  s.vitals.bleeding = 0;
  const heal = 20;
  s.player.hp = Math.min(s.player.maxHp, s.player.hp + heal);
  s.notices.push("Bandaged, bleeding stopped");
  return true;
}

export function takeAntibiotics(s: GameState): boolean {
  if (s.dead) return false;
  if ((s.inventory.antibiotics ?? 0) <= 0) {
    s.notices.push("No antibiotics");
    return false;
  }
  if (s.vitals.infection <= 2) {
    s.notices.push("No infection");
    return false;
  }
  take(s, "antibiotics");
  s.vitals.infection = Math.max(0, s.vitals.infection - 50);
  s.notices.push("Antibiotics taken");
  return true;
}

export function feedPlayer(s: GameState, id: string, n: number): void {
  if (!ITEMS[id]) return;
  s.inventory[id] = (s.inventory[id] ?? 0) + n;
}

export function cook(s: GameState): boolean {
  if ((s.inventory.rawMeat ?? 0) <= 0) {
    s.notices.push("No raw meat");
    return false;
  }
  take(s, "rawMeat");
  s.inventory.cookedMeat = (s.inventory.cookedMeat ?? 0) + 1;
  s.notices.push("Cooked meat");
  return true;
}

export function warmUp(s: GameState): boolean {
  if (s.vitals.warmth >= 99.5) {
    s.notices.push("Already warm");
    return false;
  }
  s.vitals.warmth = Math.min(100, s.vitals.warmth + 24);
  s.notices.push("Warmed by the fire");
  return true;
}

export function canSleep(s: GameState): { ok: boolean; reason: string } {
  for (const z of s.zombies) {
    if (z.dead) continue;
    const dx = z.x - s.player.x;
    const dy = z.y - s.player.y;
    if (dx * dx + dy * dy < 240 * 240) return { ok: false, reason: "Too dangerous to sleep" };
  }
  return { ok: true, reason: "" };
}

export function sleepUntilMorning(s: GameState): boolean {
  const check = canSleep(s);
  if (!check.ok) {
    s.notices.push(check.reason);
    return false;
  }
  let hours = 0;
  if (s.clock >= 7 * 60) {
    hours = (24 * 60 - s.clock + 7 * 60) / 60;
    s.day += 1;
  } else {
    hours = (7 * 60 - s.clock) / 60;
  }
  s.clock = 7 * 60;
  s.vitals.food = Math.max(0, s.vitals.food - hours * 2.6);
  s.vitals.water = Math.max(0, s.vitals.water - hours * 3.1);
  s.vitals.warmth = Math.max(0, s.vitals.warmth - hours * 2.2);
  s.vitals.stamina = STAMINA_MAX;
  s.player.hp = Math.min(s.player.maxHp, s.player.hp + 22);
  if (s.vitals.food > 0 && s.vitals.water > 0) {
    s.player.hp = Math.min(s.player.maxHp, s.player.hp + 8);
  }
  s.notices.push("You slept until morning");
  return true;
}

export function vitalsSummary(s: GameState): string[] {
  const v = s.vitals;
  const out: string[] = [];
  if (v.bleeding > 0) out.push(`Bleeding ${v.bleeding}`);
  if (v.infection > 0) out.push(`Infection ${Math.round(v.infection)}%`);
  if (v.food < 25) out.push("Hungry");
  if (v.water < 25) out.push("Thirsty");
  if (v.warmth < 25) out.push("Cold");
  return out;
}
