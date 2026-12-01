import type { GameState, Dir } from "./sim";
import { walkableNear, WORLD_PX, type World } from "./world";

export const SAVE_KEY = "minidaiz.save.v4";
export const LEGACY_KEYS = ["minidaiz.save.v3", "minidaiz.save.v2", "minidaiz.save.v1"] as const;
export const SAVE_VERSION = 4;

export interface SaveV4 {
  v: 4;
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: { x: number; y: number; dir: Dir; anim: number; hp: number };
  kills: number;
  vitals: { food: number; water: number; warmth: number; stamina: number; bleeding: number; infection: number };
  inventory: Array<[string, number]>;
  looted: number[];
  discovered: number[];
}

export function serialize(s: GameState, w: World): string {
  const sv: SaveV4 = {
    v: SAVE_VERSION,
    seed: s.seed,
    ticks: s.ticks,
    clock: s.clock,
    day: s.day,
    player: { x: s.player.x, y: s.player.y, dir: s.player.dir, anim: s.player.anim, hp: s.player.hp },
    kills: s.kills,
    vitals: {
      food: s.vitals.food,
      water: s.vitals.water,
      warmth: s.vitals.warmth,
      stamina: s.vitals.stamina,
      bleeding: s.vitals.bleeding,
      infection: s.vitals.infection,
    },
    inventory: Object.keys(s.inventory)
      .filter((k) => (s.inventory[k] as number) > 0)
      .map((k) => [k, Math.floor(s.inventory[k] as number)] as [string, number]),
    looted: w.containers.filter((c) => c.looted).map((c) => c.id),
    discovered: w.pois.filter((p) => p.discovered).map((p) => p.id),
  };
  return JSON.stringify(sv);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function readPlayer(p: unknown): SaveV4["player"] | null {
  if (!p || typeof p !== "object") return null;
  const pp = p as Record<string, unknown>;
  if (!finite(pp.x) || !finite(pp.y) || !finite(pp.anim)) return null;
  const dir = pp.dir === 0 || pp.dir === 1 || pp.dir === 2 || pp.dir === 3 ? pp.dir : 0;
  const hp = finite(pp.hp) ? Math.min(100, Math.max(1, pp.hp)) : 100;
  return {
    x: Math.min(WORLD_PX - 8, Math.max(8, pp.x)),
    y: Math.min(WORLD_PX - 2, Math.max(8, pp.y)),
    dir: dir as Dir,
    anim: pp.anim,
    hp,
  };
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

function readVitals(raw: unknown): SaveV4["vitals"] {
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

export function parseSave(raw: string | null): SaveV4 | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (!finite(d.seed) || !finite(d.ticks) || !finite(d.clock) || !finite(d.day)) return null;
  const player = readPlayer(d.player);
  if (!player) return null;
  const base = {
    seed: d.seed,
    ticks: Math.max(0, Math.floor(d.ticks)),
    clock: Math.min(24 * 60 - 1, Math.max(0, d.clock)),
    day: Math.max(1, Math.floor(d.day)),
    player,
  };
  if (d.v === 1) {
    return {
      v: SAVE_VERSION,
      ...base,
      kills: 0,
      vitals: readVitals(null),
      inventory: [],
      looted: [],
      discovered: [],
    };
  }
  if (d.v === 2 || d.v === 3) {
    return {
      v: SAVE_VERSION,
      ...base,
      kills: finite(d.kills) ? Math.max(0, Math.floor(d.kills)) : 0,
      vitals: readVitals(null),
      inventory: readInventory(d.inventory),
      looted: readIds(d.looted),
      discovered: readIds(d.discovered),
    };
  }
  if (d.v !== SAVE_VERSION) return null;
  const kills = finite(d.kills) ? Math.max(0, Math.floor(d.kills)) : 0;
  return {
    v: SAVE_VERSION,
    ...base,
    kills,
    vitals: readVitals(d.vitals),
    inventory: readInventory(d.inventory),
    looted: readIds(d.looted),
    discovered: readIds(d.discovered),
  };
}

export function restore(s: GameState, w: World, sv: SaveV4): void {
  s.seed = sv.seed;
  s.ticks = sv.ticks;
  s.clock = sv.clock;
  s.day = sv.day;
  s.player.x = sv.player.x;
  s.player.y = sv.player.y;
  s.player.dir = sv.player.dir;
  s.player.anim = sv.player.anim;
  s.player.hp = Math.min(s.player.maxHp, Math.max(1, sv.player.hp));
  s.kills = sv.kills;
  s.dead = false;
  s.vitals.food = sv.vitals.food;
  s.vitals.water = sv.vitals.water;
  s.vitals.warmth = sv.vitals.warmth;
  s.vitals.stamina = sv.vitals.stamina;
  s.vitals.bleeding = sv.vitals.bleeding;
  s.vitals.infection = sv.vitals.infection;
  const safe = walkableNear(w, s.player.x, s.player.y);
  s.player.x = safe.x;
  s.player.y = safe.y;
  s.inventory = {};
  for (const [id, n] of sv.inventory) s.inventory[id] = n;

  const looted = new Set(sv.looted);
  for (const c of w.containers) c.looted = looted.has(c.id);
  const found = new Set(sv.discovered);
  for (const p of w.pois) p.discovered = found.has(p.id);
}
