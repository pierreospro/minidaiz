import { itemName, ITEMS } from "./loot";
import { warmthOf } from "./equipment";
import { drainMul, gainXp, levelForXp, staminaRegenMul } from "./progression";
import { shelterAt, shelteredWarmth } from "./shelter";
import type { World } from "./world";
import type { GameState } from "./sim";

export const FOOD_MAX = 100;
export const WATER_MAX = 100;
export const WARMTH_MAX = 100;
export const STAMINA_MAX = 100;
export const BLOOD_MAX = 5500;
export const BLOOD_UNITS = BLOOD_MAX / 100;

export const WOUND_ZONES = ["Head", "Torso", "Left arm", "Right arm", "Left leg", "Right leg"];
export const LIMB_ZONES = [2, 3, 4, 5];

export interface Wound {
  zone: number;
  sev: number;
  tourniquet: number;
}

export function bloodMax(s: GameState): number {
  return s.player.maxHp * BLOOD_UNITS;
}

export function syncBlood(s: GameState): void {
  s.player.blood = Math.max(0, Math.min(1, s.player.hp / s.player.maxHp)) * bloodMax(s);
}

export function bloodLitres(s: GameState): string {
  return (s.player.blood / 1000).toFixed(1);
}

export function healPlayer(s: GameState, hp: number): void {
  if (hp <= 0) return;
  s.player.hp = Math.min(s.player.maxHp, s.player.hp + hp);
  syncBlood(s);
}

export function legWoundPenalty(s: GameState): number {
  let sev = 0;
  for (const w of s.player.wounds) if (w.zone === 4 || w.zone === 5) sev += w.sev;
  return Math.min(0.42, sev * 0.11);
}

export function armWoundPenalty(s: GameState): number {
  let sev = 0;
  for (const w of s.player.wounds) if (w.zone === 2 || w.zone === 3) sev += w.sev;
  return Math.min(0.3, sev * 0.08);
}

export function headWounded(s: GameState): boolean {
  return s.player.wounds.some((w) => w.zone === 0 && w.sev > 0);
}

export function syncWounds(s: GameState): void {
  let total = 0;
  for (const w of s.player.wounds) {
    if (w.tourniquet > 0) continue;
    total += w.sev;
  }
  s.vitals.bleeding = Math.max(0, Math.min(3, total));
}

export function addWound(s: GameState, zone: number, sev = 1): void {
  const existing = s.player.wounds.find((w) => w.zone === zone);
  if (existing) existing.sev = Math.min(3, existing.sev + sev);
  else s.player.wounds.push({ zone, sev: Math.min(3, sev), tourniquet: 0 });
  while (s.player.wounds.length > 6) s.player.wounds.shift();
  syncWounds(s);
  if (sev > 0 && !s.player.wounds.some((w) => w.tourniquet > 0 && w.zone === zone)) {
    s.notices.push(`Wounded: ${WOUND_ZONES[zone] ?? "body"}`);
  }
}

export function stopBleeding(s: GameState): void {
  for (const w of s.player.wounds) {
    w.sev = 0;
    w.tourniquet = 0;
  }
  s.player.wounds = s.player.wounds.filter((w) => w.sev > 0);
  s.vitals.bleeding = 0;
}

function worstWound(s: GameState): Wound | null {
  let best: Wound | null = null;
  for (const w of s.player.wounds) {
    if (w.tourniquet > 0) continue;
    if (!best || w.sev > best.sev) best = w;
  }
  return best;
}

export function applyTourniquet(s: GameState, zone?: number): boolean {
  if (s.dead) return false;
  if ((s.inventory.tourniquet ?? 0) <= 0) {
    s.notices.push("No tourniquet");
    return false;
  }
  const target = zone === undefined ? worstWound(s) : s.player.wounds.find((w) => w.zone === zone && w.tourniquet === 0) ?? null;
  if (!target || target.sev <= 0) {
    s.notices.push("No bleeding wound to strap");
    return false;
  }
  if (!LIMB_ZONES.includes(target.zone)) {
    s.notices.push("Tourniquets only work on arms and legs");
    return false;
  }
  take(s, "tourniquet");
  target.tourniquet = 0.01;
  syncWounds(s);
  s.notices.push(`Tourniquet on ${WOUND_ZONES[target.zone]}`);
  return true;
}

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

export const SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;
export type Season = (typeof SEASONS)[number];

export function seasonIndex(day: number): number {
  return (((day - 1) % 4) + 4) % 4;
}

export function seasonName(day: number): Season {
  return SEASONS[seasonIndex(day)] as Season;
}

export function weatherAt(seed: number, day: number): "clear" | "rain" | "fog" {
  let h = Math.imul(seed ^ 0x9e3779b9, 2654435761);
  h = Math.imul(h ^ (day * 374761393), 668265263);
  h = h ^ (h >>> 13);
  const r = (h >>> 0) / 4294967296;
  const season = seasonIndex(day);
  const rain = season === 2 ? 0.34 : season === 3 ? 0.14 : 0.22;
  const fog = season === 3 ? 0.16 : 0.14;
  if (r < rain) return "rain";
  if (r < rain + fog) return "fog";
  return "clear";
}

export function fireNear(s: GameState, w: World, radius = 92): boolean {
  const r2 = radius * radius;
  for (const p of w.fires) {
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
  syncBlood(s);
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

  const ration = drainMul(levelForXp(s.xp));
  const season = seasonIndex(s.day);
  const foodMul = season === 3 ? 1.22 : season === 2 ? 1.08 : 1;
  const waterMul = season === 1 ? 1.24 : season === 3 ? 0.86 : 1;
  const coldMul = season === 3 ? 1.55 : season === 2 ? 1.18 : season === 1 ? 0.78 : 1;
  v.food = Math.max(0, v.food - 4.2 * hours * ration * foodMul);
  v.water = Math.max(0, v.water - 6.4 * hours * ration * waterMul);

  const shelter = shelterAt(s, w);
  const warming = fireNear(s, w) ? 34 : 0;
  const insulation = warmthOf(s.equipment);
  // Wind, rain and night are what the roof keeps out, so the raw loss is
  // computed as if standing in the open and then scaled by the shelter's
  // exposure. A fire is added *after* the scaling: a roof does not heat you,
  // it only stops the loss, which is why a cold camper still needs its stove.
  const drain = (1.4 + night * 5.2 + (weather === "rain" ? 4.5 : 0)) * coldMul * (1 - insulation * 0.8) - warming;
  v.warmth = shelteredWarmth(shelter, v.warmth, drain, hours);

  const sprinting = s.player.speed > 60;
  if (sprinting) {
    v.stamina = Math.max(0, v.stamina - 15 * dt);
    v.lastStaminaAt = s.ticks;
  } else if (s.ticks - v.lastStaminaAt > 18) {
    const regen = (s.vitals.infection > 60 ? 5 : 13) * staminaRegenMul(levelForXp(s.xp));
    v.stamina = Math.min(STAMINA_MAX, v.stamina + regen * dt);
  }

  let bleedSeverity = 0;
  let tourniquetPenalty = 0;
  for (const wound of s.player.wounds) {
    if (wound.sev <= 0) continue;
    if (wound.tourniquet > 0) {
      wound.tourniquet += dt;
      if (wound.tourniquet > 220) tourniquetPenalty += 1;
      continue;
    }
    bleedSeverity += wound.sev;
  }
  if (bleedSeverity !== v.bleeding) v.bleeding = Math.min(3, bleedSeverity);
  if (bleedSeverity > 0) {
    applyDamage(s, Math.min(3, bleedSeverity) * 0.22 * dt, "Blood loss");
    if (s.ticks % 45 === 0) s.bloodDrops = Math.min(3, s.bloodDrops + 1);
  }
  if (tourniquetPenalty > 0) {
    applyDamage(s, tourniquetPenalty * 0.06 * dt, "A tourniquet was left on too long");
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
  apple: [18, 3],
  dogFood: [18, 0],
  energyBar: [30, 0],
  chocolate: [26, 0],
  jerky: [32, 2],
  proteinBar: [36, 2],
  cannedTuna: [38, 3],
  cannedCorn: [40, 3],
  cannedBeans: [46, 4],
  cannedPeaches: [42, 3],
  cereal: [44, 2],
  freshVegetables: [34, 6],
  driedMeat: [38, 2],
  cookedMeat: [58, 8],
  riceBag: [52, 2],
  coffee: [16, 0],
  militaryRation: [74, 10],
  bread: [40, 3],
  eggs: [22, 4],
  fish: [30, 4],
  pumpkin: [26, 3],
  mushrooms: [14, 2],
  cheese: [40, 6],
};

const WATER_VALUE: Record<string, number> = {
  soda: 34,
  juice: 38,
  milk: 36,
  energyDrink: 40,
  waterBottle: 64,
  waterJug: 82,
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
  if (hp > 0) healPlayer(s, hp);
  s.notices.push(`Ate ${itemName(pick)}`);
  return true;
}

function bestFood(s: GameState): string | null {
  const order = [
    "militaryRation",
    "cookedMeat",
    "cheese",
    "bread",
    "fish",
    "riceBag",
    "cannedBeans",
    "cereal",
    "cannedPeaches",
    "cannedCorn",
    "cannedTuna",
    "driedMeat",
    "proteinBar",
    "freshVegetables",
    "jerky",
    "energyBar",
    "chocolate",
    "apple",
    "coffee",
    "berries",
    "dogFood",
  ];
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
  const worst = worstWound(s);
  if (worst) {
    worst.sev = Math.max(0, worst.sev - 1);
    syncWounds(s);
  } else {
    s.vitals.bleeding = 0;
  }
  healPlayer(s, 20);
  s.notices.push("Bandaged the worst wound");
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

export function useMed(s: GameState, id: string): boolean {
  if (s.dead) return false;
  if ((s.inventory[id] ?? 0) <= 0) return false;
  if (!take(s, id)) return false;
  switch (id) {
    case "painkillers":
      healPlayer(s, 16);
      s.vitals.infection = Math.max(0, s.vitals.infection - 4);
      s.notices.push("Painkillers dull the ache");
      return true;
    case "vitamins":
      s.vitals.infection = Math.max(0, s.vitals.infection - 12);
      s.vitals.stamina = Math.min(STAMINA_MAX, s.vitals.stamina + 25);
      s.notices.push("Vitamins taken");
      return true;
    case "antiseptic":
      stopBleeding(s);
      s.vitals.infection = Math.max(0, s.vitals.infection - 8);
      s.notices.push("Antiseptic cleaned the wound");
      return true;
    case "morphine":
      healPlayer(s, 40);
      const mw = worstWound(s);
      if (mw) mw.sev = Math.max(0, mw.sev - 1);
      syncWounds(s);
      s.notices.push("Morphine eases the pain");
      return true;
    case "adrenaline":
      healPlayer(s, 30);
      s.vitals.stamina = STAMINA_MAX;
      s.notices.push("Adrenaline surges");
      return true;
    case "bloodBag":
      healPlayer(s, 55);
      s.notices.push("Blood bag used");
      return true;
    case "medkit":
      healPlayer(s, 55);
      stopBleeding(s);
      s.notices.push("Medkit patched you up");
      return true;
    case "surgicalKit":
      healPlayer(s, 80);
      stopBleeding(s);
      s.vitals.infection = Math.max(0, s.vitals.infection - 25);
      s.notices.push("Surgical kit applied");
      return true;
    case "splint":
      healPlayer(s, 20);
      s.notices.push("Splint applied");
      return true;
    default:
      s.inventory[id] = (s.inventory[id] ?? 0) + 1;
      return false;
  }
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
  gainXp(s, 4);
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

export function sleepUntilMorning(s: GameState, safe = false): boolean {
  if (!safe) {
    const check = canSleep(s);
    if (!check.ok) {
      s.notices.push(check.reason);
      return false;
    }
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
  healPlayer(s, 22);
  if (s.vitals.food > 0 && s.vitals.water > 0) {
    healPlayer(s, 8);
  }
  s.notices.push("You slept until morning");
  return true;
}

export function vitalsSummary(s: GameState): string[] {
  const v = s.vitals;
  const out: string[] = [];
  if (v.bleeding > 0) {
    const worst = s.player.wounds.find((w) => w.tourniquet === 0 && w.sev > 0);
    out.push(worst ? `Bleeding (${WOUND_ZONES[worst.zone] ?? "body"})` : `Bleeding ${v.bleeding}`);
  }
  if (s.player.wounds.some((w) => w.tourniquet > 0)) out.push("Tourniquet on");
  if (v.infection > 0) out.push(`Infection ${Math.round(v.infection)}%`);
  if (v.food < 25) out.push("Hungry");
  if (v.water < 25) out.push("Thirsty");
  if (v.warmth < 25) out.push("Cold");
  return out;
}
