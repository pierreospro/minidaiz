import { fbm, hash2 } from "../engine/rng";

export const TILE = 16;
export const WORLD_TILES = 320;
export const WORLD_PX = TILE * WORLD_TILES;

export const G = {
  Grass: 0,
  GrassDark: 1,
  Dirt: 2,
  Sand: 3,
  Water: 4,
  Deep: 5,
  Rock: 6,
  Road: 7,
} as const;

export type PropKind = "tree" | "rock" | "bush" | "tent" | "fire" | "crate";

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  v: number;
}

export interface World {
  seed: number;
  tiles: Uint8Array;
  blocked: Uint8Array;
  props: Prop[];
  spawn: { x: number; y: number };
}

export function tileAt(w: World, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= WORLD_TILES || ty >= WORLD_TILES) return G.Deep;
  return w.tiles[ty * WORLD_TILES + tx] as number;
}

function isWater(t: number): boolean {
  return t === G.Water || t === G.Deep;
}

export function generateWorld(seed: number): World {
  const tiles = new Uint8Array(WORLD_TILES * WORLD_TILES);
  const blocked = new Uint8Array(WORLD_TILES * WORLD_TILES);
  const props: Prop[] = [];

  const cx = Math.floor(WORLD_TILES / 2);
  const cy = Math.floor(WORLD_TILES / 2);

  for (let y = 0; y < WORLD_TILES; y++) {
    for (let x = 0; x < WORLD_TILES; x++) {
      const e = fbm(x * 0.012, y * 0.012, seed);
      const m = fbm(x * 0.021 + 40, y * 0.021 + 40, seed ^ 0x9e3779b9);
      let t: number;
      if (e < 0.305) t = G.Deep;
      else if (e < 0.345) t = G.Water;
      else if (e < 0.385) t = G.Sand;
      else if (e > 0.79) t = G.Rock;
      else if (m < 0.44) t = G.Dirt;
      else t = hash2(x, y, seed + 7) < 0.14 ? G.GrassDark : G.Grass;
      tiles[y * WORLD_TILES + x] = t;
      if (t === G.Water || t === G.Deep || t === G.Rock) blocked[y * WORLD_TILES + x] = 1;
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

  for (let y = cy - 6; y <= cy + 6; y++) {
    for (let x = cx - 7; x <= cx + 7; x++) {
      if (x < 0 || y < 0 || x >= WORLD_TILES || y >= WORLD_TILES) continue;
      const i = y * WORLD_TILES + x;
      if (isWater(tiles[i] as number)) tiles[i] = G.Sand;
      else if (tiles[i] !== G.Road) tiles[i] = G.Grass;
      blocked[i] = 0;
    }
  }

  const addProp = (kind: PropKind, tx: number, ty: number, v: number): void => {
    props.push({ kind, x: tx * TILE + TILE / 2, y: ty * TILE + TILE - 1, v });
    const i = ty * WORLD_TILES + tx;
    if (tx >= 0 && ty >= 0 && tx < WORLD_TILES && ty < WORLD_TILES) blocked[i] = 1;
  };

  addProp("tent", cx - 3, cy - 2, 0);
  addProp("crate", cx + 2, cy - 3, 0);
  addProp("crate", cx + 3, cy - 2, 1);
  addProp("fire", cx, cy, 0);

  for (let y = 2; y < WORLD_TILES - 2; y++) {
    for (let x = 2; x < WORLD_TILES - 2; x++) {
      const i = y * WORLD_TILES + x;
      const t = tiles[i] as number;
      if (t !== G.Grass && t !== G.GrassDark) continue;
      const dx = x - cx;
      const dy = y - cy;
      const nearCamp = dx * dx + dy * dy < 13 * 13;
      const r = hash2(x, y, seed + 31);
      const forest = fbm(x * 0.028 + 90, y * 0.028 + 90, seed ^ 0x51ed270b);
      if (!nearCamp && forest > 0.54 && r < 0.26) {
        addProp("tree", x, y, Math.floor(hash2(x, y, seed + 3) * 3));
      } else if (!nearCamp && r < 0.012) {
        addProp("rock", x, y, Math.floor(hash2(x, y, seed + 5) * 2));
      } else if (!nearCamp && r > 0.988) {
        props.push({ kind: "bush", x: x * TILE + TILE / 2, y: y * TILE + TILE - 1, v: Math.floor(hash2(x, y, seed + 9) * 2) });
      }
    }
  }

  props.sort((a, b) => a.y - b.y || a.x - b.x);

  return {
    seed,
    tiles,
    blocked,
    props,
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

export function tilesHash(w: World): number {
  let h = 2166136261;
  for (let i = 0; i < w.tiles.length; i++) {
    h ^= w.tiles[i] as number;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
