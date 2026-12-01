import { blockedAt, WORLD_PX, type World } from "./world";
import type { LootStack } from "./loot";
import { PLAYER_MAX_HP, updateCombat, type Particle, type Zombie } from "./combat";
import { createVitals, updateVitals, type Vitals } from "./survival";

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
  attackCd: number;
  attackT: number;
  hurtT: number;
  iframe: number;
}

export interface GameState {
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: Player;
  inventory: Record<string, number>;
  zombies: Zombie[];
  particles: Particle[];
  notices: string[];
  kills: number;
  dead: boolean;
  spawnTimer: number;
  nextZombieId: number;
  vitals: Vitals;
  structures: Structure[];
  bloodDrops: number;
  deathCause: string;
}

export interface Structure {
  id: number;
  kind: "campfire" | "barricade" | "spikes" | "crop" | "generator";
  x: number;
  y: number;
  hp: number;
  fuel: number;
  growth: number;
  done: boolean;
}

export const emptyInput = (): InputState => ({
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
  attack: false,
});

export function createState(world: World): GameState {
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
      attackCd: 0,
      attackT: 0,
      hurtT: 0,
      iframe: 0,
    },
    inventory: { bandage: 2, cannedBeans: 2, waterBottle: 2 },
    zombies: [],
    particles: [],
    notices: [],
    kills: 0,
    dead: false,
    spawnTimer: 15,
    nextZombieId: 1,
    vitals: createVitals(),
    structures: [],
    bloodDrops: 0,
    deathCause: "",
  };
}

const WALK = 50;
const SPRINT = 82;

export function step(s: GameState, w: World, inp: InputState): void {
  if (s.dead) return;
  s.ticks += 1;

  s.clock += SIM_DT * GAME_MIN_PER_SEC;
  if (s.clock >= 24 * 60) {
    s.clock -= 24 * 60;
    s.day += 1;
  }

  let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  let dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  const moving = dx !== 0 || dy !== 0;

  if (moving) {
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    if (Math.abs(dx) >= Math.abs(dy)) s.player.dir = dx > 0 ? 2 : 3;
    else s.player.dir = dy > 0 ? 0 : 1;
  }

  const canSprint = inp.sprint && s.vitals.stamina > 2;
  const speed = canSprint ? SPRINT : WALK;
  s.player.moving = moving;
  s.player.speed = moving ? speed : 0;
  s.player.anim += moving ? SIM_DT * (inp.sprint ? 12 : 8) : SIM_DT * 2.4;

  if (moving) {
    const nx = s.player.x + dx * speed * SIM_DT;
    const ny = s.player.y + dy * speed * SIM_DT;
    if (!blockedAt(w, nx, s.player.y)) s.player.x = nx;
    if (!blockedAt(w, s.player.x, ny)) s.player.y = ny;
  }

  s.player.x = Math.min(WORLD_PX - 8, Math.max(8, s.player.x));
  s.player.y = Math.min(WORLD_PX - 2, Math.max(8, s.player.y));

  for (const poi of w.pois) {
    if (poi.discovered) continue;
    const ddx = poi.x - s.player.x;
    const ddy = poi.y - s.player.y;
    if (ddx * ddx + ddy * ddy < REVEAL * REVEAL) poi.discovered = true;
  }

  updateVitals(s, w, SIM_DT);
  updateCombat(s, w, SIM_DT, inp.attack);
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

export interface SearchResult {
  ok: boolean;
  already: boolean;
  items: LootStack[];
}

export function searchContainer(s: GameState, w: World, index: number): SearchResult {
  const c = w.containers[index];
  if (!c) return { ok: false, already: false, items: [] };
  const dx = c.x - s.player.x;
  const dy = c.y - s.player.y;
  if (dx * dx + dy * dy > REACH * REACH) return { ok: false, already: false, items: [] };
  if (c.looted) return { ok: true, already: true, items: [] };
  c.looted = true;
  for (const stack of c.loot) addItem(s, stack.id, stack.n);
  return { ok: true, already: false, items: c.loot.slice() };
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
