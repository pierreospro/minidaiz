import type { GameState, Dir } from "./sim";
import { WORLD_PX } from "./world";

export const SAVE_KEY = "minidaiz.save.v1";
export const SAVE_VERSION = 1;

export interface SaveV1 {
  v: 1;
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: { x: number; y: number; dir: Dir; anim: number };
}

export function serialize(s: GameState): string {
  const sv: SaveV1 = {
    v: SAVE_VERSION,
    seed: s.seed,
    ticks: s.ticks,
    clock: s.clock,
    day: s.day,
    player: { x: s.player.x, y: s.player.y, dir: s.player.dir, anim: s.player.anim },
  };
  return JSON.stringify(sv);
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function parseSave(raw: string | null): SaveV1 | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Record<string, unknown>;
  if (d.v !== SAVE_VERSION) return null;
  if (!finite(d.seed) || !finite(d.ticks) || !finite(d.clock) || !finite(d.day)) return null;
  const p = d.player as Record<string, unknown> | undefined;
  if (!p || !finite(p.x) || !finite(p.y) || !finite(p.anim)) return null;
  const dir = p.dir === 0 || p.dir === 1 || p.dir === 2 || p.dir === 3 ? p.dir : 0;
  return {
    v: 1,
    seed: d.seed,
    ticks: Math.max(0, Math.floor(d.ticks)),
    clock: Math.min(24 * 60 - 1, Math.max(0, d.clock)),
    day: Math.max(1, Math.floor(d.day)),
    player: {
      x: Math.min(WORLD_PX - 8, Math.max(8, p.x)),
      y: Math.min(WORLD_PX - 2, Math.max(8, p.y)),
      dir,
      anim: p.anim,
    },
  };
}

export function restore(s: GameState, sv: SaveV1): void {
  s.seed = sv.seed;
  s.ticks = sv.ticks;
  s.clock = sv.clock;
  s.day = sv.day;
  s.player.x = sv.player.x;
  s.player.y = sv.player.y;
  s.player.dir = sv.player.dir;
  s.player.anim = sv.player.anim;
}
