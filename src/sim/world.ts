import { fbm, hash2 } from "../engine/rng";
import { BIOME, pickBiome } from "./biomes";
import { rollLoot, type ContainerKind, type LootStack } from "./loot";

export const TILE = 16;
export const WORLD_TILES = 320;
export const WORLD_PX = TILE * WORLD_TILES;
export const MAX_POIS = 14;

export const G = {
  Grass: 0,
  GrassDark: 1,
  Dirt: 2,
  Sand: 3,
  Water: 4,
  Deep: 5,
  Rock: 6,
  Road: 7,
  Scree: 8,
} as const;

export type PropKind =
  | "tree"
  | "pine"
  | "rock"
  | "bush"
  | "tent"
  | "fire"
  | "deadTree"
  | "log"
  | "reed"
  | "flower"
  | "hayBale"
  | "fence"
  | "wall"
  | "well";

const BLOCKING: Record<PropKind, boolean> = {
  tree: true,
  pine: true,
  rock: true,
  bush: false,
  tent: true,
  fire: false,
  deadTree: true,
  log: true,
  reed: false,
  flower: false,
  hayBale: true,
  fence: true,
  wall: true,
  well: true,
};

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  v: number;
}

export interface Container {
  id: number;
  kind: ContainerKind;
  x: number;
  y: number;
  v: number;
  loot: LootStack[];
  looted: boolean;
}

export type PoiKind = "camp" | "convoy" | "ruin" | "farm" | "hunt" | "drop";

export interface Poi {
  id: number;
  kind: PoiKind;
  name: string;
  x: number;
  y: number;
  r: number;
  discovered: boolean;
}

export interface World {
  seed: number;
  tiles: Uint8Array;
  biome: Uint8Array;
  blocked: Uint8Array;
  props: Prop[];
  containers: Container[];
  pois: Poi[];
  spawn: { x: number; y: number };
}

const POI_NAME: Record<PoiKind, string> = {
  camp: "Survivor Camp",
  convoy: "Crashed Convoy",
  ruin: "Old Ruins",
  farm: "Abandoned Farm",
  hunt: "Hunting Camp",
  drop: "Supply Drop",
};

const POI_RADIUS: Record<PoiKind, number> = {
  camp: 4,
  convoy: 4,
  ruin: 4,
  farm: 5,
  hunt: 4,
  drop: 3,
};

const POI_PROPS: Partial<Record<PoiKind, Array<[PropKind, number, number]>>> = {
  camp: [
    ["tent", -1, -1],
    ["fire", 1, 0],
  ],
  ruin: [
    ["wall", -2, -1],
    ["wall", 2, -1],
    ["wall", -2, 1],
    ["wall", 2, 1],
  ],
  farm: [
    ["hayBale", -2, -1],
    ["hayBale", 0, -2],
    ["hayBale", 2, -1],
    ["fence", -1, 1],
    ["fence", 0, 1],
    ["fence", 1, 1],
  ],
  hunt: [
    ["tent", -1, -1],
    ["deadTree", -2, 1],
    ["deadTree", 2, 0],
  ],
};

const POI_CONTAINERS: Record<PoiKind, Array<[ContainerKind, number, number]>> = {
  camp: [
    ["crate", 0, 2],
    ["crate", 2, 1],
    ["backpack", -2, 2],
  ],
  convoy: [
    ["car", -2, 0],
    ["car", 1, -1],
    ["crate", 0, 1],
    ["barrel", -1, 2],
  ],
  ruin: [
    ["crate", 2, 0],
    ["locker", 1, 1],
    ["barrel", -1, 0],
  ],
  farm: [
    ["crate", 2, 1],
    ["barrel", -2, 2],
    ["backpack", 0, 2],
  ],
  hunt: [
    ["crate", 1, 1],
    ["backpack", 0, 2],
  ],
  drop: [
    ["crate", -1, 0],
    ["crate", 1, 0],
    ["crate", 0, -1],
    ["barrel", 0, 1],
    ["locker", 0, 2],
  ],
};

export function tileAt(w: World, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return G.Deep;
  return w.tiles[ty * WORLD_TILES + tx] as number;
}

export function biomeAt(w: World, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return BIOME.Meadow;
  return w.biome[ty * WORLD_TILES + tx] as number;
}

function isWater(t: number): boolean {
  return t === G.Water || t === G.Deep;
}

function isLand(t: number): boolean {
  return t === G.Grass || t === G.GrassDark || t === G.Dirt || t === G.Sand || t === G.Scree;
}

function groundFor(biome: number, tx: number, ty: number, seed: number): number {
  const r = hash2(tx, ty, seed + 61);
  switch (biome) {
    case BIOME.Forest:
      return r < 0.15 ? G.Dirt : G.GrassDark;
    case BIOME.Farmland:
      return r < 0.5 ? G.Dirt : G.Grass;
    case BIOME.Marsh:
      return r < 0.55 ? G.Dirt : G.GrassDark;
    case BIOME.Highlands:
      return r < 0.3 ? G.GrassDark : G.Grass;
    case BIOME.Burnt:
      return r < 0.6 ? G.Dirt : G.GrassDark;
    default:
      return r < 0.14 ? G.GrassDark : G.Grass;
  }
}

export function generateWorld(seed: number): World {
  const tiles = new Uint8Array(WORLD_TILES * WORLD_TILES);
  const biome = new Uint8Array(WORLD_TILES * WORLD_TILES);
  const blocked = new Uint8Array(WORLD_TILES * WORLD_TILES);

  const cx = Math.floor(WORLD_TILES / 2);
  const cy = Math.floor(WORLD_TILES / 2);

  for (let y = 0; y < WORLD_TILES; y++) {
    for (let x = 0; x < WORLD_TILES; x++) {
      const i = y * WORLD_TILES + x;
      const e = fbm(x * 0.012, y * 0.012, seed);
      const m = fbm(x * 0.021 + 40, y * 0.021 + 40, seed ^ 0x9e3779b9);
      const heat = fbm(x * 0.0065 + 700, y * 0.0065 + 700, seed ^ 0x5bd1e995);
      const b = pickBiome(e, m, heat);
      biome[i] = b;

      let t: number;
      if (e < 0.3) t = G.Deep;
      else if (e < 0.345) t = G.Water;
      else if (e < 0.385) t = G.Sand;
      else {
        switch (b) {
          case BIOME.Highlands: {
            const hr = hash2(x, y, seed + 2);
            if (e > 0.755) t = G.Rock;
            else if (hr < 0.55) t = G.Scree;
            else t = hr < 0.8 ? G.GrassDark : G.Grass;
            break;
          }
          case BIOME.Forest:
            t = groundFor(b, x, y, seed);
            break;
          case BIOME.Farmland:
            t = groundFor(b, x, y, seed);
            break;
          case BIOME.Marsh:
            t = e < 0.45 && hash2(x, y, seed + 8) < 0.22 ? G.Water : groundFor(b, x, y, seed);
            break;
          default:
            t = groundFor(b, x, y, seed);
        }
      }
      tiles[i] = t;
      if (t === G.Water || t === G.Deep || t === G.Rock) blocked[i] = 1;
    }
  }

  const roadW = (x: number): number => cy + Math.round(20 * Math.sin(x * 0.017) + 8 * Math.sin(x * 0.043 + 1.7));
  const roadH = (y: number): number => cx + Math.round(18 * Math.sin(y * 0.019 + 0.6) + 7 * Math.sin(y * 0.05 + 2.1));

  for (let x = 0; x < WORLD_TILES; x++) {
    const ry = roadW(x);
    for (let d = -2; d <= 2; d++) {
      const y = ry + d;
      if (y < 0 || y >= WORLD_TILES) continue;
      const i = y * WORLD_TILES + x;
      if (!isWater(tiles[i] as number)) {
        tiles[i] = G.Road;
        blocked[i] = 0;
      }
    }
  }
  for (let y = 0; y < WORLD_TILES; y++) {
    const rx = roadH(y);
    for (let d = -2; d <= 2; d++) {
      const x = rx + d;
      if (x < 0 || x >= WORLD_TILES) continue;
      const i = y * WORLD_TILES + x;
      if (!isWater(tiles[i] as number)) {
        tiles[i] = G.Road;
        blocked[i] = 0;
      }
    }
  }

  for (let y = cy - 8; y <= cy + 8; y++) {
    for (let x = cx - 9; x <= cx + 9; x++) {
      if (x < 0 || y < 0 || x >= WORLD_TILES || y >= WORLD_TILES) continue;
      const i = y * WORLD_TILES + x;
      if (isWater(tiles[i] as number)) tiles[i] = G.Sand;
      else if (tiles[i] !== G.Road) tiles[i] = G.Grass;
      blocked[i] = 0;
      biome[i] = BIOME.Meadow;
    }
  }

  const props: Prop[] = [];
  const containers: Container[] = [];
  const pois: Poi[] = [];
  let nextContainerId = 0;

  const block = (tx: number, ty: number, on: boolean): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    blocked[ty * WORLD_TILES + tx] = on ? 1 : 0;
  };

  const addProp = (kind: PropKind, tx: number, ty: number, v: number): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    props.push({ kind, x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 1, v });
    if (BLOCKING[kind]) block(tx, ty, true);
  };

  const addContainer = (kind: ContainerKind, tx: number, ty: number): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    const id = nextContainerId++;
    containers.push({
      id,
      kind,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + TILE - 1,
      v: Math.floor(hash2(tx, ty, seed + 300) * 3),
      loot: rollLoot(seed, id, kind),
      looted: false,
    });
    block(tx, ty, true);
    if (kind === "car") {
      block(tx - 1, ty, true);
      block(tx + 1, ty, true);
    }
  };

  addProp("tent", cx - 3, cy - 2, 0);
  addProp("fire", cx, cy, 0);
  addContainer("crate", cx + 2, cy - 3);
  addContainer("crate", cx + 3, cy - 2);
  addContainer("backpack", cx - 3, cy + 2);

  const pickPoiKind = (b: number, r: number): PoiKind => {
    switch (b) {
      case BIOME.Forest:
        return r < 0.55 ? "hunt" : "camp";
      case BIOME.Farmland:
        return r < 0.62 ? "farm" : "convoy";
      case BIOME.Highlands:
        return r < 0.5 ? "ruin" : "camp";
      case BIOME.Marsh:
        return r < 0.5 ? "ruin" : "hunt";
      case BIOME.Burnt:
        return r < 0.55 ? "ruin" : "convoy";
      default:
        return r < 0.34 ? "camp" : r < 0.67 ? "convoy" : "drop";
    }
  };

  const findLand = (tx: number, ty: number, maxR: number): { tx: number; ty: number } | null => {
    for (let rad = 0; rad <= maxR; rad++) {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          const x = tx + dx;
          const y = ty + dy;
          if (x < 12 || y < 12 || x >= WORLD_TILES - 12 || y >= WORLD_TILES - 12) continue;
          const i = y * WORLD_TILES + x;
          if (isLand(tiles[i] as number) && blocked[i] === 0) return { tx: x, ty: y };
        }
      }
    }
    return null;
  };

  const buildPoi = (tx: number, ty: number, kind: PoiKind): void => {
    const r = POI_RADIUS[kind];
    const b = biome[ty * WORLD_TILES + tx] as number;
    for (let dy = -r - 1; dy <= r + 1; dy++) {
      for (let dx = -r - 1; dx <= r + 1; dx++) {
        if (dx * dx + dy * dy > (r + 1) * (r + 1)) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (x < 0 || y < 0 || x >= WORLD_TILES || y >= WORLD_TILES) continue;
        const i = y * WORLD_TILES + x;
        if (tiles[i] !== G.Road) tiles[i] = groundFor(b, x, y, seed);
        blocked[i] = 0;
      }
    }

    for (const [propKind, dx, dy] of POI_PROPS[kind] ?? []) {
      addProp(propKind, tx + dx, ty + dy, Math.floor(hash2(tx + dx, ty + dy, seed + 41) * 3));
    }
    for (const [cKind, dx, dy] of POI_CONTAINERS[kind]) {
      addContainer(cKind, tx + dx, ty + dy);
    }

    const sameKind = pois.filter((p) => p.kind === kind).length;
    const name = sameKind === 0 ? POI_NAME[kind] : `${POI_NAME[kind]} ${sameKind + 1}`;
    pois.push({
      id: pois.length,
      kind,
      name,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + TILE / 2,
      r,
      discovered: false,
    });
  };

  const CELL = 64;
  const candidates: Array<{ tx: number; ty: number; order: number }> = [];
  for (let gy = 0; gy * CELL < WORLD_TILES; gy++) {
    for (let gx = 0; gx * CELL < WORLD_TILES; gx++) {
      const jx = hash2(gx, gy, seed + 101) - 0.5;
      const jy = hash2(gx, gy, seed + 202) - 0.5;
      candidates.push({
        tx: Math.round((gx + 0.5) * CELL + jx * 30),
        ty: Math.round((gy + 0.5) * CELL + jy * 30),
        order: hash2(gx, gy, seed + 303),
      });
    }
  }
  candidates.sort((a, b) => a.order - b.order);

  const accepted: Array<{ tx: number; ty: number }> = [];
  for (const cand of candidates) {
    if (pois.length >= MAX_POIS) break;
    if (Math.hypot(cand.tx - cx, cand.ty - cy) < 24) continue;
    if (accepted.some((a) => Math.hypot(a.tx - cand.tx, a.ty - cand.ty) < 26)) continue;
    const center = findLand(cand.tx, cand.ty, 14);
    if (!center) continue;
    accepted.push(center);
    const b = biome[center.ty * WORLD_TILES + center.tx] as number;
    const kind = pickPoiKind(b, hash2(center.tx, center.ty, seed + 404));
    buildPoi(center.tx, center.ty, kind);
  }

  const nearPoi = (x: number, y: number): boolean => {
    for (const p of pois) {
      const px = Math.floor(p.x / TILE);
      const py = Math.floor(p.y / TILE);
      const rr = p.r + 2;
      const dx = x - px;
      const dy = y - py;
      if (dx * dx + dy * dy <= rr * rr) return true;
    }
    return false;
  };

  for (let y = 2; y < WORLD_TILES - 2; y++) {
    for (let x = 2; x < WORLD_TILES - 2; x++) {
      const i = y * WORLD_TILES + x;
      const t = tiles[i] as number;
      if (!isLand(t) || t === G.Sand) continue;
      if (blocked[i] === 1) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < 13 * 13) continue;
      if (nearPoi(x, y)) continue;

      const b = biome[i] as number;
      const r = hash2(x, y, seed + 31);
      const v = Math.floor(hash2(x, y, seed + 3) * 3);

      switch (b) {
        case BIOME.Forest: {
          const dense = fbm(x * 0.028 + 90, y * 0.028 + 90, seed ^ 0x51ed270b) > 0.48;
          if (dense && r < 0.18) addProp("tree", x, y, v);
          else if (r > 0.986) addProp("deadTree", x, y, v);
          else if (r > 0.962) addProp("log", x, y, v);
          else if (r < 0.03) addProp("bush", x, y, v);
          break;
        }
        case BIOME.Marsh:
          if (r < 0.09) addProp("reed", x, y, Math.floor(r * 100) % 3);
          else if (r < 0.115) addProp("deadTree", x, y, v);
          else if (r < 0.13) addProp("bush", x, y, v);
          break;
        case BIOME.Highlands:
          if (r < 0.05) addProp("rock", x, y, Math.floor(hash2(x, y, seed + 5) * 2));
          else if (r < 0.062) addProp("pine", x, y, v);
          else if (r < 0.072) addProp("deadTree", x, y, v);
          break;
        case BIOME.Burnt:
          if (r < 0.075) addProp("deadTree", x, y, v);
          else if (r < 0.12) addProp("rock", x, y, Math.floor(hash2(x, y, seed + 5) * 2));
          else if (r < 0.15) addProp("log", x, y, v);
          else if (r < 0.175) addProp("bush", x, y, v);
          break;
        case BIOME.Farmland:
          if (r < 0.012) addProp("tree", x, y, v);
          else if (r < 0.03) addProp("bush", x, y, v);
          else if (r < 0.036) addProp("hayBale", x, y, v);
          else if (r < 0.044) addProp("fence", x, y, v);
          break;
        default:
          if (r < 0.018) addProp("tree", x, y, v);
          else if (r < 0.05) addProp("bush", x, y, v);
          else if (r < 0.09) addProp("flower", x, y, Math.floor(hash2(x, y, seed + 9) * 3));
          else if (r < 0.096) addProp("rock", x, y, Math.floor(hash2(x, y, seed + 5) * 2));
      }
    }
  }

  props.sort((a, b) => a.y - b.y || a.x - b.x);
  containers.sort((a, b) => a.y - b.y || a.x - b.x);

  return {
    seed,
    tiles,
    biome,
    blocked,
    props,
    containers,
    pois,
    spawn: { x: cx * TILE + TILE / 2, y: (cy + 2) * TILE + TILE - 1 },
  };
}

export function blockedAt(w: World, x: number, y: number): boolean {
  const hw = 5;
  const x0 = Math.floor((x - hw) / TILE);
  const x1 = Math.floor((x + hw) / TILE);
  const y0 = Math.floor((y - 6) / TILE);
  const y1 = Math.floor((y + 2) / TILE);
  if (x0 < 0 || y0 < 0 || x1 >= WORLD_TILES || y1 >= WORLD_TILES) return true;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (w.blocked[ty * WORLD_TILES + tx] === 1) return true;
    }
  }
  return false;
}

export function walkableNear(w: World, x: number, y: number): { x: number; y: number } {
  if (!blockedAt(w, x, y)) return { x, y };
  for (let r = 1; r <= 14; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = x + dx * TILE;
        const ny = y + dy * TILE;
        if (nx < 8 || ny < 8 || nx > WORLD_PX - 8 || ny > WORLD_PX - 2) continue;
        if (!blockedAt(w, nx, ny)) return { x: nx, y: ny };
      }
    }
  }
  return { x: w.spawn.x, y: w.spawn.y };
}

export function tilesHash(w: World): number {
  let h = 2166136261;
  for (let i = 0; i < w.tiles.length; i++) {
    h ^= w.tiles[i] as number;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function biomeHash(w: World): number {
  let h = 2166136261;
  for (let i = 0; i < w.biome.length; i++) {
    h ^= w.biome[i] as number;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
