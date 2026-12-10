import type { GameState, Dir, DroppedItem } from "./sim";
import type { Wound } from "./survival";
import { walkableNear, WORLD_PX, type World } from "./world";
import { ITEMS, type LootStack } from "./loot";
import { createEquipment, type EquipSlot, type Equipment } from "./equipment";
import { createVehicles, type Vehicle } from "./vehicles";
import { refreshBlocking } from "./base";
import { syncProgression } from "./progression";
import {
  ATTACHMENT_NAME,
  WEAPONS,
  createWeapon,
  magCapacity,
  type AttachmentId,
  type WeaponId,
  type WeaponInstance,
} from "./weapons";

export const SAVE_KEY = "minidaiz.save.v13";
export const SAVE_BACKUP_KEY = "minidaiz.save.v13.bak";
export const LEGACY_KEYS = ["minidaiz.save.v12", "minidaiz.save.v11", "minidaiz.save.v10", "minidaiz.save.v9", "minidaiz.save.v8", "minidaiz.save.v7", "minidaiz.save.v6", "minidaiz.save.v5", "minidaiz.save.v4", "minidaiz.save.v3", "minidaiz.save.v2", "minidaiz.save.v1"] as const;
export const SAVE_VERSION = 13;

export interface SaveData {
  v: 13;
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: { x: number; y: number; dir: Dir; anim: number; hp: number; wounds?: Wound[]; pz?: number };
  kills: number;
  xp: number;
  vitals: { food: number; water: number; warmth: number; stamina: number; bleeding: number; infection: number };
  equipment: Equipment;
  inventory: Array<[string, number]>;
  weapons: Array<{ id: WeaponId; mag: number; condition: number; attachments: AttachmentId[] } | null>;
  slot: number;
  structures: Array<{
    id: number;
    kind: string;
    x: number;
    y: number;
    hp: number;
    fuel: number;
    growth: number;
    done: boolean;
    z?: number;
    open?: boolean;
    support?: number;
    /** Crates only: what is inside, saved with the piece. */
    contents?: Array<{ id: string; n: number }>;
  }>;
  gathered: Array<[number, number]>;
  vehicle: { x: number; y: number; angle: number; speed: number; fuel: number; hp: number; armor?: number } | null;
  vehicles?: Array<{
    id: number;
    kind: string;
    x: number;
    y: number;
    angle: number;
    speed: number;
    fuel: number;
    hp: number;
    armor: number;
  }>;
  driving: boolean;
  dog: { x: number; y: number; hp: number; recruited: boolean; down: boolean } | null;
  questStage: number;
  reputation?: number;
  recruited?: number[];
  proficiency?: Array<[string, number]>;
  /** Recipes already made; the craft tree's knowledge. */
  crafted?: Array<[string, number]>;
  banditSpawned: number[];
  looted: number[];
  discovered: number[];
  drops: DroppedItem[];
  containers: Array<{ id: number; loot: LootStack[] }>;
  camper?: { stash: LootStack[] };
  /** Shelves are the world's memory: what each shop still has, and its coin. */
  shops?: Array<{
    id: number;
    day: number;
    gold: number;
    stock: Array<[string, number]>;
    staff?: number;
    land?: number;
  }>;
  friendship?: Array<[string, number]>;
  home?: { x: number; y: number; town: string; kind?: string; until?: number } | null;
}

export function serialize(s: GameState, w: World): string {
  const sv: SaveData = {
    v: SAVE_VERSION,
    seed: s.seed,
    ticks: s.ticks,
    clock: s.clock,
    day: s.day,
    player: {
      x: s.player.x,
      y: s.player.y,
      dir: s.player.dir,
      anim: s.player.anim,
      hp: s.player.hp,
      pz: s.player.pz ?? 0,
      wounds: s.player.wounds.map((w) => ({ ...w })),
    },
    kills: s.kills,
    xp: s.xp,
    vitals: {
      food: s.vitals.food,
      water: s.vitals.water,
      warmth: s.vitals.warmth,
      stamina: s.vitals.stamina,
      bleeding: s.vitals.bleeding,
      infection: s.vitals.infection,
    },
    equipment: { ...s.equipment },
    inventory: Object.keys(s.inventory)
      .filter((k) => (s.inventory[k] as number) > 0)
      .map((k) => [k, Math.floor(s.inventory[k] as number)] as [string, number]),
    weapons: s.weapons.map((w) =>
      w ? { id: w.id, mag: w.mag, condition: w.condition, attachments: w.attachments.slice() } : null,
    ),
    slot: s.slot,
    structures: s.structures.map((st) => ({
      id: st.id,
      kind: st.kind,
      x: st.x,
      y: st.y,
      hp: st.hp,
      fuel: st.fuel,
      growth: st.growth,
      done: st.done,
      z: st.z ?? 0,
      open: st.open === true,
      support: st.support ?? 1,
      contents: st.contents ? st.contents.map((x) => ({ id: x.id, n: x.n })) : undefined,
    })),
    gathered: Object.keys(s.gathered)
      .filter((k) => (s.gathered[Number(k)] ?? 0) > s.ticks)
      .map((k) => [Number(k), s.gathered[Number(k)] as number] as [number, number]),
    vehicle: s.vehicle
      ? { x: s.vehicle.x, y: s.vehicle.y, angle: s.vehicle.angle, speed: s.vehicle.speed, fuel: s.vehicle.fuel, hp: s.vehicle.hp, armor: s.vehicle.armor }
      : null,
    vehicles: s.vehicles.map((v) => ({
      id: v.id,
      kind: v.kind,
      x: v.x,
      y: v.y,
      angle: v.angle,
      speed: v.speed,
      fuel: v.fuel,
      hp: v.hp,
      armor: v.armor,
    })),
    driving: s.driving,
    dog: s.dog
      ? { x: s.dog.x, y: s.dog.y, hp: s.dog.hp, recruited: s.dog.recruited, down: s.dog.down }
      : null,
    questStage: s.questStage,
    reputation: s.reputation,
    recruited: s.villagers.filter((v) => v.recruited).map((v) => v.id),
    proficiency: Object.keys(s.proficiency)
      .filter((k) => (s.proficiency[k] ?? 0) > 0)
      .map((k) => [k, Math.floor(s.proficiency[k] as number)] as [string, number]),
    crafted: Object.keys(s.crafted)
      .filter((k) => (s.crafted[k] ?? 0) > 0)
      .map((k) => [k, Math.floor(s.crafted[k] as number)] as [string, number]),
    banditSpawned: Object.keys(s.banditSpawned)
      .filter((k) => s.banditSpawned[Number(k)])
      .map(Number),
    looted: w.containers.filter((c) => c.looted).map((c) => c.id),
    discovered: w.pois.filter((p) => p.discovered).map((p) => p.id),
    drops: s.drops.map((d) => ({ id: d.id, item: d.item, n: d.n, x: d.x, y: d.y })),
    containers: w.containers.map((c) => ({ id: c.id, loot: c.loot.map((x) => ({ id: x.id, n: x.n })) })),
    camper: { stash: s.camper.stash.map((x) => ({ id: x.id, n: x.n })) },
    shops: s.shops.map((sh) => ({
      id: sh.id,
      day: sh.day,
      gold: sh.gold,
      stock: Object.keys(sh.stock).map((k) => [k, sh.stock[k] as number] as [string, number]),
      staff: sh.staff,
      land: sh.land,
    })),
    friendship: Object.keys(s.friendship).map((k) => [k, s.friendship[k] as number] as [string, number]),
    home: s.home ? { ...s.home } : null,
  };
  return JSON.stringify(sv);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function readPlayer(p: unknown): SaveData["player"] | null {
  if (!p || typeof p !== "object") return null;
  const pp = p as Record<string, unknown>;
  if (!finite(pp.x) || !finite(pp.y) || !finite(pp.anim)) return null;
  const dir = pp.dir === 0 || pp.dir === 1 || pp.dir === 2 || pp.dir === 3 ? pp.dir : 0;
  const hp = finite(pp.hp) ? Math.min(100, Math.max(1, pp.hp)) : 100;
  const wounds: Wound[] = [];
  if (Array.isArray(pp.wounds)) {
    for (const raw of pp.wounds) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      if (!finite(r.zone) || !finite(r.sev)) continue;
      wounds.push({
        zone: Math.max(0, Math.min(5, Math.floor(r.zone))),
        sev: Math.max(0, Math.min(3, Math.floor(r.sev))),
        tourniquet: finite(r.tourniquet) ? Math.max(0, r.tourniquet) : 0,
      });
    }
  }
  return {
    x: Math.min(WORLD_PX - 8, Math.max(8, pp.x)),
    y: Math.min(WORLD_PX - 2, Math.max(8, pp.y)),
    dir: dir as Dir,
    anim: pp.anim,
    hp,
    wounds: wounds.length ? wounds : undefined,
  };
}

const EQUIP_SLOTS: ReadonlyArray<Exclude<EquipSlot, never>> = ["head", "top", "vest", "backpack", "pants", "shoes", "melee"];

function readEquipment(raw: unknown): Equipment {
  const eq = createEquipment();
  if (!raw || typeof raw !== "object") return eq;
  const r = raw as Record<string, unknown>;
  const slotCategory: Record<string, string> = {
    head: "headwear",
    top: "top",
    vest: "vest",
    backpack: "backpack",
    pants: "pants",
    shoes: "shoes",
    melee: "melee",
  };
  for (const slot of EQUIP_SLOTS) {
    const id = r[slot];
    if (typeof id !== "string") continue;
    const def = itemDefLike(id);
    if (!def) continue;
    if (slotCategory[slot] !== def.category) continue;
    eq[slot] = id;
  }
  if (typeof r.shoeKnife === "string" && r.shoeKnife === "knife") eq.shoeKnife = r.shoeKnife;
  return eq;
}

function itemDefLike(id: string): { category: string } | undefined {
  return ITEMS[id];
}

function readInventory(raw: unknown): Array<[string, number]> {
  if (!Array.isArray(raw)) return [];
  const out: Array<[string, number]> = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const id = entry[0];
    const n = entry[1];
    if (typeof id !== "string" || id.length === 0 || !finite(n)) continue;
    const count = Math.min(9999, Math.max(0, Math.floor(n)));
    if (count > 0) out.push([id, count]);
  }
  return out;
}

function readIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const v of raw) {
    if (finite(v) && v >= 0) out.push(Math.floor(v));
  }
  return out;
}

function readVitals(raw: unknown): SaveData["vitals"] {
  const full = { food: 100, water: 100, warmth: 100, stamina: 100, bleeding: 0, infection: 0 };
  if (!raw || typeof raw !== "object") return full;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, max: number): number => (finite(v) ? Math.max(0, Math.min(max, v)) : max);
  return {
    food: num(r.food, 100),
    water: num(r.water, 100),
    warmth: num(r.warmth, 100),
    stamina: num(r.stamina, 100),
    bleeding: finite(r.bleeding) ? Math.max(0, Math.min(3, Math.floor(r.bleeding))) : 0,
    infection: num(r.infection, 100),
  };
}

function readWeapons(raw: unknown): SaveData["weapons"] {
  const out: SaveData["weapons"] = [null, null, null];
  if (!Array.isArray(raw)) return [createWeapon("pistol"), null, null];
  for (let i = 0; i < Math.min(out.length, raw.length); i++) {
    const w = raw[i];
    if (!w || typeof w !== "object") continue;
    const r = w as Record<string, unknown>;
    const id = r.id;
    if (typeof id !== "string" || !(id in WEAPONS)) continue;
    const def = WEAPONS[id as WeaponId];
    const mag = finite(r.mag) ? Math.max(0, Math.min(Math.round(def.mag * 1.7), Math.floor(r.mag))) : def.mag;
    const condition = finite(r.condition) ? Math.max(0, Math.min(100, r.condition)) : 100;
    const attachments: AttachmentId[] = [];
    if (Array.isArray(r.attachments)) {
      for (const a of r.attachments) {
        if (typeof a === "string" && a in ATTACHMENT_NAME && !attachments.includes(a as AttachmentId)) {
          attachments.push(a as AttachmentId);
        }
      }
    }
    const w2: WeaponInstance = { id: id as WeaponId, mag: Math.min(mag, magCapacity({ id: id as WeaponId, mag: 0, condition, attachments })), condition, attachments };
    out[i] = w2;
  }
  return out;
}

function readSlot(raw: unknown, weapons: SaveData["weapons"]): number {
  const slot = finite(raw) ? Math.floor(raw) : 0;
  if (slot >= 0 && slot < weapons.length && weapons[slot]) return slot;
  const first = weapons.findIndex((w) => w);
  return first >= 0 ? first : 0;
}

const STRUCT_KINDS = new Set(["campfire", "barricade", "spikes", "crop", "generator", "wall", "door", "floor", "stairs", "bench", "crate"]);

/** Read a crate's contents; unknown item ids and non-positive counts are dropped. */
function readContents(raw: unknown): Array<{ id: string; n: number }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<{ id: string; n: number }> = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    if (typeof r.id !== "string" || !ITEMS[r.id] || !finite(r.n) || r.n <= 0) continue;
    out.push({ id: r.id, n: Math.min(9999, Math.floor(r.n)) });
  }
  return out;
}

function readStructures(raw: unknown): SaveData["structures"] {
  if (!Array.isArray(raw)) return [];
  const out: SaveData["structures"] = [];
  let nextId = 1;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const kind = typeof r.kind === "string" && STRUCT_KINDS.has(r.kind) ? r.kind : null;
    if (!kind || !finite(r.x) || !finite(r.y)) continue;
    out.push({
      id: finite(r.id) ? Math.floor(r.id) : nextId,
      kind,
      x: Math.max(0, Math.min(WORLD_PX, r.x)),
      y: Math.max(0, Math.min(WORLD_PX, r.y)),
      hp: finite(r.hp) ? Math.max(1, Math.min(500, r.hp)) : 60,
      fuel: finite(r.fuel) ? Math.max(0, r.fuel) : 0,
      growth: finite(r.growth) ? Math.max(0, Math.min(1, r.growth)) : 0,
      done: r.done === true,
      z: finite(r.z) ? Math.max(0, Math.min(1, Math.floor(r.z))) : 0,
      open: r.open === true,
      support: finite(r.support) ? (r.support > 0 ? 1 : 0) : 1,
      contents: kind === "crate" ? readContents(r.contents) ?? [] : undefined,
    });
    nextId = Math.max(nextId, out[out.length - 1]!.id + 1);
  }
  return out;
}

function readGathered(raw: unknown): SaveData["gathered"] {
  if (!Array.isArray(raw)) return [];
  const out: SaveData["gathered"] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const [i, t] = item;
    if (finite(i) && finite(t) && i >= 0) out.push([Math.floor(i), Math.max(0, Math.floor(t))]);
  }
  return out;
}

function readVehicle(raw: unknown): SaveData["vehicle"] {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!finite(r.x) || !finite(r.y)) return null;
  return {
    x: Math.max(20, Math.min(WORLD_PX - 20, r.x)),
    y: Math.max(16, Math.min(WORLD_PX - 16, r.y)),
    angle: finite(r.angle) ? r.angle : 0,
    speed: 0,
    fuel: finite(r.fuel) ? Math.max(0, Math.min(100, r.fuel)) : 45,
    hp: finite(r.hp) ? Math.max(0, Math.min(200, r.hp)) : 120,
    armor: finite(r.armor) ? Math.max(0, Math.min(3, Math.floor(r.armor))) : 0,
  };
}

function readDog(raw: unknown): SaveData["dog"] {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!finite(r.x) || !finite(r.y)) return null;
  return {
    x: Math.max(8, Math.min(WORLD_PX - 8, r.x)),
    y: Math.max(8, Math.min(WORLD_PX - 2, r.y)),
    hp: finite(r.hp) ? Math.max(0, Math.min(60, r.hp)) : 60,
    recruited: r.recruited === true,
    down: r.down === true,
  };
}

function readDrops(raw: unknown): DroppedItem[] {
  if (!Array.isArray(raw)) return [];
  const out: DroppedItem[] = [];
  for (const v of raw) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (typeof r.item !== "string" || !finite(r.x) || !finite(r.y) || !finite(r.n)) continue;
    const n = Math.max(1, Math.min(9999, Math.floor(r.n)));
    out.push({
      id: finite(r.id) ? Math.max(1, Math.floor(r.id)) : out.length + 1,
      item: r.item,
      n,
      x: Math.max(8, Math.min(WORLD_PX - 8, r.x)),
      y: Math.max(8, Math.min(WORLD_PX - 2, r.y)),
    });
  }
  return out;
}

function readContainerLoot(raw: unknown): SaveData["containers"] {
  if (!Array.isArray(raw)) return [];
  const out: SaveData["containers"] = [];
  for (const v of raw) {
    if (!v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (!finite(r.id) || !Array.isArray(r.loot)) continue;
    const loot: LootStack[] = [];
    for (const item of r.loot) {
      if (!item || typeof item !== "object") continue;
      const lr = item as Record<string, unknown>;
      if (typeof lr.id !== "string" || !finite(lr.n)) continue;
      const n = Math.floor(lr.n);
      if (n > 0) loot.push({ id: lr.id, n: Math.min(9999, n) });
    }
    out.push({ id: Math.floor(r.id), loot });
  }
  return out;
}

function readVehicles(raw: unknown): NonNullable<SaveData["vehicles"]> {
  const out: NonNullable<SaveData["vehicles"]> = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (typeof row !== "object" || row === null) continue;
    const v = row as Record<string, unknown>;
    if (typeof v.kind !== "string" || !finite(v.x) || !finite(v.y)) continue;
    out.push({
      id: finite(v.id) ? Math.floor(v.id) : out.length + 1,
      kind: v.kind,
      x: v.x,
      y: v.y,
      angle: finite(v.angle) ? v.angle : 0,
      speed: finite(v.speed) ? v.speed : 0,
      fuel: finite(v.fuel) ? v.fuel : 0,
      hp: finite(v.hp) ? v.hp : 100,
      armor: finite(v.armor) ? v.armor : 0,
    });
  }
  return out;
}

export type SaveFailure = "empty" | "truncated" | "version" | "shape";

export type SaveReport =
  | { ok: true; data: SaveData }
  | { ok: false; reason: SaveFailure; detail: string };

export function parseSaveReport(raw: string | null): SaveReport {
  if (!raw) return { ok: false, reason: "empty", detail: "no save found" };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    const trimmed = raw.trim();
    const reason: SaveFailure = trimmed.startsWith("{") && !trimmed.endsWith("}") ? "truncated" : "shape";
    return { ok: false, reason, detail: String(err) };
  }
  if (typeof data !== "object" || data === null) return { ok: false, reason: "shape", detail: "top-level value is not an object" };
  const d = data as Record<string, unknown>;
  if (!finite(d.seed) || !finite(d.ticks) || !finite(d.clock) || !finite(d.day)) {
    return { ok: false, reason: "shape", detail: "missing or non-finite core fields" };
  }
  const player = readPlayer(d.player);
  if (!player) return { ok: false, reason: "shape", detail: "player block is invalid" };
  const base = {
    seed: d.seed,
    ticks: Math.max(0, Math.floor(d.ticks)),
    clock: Math.min(24 * 60 - 1, Math.max(0, d.clock)),
    day: Math.max(1, Math.floor(d.day)),
    player,
  };
  if (d.v === 1) {
    return { ok: true, data: {
      v: SAVE_VERSION, ...base, kills: 0, xp: 0, vitals: readVitals(null),
      equipment: createEquipment(), inventory: [], weapons: [createWeapon("pistol"), null, null],
      slot: 0, structures: [], gathered: [], vehicle: null, driving: false, dog: null,
      questStage: 0, banditSpawned: [], looted: [], discovered: [], drops: [], containers: [],
      crafted: [], shops: undefined, friendship: undefined, home: undefined,
    }};
  }
  if (d.v === 2 || d.v === 3) {
    return { ok: true, data: {
      v: SAVE_VERSION, ...base, kills: finite(d.kills) ? Math.max(0, Math.floor(d.kills)) : 0,
      xp: 0, vitals: readVitals(null), equipment: createEquipment(),
      inventory: readInventory(d.inventory), weapons: [createWeapon("pistol"), null, null],
      slot: 0, structures: [], gathered: [], vehicle: null, driving: false, dog: null,
      questStage: 0, banditSpawned: [], looted: readIds(d.looted), discovered: readIds(d.discovered),
      drops: [], containers: [], crafted: [], shops: undefined, friendship: undefined, home: undefined,
    }};
  }
  if (typeof d.v !== "number" || d.v < 4 || d.v > SAVE_VERSION) {
    return { ok: false, reason: "version", detail: "unknown save version " + String(d.v) };
  }
  const kills = finite(d.kills) ? Math.max(0, Math.floor(d.kills)) : 0;
  return { ok: true, data: {
    v: SAVE_VERSION, ...base, kills,
    xp: finite(d.xp) ? Math.max(0, Math.floor(d.xp)) : 0,
    vitals: readVitals(d.vitals), equipment: readEquipment(d.equipment),
    inventory: readInventory(d.inventory), weapons: readWeapons(d.weapons),
    slot: readSlot(d.slot, readWeapons(d.weapons)), structures: readStructures(d.structures),
    gathered: readGathered(d.gathered), vehicle: readVehicle(d.vehicle),
    vehicles: readVehicles(d.vehicles),
    driving: d.driving === true && readVehicle(d.vehicle) !== null,
    dog: readDog(d.dog),
    questStage: finite(d.questStage) ? Math.max(0, Math.min(4, Math.floor(d.questStage))) : 0,
    reputation: finite(d.reputation) ? Math.max(0, Math.floor(d.reputation)) : 0,
    recruited: Array.isArray(d.recruited) ? d.recruited.filter(finite).map((n) => Math.floor(n)) : [],
    proficiency: readProficiency(d.proficiency),
    crafted: readProficiency(d.crafted),
    banditSpawned: Array.isArray(d.banditSpawned) ? d.banditSpawned.filter(finite).map((n) => Math.floor(n)) : [],
    looted: readIds(d.looted), discovered: readIds(d.discovered),
    drops: readDrops(d.drops), containers: readContainerLoot(d.containers),
    camper: readCamper(d.camper),
    shops: Array.isArray(d.shops) ? (d.shops as SaveData["shops"]) : undefined,
friendship: Array.isArray(d.friendship) ? (d.friendship as SaveData["friendship"]) : undefined,
home: (d.home && typeof d.home === "object") ? (d.home as SaveData["home"]) : undefined,
  }};
}

export function parseSave(raw: string | null): SaveData | null {
  const r = parseSaveReport(raw);
  return r.ok ? r.data : null;
}

function readProficiency(raw: unknown): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  if (!Array.isArray(raw)) return out;
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const [id, xp] = row as [unknown, unknown];
    if (typeof id !== "string" || !finite(xp) || xp <= 0) continue;
    out.push([id, Math.floor(xp)]);
  }
  return out;
}

function readCamper(c: unknown): { stash: LootStack[] } | undefined {
  if (!c || typeof c !== "object") return undefined;
  const raw = (c as Record<string, unknown>).stash;
  const stash: LootStack[] = [];
  if (Array.isArray(raw)) {
    for (const s of raw) {
      if (!s || typeof s !== "object") continue;
      const ss = s as Record<string, unknown>;
      if (typeof ss.id !== "string" || !ITEMS[ss.id] || !finite(ss.n) || ss.n <= 0) continue;
      stash.push({ id: ss.id, n: Math.floor(ss.n) });
    }
  }
  return { stash };
}

export function restore(s: GameState, w: World, sv: SaveData): void {
  s.seed = sv.seed;
  s.ticks = sv.ticks;
  s.clock = sv.clock;
  s.day = sv.day;
  s.player.x = sv.player.x;
  s.player.y = sv.player.y;
  s.player.dir = sv.player.dir;
  s.player.anim = sv.player.anim;
  s.xp = sv.xp;
  syncProgression(s);
  s.player.hp = Math.min(s.player.maxHp, Math.max(1, sv.player.hp));
  const wantsUp = sv.player.pz === 1;
  const floorUp = wantsUp && s.structures.some(
    (st) => st.kind === "floor" && (st.z ?? 0) === 1 && st.support !== 0
      && Math.abs(st.x - sv.player.x) <= 7 && Math.abs(st.y - sv.player.y) <= 7,
  );
  s.player.pz = floorUp ? 1 : 0;
  s.player.stairsId = 0;
  s.player.wounds = (sv.player.wounds ?? []).map((w) => ({ ...w }));
  if (s.player.wounds.length === 0 && sv.vitals.bleeding > 0) {
    s.player.wounds.push({ zone: 1, sev: Math.min(3, Math.round(sv.vitals.bleeding)), tourniquet: 0 });
  }
  s.player.blood = (s.player.hp / s.player.maxHp) * s.player.maxHp * 55;
  s.kills = sv.kills;
  s.dead = false;
  s.vitals.food = sv.vitals.food;
  s.vitals.water = sv.vitals.water;
  s.vitals.warmth = sv.vitals.warmth;
  s.vitals.stamina = sv.vitals.stamina;
  s.vitals.bleeding = sv.vitals.bleeding;
  s.vitals.infection = sv.vitals.infection;
  s.equipment = { ...sv.equipment };
  s.weapons = sv.weapons.map((w) =>
    w ? { id: w.id, mag: w.mag, condition: w.condition, attachments: w.attachments.slice() } : null,
  );
  s.slot = sv.slot;
  s.reloadT = 0;
  s.structures = sv.structures.map((st) => ({
    id: st.id,
    kind: st.kind as GameState["structures"][number]["kind"],
    x: st.x,
    y: st.y,
    hp: st.hp,
    fuel: st.fuel,
    growth: st.growth,
    done: st.done,
    z: st.z ?? 0,
    open: st.open === true,
    support: st.support ?? 1,
    contents: st.contents ? st.contents.map((x) => ({ id: x.id, n: x.n })) : undefined,
  }));
  // The world was regenerated from the seed: rebuild the player-build collision
  // layer from the restored pieces, otherwise a reloaded fort is walkable.
  refreshBlocking(s, w);
  s.gathered = {};
  for (const [i, t] of sv.gathered) s.gathered[i] = t;
  const VEHOOD = new Set(["camper", "pickup", "hatch"]);
  const saved = (sv.vehicles ?? []).filter((v) => VEHOOD.has(v.kind));
  s.vehicles = saved.map((v, i) => ({
    id: v.id ?? i + 1,
    kind: v.kind as Vehicle["kind"],
    x: v.x,
    y: v.y,
    angle: v.angle,
    speed: 0,
    fuel: Math.max(0, Math.min(100, v.fuel)),
    hp: Math.max(1, v.hp),
    armor: Math.max(0, Math.min(3, v.armor ?? 0)),
  }));
  if (s.vehicles.length === 0 && sv.vehicle) {
    s.vehicles.push({
      id: 1,
      kind: "camper",
      x: sv.vehicle.x,
      y: sv.vehicle.y,
      angle: sv.vehicle.angle,
      speed: 0,
      fuel: sv.vehicle.fuel,
      hp: sv.vehicle.hp,
      armor: Math.max(0, Math.min(3, sv.vehicle.armor ?? 0)),
    });
  }
  if (s.vehicles.length === 0 && !sv.vehicle) s.vehicles = createVehicles(w);
  s.vehicle = null;
  s.driving = false;
  s.dog = sv.dog
    ? { x: sv.dog.x, y: sv.dog.y, hp: sv.dog.hp, recruited: sv.dog.recruited, down: sv.dog.down, cool: 0, anim: 0 }
    : null;
  s.questStage = sv.questStage;
  s.reputation = sv.reputation ?? 0;
  const recruited = new Set(sv.recruited ?? []);
  for (const v of s.villagers) {
    v.recruited = recruited.has(v.id);
    if (v.recruited) {
      v.x = s.player.x + 20;
      v.y = s.player.y + 6;
      v.hp = 90;
    }
  }
  s.proficiency = {};
  for (const [id, xp] of sv.proficiency ?? []) s.proficiency[id] = xp;
  s.crafted = {};
  for (const [id, n] of sv.crafted ?? []) s.crafted[id] = n;
  s.banditSpawned = {};
  for (const i of sv.banditSpawned) s.banditSpawned[i] = true;
  const safe = walkableNear(w, s.player.x, s.player.y);
  s.player.x = safe.x;
  s.player.y = safe.y;
  s.inventory = {};
  for (const [id, n] of sv.inventory) s.inventory[id] = n;

  s.drops = sv.drops.map((d) => ({ ...d }));
  s.nextDropId = s.drops.reduce((m, d) => Math.max(m, d.id), 0) + 1;

  const looted = new Set(sv.looted);
  const storedLoot = new Map(sv.containers.map((c) => [c.id, c.loot]));
  for (const c of w.containers) {
    c.looted = looted.has(c.id);
    const stored = storedLoot.get(c.id);
    if (stored) c.loot = stored.map((x) => ({ id: x.id, n: x.n }));
    else if (c.looted) c.loot = [];
  }
  const found = new Set(sv.discovered);
  for (const p of w.pois) p.discovered = found.has(p.id);

  s.camper.inside = false;
  s.camper.x = 104;
  s.camper.y = 96;
  s.camper.stash = [];
  if (sv.camper && Array.isArray(sv.camper.stash)) {
    for (const stack of sv.camper.stash) {
      if (!ITEMS[stack.id] || !finite(stack.n) || stack.n <= 0) continue;
      s.camper.stash.push({ id: stack.id, n: Math.floor(stack.n) });
    }
  }

  // Shelves remember what you already bought, and how much coin the keeper has.
  for (const rec of sv.shops ?? []) {
    const sh = s.shops.find((x) => x.id === rec.id);
    if (!sh) continue;
    sh.day = finite(rec.day) ? Math.max(1, Math.floor(rec.day)) : 1;
    sh.gold = finite(rec.gold) ? Math.max(0, Math.floor(rec.gold)) : sh.gold;
    const stock: Record<string, number> = {};
    for (const [id, n] of rec.stock ?? []) {
      if (!ITEMS[id] || !finite(n) || n <= 0) continue;
      stock[id] = Math.floor(n);
    }
    sh.stock = stock;
    sh.staff = finite(rec.staff) ? Math.max(0, Math.min(3, Math.floor(rec.staff))) : 0;
    sh.land = finite(rec.land) ? Math.max(0, Math.min(3, Math.floor(rec.land))) : 0;
  }
  s.friendship = {};
  for (const [k, v] of sv.friendship ?? []) {
    if (!finite(v)) continue;
    s.friendship[k] = Math.max(-50, Math.min(100, Math.round(v)));
  }
  s.home = sv.home && finite(sv.home.x) && finite(sv.home.y)
    ? {
        x: sv.home.x,
        y: sv.home.y,
        town: String(sv.home.town ?? ""),
        kind: sv.home.kind === "rented" || sv.home.kind === "friend" ? sv.home.kind : "owned",
        until: finite((sv.home as { until?: number }).until) ? Math.max(0, Math.floor((sv.home as { until?: number }).until as number)) : 0,
      }
    : null;
}

/**
 * Storage-agnostic save helpers.
 *
 * The browser's localStorage is the real target, but the rules the tests care
 * about (backup, recovery, quota) are all about the *sequence* of reads and
 * writes, not about the DOM. Exposing a `SaveStore` interface lets the tests
 * use a plain object and lets main.ts pass `localStorage` unchanged.
 */

export interface SaveStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type WriteOutcome = "ok" | "quota" | "blocked";

/**
 * Write a new payload, keeping the last good copy as a backup.
 *
 * Sequence:
 *   1. If the current primary parses, copy it to the backup slot. A corrupt
 *      primary is never copied over the backup, so a bad write can never
 *      destroy the only good copy.
 *   2. Write the new payload to the primary slot.
 *   3. On a quota error, drop the backup and retry once; if that still fails,
 *      report "quota" and leave the previous payload untouched.
 */
export function writeSave(store: SaveStore, key: string, payload: string): WriteOutcome {
  const backupKey = key + ".bak";
  const current = store.getItem(key);
  const currentGood = current !== null && parseSave(current) !== null;
  if (currentGood) {
    try {
      store.setItem(backupKey, current as string);
    } catch {
      /* backup is best-effort; the primary write still goes through */
    }
  }
  try {
    store.setItem(key, payload);
    return "ok";
  } catch (err) {
    const name = (err as { name?: string })?.name ?? "";
    const message = String(err);
    const quota = name === "QuotaExceededError" || /quota/i.test(message);
    if (quota) {
      try {
        store.removeItem(backupKey);
      } catch {
        /* ignore */
      }
      try {
        store.setItem(key, payload);
        return "ok";
      } catch {
        return "quota";
      }
    }
    return "blocked";
  }
}

export interface LoadOutcome {
  data: SaveData | null;
  recovered: boolean;
  reason?: SaveFailure;
  usedKey?: string;
}

/**
 * Read a save, falling back to the backup slot and then to the legacy keys.
 *
 * A primary that fails to parse is replaced in the outcome by the backup, and
 * `recovered` is set so the caller can rewrite the primary and tell the player.
 * Legacy keys are tried in order and are treated as "recovered" too, because
 * they come from an older schema.
 */
export function loadSave(store: SaveStore, key: string, legacyKeys: readonly string[] = []): LoadOutcome {
  const keysToTry = [key, key + ".bak", ...legacyKeys];
  for (let i = 0; i < keysToTry.length; i++) {
    const k = keysToTry[i] as string;
    const raw = store.getItem(k);
    if (raw === null) continue;
    const report = parseSaveReport(raw);
    if (report.ok) {
      return { data: report.data, recovered: i > 0, usedKey: k };
    }
    if (i === 0 && report.reason === "version" && raw.trim().startsWith("{")) {
      // A version mismatch on the primary is not recoverable from the backup
      // either in most cases; still try the rest of the list.
    }
  }
  return { data: null, recovered: false };
}

export function clearSave(store: SaveStore, key: string, legacyKeys: readonly string[] = []): void {
  try {
    store.removeItem(key);
    store.removeItem(key + ".bak");
    for (const k of legacyKeys) store.removeItem(k);
  } catch {
    /* storage blocked: nothing we can do */
  }
}
