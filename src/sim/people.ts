import { blockedAt, WORLD_PX, type World } from "./world";
import type { GameState } from "./sim";
import { spawnZombie } from "./combat";
import { gainXp } from "./progression";

export interface Dog {
  x: number;
  y: number;
  hp: number;
  recruited: boolean;
  down: boolean;
  cool: number;
  anim: number;
}

export interface Trade {
  give: { id: string; n: number };
  get: { id: string; n: number };
  label: string;
}

export const TRADES: Trade[] = [
  { give: { id: "cloth", n: 2 }, get: { id: "bandage", n: 2 }, label: "2 cloth for 2 bandages" },
  { give: { id: "scrap", n: 3 }, get: { id: "pistolAmmo", n: 10 }, label: "3 scrap for 10 9mm" },
  { give: { id: "cannedBeans", n: 1 }, get: { id: "antibiotics", n: 1 }, label: "1 beans for 1 antibiotics" },
  { give: { id: "fuel", n: 1 }, get: { id: "rifleAmmo", n: 6 }, label: "1 fuel for 6 rifle rounds" },
];

export function createDog(w: World): Dog {
  const hunt = w.pois.find((p) => p.kind === "hunt") ?? w.pois[0];
  return {
    x: (hunt?.x ?? w.spawn.x) + 26,
    y: (hunt?.y ?? w.spawn.y) + 14,
    hp: 60,
    recruited: false,
    down: false,
    cool: 0,
    anim: 0,
  };
}

export function traderPos(w: World): { x: number; y: number } {
  return { x: w.spawn.x + 42, y: w.spawn.y + 26 };
}

export function nearDog(s: GameState): boolean {
  const d = s.dog;
  if (!d) return false;
  const dx = d.x - s.player.x;
  const dy = d.y - s.player.y;
  return dx * dx + dy * dy < 46 * 46;
}

export function recruitDog(s: GameState): boolean {
  const d = s.dog;
  if (!d || d.recruited || !nearDog(s)) return false;
  const meat = (s.inventory.cookedMeat ?? 0) > 0 ? "cookedMeat" : (s.inventory.driedMeat ?? 0) > 0 ? "driedMeat" : "";
  if (!meat) {
    s.notices.push("The dog wants cooked or dried meat");
    return false;
  }
  if ((s.inventory[meat] ?? 0) <= 1) delete s.inventory[meat];
  else s.inventory[meat] = (s.inventory[meat] as number) - 1;
  d.recruited = true;
  s.notices.push("The dog joins you. It bites infected that get close.");
  return true;
}

export function updateDog(s: GameState, w: World, dt: number): void {
  const d = s.dog;
  if (!d) return;
  if (d.down) return;
  if (!d.recruited) {
    d.anim += dt * 1.5;
    return;
  }
  d.cool = Math.max(0, d.cool - dt);
  const p = s.player;
  const dx = p.x - d.x;
  const dy = p.y - d.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 30 && !s.driving) {
    const sp = dist > 90 ? 66 : 44;
    const nx = d.x + (dx / dist) * sp * dt;
    const ny = d.y + (dy / dist) * sp * dt;
    if (!blockedAt(w, nx, d.y)) d.x = nx;
    if (!blockedAt(w, d.x, ny)) d.y = ny;
    d.anim += dt * 9;
  }
  let target: GameState["zombies"][number] | null = null;
  let best = 64 * 64;
  for (const z of s.zombies) {
    if (z.dead) continue;
    const zx = z.x - d.x;
    const zy = z.y - d.y;
    const zd = zx * zx + zy * zy;
    if (zd < best) {
      best = zd;
      target = z;
    }
  }
  if (target && d.cool <= 0) {
    d.cool = 0.9;
    target.hp -= 14;
    target.stagger = 0.3;
    target.aggro = 9;
    if (target.hp <= 0) {
      target.dead = true;
      target.corpse = 9;
      s.kills += 1;
      s.notices.push("The dog downed an infected");
    }
  }
  for (const z of s.zombies) {
    if (z.dead) continue;
    const zx = z.x - d.x;
    const zy = z.y - d.y;
    if (zx * zx + zy * zy < 22 * 22) d.hp -= 7 * dt;
  }
  d.hp = Math.min(60, d.hp + 0.4 * dt);
  if (d.hp <= 0) {
    d.down = true;
    d.recruited = false;
    d.hp = 60;
    s.notices.push("The dog is down. It will limp back by morning.");
  }
  d.x = Math.min(WORLD_PX - 8, Math.max(8, d.x));
  d.y = Math.min(WORLD_PX - 2, Math.max(8, d.y));
}

export function trade(s: GameState, index: number): boolean {
  const t = TRADES[index];
  if (!t) return false;
  const have = s.inventory[t.give.id] ?? 0;
  if (have < t.give.n) {
    s.notices.push("Not enough to trade");
    return false;
  }
  if (have - t.give.n <= 0) delete s.inventory[t.give.id];
  else s.inventory[t.give.id] = have - t.give.n;
  s.inventory[t.get.id] = (s.inventory[t.get.id] ?? 0) + t.get.n;
  s.notices.push(`Traded for ${t.get.n}x ${t.get.id}`);
  return true;
}

export function questReady(s: GameState): boolean {
  return s.questStage === 1 && (s.inventory.cloth ?? 0) >= 3;
}

export function acceptQuest(s: GameState): void {
  if (s.questStage !== 0) return;
  s.questStage = 1;
  s.notices.push("Trader quest: bring 3 cloth for a scope");
}

export function claimQuest(s: GameState): boolean {
  if (!questReady(s)) return false;
  const have = s.inventory.cloth ?? 0;
  if (have - 3 <= 0) delete s.inventory.cloth;
  else s.inventory.cloth = have - 3;
  s.inventory.scope = (s.inventory.scope ?? 0) + 1;
  s.questStage = 2;
  gainXp(s, 100);
  s.notices.push("Quest complete. Scope received.");
  return true;
}

export function spawnBandits(s: GameState, w: World): void {
  for (let i = 0; i < w.pois.length; i++) {
    if (s.banditSpawned[i]) continue;
    const poi = w.pois[i]!;
    if (poi.kind !== "ruin") continue;
    const dx = poi.x - s.player.x;
    const dy = poi.y - s.player.y;
    if (dx * dx + dy * dy > 300 * 300) continue;
    s.banditSpawned[i] = true;
    spawnZombie(s, w, poi.x + 20, poi.y + 8, "bandit");
    spawnZombie(s, w, poi.x - 18, poi.y + 16, "bandit");
  }
}
