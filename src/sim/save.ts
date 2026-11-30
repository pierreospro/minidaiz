import type { GameState, Dir } from "./sim";
import { walkableNear, WORLD_PX, type World } from "./world";

export const SAVE_KEY = "minidaiz.save.v2";
export const LEGACY_KEY = "minidaiz.save.v1";
export const SAVE_VERSION = 2;

export interface SaveV2 {
  v: 2;
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: { x: number; y: number; dir: Dir; anim: number };
  inventory: Array<[string, number]>;
  looted: number[];
  discovered: number[];
}

export function serialize(s: GameState, w: World): string {
  const sv: SaveV2 = {
    v: SAVE_VERSION,
    seed: s.seed,
    ticks: s.ticks,
    clock: s.clock,
    day: s.day,
    player: { x: s.player.x, y: s.player.y, dir: s.player.dir, anim: s.player.anim },
    inventory: Object.keys(s.inventory)
      .filter((k) => (s.inventory[k] as number) > 0)
      .map((k) => [k, Math.floor(s.inventory[k] as number)] as [string, number]),
    looted: w.containers.filter((c) => c.looted).map((c) => c.id),
    discovered: w.pois.filter((p) => p.discovered).map((p) => p.id),
  };
  return JSON.stringify(sv);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function readPlayer(p: unknown): SaveV2["player"] | null {
  if (!p || typeof p !== "object") return null;
  const pp = p as Record<string, unknown>;
  if (!finite(pp.x) || !finite(pp.y) || !finite(pp.anim)) return null;
  const dir = pp.dir === 0 || pp.dir === 1 || pp.dir === 2 || pp.dir === 3 ? pp.dir : 0;
  return {
    x: Math.min(WORLD_PX - 8, Math.max(8, pp.x)),
    y: Math.min(WORLD_PX - 2, Math.max(8, pp.y)),
    dir: dir as Dir,
    anim: pp.anim,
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

export function parseSave(raw: string | null): SaveV2 | null {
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
    return { v: SAVE_VERSION, ...base, inventory: [], looted: [], discovered: [] };
  }
  if (d.v !== SAVE_VERSION) return null;
  return {
    v: SAVE_VERSION,
    ...base,
    inventory: readInventory(d.inventory),
    looted: readIds(d.looted),
    discovered: readIds(d.discovered),
  };
}

export function restore(s: GameState, w: World, sv: SaveV2): void {
  s.seed = sv.seed;
  s.ticks = sv.ticks;
  s.clock = sv.clock;
  s.day = sv.day;
  s.player.x = sv.player.x;
  s.player.y = sv.player.y;
  s.player.dir = sv.player.dir;
  s.player.anim = sv.player.anim;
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
