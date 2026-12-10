import { G, blockedAt, nearbyPropIndices, TILE, WORLD_PX, WORLD_TILES, tileAt, type Prop, type World } from "./world";
import type { GameState, Structure } from "./sim";
import { itemName, type LootStack } from "./loot";
import { carryBonus, gainXp, levelForXp } from "./progression";
import { capacityOf, carriedSize, itemSize } from "./equipment";

export type BuildKind =
  | "campfire"
  | "barricade"
  | "spikes"
  | "crop"
  | "wall"
  | "door"
  | "floor"
  | "stairs"
  | "bench"
  | "crate";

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
  { kind: "stairs", name: "Stairs", desc: "Walk on to reach an upper floor.", cost: { wood: 6, scrap: 2 }, hp: 150 },
  { kind: "bench", name: "Workbench", desc: "Stand at it to craft tools, ammo and gear.", cost: { wood: 8, scrap: 4 }, hp: 120 },
  { kind: "crate", name: "Storage Crate", desc: "A lidded box: store what your bag cannot hold.", cost: { wood: 6, scrap: 3 }, hp: 100 },
];

export const BUILD_BY_KIND: Record<BuildKind, BuildDef> = {
  campfire: BUILDS[0]!,
  barricade: BUILDS[1]!,
  spikes: BUILDS[2]!,
  crop: BUILDS[3]!,
  wall: BUILDS[4]!,
  door: BUILDS[5]!,
  floor: BUILDS[6]!,
  stairs: BUILDS[7]!,
  bench: BUILDS[8]!,
  crate: BUILDS[9]!,
};

/** Structures that occupy a full tile and stop movement. */
export function isSolid(kind: string, st?: Structure): boolean {
  if (kind === "wall") return true;
  if (kind === "door") return !st?.open;
  return false;
}

/**
 * Pieces that claim their tile in the world's collision layer.
 *
 * Barricades are deliberately left out: they use their own radial push in
 * `step()` and the infected must be able to stand at 20 px to bite them down.
 * Making a barricade a hard tile would keep the infected 21 px away and the
 * barricade could never be destroyed, which would be a silent difficulty nerf.
 */
export function blocksWorld(kind: string, st?: Structure): boolean {
  if (kind === "wall" || kind === "crate") return true;
  if (kind === "door") return !st?.open;
  return false;
}

/** Footprint in tiles, centred on the structure's position. */
export function footprintOf(kind: BuildKind): { w: number; h: number } {
  // Every piece is one tile for now. Kept as a function so a wider piece (a
  // 2x1 gate, say) only has to change here and in `stampStructure`.
  void kind;
  return { w: 1, h: 1 };
}

const tileIndex = (tx: number, ty: number): number => ty * WORLD_TILES + tx;

/**
 * Claim (+1) or release (-1) the tiles a structure covers.
 *
 * Counts, not flags: two pieces may never share a tile today, but a released
 * piece must never open a hole it did not create, and a count makes that
 * impossible by construction. Out-of-bounds tiles are ignored (the build
 * validator already keeps pieces inside the map).
 */
export function stampStructure(w: World, st: Structure, delta: 1 | -1): void {
  if (!blocksWorld(st.kind, st)) return;
  const fp = footprintOf(st.kind as BuildKind);
  const tx0 = Math.floor((st.x - (fp.w * TILE) / 2) / TILE);
  const ty0 = Math.floor((st.y - (fp.h * TILE) / 2) / TILE);
  for (let ty = ty0; ty < ty0 + fp.h; ty++) {
    for (let tx = tx0; tx < tx0 + fp.w; tx++) {
      if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) continue;
      const i = tileIndex(tx, ty);
      const cur = w.buildBlocks[i] ?? 0;
      w.buildBlocks[i] = Math.max(0, Math.min(255, cur + delta));
    }
  }
}

/**
 * Rebuild the whole build layer from `state.structures`.
 *
 * Called after a load, when the structures come back from JSON and the world
 * has just been regenerated: without this, a reloaded fort would be walkable
 * through and the save would be a lie.
 */
export function refreshBlocking(s: GameState, w: World): void {
  w.buildBlocks.fill(0);
  for (const st of s.structures) stampStructure(w, st, 1);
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
export function toggleDoor(s: GameState, w: World, st: Structure): boolean | null {
  if (st.kind !== "door") return null;
  const dx = st.x - s.player.x;
  const dy = st.y - s.player.y;
  if (dx * dx + dy * dy > 42 * 42) return null;
  // Release the tile first, flip, then claim it again only if the door is now
  // shut. Doing it around the flip keeps the count honest without a full
  // rebuild of the layer on every door the player touches.
  stampStructure(w, st, -1);
  st.open = !st.open;
  stampStructure(w, st, 1);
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

const zOf = (st: Structure): number => st.z ?? 0;
const onTile = (st: Structure, spot: { x: number; y: number }): boolean =>
  Math.abs(st.x - spot.x) < TILE / 2 && Math.abs(st.y - spot.y) < TILE / 2;
const besideTile = (st: Structure, spot: { x: number; y: number }): boolean => {
  const dx = Math.abs(st.x - spot.x);
  const dy = Math.abs(st.y - spot.y);
  return dx < TILE * 1.5 && dy < TILE * 1.5 && !onTile(st, spot);
};

/** A floor on the storey below, if any. */
function floorBelow(s: GameState, spot: { x: number; y: number }, level: number): boolean {
  return s.structures.some((st) => st.kind === "floor" && zOf(st) === level - 1 && onTile(st, spot));
}

/** The solid piece (wall/door) covering a point on a given storey. */
export function solidPieceAt(s: GameState, x: number, y: number, level: number): Structure | null {
  for (const st of s.structures) {
    if (zOf(st) !== level) continue;
    if (!(st.kind === "wall" || (st.kind === "door" && !st.open))) continue;
    if (Math.abs(x - st.x) <= TILE / 2 && Math.abs(y - st.y) <= TILE / 2) return st;
  }
  return null;
}

/** A load-bearing floor covering a point on a given storey. */
export function floorAtLevel(s: GameState, x: number, y: number, level: number): Structure | null {
  for (const st of s.structures) {
    if (st.kind !== "floor" || zOf(st) !== level || st.support === 0) continue;
    if (Math.abs(x - st.x) <= TILE / 2 && Math.abs(y - st.y) <= TILE / 2) return st;
  }
  return null;
}

export function stairsAt(s: GameState, x: number, y: number): Structure | null {
  for (const st of s.structures) {
    if (st.kind !== "stairs" || zOf(st) !== 0) continue;
    if (Math.abs(x - st.x) <= TILE / 2 && Math.abs(y - st.y) <= TILE / 2) return st;
  }
  return null;
}

/** Can the player stand at this point on this storey? */
export function canStand(s: GameState, x: number, y: number, level: number): boolean {
  if (solidPieceAt(s, x, y, level)) return false;
  if (level === 0) return true;
  return floorAtLevel(s, x, y, level) !== null;
}

/** A wall upstairs stands on a floor of the same storey. */
function slabHere(s: GameState, spot: { x: number; y: number }, level: number): boolean {
  return s.structures.some((st) => st.kind === "floor" && zOf(st) === level && onTile(st, spot));
}

/** An upper floor needs a wall under it, or a neighbouring floor to extend from. */
function upperFloorAnchor(s: GameState, spot: { x: number; y: number }, level: number): boolean {
  const wallUnder = s.structures.some(
    (st) => (st.kind === "wall" || st.kind === "door") && zOf(st) === level - 1 && onTile(st, spot),
  );
  const neighbour = s.structures.some(
    (st) => (st.kind === "floor" || st.kind === "wall") && zOf(st) === level && besideTile(st, spot),
  );
  return wallUnder || neighbour;
}

/**
 * Recompute which upper pieces are held up. Ground pieces are always held.
 * Floors hold each other in chains, walls need a floor on the same tile.
 */
export function updateSupport(s: GameState): void {
  const upper = s.structures.filter((st) => zOf(st) > 0);
  for (const st of s.structures) if (zOf(st) === 0) st.support = 1;
  if (upper.length === 0) return;
  const supported = new Set<number>();
  for (const st of upper) {
    if (st.kind !== "floor") continue;
    const wallUnder = s.structures.some(
      (o) => zOf(o) === zOf(st) - 1 && (o.kind === "wall" || o.kind === "door") && onTile(o, st),
    );
    if (wallUnder) supported.add(st.id);
  }
  for (let pass = 0; pass < 64; pass++) {
    let grew = false;
    for (const st of upper) {
      if (supported.has(st.id)) continue;
      if (st.kind === "floor") {
        const chain = upper.some((o) => supported.has(o.id) && (o.kind === "floor" || o.kind === "wall") && besideTile(o, st));
        if (chain) {
          supported.add(st.id);
          grew = true;
        }
      } else {
        const slab = upper.some((o) => supported.has(o.id) && o.kind === "floor" && onTile(o, st));
        if (slab) {
          supported.add(st.id);
          grew = true;
        }
      }
    }
    if (!grew) break;
  }
  for (const st of upper) st.support = supported.has(st.id) ? 1 : 0;
}

/** Patch a damaged structure with 2 wood. */
export function repairStructure(s: GameState, st: Structure): boolean {
  const def = BUILD_BY_KIND[st.kind as BuildKind];
  const max = def?.hp ?? 100;
  if (st.hp >= max) {
    s.notices.push("Nothing to repair");
    return false;
  }
  if ((s.inventory.wood ?? 0) < 2) {
    s.notices.push("Need 2 wood to repair");
    return false;
  }
  const have = s.inventory.wood ?? 0;
  if (have - 2 <= 0) delete s.inventory.wood;
  else s.inventory.wood = have - 2;
  st.hp = Math.min(max, st.hp + Math.round(max * 0.35));
  s.notices.push(`Repaired to ${Math.round(st.hp)}/${max}`);
  return true;
}

export function canPlace(
  s: GameState,
  w: World,
  kind: BuildKind,
  aimX?: number,
  aimY?: number,
  level = 0,
): { ok: boolean; reason: string; x: number; y: number; tx: number; ty: number } {
  const spot = placeSpot(s, aimX, aimY);
  const buildable = kind === "wall" || kind === "door" || kind === "floor" || kind === "stairs";
  if (kind === "stairs") level = 0;
  if (!canAfford(s, kind)) return { ok: false, reason: `Need ${costString(kind)}`, ...spot };
  if (kind === "stairs" && !floorAtLevel(s, spot.x, spot.y, 1)) {
    return { ok: false, reason: "Needs an upper floor above", ...spot };
  }
  if (buildable && level > 0) {
    if (kind === "floor") {
      if (!upperFloorAnchor(s, spot, level)) return { ok: false, reason: "Needs a wall or floor below", ...spot };
    } else if (!slabHere(s, spot, level)) {
      return { ok: false, reason: "Needs a floor under it", ...spot };
    }
  }
  if (buildable && level === 0) {
    const t = tileAt(w, spot.tx, spot.ty);
    if (t === G.Water || t === G.Deep) return { ok: false, reason: "Not on water", ...spot };
    if (t === G.Wall) return { ok: false, reason: "Blocked ground", ...spot };
  } else if (!buildable && blockedAt(w, spot.x, spot.y)) {
    // Ground-level furniture needs open ground. An upper-storey piece is held
    // up by its slab, and that slab shares a tile with the wall below it, so
    // testing the collision layer upstairs would forbid building at all.
    return { ok: false, reason: "Blocked ground", ...spot };
  }
  for (const st of s.structures) {
    if (st.kind === "wall" || st.kind === "door" || st.kind === "floor") {
      if ((st.z ?? 0) !== level) continue;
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
  const d2 = pdx * pdx + pdy * pdy;
  if (level > 0) {
    if (d2 > 56 * 56) return { ok: false, reason: "Too far up", ...spot };
  } else if (d2 < (TILE - 2) * (TILE - 2)) {
    return { ok: false, reason: "Step back", ...spot };
  }
  return { ok: true, reason: "", ...spot };
}

export function build(
  s: GameState,
  w: World,
  kind: BuildKind,
  aimX?: number,
  aimY?: number,
  level = 0,
): boolean {
  const check = canPlace(s, w, kind, aimX, aimY, kind === "stairs" ? 0 : level);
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
  const piece: Structure = {
    id,
    kind,
    x: check.x,
    y: check.y,
    hp: def.hp,
    fuel: kind === "campfire" ? 100 : 0,
    growth: 0,
    done: false,
    z: kind === "stairs" ? 0 : level,
    open: false,
    support: 1,
    noSupportT: 0,
    contents: kind === "crate" ? [] : undefined,
  };
  s.structures.push(piece);
  // Claim the tile in the world collision layer: zombies path around it,
  // bullets stop at it, cars bump into it, and the player cannot walk through.
  stampStructure(w, piece, 1);
  if (level > 0) updateSupport(s);
  gainXp(s, 8);
  s.notices.push(`Built ${def.name.toLowerCase()}`);
  return true;
}

/**
 * Part of the build cost recovered when a piece is torn down.
 *
 * Half, rounded down, so a piece is always a net loss: building and removing
 * must never be a way to duplicate materials. A 6-wood wall returns 3.
 */
export const DISMANTLE_REFUND = 0.5;

/**
 * Take a piece of your own build apart and recover part of its cost.
 *
 * Idempotent by construction: the piece is looked up in `state.structures`,
 * and a piece that is not there returns false without paying anything. That
 * matters because the UI can fire twice (key repeat, a stale list) and because
 * a double refund would be free wood.
 *
 * A crate with anything inside refuses to come apart — otherwise its contents
 * would have to be conjured onto the ground or into the bag in the middle of
 * a fight, and one of those two always loses items.
 */
export function dismantle(s: GameState, w: World, target: Structure | number): boolean {
  const st = typeof target === "number" ? s.structures.find((x) => x.id === target) ?? null : target;
  if (!st) return false;
  const def = BUILD_BY_KIND[st.kind as BuildKind];
  if (!def) return false;
  const idx = s.structures.indexOf(st);
  if (idx < 0) return false;
  if (st.contents !== undefined && st.contents.length > 0) {
    s.notices.push("Empty the crate before you tear it down");
    return false;
  }
  s.structures.splice(idx, 1);
  stampStructure(w, st, -1);
  updateSupport(s);
  const back: string[] = [];
  for (const [id, n] of Object.entries(def.cost)) {
    const refund = Math.floor(n * DISMANTLE_REFUND);
    if (refund <= 0) continue;
    s.inventory[id] = (s.inventory[id] ?? 0) + refund;
    back.push(`${refund}x ${itemName(id).toLowerCase()}`);
  }
  s.notices.push(
    back.length > 0
      ? `Tore down the ${def.name.toLowerCase()}: ${back.join(", ")} back`
      : `Tore down the ${def.name.toLowerCase()}`,
  );
  return true;
}

/** Closest piece of your own build you could tear down. */
export function nearestStructure(s: GameState, radius: number): Structure | null {
  let best: Structure | null = null;
  let bestD = radius * radius;
  for (const st of s.structures) {
    if (!BUILD_BY_KIND[st.kind as BuildKind]) continue;
    const d = (st.x - s.player.x) ** 2 + (st.y - s.player.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return best;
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

export function structureMaxHp(st: Structure): number {
  const def = BUILD_BY_KIND[st.kind as BuildKind];
  return def?.hp ?? 120;
}

/** Closest damaged piece of the player's own build, for the repair prompt. */
export function nearestHurtStructure(s: GameState, radius: number): Structure | null {
  let best: Structure | null = null;
  let bestD = radius * radius;
  for (const st of s.structures) {
    const max = structureMaxHp(st);
    if (st.hp >= max * 0.98) continue;
    const d = (st.x - s.player.x) ** 2 + (st.y - s.player.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return best;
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
          // infected bash harder when the player is hiding behind the piece
          const px = s.player.x - st.x;
          const py = s.player.y - st.y;
          const behind = px * dx + py * dy < 0 && px * px + py * py < 90 * 90;
          const bite = st.kind === "barricade" ? 5 : behind ? 14 : 8;
          st.hp -= bite * dt;
          if (behind && s.particles.length < 150 && s.ticks % 18 === 0) {
            s.particles.push({
              x: st.x + (Math.random() - 0.5) * 8,
              y: st.y,
              vx: 0,
              vy: -8,
              life: 0.45,
              max: 0.45,
              size: 1,
              kind: "dust",
            });
          }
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
  const broken = s.structures.some((st) => st.hp <= 0);
  if (broken) {
    // A destroyed piece must release its tile, or the world keeps a ghost wall.
    for (const st of s.structures) if (st.hp <= 0) stampStructure(w, st, -1);
    s.structures = s.structures.filter((st) => st.hp > 0);
  }

  // upper storeys only stand while something holds them up
  if (broken || s.ticks % 20 === 0) updateSupport(s);
  const falling: Structure[] = [];
  for (const st of s.structures) {
    if (zOf(st) === 0) continue;
    if (st.support === 1) {
      st.noSupportT = 0;
      continue;
    }
    st.noSupportT = (st.noSupportT ?? 0) + dt;
    if ((st.noSupportT ?? 0) > 4) falling.push(st);
  }
  if (falling.length) {
    for (const st of falling) {
      stampStructure(w, st, -1);
      s.notices.push("A floor gave way");
      for (let i = 0; i < 5 && s.particles.length < 160; i++) {
        s.particles.push({
          x: st.x + (i - 2) * 3,
          y: st.y,
          vx: (i - 2) * 4,
          vy: -6,
          life: 0.7,
          max: 0.7,
          size: 2,
          kind: "dust",
        });
      }
    }
    s.structures = s.structures.filter((st) => !falling.includes(st));
    updateSupport(s);
  }

  if (broken) {
    s.structures = s.structures.filter((st) => st.hp > 0);
    updateSupport(s);
  }
}
