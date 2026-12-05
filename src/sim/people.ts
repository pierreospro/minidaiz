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

export interface TownTrader {
  x: number;
  y: number;
  name: string;
}

/** Every trader stands in a town, one per town, by the well. */
export function townTraders(w: World): TownTrader[] {
  const out: TownTrader[] = [];
  for (const p of w.pois) {
    if (p.kind !== "town") continue;
    out.push({ x: p.x + 30, y: p.y + 34, name: p.name });
  }
  if (out.length === 0) out.push({ x: w.spawn.x + 42, y: w.spawn.y + 26, name: "Trader" });
  return out;
}

export function nearestTrader(w: World, x: number, y: number, radius = 46): TownTrader | null {
  let best: TownTrader | null = null;
  let bestD = radius * radius;
  for (const t of townTraders(w)) {
    const d = (t.x - x) ** 2 + (t.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

export function traderPos(w: World): { x: number; y: number } {
  const near = w.pois
    .filter((p) => p.kind === "town")
    .sort((a, b) => Math.hypot(a.x - w.spawn.x, a.y - w.spawn.y) - Math.hypot(b.x - w.spawn.x, b.y - w.spawn.y))[0];
  if (!near) return { x: w.spawn.x + 42, y: w.spawn.y + 26 };
  return { x: near.x + 30, y: near.y + 34 };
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

export interface QuestStep {
  item: string;
  n: number;
  reward: string;
  rn: number;
  itemLabel: string;
  rewardLabel: string;
}

export const QUEST_STEPS: QuestStep[] = [
  { item: "cloth", n: 3, reward: "scope", rn: 1, itemLabel: "cloth", rewardLabel: "scope" },
  { item: "scrap", n: 4, reward: "rifleAmmo", rn: 12, itemLabel: "scrap", rewardLabel: "12 rifle rounds" },
  { item: "cookedMeat", n: 2, reward: "militaryPack", rn: 1, itemLabel: "cooked meat", rewardLabel: "military backpack" },
];

export const QUEST_DONE = QUEST_STEPS.length + 1;

export function currentQuest(s: GameState): QuestStep | null {
  if (s.questStage < 1 || s.questStage > QUEST_STEPS.length) return null;
  return QUEST_STEPS[s.questStage - 1] ?? null;
}

export function questReady(s: GameState): boolean {
  const q = currentQuest(s);
  return !!q && (s.inventory[q.item] ?? 0) >= q.n;
}

export function acceptQuest(s: GameState): void {
  if (s.questStage !== 0) return;
  s.questStage = 1;
  const q = QUEST_STEPS[0]!;
  s.notices.push(`Trader quest: bring ${q.n} ${q.itemLabel} for a ${q.rewardLabel}`);
}

export function claimQuest(s: GameState): boolean {
  const q = currentQuest(s);
  if (!q || !questReady(s)) return false;
  const have = s.inventory[q.item] ?? 0;
  if (have - q.n <= 0) delete s.inventory[q.item];
  else s.inventory[q.item] = have - q.n;
  s.inventory[q.reward] = (s.inventory[q.reward] ?? 0) + q.rn;
  s.questStage += 1;
  gainXp(s, 100);
  const next = currentQuest(s);
  s.notices.push(
    next
      ? `Quest complete. ${q.rewardLabel} received. Next: bring ${next.n} ${next.itemLabel} for a ${next.rewardLabel}.`
      : `All trader work complete. ${q.rewardLabel} received.`,
  );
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
