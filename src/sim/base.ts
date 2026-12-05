import { G, blockedAt, nearbyPropIndices, TILE, WORLD_PX, tileAt, type Prop, type World } from "./world";
import type { GameState, Structure } from "./sim";
import { itemName } from "./loot";
import { carryBonus, gainXp, levelForXp } from "./progression";
import { capacityOf, carriedSize, itemSize } from "./equipment";

export type BuildKind = "campfire" | "barricade" | "spikes" | "crop" | "wall" | "door" | "floor";

export interface BuildDef {
  kind: BuildKind;
  name: string;
  desc: string;
  cost: Record<string, number>;
  hp: number;
}

export const BUILDS: BuildDef[] = [
  { kind: "campfire", name: "Campfire", desc: "Warmth and cooking. Place at your feet.", cost: { wood: 5, scrap: 2 }, hp: 60 },
  { kind: "barricade", name: "Barricade", desc: "Blocks infected. They tear it down.", cost: { wood: 8 }, hp: 140 },
  { kind: "spikes", name: "Spike Trap", desc: "Hurts infected that step on it.", cost: { wood: 4, scrap: 4 }, hp: 90 },
  { kind: "crop", name: "Crop Plot", desc: "Grows berries over a few minutes.", cost: { wood: 4, scrap: 1 }, hp: 40 },
  { kind: "wall", name: "Wall", desc: "A solid wall on one tile. Blocks infected and sight.", cost: { wood: 6 }, hp: 220 },
  { kind: "door", name: "Door", desc: "Wall with a door you can open and close.", cost: { wood: 5, scrap: 2 }, hp: 180 },
  { kind: "floor", name: "Floor", desc: "Foundation slab. Walls stand on it.", cost: { wood: 4 }, hp: 160 },
];

export const BUILD_BY_KIND: Record<BuildKind, BuildDef> = {
  campfire: BUILDS[0]!,
  barricade: BUILDS[1]!,
  spikes: BUILDS[2]!,
  crop: BUILDS[3]!,
  wall: BUILDS[4]!,
  door: BUILDS[5]!,
  floor: BUILDS[6]!,
};

/** Structures that occupy a full tile and stop movement. */
export function isSolid(kind: string, st?: Structure): boolean {
  if (kind === "wall") return true;
  if (kind === "door") return !st?.open;
  return false;
}

/** True when a wall/door tile covers this world point. */
export function blockedByStructure(s: GameState, x: number, y: number): boolean {
  const half = TILE / 2 - 1;
  for (const st of s.structures) {
    if (!isSolid(st.kind, st)) continue;
    if (Math.abs(x - st.x) <= half && Math.abs(y - st.y) <= half) return true;
  }
  return false;
}

/** Toggle a door if the player is next to it. Returns the new state. */
export function toggleDoor(s: GameState, st: Structure): boolean | null {
  if (st.kind !== "door") return null;
  const dx = st.x - s.player.x;
  const dy = st.y - s.player.y;
  if (dx * dx + dy * dy > 42 * 42) return null;
  st.open = !st.open;
  s.notices.push(st.open ? "Door opened" : "Door closed");
  return st.open;
}

export function canAfford(s: GameState, kind: BuildKind): boolean {
  const def = BUILD_BY_KIND[kind];
  for (const [id, n] of Object.entries(def.cost)) {
    if ((s.inventory[id] ?? 0) < n) return false;
  }
  return true;
}

export function costString(kind: BuildKind): string {
  return Object.entries(BUILD_BY_KIND[kind].cost)
    .map(([id, n]) => `${n} ${itemName(id).toLowerCase()}`)
    .join(", ");
}

/** The tile in front of the player, snapped to the build grid. */
export function placeSpot(
  s: GameState,
  aimX?: number,
  aimY?: number,
): { x: number; y: number; tx: number; ty: number } {
  const p = s.player;
  let wx = aimX;
  let wy = aimY;
  if (wx === undefined || wy === undefined) {
    const fx = p.dir === 2 ? 1 : p.dir === 3 ? -1 : 0;
    const fy = p.dir === 0 ? 1 : p.dir === 1 ? -1 : 0;
    wx = p.x + fx * TILE;
    wy = p.y + fy * TILE;
  }
  const tx = Math.max(1, Math.min(WORLD_PX / TILE - 2, Math.floor(wx / TILE)));
  const ty = Math.max(1, Math.min(WORLD_PX / TILE - 2, Math.floor(wy / TILE)));
  return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2, tx, ty };
}

export function canPlace(
  s: GameState,
  w: World,
  kind: BuildKind,
  aimX?: number,
  aimY?: number,
): { ok: boolean; reason: string; x: number; y: number; tx: number; ty: number } {
  const spot = placeSpot(s, aimX, aimY);
  const buildable = kind === "wall" || kind === "door" || kind === "floor";
  if (!canAfford(s, kind)) return { ok: false, reason: `Need ${costString(kind)}`, ...spot };
  if (buildable) {
    const t = tileAt(w, spot.tx, spot.ty);
    if (t === G.Water || t === G.Deep) return { ok: false, reason: "Not on water", ...spot };
    if (t === G.Wall) return { ok: false, reason: "Blocked ground", ...spot };
  } else if (blockedAt(w, spot.x, spot.y)) {
    return { ok: false, reason: "Blocked ground", ...spot };
  }
  for (const st of s.structures) {
    if (st.kind === "wall" || st.kind === "door" || st.kind === "floor") {
      const same = Math.abs(st.x - spot.x) < TILE && Math.abs(st.y - spot.y) < TILE;
      if (!same) continue;
      // a floor and one wall piece may share a tile (wall stands on the slab)
      const stackable =
        (st.kind === "floor" && kind !== "floor") ||
        (kind === "floor" && (st.kind === "wall" || st.kind === "door"));
      if (stackable) continue;
      return { ok: false, reason: "Tile already built on", ...spot };
    }
    const dx = st.x - spot.x;
    const dy = st.y - spot.y;
    if (dx * dx + dy * dy < 20 * 20) return { ok: false, reason: "Too close to another structure", ...spot };
  }
  const pdx = spot.x - s.player.x;
  const pdy = spot.y - s.player.y;
  if (pdx * pdx + pdy * pdy < (TILE - 2) * (TILE - 2)) return { ok: false, reason: "Step back", ...spot };
  return { ok: true, reason: "", ...spot };
}

export function build(s: GameState, w: World, kind: BuildKind, aimX?: number, aimY?: number): boolean {
  const check = canPlace(s, w, kind, aimX, aimY);
  if (!check.ok) {
    s.notices.push(check.reason);
    return false;
  }
  const def = BUILD_BY_KIND[kind];
  for (const [id, n] of Object.entries(def.cost)) {
    const have = s.inventory[id] ?? 0;
    if (have - n <= 0) delete s.inventory[id];
    else s.inventory[id] = have - n;
  }
  const id = (s.structures.reduce((m, x) => Math.max(m, x.id), 0) as number) + 1;
  s.structures.push({
    id,
    kind,
    x: check.x,
    y: check.y,
    hp: def.hp,
    fuel: kind === "campfire" ? 100 : 0,
    growth: 0,
    done: false,
    z: 0,
    open: false,
    support: 1,
  });
  gainXp(s, 8);
  s.notices.push(`Built ${def.name.toLowerCase()}`);
  return true;
}

const GATHER: Partial<Record<Prop["kind"], { id: string; min: number; max: number; label: string }>> = {
  tree: { id: "wood", min: 2, max: 4, label: "Chop tree" },
  pine: { id: "wood", min: 2, max: 3, label: "Chop pine" },
  deadTree: { id: "wood", min: 1, max: 2, label: "Break dead tree" },
  log: { id: "wood", min: 2, max: 3, label: "Break log" },
  rock: { id: "scrap", min: 1, max: 2, label: "Mine rock" },
  bush: { id: "berries", min: 1, max: 3, label: "Gather berries" },
  well: { id: "water", min: 2, max: 3, label: "Draw water from well" },
};

export function gatherableAt(s: GameState, w: World): number {
  let best = -1;
  let bestD = 44 * 44;
  for (const i of nearbyPropIndices(w, s.player.x, s.player.y, 44)) {
    const p = w.props[i]!;
    if (!GATHER[p.kind]) continue;
    const until = s.gathered[i] ?? 0;
    if (until > s.ticks) continue;
    const dx = p.x - s.player.x;
    const dy = p.y - s.player.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function gatherLabel(w: World, index: number): string {
  const prop = w.props[index];
  const def = prop ? GATHER[prop.kind] : undefined;
  return def?.label ?? "Gather";
}

export function gather(s: GameState, w: World, index: number): boolean {
  const prop = w.props[index];
  const def = prop ? GATHER[prop.kind] : undefined;
  if (!def || (s.gathered[index] ?? 0) > s.ticks) return false;
  const dx = prop!.x - s.player.x;
  const dy = prop!.y - s.player.y;
  if (dx * dx + dy * dy > 44 * 44) return false;
  const amount = def.min + Math.floor(hash2ish(s.ticks, index, s.seed) * (def.max - def.min + 1));
  const size = itemSize(def.id);
  const room = capacityOf(s.equipment, carryBonus(levelForXp(s.xp))) - carriedSize(s.inventory);
  const fits = size <= 0 ? amount : Math.min(amount, Math.floor(room / size));
  if (fits <= 0) {
    s.notices.push("Bag is full");
    return false;
  }
  s.inventory[def.id] = (s.inventory[def.id] ?? 0) + fits;
  s.gathered[index] = s.ticks + 1800;
  s.notices.push(`+${amount} ${itemName(def.id).toLowerCase()}`);
  return true;
}

function hash2ish(a: number, b: number, seed: number): number {
  let h = Math.imul(a ^ seed, 0x27d4eb2d) ^ Math.imul(b + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function harvestCrop(s: GameState, st: Structure): boolean {
  if (st.kind !== "crop" || st.growth < 1) return false;
  const n = 2 + Math.floor(hash2ish(s.ticks, st.id, s.seed) * 2);
  s.inventory.berries = (s.inventory.berries ?? 0) + n;
  st.growth = 0;
  s.notices.push(`+${n} wild berries`);
  return true;
}

export function nearestStructureKind(s: GameState, kind: BuildKind, radius: number): Structure | null {
  let best: Structure | null = null;
  let bestD = radius * radius;
  for (const st of s.structures) {
    if (st.kind !== kind) continue;
    const d = (st.x - s.player.x) ** 2 + (st.y - s.player.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return best;
}

export function nearestCrop(s: GameState): Structure | null {
  for (const st of s.structures) {
    if (st.kind !== "crop") continue;
    const dx = st.x - s.player.x;
    const dy = st.y - s.player.y;
    if (dx * dx + dy * dy < 40 * 40) return st;
  }
  return null;
}

export function updateStructures(s: GameState, w: World, dt: number): void {
  for (const st of s.structures) {
    if (st.done) continue;
    if (st.kind === "crop") st.growth = Math.min(1, st.growth + dt / 240);
    if (st.kind === "barricade" || st.kind === "wall" || st.kind === "door") {
      const reach = st.kind === "barricade" ? 20 : 15;
      for (const z of s.zombies) {
        if (z.dead) continue;
        const dx = z.x - st.x;
        const dy = z.y - st.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < reach * reach && d2 > 0.01) {
          const d = Math.sqrt(d2);
          z.x = st.x + (dx / d) * reach;
          z.y = st.y + (dy / d) * reach;
          st.hp -= (st.kind === "barricade" ? 5 : 7) * dt;
        }
      }
    }
    if (st.kind === "spikes") {
      for (const z of s.zombies) {
        if (z.dead) continue;
        const dx = z.x - st.x;
        const dy = z.y - st.y;
        if (dx * dx + dy * dy < 15 * 15) {
          z.hp -= 8 * dt;
          z.stagger = Math.max(z.stagger, 0.25);
          if (z.hp <= 0 && !z.dead) {
            z.dead = true;
            z.corpse = 9;
            s.kills += 1;
            s.notices.push("Spikes downed an infected");
          }
          st.hp -= 2 * dt;
        }
      }
    }
  }
  s.structures = s.structures.filter((st) => st.hp > 0);
}
