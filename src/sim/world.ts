import { fbm, hash2 } from "../engine/rng";
import { BIOME, pickBiome } from "./biomes";
import { rollLoot, type ContainerKind, type LootStack, type LootType } from "./loot";

export const TILE = 32;
/** World units moved from the old 16 px grid: multiply absolute px by this. */
export const U = TILE / 16;
export const WORLD_TILES = 1024;
export const WORLD_PX = TILE * WORLD_TILES;
export const MAX_POIS = 80;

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
  Wood: 9,
  Concrete: 10,
  Wall: 11,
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
  | "well"
  | "bench"
  | "bin"
  | "lamp"
  | "crateStack"
  | "sign"
  | "hydrant";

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
  bench: false,
  bin: true,
  lamp: true,
  crateStack: true,
  sign: true,
  hydrant: true,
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
  lootType?: LootType;
  lootTier?: number;
}

export type PoiKind = "camp" | "convoy" | "ruin" | "farm" | "hunt" | "drop" | "town";

export type BuildingKind =
  | "house"
  | "apartment"
  | "cabin"
  | "shop"
  | "pharmacy"
  | "clinic"
  | "police"
  | "school"
  | "church"
  | "cafe"
  | "diner"
  | "hardware"
  | "gunShop"
  | "garage"
  | "warehouse"
  | "barn"
  | "office"
  | "military";

export const BUILDING_NAME: Record<BuildingKind, string> = {
  house: "House",
  apartment: "Apartment",
  cabin: "Cabin",
  shop: "Shop",
  pharmacy: "Pharmacy",
  clinic: "Clinic",
  police: "Police Station",
  school: "School",
  church: "Church",
  cafe: "Cafe",
  diner: "Diner",
  hardware: "Hardware Store",
  gunShop: "Gun Shop",
  garage: "Garage",
  warehouse: "Warehouse",
  barn: "Barn",
  office: "Office",
  military: "Military Post",
};

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  w: number;
  h: number;
  doorX: number;
  doorY: number;
}

export type FurnitureKind =
  | "bed"
  | "fridge"
  | "cooker"
  | "workbench"
  | "table"
  | "shelf"
  | "counter"
  | "wardrobe"
  | "freezer";

export interface Furniture {
  kind: FurnitureKind;
  x: number;
  y: number;
}

/**
 * Rooms are furnished, not empty boxes: some houses have a workbench and a
 * cooker, the shop has a counter, the clinic has beds.
 */
export function buildingFurniture(b: Building, seed = 0): Furniture[] {
  const out: Furniture[] = [];
  const t = (fx: number, fy: number): { x: number; y: number } => ({
    x: (b.x + fx) * TILE,
    y: (b.y + fy) * TILE,
  });
  const roll = hash2(b.x, b.y, seed + 991);
  const put = (kind: FurnitureKind, fx: number, fy: number): void => {
    const p = t(fx, fy);
    out.push({ kind, x: p.x, y: p.y });
  };
  switch (b.kind) {
    case "shop":
      put("counter", 1.9, b.h - 1.7);
      put("shelf", 1.6, 1.6);
      put("shelf", b.w - 2.2, 1.6);
      if (roll > 0.4) put("freezer", b.w - 1.8, 1.6);
      break;
    case "clinic":
    case "pharmacy":
      put("bed", 1.8, 1.7);
      put("bed", b.w - 2.2, 1.7);
      put("shelf", 1.6, b.h - 1.8);
      if (b.kind === "clinic") put("table", b.w / 2, b.h - 2.6);
      break;
    case "house":
    case "apartment":
      put("bed", 1.7, 1.7);
      put("table", b.w / 2, b.h / 2 + 0.4);
      put("wardrobe", b.w - 1.7, 1.7);
      if (roll > 0.35) put("fridge", 1.7, b.h - 1.8);
      if (roll > 0.5) put("cooker", 2.9, b.h - 1.8);
      if (roll > 0.62) put("workbench", b.w - 1.9, b.h - 1.8);
      if (roll < 0.3) put("shelf", b.w - 1.8, b.h / 2);
      break;
    case "cabin":
      put("bed", 1.7, 1.6);
      put("table", b.w / 2, b.h / 2);
      if (roll > 0.3) put("workbench", b.w - 1.9, 1.7);
      break;
    case "police":
      put("counter", b.w / 2, 1.8);
      put("shelf", 1.6, b.h - 1.8);
      put("table", b.w - 2.2, b.h - 2.4);
      break;
    case "school":
      put("table", 1.9, 1.9);
      put("table", b.w / 2, 1.9);
      put("table", b.w - 2.1, 1.9);
      put("shelf", 1.6, b.h - 1.8);
      break;
    default:
      put("shelf", 1.6, 1.6);
      if (roll > 0.5) put("table", b.w / 2, b.h / 2);
      break;
  }
  return out;
}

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
  /**
   * Second collision layer, claimed by the player's own build.
   *
   * `blocked` is baked at generation time from terrain and the map's walls; it
   * is never edited at runtime because clearing a bit could open a hole in a
   * building. Player pieces therefore live in their own count array, and
   * `blockedAt` treats either layer as solid. Counts (not flags) so two pieces
   * can never unblock a tile they share, and so a piece removed after a reload
   * cannot clear anything it did not claim.
   */
  buildBlocks: Uint8Array;
  props: Prop[];
  fires: Prop[];
  soft: Prop[];
  propGrid: number[][];
  containers: Container[];
  pois: Poi[];
  buildings: Building[];
  spawn: { x: number; y: number };
}

export const PROP_CELL_TILES = 4;
const PROP_GRID = Math.ceil(WORLD_TILES / PROP_CELL_TILES);

export function nearbyPropIndices(w: World, x: number, y: number, radius: number): number[] {
  const out: number[] = [];
  const cellPx = TILE * PROP_CELL_TILES;
  const mid = Math.ceil(radius / cellPx);
  const gx = Math.max(0, Math.min(PROP_GRID - 1, Math.floor(x / cellPx)));
  const gy = Math.max(0, Math.min(PROP_GRID - 1, Math.floor(y / cellPx)));
  for (let cy = Math.max(0, gy - mid); cy <= Math.min(PROP_GRID - 1, gy + mid); cy++) {
    for (let cx = Math.max(0, gx - mid); cx <= Math.min(PROP_GRID - 1, gx + mid); cx++) {
      const cell = w.propGrid[cy * PROP_GRID + cx];
      if (!cell) continue;
      for (const i of cell) out.push(i);
    }
  }
  return out;
}

const POI_NAME: Record<PoiKind, string> = {
  camp: "Survivor Camp",
  convoy: "Crashed Convoy",
  ruin: "Old Ruins",
  farm: "Abandoned Farm",
  hunt: "Hunting Camp",
  drop: "Supply Drop",
  town: "Town",
};

const POI_RADIUS: Record<PoiKind, number> = {
  camp: 4,
  convoy: 4,
  ruin: 4,
  farm: 5,
  hunt: 4,
  drop: 3,
  town: 16,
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
  town: [],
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
  return (
    t === G.Grass ||
    t === G.GrassDark ||
    t === G.Dirt ||
    t === G.Sand ||
    t === G.Scree ||
    t === G.Wood ||
    t === G.Concrete
  );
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

  const STEP = 4;
  const GN = Math.ceil(WORLD_TILES / STEP) + 1;
  const elevG = new Float32Array(GN * GN);
  const moistG = new Float32Array(GN * GN);
  const heatG = new Float32Array(GN * GN);
  for (let gy = 0; gy < GN; gy++) {
    for (let gx = 0; gx < GN; gx++) {
      const wx = gx * STEP;
      const wy = gy * STEP;
      const gi = gy * GN + gx;
      elevG[gi] = fbm(wx * 0.012, wy * 0.012, seed);
      moistG[gi] = fbm(wx * 0.021 + 40, wy * 0.021 + 40, seed ^ 0x9e3779b9);
      heatG[gi] = fbm(wx * 0.0065 + 700, wy * 0.0065 + 700, seed ^ 0x5bd1e995);
    }
  }
  const sampleGrid = (g: Float32Array, gx: number, gy: number): number => {
    const fx = gx / STEP;
    const fy = gy / STEP;
    const x0 = Math.min(GN - 1, Math.floor(fx));
    const y0 = Math.min(GN - 1, Math.floor(fy));
    const x1 = Math.min(GN - 1, x0 + 1);
    const y1 = Math.min(GN - 1, y0 + 1);
    const ax = fx - x0;
    const ay = fy - y0;
    const v00 = g[y0 * GN + x0] as number;
    const v10 = g[y0 * GN + x1] as number;
    const v01 = g[y1 * GN + x0] as number;
    const v11 = g[y1 * GN + x1] as number;
    return (v00 * (1 - ax) + v10 * ax) * (1 - ay) + (v01 * (1 - ax) + v11 * ax) * ay;
  };

  for (let y = 0; y < WORLD_TILES; y++) {
    for (let x = 0; x < WORLD_TILES; x++) {
      const i = y * WORLD_TILES + x;
      const e = sampleGrid(elevG, x, y);
      const m = sampleGrid(moistG, x, y);
      const heat = sampleGrid(heatG, x, y);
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
  const buildings: Building[] = [];
  const poiMask = new Uint8Array(WORLD_TILES * WORLD_TILES);
  let nextContainerId = 0;

  const markPoiArea = (tx: number, ty: number, r: number): void => {
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy++) {
      const y = ty + dy;
      if (y < 0 || y >= WORLD_TILES) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const x = tx + dx;
        if (x < 0 || x >= WORLD_TILES) continue;
        poiMask[y * WORLD_TILES + x] = 1;
      }
    }
  };

  const block = (tx: number, ty: number, on: boolean): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    blocked[ty * WORLD_TILES + tx] = on ? 1 : 0;
  };

  const addProp = (kind: PropKind, tx: number, ty: number, v: number): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    props.push({ kind, x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 1, v });
    if (BLOCKING[kind]) block(tx, ty, true);
  };

  const addContainer = (
    kind: ContainerKind,
    tx: number,
    ty: number,
    lootType?: LootType,
    lootTier?: number,
  ): void => {
    if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return;
    const id = nextContainerId++;
    containers.push({
      id,
      kind,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + TILE - 1,
      v: Math.floor(hash2(tx, ty, seed + 300) * 3),
      loot: rollLoot(seed, id, kind, lootType, lootTier),
      looted: false,
      lootType,
      lootTier,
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

    markPoiArea(tx, ty, r + 2);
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

  interface BuildingDef {
    loot: LootType;
    tier: number;
    containers: ContainerKind[];
  }

  const BUILDING_DEFS: Record<BuildingKind, BuildingDef> = {
    house: { loot: "house", tier: 1, containers: ["shelf", "fridge", "crate"] },
    apartment: { loot: "house", tier: 2, containers: ["shelf", "fridge", "locker"] },
    cabin: { loot: "hunting", tier: 1, containers: ["crate", "shelf"] },
    shop: { loot: "food", tier: 1, containers: ["shelf", "crate", "safe"] },
    pharmacy: { loot: "pharmacy", tier: 2, containers: ["shelf", "fridge", "safe"] },
    clinic: { loot: "medical", tier: 2, containers: ["shelf", "locker", "fridge"] },
    police: { loot: "police", tier: 3, containers: ["locker", "safe", "crate"] },
    school: { loot: "school", tier: 1, containers: ["shelf", "locker", "crate"] },
    church: { loot: "church", tier: 1, containers: ["shelf", "crate"] },
    cafe: { loot: "cafe", tier: 1, containers: ["fridge", "shelf", "crate"] },
    diner: { loot: "cafe", tier: 2, containers: ["fridge", "shelf"] },
    hardware: { loot: "hardware", tier: 1, containers: ["shelf", "crate", "barrel"] },
    gunShop: { loot: "police", tier: 3, containers: ["locker", "safe", "crate"] },
    garage: { loot: "garage", tier: 1, containers: ["barrel", "crate", "locker"] },
    warehouse: { loot: "warehouse", tier: 2, containers: ["crate", "crate", "barrel"] },
    barn: { loot: "farm", tier: 1, containers: ["crate", "barrel"] },
    office: { loot: "house", tier: 2, containers: ["shelf", "safe", "locker"] },
    military: { loot: "military", tier: 4, containers: ["locker", "safe", "crate"] },
  };

  const TOWN_KINDS: BuildingKind[] = [
    "house",
    "house",
    "house",
    "apartment",
    "cabin",
    "shop",
    "pharmacy",
    "clinic",
    "police",
    "school",
    "church",
    "cafe",
    "diner",
    "hardware",
    "gunShop",
    "garage",
    "warehouse",
    "barn",
    "office",
    "military",
  ];

  // Two facing rows on the main street plus a back row of smaller houses, so
  // a town reads as blocks and alleys rather than three lonely boxes.
  const TOWN_SLOTS: Array<{ x: number; y: number; w: number; h: number; side: "north" | "south" }> = [
    { x: -13, y: -9, w: 6, h: 5, side: "south" },
    { x: -6, y: -10, w: 7, h: 6, side: "south" },
    { x: 3, y: -8, w: 6, h: 4, side: "south" },
    { x: -12, y: 3, w: 6, h: 5, side: "north" },
    { x: -4, y: 4, w: 7, h: 5, side: "north" },
    { x: 5, y: 3, w: 6, h: 4, side: "north" },
    // back row, north side
    { x: -15, y: -12, w: 5, h: 3, side: "south" },
    { x: -9, y: -12, w: 5, h: 3, side: "south" },
    { x: -3, y: -12, w: 5, h: 3, side: "south" },
    { x: 3, y: -12, w: 5, h: 3, side: "south" },
    { x: 9, y: -12, w: 5, h: 3, side: "south" },
    // back row, south side
    { x: -15, y: 10, w: 5, h: 3, side: "north" },
    { x: -9, y: 10, w: 5, h: 3, side: "north" },
    { x: -3, y: 10, w: 5, h: 3, side: "north" },
    { x: 3, y: 10, w: 5, h: 3, side: "north" },
    { x: 9, y: 10, w: 5, h: 3, side: "north" },
    // east end, so the street does not just stop
    { x: 10, y: -9, w: 5, h: 6, side: "south" },
    { x: 10, y: 4, w: 5, h: 5, side: "north" },
  ];

  const createBuilding = (
    kind: BuildingKind,
    bx: number,
    by: number,
    bw: number,
    bh: number,
    side: "north" | "south",
  ): void => {
    const def = BUILDING_DEFS[kind];
    for (let yy = by; yy < by + bh; yy++) {
      for (let xx = bx; xx < bx + bw; xx++) {
        const i = yy * WORLD_TILES + xx;
        const edge = xx === bx || xx === bx + bw - 1 || yy === by || yy === by + bh - 1;
        if (edge) {
          tiles[i] = G.Wall;
          blocked[i] = 1;
        } else {
          tiles[i] = G.Wood;
          blocked[i] = 0;
        }
      }
    }
    const dx0 = bx + Math.floor(bw / 2) - 1;
    const doorY = side === "south" ? by + bh - 1 : by;
    for (const dx of [0, 1]) {
      const i = doorY * WORLD_TILES + dx0 + dx;
      tiles[i] = G.Wood;
      blocked[i] = 0;
    }
    const spots: Array<[number, number]> = [
      [bx + 1, by + 1],
      [bx + bw - 2, by + 1],
      [bx + 1, by + bh - 2],
      [bx + bw - 2, by + bh - 2],
      [bx + 2, by + bh - 3],
    ];
    const usable = spots.filter(([sx, sy]) => !(sy === doorY && (sx === dx0 || sx === dx0 + 1)));
    const n = Math.min(def.containers.length, 2 + (hash2(bx, by, seed + 507) < 0.5 ? 1 : 0));
    for (let i = 0; i < n && i < usable.length; i++) {
      const [sx, sy] = usable[i]!;
      addContainer(def.containers[i % def.containers.length]!, sx, sy, def.loot, def.tier);
    }
    buildings.push({
      id: buildings.length,
      kind,
      x: bx,
      y: by,
      w: bw,
      h: bh,
      doorX: (dx0 + 1) * TILE,
      doorY: doorY * TILE + TILE / 2,
    });
  };

  const buildTown = (tx: number, ty: number, name: string): void => {
    const b = biome[ty * WORLD_TILES + tx] as number;
    for (let dy = -12; dy <= 12; dy++) {
      for (let dx = -16; dx <= 16; dx++) {
        const x = tx + dx;
        const y = ty + dy;
        if (x < 0 || y < 0 || x >= WORLD_TILES || y >= WORLD_TILES) continue;
        const i = y * WORLD_TILES + x;
        if (isWater(tiles[i] as number)) tiles[i] = G.Dirt;
        else if (tiles[i] !== G.Road) tiles[i] = groundFor(b, x, y, seed);
        blocked[i] = 0;
      }
    }
    for (let x = tx - 15; x <= tx + 15; x++) {
      for (const y of [ty - 1, ty]) {
        const i = y * WORLD_TILES + x;
        tiles[i] = G.Road;
        blocked[i] = 0;
      }
      // paved verges: a street needs pavements, not mud right up to the tarmac
      for (const y of [ty - 2, ty + 1]) {
        const i = y * WORLD_TILES + x;
        if (tiles[i] === G.Road || tiles[i] === G.Wall) continue;
        tiles[i] = G.Concrete;
        blocked[i] = 0;
      }
    }
    for (const slot of TOWN_SLOTS) {
      const kind = TOWN_KINDS[Math.floor(hash2(tx + slot.x, ty + slot.y, seed + 601) * TOWN_KINDS.length)]!;
      createBuilding(kind, tx + slot.x, ty + slot.y, slot.w, slot.h, slot.side);
    }
    addContainer("car", tx - 8, ty + 1);
    addContainer("car", tx + 9, ty);
    addContainer("barrel", tx - 15, ty - 1);
    addContainer("crate", tx + 15, ty);
    addContainer("crate", tx - 2, ty + 2, "generic", 2);
    addContainer("barrel", tx + 3, ty - 2, "generic", 1);
    addProp("well", tx, ty + 1, 0);
    // street furniture along both verges, thickest near the crossing
    for (let k = -14; k <= 14; k++) {
      const x = tx + k;
      const r = hash2(x, ty, seed + 733);
      const near = 1 - Math.min(1, Math.abs(k) / 15);
      if (r > 0.42 + near * 0.3) continue;
      const row = hash2(x, ty + 1, seed + 734) < 0.5 ? ty - 2 : ty + 2;
      const i = row * WORLD_TILES + x;
      if (x < 0 || row < 0 || x >= WORLD_TILES || row >= WORLD_TILES) continue;
      if (tiles[i] === G.Road || tiles[i] === G.Wall || blocked[i] === 1) continue;
      const pick = hash2(x, row, seed + 735);
      const v = Math.floor(hash2(x, row, seed + 736) * 2);
      if (pick < 0.21) addProp("lamp", x, row, 0);
      else if (pick < 0.41) addProp("bin", x, row, v);
      else if (pick < 0.63) addProp("bench", x, row, v);
      else if (pick < 0.77) addProp("crateStack", x, row, v);
      else if (pick < 0.9) addProp("sign", x, row, 0);
      else addProp("hydrant", x, row, 0);
    }
    markPoiArea(tx, ty, POI_RADIUS.town + 2);

    pois.push({
      id: pois.length,
      kind: "town",
      name,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + TILE / 2,
      r: POI_RADIUS.town,
      discovered: false,
    });
  };

  const RURAL_POIS = 56;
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
    if (pois.length >= Math.min(MAX_POIS, RURAL_POIS)) break;
    if (Math.hypot(cand.tx - cx, cand.ty - cy) < 24) continue;
    if (accepted.some((a) => Math.hypot(a.tx - cand.tx, a.ty - cand.ty) < 26)) continue;
    const center = findLand(cand.tx, cand.ty, 20);
    if (!center) continue;
    accepted.push(center);
    const b = biome[center.ty * WORLD_TILES + center.tx] as number;
    const kind = pickPoiKind(b, hash2(center.tx, center.ty, seed + 404));
    buildPoi(center.tx, center.ty, kind);
  }

  const TOWN_ANCHORS: Array<[number, number, string]> = [
    [-250, -210, "Riverside"],
    [275, -185, "Millbrook"],
    [-235, 250, "Ashford"],
    [245, 235, "Greenfield"],
    [35, -330, "Blackpine"],
    [-320, 20, "Fairview"],
  ];
  let townsPlaced = 0;
  const townClear = (tx: number, ty: number, r: number): boolean =>
    !pois.some((p) => Math.hypot(p.x / TILE - tx, p.y / TILE - ty) < r);
  const tryTown = (dx: number, dy: number, name: string, minLand: number, clear: number): boolean => {
    const tx = cx + dx;
    const ty = cy + dy;
    if (tx < 40 || ty < 40 || tx >= WORLD_TILES - 40 || ty >= WORLD_TILES - 40) return false;
    if (!townClear(tx, ty, clear)) return false;
    const center = findLand(tx, ty, 36);
    if (!center) return false;
    let land = 0;
    let total = 0;
    for (let y = center.ty - 12; y <= center.ty + 12; y++) {
      for (let x = center.tx - 16; x <= center.tx + 16; x++) {
        total++;
        if (isLand(tiles[y * WORLD_TILES + x] as number)) land++;
      }
    }
    if (land / total < minLand) return false;
    buildTown(center.tx, center.ty, name);
    townsPlaced++;
    return true;
  };
  // A town is where the run starts, so a world without one is unplayable: try
  // the anchors properly, then once more with a looser coast/clearance test
  // rather than silently handing back an empty map.
  for (const [dx, dy, name] of TOWN_ANCHORS) {
    if (townsPlaced >= 6) break;
    tryTown(dx, dy, name, 0.62, 30);
  }
  if (townsPlaced === 0) {
    for (const [dx, dy, name] of TOWN_ANCHORS) {
      if (tryTown(dx, dy, name, 0.3, 26)) break;
    }
  }

  for (let x = 60; x < WORLD_TILES - 60; x += 41) {
    const ry = roadW(x);
    const lane = hash2(x, 7, seed + 707) < 0.5 ? -3 : 3;
    const ty = Math.max(12, Math.min(WORLD_TILES - 13, ry + lane));
    const i = ty * WORLD_TILES + x;
    if (!isLand(tiles[i] as number) || tiles[i] === G.Sand) continue;
    if (Math.hypot(x - cx, ty - cy) < 30) continue;
    if (pois.some((p) => Math.hypot(p.x / TILE - x, p.y / TILE - ty) < p.r + 2)) continue;
    addContainer("car", x, ty);
  }
  for (let y = 60; y < WORLD_TILES - 60; y += 47) {
    const rx = roadH(y);
    const lane = hash2(y, 9, seed + 909) < 0.5 ? -3 : 3;
    const tx = Math.max(12, Math.min(WORLD_TILES - 13, rx + lane));
    const i = y * WORLD_TILES + tx;
    if (!isLand(tiles[i] as number) || tiles[i] === G.Sand) continue;
    if (Math.hypot(tx - cx, y - cy) < 30) continue;
    if (pois.some((p) => Math.hypot(p.x / TILE - tx, p.y / TILE - y) < p.r + 2)) continue;
    addContainer("car", tx, y);
  }

  const nearPoi = (x: number, y: number): boolean => poiMask[y * WORLD_TILES + x] === 1;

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

  const propGrid: number[][] = Array.from({ length: PROP_GRID * PROP_GRID }, () => []);
  const cellPx = TILE * PROP_CELL_TILES;
  for (let i = 0; i < props.length; i++) {
    const p = props[i]!;
    const gx = Math.max(0, Math.min(PROP_GRID - 1, Math.floor(p.x / cellPx)));
    const gy = Math.max(0, Math.min(PROP_GRID - 1, Math.floor(p.y / cellPx)));
    propGrid[gy * PROP_GRID + gx]!.push(i);
  }
  const fires = props.filter((p) => p.kind === "fire");
  const soft = props.filter((p) => p.kind === "fire" || p.kind === "bush" || p.kind === "flower" || p.kind === "reed");

  const world: World = {
    seed,
    tiles,
    biome,
    blocked,
    buildBlocks: new Uint8Array(blocked.length),
    props,
    fires,
    soft,
    propGrid,
    containers,
    pois,
    buildings,
    spawn: { x: cx * TILE + TILE / 2, y: (cy + 2) * TILE + TILE - 1 },
  };

  // You start in the largest town closest to the map centre, not in a field.
  const towns = pois.filter((p) => p.kind === "town");
  if (towns.length > 0) {
    const home = towns
      .slice()
      .sort((a, b) => Math.hypot(a.x - world.spawn.x, a.y - world.spawn.y) - Math.hypot(b.x - world.spawn.x, b.y - world.spawn.y))[0]!;
    world.spawn = walkableNear(world, home.x, home.y + TILE * 3);
  }
  return world;
}

/** True when the point sits inside a town's safe radius. */
export function inTown(w: World, x: number, y: number, pad = 0): boolean {
  for (const p of w.pois) {
    if (p.kind !== "town") continue;
    const r = p.r * TILE + pad;
    if ((p.x - x) ** 2 + (p.y - y) ** 2 < r * r) return true;
  }
  return false;
}

/** The town whose boundary contains the point, or null. */
export function townOf(w: World, x: number, y: number): Poi | null {
  let best: Poi | null = null;
  let bestD = Infinity;
  for (const p of w.pois) {
    if (p.kind !== "town") continue;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    const r = p.r * TILE;
    if (d < r * r && d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** The spawn town: the one you wake up in. */
export function homeTown(w: World): Poi | null {
  let best: Poi | null = null;
  let bestD = Infinity;
  for (const p of w.pois) {
    if (p.kind !== "town") continue;
    const d = (p.x - w.spawn.x) ** 2 + (p.y - w.spawn.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export function blockedAt(w: World, x: number, y: number): boolean {
  const hw = 5;
  const x0 = Math.floor((x - hw) / TILE);
  const x1 = Math.floor((x + hw) / TILE);
  const y0 = Math.floor((y - 6) / TILE);
  const y1 = Math.floor((y + 2) / TILE);
  if (x0 < 0 || y0 < 0 || x1 >= WORLD_TILES || y1 >= WORLD_TILES) return true;
  const build = w.buildBlocks;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const i = ty * WORLD_TILES + tx;
      if (w.blocked[i] === 1) return true;
      // A player-built wall is as solid as a map wall for pathing, bullets,
      // dogs and cars alike. Guarded so a hand-made World in a probe still works.
      if (build !== undefined && (build[i] ?? 0) > 0) return true;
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
