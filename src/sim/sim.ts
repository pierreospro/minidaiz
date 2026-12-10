import { blockedAt, U, WORLD_PX, type World } from "./world";
import { canStand, floorAtLevel, stairsAt, updateStructures } from "./base";
import { createVehicles, updateVehicle, type Vehicle } from "./vehicles";
import { createDog, spawnBandits, updateDog, type Dog } from "./people";
import { createVillagers, updateVillagers, type Villager } from "./villagers";
import { itemName, type LootStack } from "./loot";
import { PLAYER_MAX_HP, updateCombat, type Particle, type Zombie } from "./combat";
import {
  WEAPON_ITEM,
  WEAPONS,
  attachItem,
  bestAttachmentTarget,
  carryWeapon,
  createWeapon,
  isAttachmentItem,
  isWeaponItem,
  updateWeapons,
  type WeaponInstance,
} from "./weapons";

import {
  applyDamage,
  createVitals,
  legWoundPenalty,
  updateVitals,
  type Vitals,
  type Wound,
  BLOOD_MAX,
} from "./survival";
import { capacityOf, carriedSize, createEquipment, itemSize, type Equipment } from "./equipment";
import { SHELTER_VITALS_SCALE } from "./shelter";
import { carryBonus, gainXp, levelForXp, syncProgression } from "./progression";
import { itemTier } from "./loot";
import { createShops, type Shop } from "./shops";
import { createFolk, type Folk } from "./townsfolk";
import type { Home } from "./housing";

export const SIM_HZ = 30;
export const SIM_DT = 1 / SIM_HZ;
export const REACH = 30;
export const GAME_MIN_PER_SEC = 2;
const REVEAL = 210;

export type Dir = 0 | 1 | 2 | 3;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  attack: boolean;
  melee: boolean;
  moveX?: number;
  moveY?: number;
}

export interface Player {
  x: number;
  y: number;
  dir: Dir;
  anim: number;
  moving: boolean;
  speed: number;
  hp: number;
  maxHp: number;
  blood: number;
  wounds: Wound[];
  attackCd: number;
  attackT: number;
  hurtT: number;
  iframe: number;
  /** Storey the player is standing on: 0 = ground, 1 = upper floor. */
  pz: number;
  /** Last stairs used, so a step up does not immediately become a step down. */
  stairsId: number;
}

export interface CamperState {
  inside: boolean;
  x: number;
  y: number;
  stash: LootStack[];
}

export const CAMPER = {
  w: 13 * 16,
  h: 8 * 16,
  wall: 16,
  minX: 16 + 8,
  maxX: 12 * 16 - 8,
  minY: 16 + 10,
  maxY: 7 * 16 - 6,
  stations: {
    bed: { x: 40, y: 26 },
    stove: { x: 101, y: 24 },
    water: { x: 154, y: 26 },
    storage: { x: 167, y: 90 },
    door: { x: 104, y: 108 },
  },
} as const;

export function stepCamper(s: GameState, w: World, inp: InputState): void {
  const c = s.camper;
  if (!c.inside) return;
  // Time does not stop because you stepped into the van. The clock runs at the
  // normal rate (a night spent inside still costs a night), the tick counter
  // advances so stamina recovery and other tick-driven rules keep working, and
  // the body keeps living at half rate because you are sitting still.
  //
  // The world outside is intentionally not simulated here: no zombies, no
  // traffic, no combat. That is the old design and it is what makes the camper
  // safe; only the *clock* was frozen before, which is what made it abusable.
  s.ticks += 1;
  advanceClock(s, SIM_DT);
  let dx = inp.moveX ?? (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  let dy = inp.moveY ?? (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  let mag = Math.hypot(dx, dy);
  if (mag > 1) {
    dx /= mag;
    dy /= mag;
    mag = 1;
  }
  const moving = mag > 0.04;
  if (moving) {
    if (Math.abs(dx) >= Math.abs(dy)) s.player.dir = dx > 0 ? 2 : 3;
    else s.player.dir = dy > 0 ? 0 : 1;
  }
  const speed = inp.sprint ? 92 : 64;
  s.player.moving = moving;
  s.player.speed = moving ? speed * mag : 0;
  s.player.anim += moving ? SIM_DT * (inp.sprint ? 12 : 8) : SIM_DT * 2.4;
  if (moving) {
    c.x = Math.min(CAMPER.maxX, Math.max(CAMPER.minX, c.x + dx * speed * SIM_DT));
    c.y = Math.min(CAMPER.maxY, Math.max(CAMPER.minY, c.y + dy * speed * SIM_DT));
  }
  // Hunger, thirst, warmth and bleeding: half speed, floor guaranteed by the
  // shelter profile so a night in the van is survivable without a stove.
  updateVitals(s, w, SIM_DT * SHELTER_VITALS_SCALE);
}

export interface Tracer {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  life: number;
  max: number;
}

export interface DroppedItem {
  id: number;
  item: string;
  n: number;
  x: number;
  y: number;
}

export interface GameState {
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: Player;
  inventory: Record<string, number>;
  drops: DroppedItem[];
  nextDropId: number;
  zombies: Zombie[];
  particles: Particle[];
  notices: string[];
  kills: number;
  xp: number;
  dead: boolean;
  spawnTimer: number;
  nextZombieId: number;
  vitals: Vitals;
  structures: Structure[];
  bloodDrops: number;
  weapons: Array<WeaponInstance | null>;
  slot: number;
  reloadT: number;
  reloadSlot: number;
  aimX: number;
  aimY: number;
  aimActive: boolean;
  tracers: Tracer[];
  gathered: Record<number, number>;
  /** Every car in the world. */
  vehicles: Vehicle[];
  /** The car currently being driven, if any. */
  vehicle: Vehicle | null;
  driving: boolean;
  dog: Dog | null;
  villagers: Villager[];
  reputation: number;
  questStage: number;
  proficiency: Record<string, number>;
  /** How many times each recipe has been made; this is the craft tree's memory. */
  crafted: Record<string, number>;
  banditSpawned: Record<number, boolean>;
  deathCause: string;
  equipment: Equipment;
  flashlightOn: boolean;
  camper: CamperState;
  /** Every shop in every town, with its own shelves and coin. */
  shops: Shop[];
  /** The people living in the towns, with homes and jobs. */
  folk: Folk[];
  /** How much each of them likes you. */
  friendship: Record<string, number>;
  /** A bed you own or rent — respawn point once claimed. */
  home: Home | null;
}

export interface Structure {
  id: number;
  kind:
    | "campfire"
    | "barricade"
    | "spikes"
    | "crop"
    | "generator"
    | "wall"
    | "door"
    | "floor"
    | "stairs"
    | "bench"
    | "crate";
  x: number;
  y: number;
  hp: number;
  fuel: number;
  growth: number;
  done: boolean;
  /** Storey: 0 = ground. Reserved for upper floors. */
  z?: number;
  /** Doors only. */
  open?: boolean;
  /** 1 = held up, 0 = unsupported and about to collapse. */
  support?: number;
  noSupportT?: number;
  /** Crates only: what is inside. Saved with the structure, not with the bag. */
  contents?: LootStack[];
}

/** Walls and closed doors stop movement on their tile. */
export function solidAt(s: GameState, x: number, y: number): boolean {
  for (const st of s.structures) {
    if (st.kind === "wall" || (st.kind === "door" && !st.open)) {
      if (Math.abs(x - st.x) <= 7 && Math.abs(y - st.y) <= 7) return true;
    }
  }
  return false;
}

export const emptyInput = (): InputState => ({
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  attack: false,
  melee: false,
});

export function createState(world: World): GameState {
  const shops = createShops(world);
  return {
    seed: world.seed,
    ticks: 0,
    clock: 8 * 60,
    day: 1,
    player: {
      x: world.spawn.x,
      y: world.spawn.y,
      dir: 0,
      anim: 0,
      moving: false,
      speed: 0,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      blood: BLOOD_MAX,
      wounds: [],
      attackCd: 0,
      attackT: 0,
      hurtT: 0,
      iframe: 0,
      pz: 0,
      stairsId: 0,
    },
    inventory: { bandage: 2, cannedBeans: 2, waterBottle: 2, pistolAmmo: 150, rifleAmmo: 90, shells: 30, goldCoin: 40 },
    drops: [],
    nextDropId: 1,
    zombies: [],
    particles: [],
    notices: [],
    kills: 0,
    xp: 0,
    dead: false,
    spawnTimer: 15,
    nextZombieId: 1,
    vitals: createVitals(),
    structures: [],
    bloodDrops: 0,
    weapons: [createWeapon("pistol"), null, null],
    slot: 0,
    reloadT: 0,
    reloadSlot: 0,
    aimX: 0,
    aimY: 0,
    aimActive: false,
    tracers: [],
    gathered: {},
    vehicles: createVehicles(world),
    vehicle: null,
    driving: false,
    dog: createDog(world),
    villagers: createVillagers(world),
    reputation: 0,
    questStage: 0,
    proficiency: {},
    crafted: {},
    banditSpawned: {},
    deathCause: "",
    equipment: createEquipment(),
    flashlightOn: false,
    camper: { inside: false, x: 104, y: 96, stash: [] },
    shops,
    folk: createFolk(world, shops),
    friendship: {},
    home: null,
  };
}

const WALK = 50 * U;
const SPRINT = 82 * U;

/**
 * Advance the in-game clock by `dt` seconds of real time.
 *
 * Extracted from `step` so the camper interior can run the same clock without
 * running the world: the rule "a minute of the day is a minute, wherever you
 * stand" must hold in one place only, otherwise the two scenes drift apart.
 * Returns true when the day rolled over, so callers can react (XP, notices).
 */
export function advanceClock(s: GameState, dt: number): boolean {
  s.clock += dt * GAME_MIN_PER_SEC;
  if (s.clock < 24 * 60) return false;
  s.clock -= 24 * 60;
  s.day += 1;
  gainXp(s, 40);
  s.notices.push(`You survived day ${s.day - 1}`);
  return true;
}

export function step(s: GameState, w: World, inp: InputState): void {
  if (s.dead) return;
  s.ticks += 1;

  advanceClock(s, SIM_DT);

  let dx = inp.moveX ?? (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  let dy = inp.moveY ?? (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  let mag = Math.hypot(dx, dy);
  if (mag > 1) {
    dx /= mag;
    dy /= mag;
    mag = 1;
  }
  const moving = mag > 0.04;

  if (moving) {
    if (Math.abs(dx) >= Math.abs(dy)) s.player.dir = dx > 0 ? 2 : 3;
    else s.player.dir = dy > 0 ? 0 : 1;
  }

  const stair = stairsAt(s, s.player.x, s.player.y);
  if (stair) {
    if (s.player.stairsId !== stair.id) {
      s.player.stairsId = stair.id;
      if (s.player.pz === 0) {
        if (floorAtLevel(s, stair.x, stair.y, 1)) {
          s.player.pz = 1;
          s.notices.push("Up the stairs");
        }
      } else {
        s.player.pz = 0;
        s.notices.push("Down the stairs");
      }
    }
  } else if (s.player.stairsId !== 0) {
    s.player.stairsId = 0;
  }

  if (s.player.pz > 0 && !floorAtLevel(s, s.player.x, s.player.y, 1)) {
    s.player.pz = 0;
    applyDamage(s, 12, "fall from the upper floor");
    s.notices.push("The floor gave way — you fell");
  }

  const canSprint = inp.sprint && s.vitals.stamina > 2;
  const limb = 1 - legWoundPenalty(s);
  const speed = (canSprint ? SPRINT : WALK) * limb;
  s.player.moving = moving;
  s.player.speed = moving ? speed * mag : 0;
  s.player.anim += moving ? SIM_DT * (inp.sprint ? 12 : 8) : SIM_DT * 2.4;

  if (!s.driving && moving) {
    const nx = s.player.x + dx * speed * SIM_DT;
    const ny = s.player.y + dy * speed * SIM_DT;
    const free = (x: number, y: number): boolean =>
      canStand(s, x, y, s.player.pz) && (s.player.pz > 0 || !blockedAt(w, x, y));
    if (free(nx, s.player.y)) s.player.x = nx;
    if (free(s.player.x, ny)) s.player.y = ny;
    if (s.ticks % 9 === 0) {
      if (s.particles.length >= 170) s.particles.shift();
      s.particles.push({
        x: s.player.x - dx * 4,
        y: s.player.y + 1,
        vx: -dx * 7,
        vy: -dy * 7 - 3,
        life: 0.28,
        max: 0.28,
        size: 0.7,
        kind: "dust",
      });
    }
  }
  updateVehicle(s, w, SIM_DT, inp.up, inp.down, inp.left, inp.right);

  s.player.x = Math.min(WORLD_PX - 8, Math.max(8, s.player.x));
  s.player.y = Math.min(WORLD_PX - 2, Math.max(8, s.player.y));
  for (const st of s.structures) {
    if (st.kind !== "barricade") continue;
    const dxs = s.player.x - st.x;
    const dys = s.player.y - st.y;
    const ds = Math.hypot(dxs, dys);
    if (ds < 14 && ds > 0.01) {
      s.player.x = st.x + (dxs / ds) * 14;
      s.player.y = st.y + (dys / ds) * 14;
    }
  }

  for (const poi of w.pois) {
    if (poi.discovered) continue;
    const ddx = poi.x - s.player.x;
    const ddy = poi.y - s.player.y;
    if (ddx * ddx + ddy * ddy < REVEAL * REVEAL) {
      poi.discovered = true;
      gainXp(s, 25);
    }
  }

  updateVitals(s, w, SIM_DT);
  updateWeapons(s, SIM_DT);
  updateCombat(s, w, SIM_DT, inp.attack, inp.melee);
  updateStructures(s, w, SIM_DT);
  updateDog(s, w, SIM_DT);
  updateVillagers(s, w, SIM_DT);
  spawnBandits(s, w);
}

export function nearestContainer(s: GameState, w: World): number {
  let best = -1;
  let bestD = REACH * REACH;
  for (let i = 0; i < w.containers.length; i++) {
    const c = w.containers[i];
    if (!c) continue;
    const dx = c.x - s.player.x;
    const dy = c.y - s.player.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export interface LootSource {
  type: "container" | "body" | "camper" | "crate";
  index?: number;
  id?: number;
}

export function openContainer(s: GameState, w: World, index: number): boolean {
  const c = w.containers[index];
  if (!c) return false;
  const dx = c.x - s.player.x;
  const dy = c.y - s.player.y;
  if (dx * dx + dy * dy > REACH * REACH) return false;
  c.looted = true;
  return true;
}

export function lootSourceItems(s: GameState, w: World, source: LootSource): LootStack[] | null {
  if (source.type === "camper") return s.camper.stash;
  if (source.type === "crate") {
    // A crate you built is a container like any other: take/store/takeAll all
    // go through this one lookup, so storage and retrieval cannot drift apart.
    const st = s.structures.find((x) => x.id === source.id && x.kind === "crate");
    if (!st) return null;
    if (!st.contents) st.contents = [];
    return st.contents;
  }
  if (source.type === "container") {
    const c = source.index === undefined ? undefined : w.containers[source.index];
    return c ? c.loot : null;
  }
  const z = s.zombies.find((x) => x.id === source.id);
  return z ? z.loot : null;
}

export function affordable(s: GameState, id: string, n: number): number {
  if (isWeaponItem(id) || isAttachmentItem(id)) return n;
  const free = capacityOf(s.equipment, carryBonus(levelForXp(s.xp))) - carriedSize(s.inventory);
  const size = itemSize(id);
  if (size <= 0) return n;
  return Math.max(0, Math.min(n, Math.floor(free / size + 1e-6)));
}

function bagFull(s: GameState): void {
  if (s.notices[s.notices.length - 1] !== "Bag full - drop something or find a bigger pack") {
    s.notices.push("Bag full - drop something or find a bigger pack");
  }
}

export function takeLoot(s: GameState, w: World, source: LootSource, itemId: string): boolean {
  const items = lootSourceItems(s, w, source);
  if (!items) return false;
  const idx = items.findIndex((x) => x.id === itemId);
  if (idx < 0) return false;
  const stack = items[idx]!;
  const take = affordable(s, stack.id, stack.n);
  if (take <= 0) {
    bagFull(s);
    return false;
  }
  if (take >= stack.n) items.splice(idx, 1);
  else stack.n -= take;
  pickupStack(s, stack.id, take);
  return true;
}

export function storeLoot(s: GameState, w: World, source: LootSource, itemId: string): boolean {
  const items = lootSourceItems(s, w, source);
  if (!items) return false;
  const n = Math.floor(s.inventory[itemId] ?? 0);
  if (n <= 0) return false;
  delete s.inventory[itemId];
  const existing = items.find((x) => x.id === itemId);
  if (existing) existing.n += n;
  else items.push({ id: itemId, n });
  return true;
}

export function takeAllLoot(s: GameState, w: World, source: LootSource): number {
  const items = lootSourceItems(s, w, source);
  if (!items) return 0;
  let moved = 0;
  const remaining: LootStack[] = [];
  for (const stack of items.splice(0)) {
    const take = affordable(s, stack.id, stack.n);
    if (take > 0) {
      pickupStack(s, stack.id, take);
      moved += take;
    }
    if (take < stack.n) remaining.push({ id: stack.id, n: stack.n - take });
  }
  for (const stack of remaining) items.push(stack);
  if (moved === 0) bagFull(s);
  else if (remaining.length > 0) s.notices.push("Some loot left - bag is full");
  return moved;
}

export function storeAllLoot(s: GameState, w: World, source: LootSource): number {
  const items = lootSourceItems(s, w, source);
  if (!items) return 0;
  let moved = 0;
  for (const id of Object.keys(s.inventory)) {
    const n = Math.floor(s.inventory[id] ?? 0);
    if (n <= 0) continue;
    moved += n;
    const existing = items.find((x) => x.id === id);
    if (existing) existing.n += n;
    else items.push({ id, n });
    delete s.inventory[id];
  }
  return moved;
}

export function spawnDrop(s: GameState, id: string, n: number): DroppedItem {
  const count = Math.max(1, Math.floor(n));
  for (const d of s.drops) {
    if (d.item === id && Math.hypot(d.x - s.player.x, d.y - s.player.y) < 26 * U) {
      d.n += count;
      return d;
    }
  }
  const a = (s.nextDropId * 2.399963) % (Math.PI * 2);
  const d: DroppedItem = {
    id: s.nextDropId++,
    item: id,
    n: count,
    x: Math.min(WORLD_PX - 8, Math.max(8, s.player.x + Math.cos(a) * 12)),
    y: Math.min(WORLD_PX - 2, Math.max(8, s.player.y + Math.sin(a) * 9 + 3)),
  };
  s.drops.push(d);
  return d;
}

export function dropItem(s: GameState, id: string, n = 1): boolean {
  const have = Math.floor(s.inventory[id] ?? 0);
  if (have <= 0) return false;
  const count = Math.min(have, Math.max(1, Math.floor(n)));
  if (have === count) delete s.inventory[id];
  else s.inventory[id] = have - count;
  spawnDrop(s, id, count);
  s.notices.push(`Dropped ${count}x ${itemName(id)}`);
  return true;
}

export function dropWeapon(s: GameState, index: number): boolean {
  const w = s.weapons[index];
  if (!w) return false;
  s.weapons[index] = null;
  spawnDrop(s, w.id, 1);
  if (s.slot === index) {
    const next = s.weapons.findIndex((x) => x);
    s.slot = next >= 0 ? next : 0;
  }
  s.notices.push(`Dropped ${itemName(w.id)}`);
  return true;
}

export function nearestDrop(s: GameState): DroppedItem | null {
  let best: DroppedItem | null = null;
  let bestD = 34 * 34;
  for (const d of s.drops) {
    const dx = d.x - s.player.x;
    const dy = d.y - s.player.y;
    const dist = dx * dx + dy * dy;
    if (dist < bestD) {
      bestD = dist;
      best = d;
    }
  }
  return best;
}

export function pickupDrop(s: GameState, id: number): boolean {
  const idx = s.drops.findIndex((d) => d.id === id);
  if (idx < 0) return false;
  const d = s.drops[idx]!;
  const dx = d.x - s.player.x;
  const dy = d.y - s.player.y;
  if (dx * dx + dy * dy > 34 * 34) return false;
  const take = affordable(s, d.item, d.n);
  if (take <= 0) {
    bagFull(s);
    return false;
  }
  if (take >= d.n) s.drops.splice(idx, 1);
  else d.n -= take;
  pickupStack(s, d.item, take);
  return true;
}

/**
 * Move one weapon the bag already holds into a weapon slot.
 *
 * Buying or crafting a gun used to leave it as an inert inventory row: the
 * only path into a slot was pickupStack(), which runs when loot is acquired.
 * The player paid for a rifle and could never fire it. Returns false (and
 * keeps the item in the bag) when all three slots are taken.
 */
export function stowCarriedWeapon(s: GameState, id: string): boolean {
  if (!isWeaponItem(id)) return false;
  const have = Math.floor(s.inventory[id] ?? 0);
  if (have <= 0) return false;
  if (have === 1) delete s.inventory[id];
  else s.inventory[id] = have - 1;
  const weapon = createWeapon(WEAPON_ITEM[id]!);
  if (!carryWeapon(s, weapon, true)) {
    addItem(s, id, 1);
    s.notices.push("No free weapon slot - it stays in your bag");
    return false;
  }
  s.notices.push(`${WEAPONS[weapon.id].name} is yours - press 1-3 to switch`);
  return true;
}

/**
 * Fit one attachment the bag already holds onto a carried gun.
 *
 * Same hole as stowCarriedWeapon: a crafted scope stayed a bag row forever
 * because nothing called attachItem outside the loot path. Returns false and
 * leaves the part in the bag when no gun can take it.
 */
export function fitCarriedAttachment(s: GameState, id: string): boolean {
  if (!isAttachmentItem(id)) return false;
  const have = Math.floor(s.inventory[id] ?? 0);
  if (have <= 0) return false;
  const target = bestAttachmentTarget(s, id);
  if (!target) {
    s.notices.push(`No gun can take the ${itemName(id)} yet`);
    return false;
  }
  if (have === 1) delete s.inventory[id];
  else s.inventory[id] = have - 1;
  attachItem(s, id, target);
  return true;
}

export function pickupStack(s: GameState, id: string, n: number): void {
  if (isWeaponItem(id)) {
    const count = Math.max(1, Math.floor(n));
    for (let i = 0; i < count; i++) {
      const weapon = createWeapon(WEAPON_ITEM[id]!);
      if (!carryWeapon(s, weapon)) {
        addItem(s, id, 1);
        s.notices.push("No free weapon slot");
      }
    }
    return;
  }
  if (isAttachmentItem(id)) {
    const count = Math.max(1, Math.floor(n));
    for (let i = 0; i < count; i++) {
      const target = bestAttachmentTarget(s, id);
      if (target) attachItem(s, id, target);
      else addItem(s, id, 1);
    }
    return;
  }
  addItem(s, id, n);
}

export function addItem(s: GameState, id: string, n: number): void {
  if (!Number.isFinite(n) || n <= 0) return;
  s.inventory[id] = (s.inventory[id] ?? 0) + Math.floor(n);
}

export function itemTotal(s: GameState): number {
  let total = 0;
  for (const k in s.inventory) total += s.inventory[k] as number;
  return total;
}

export function inventoryList(s: GameState): Array<{ id: string; n: number }> {
  return Object.keys(s.inventory)
    .map((id) => ({ id, n: s.inventory[id] as number }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
}

export function discoveredCount(w: World): number {
  let n = 0;
  for (const p of w.pois) if (p.discovered) n++;
  return n;
}

export function clockString(clock: number): string {
  const total = Math.floor(clock) % (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function nightAmount(clock: number): number {
  const h = clock / 60;
  return (1 - Math.cos(((h - 13) / 24) * Math.PI * 2)) / 2;
}

export function drainNotices(s: GameState): string[] {
  if (s.notices.length === 0) return [];
  const out = s.notices.slice();
  s.notices.length = 0;
  return out;
}
