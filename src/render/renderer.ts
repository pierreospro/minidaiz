import { buildArt, type Art, type Ctx, type Factory, type Sprite } from "./art";
import { drawVehicleArt } from "./vehicles";

/** World art units: sprite and figure sizes are authored at half the tile size. */
const ART = 2;
import { fbm, hash2 } from "../engine/rng";
import { CAMPER, nightAmount, REACH, type DroppedItem, type GameState, type Structure } from "../sim/sim";
import type { Zombie } from "../sim/combat";
import { BIOME_INFO, biomeName } from "../sim/biomes";
import {
  BUILDING_NAME,
  G,
  TILE,
  biomeAt,
  buildingFurniture,
  tileAt,
  WORLD_PX,
  WORLD_TILES,
  type Building,
  type Container,
  type Furniture,
  type FurnitureKind,
  type Prop,
  type World,
} from "../sim/world";
import { weatherAt } from "../sim/survival";
import type { Vehicle } from "../sim/vehicles";
import { folkPose } from "../sim/townsfolk";
import type { Profession } from "../sim/townsfolk";

/** How each trade reads at a glance: apron colour, hat, coat. */
const FOLK_LOOK: Record<Profession, { body: string; apron: string; hat: string }> = {
  farmer: { body: "#6b7a4a", apron: "#8a6a3f", hat: "#b79a5e" },
  shopkeeper: { body: "#5c4a63", apron: "#c9b089", hat: "#6d5a72" },
  fisher: { body: "#3f5a6b", apron: "#8ea3ac", hat: "#2f4450" },
  handyman: { body: "#6a5540", apron: "#8d7a5c", hat: "#4a3d2c" },
  gunsmith: { body: "#4b433a", apron: "#6f6252", hat: "#33302a" },
  medic: { body: "#c9c6bd", apron: "#8fa9ad", hat: "#d8d4ca" },
  apothecary: { body: "#4f6a55", apron: "#a8b79c", hat: "#3d5443" },
  innkeeper: { body: "#7a4a3a", apron: "#c2a486", hat: "#5e3629" },
  guard: { body: "#3b4a5c", apron: "#5a6a7d", hat: "#28323f" },
  elder: { body: "#55504a", apron: "#7d7466", hat: "#3e3a34" },
};

// Screen -> world for the isometric camera (mirrors the projection used in render()).
export function screenToWorld(
  sx: number,
  sy: number,
  camX: number,
  camY: number,
  vw: number,
  vh: number,
): { x: number; y: number } {
  const centerX = camX + vw / 2;
  const centerY = camY + vh / 2;
  const ox = vw / 2 - (centerX - centerY) * ISO_K;
  const oy = vh / 2 - ((centerX + centerY) * 0.5) * ISO_K;
  const u = sx - ox;
  const v = sy - oy;
  return { x: (u + 2 * v) / (2 * ISO_K), y: (2 * v - u) / (2 * ISO_K) };
}

export interface Viewport {
  w: number;
  h: number;
}

export interface Camera {
  x: number;
  y: number;
}

const PROP_H: Record<string, number> = {
  tree: 41,
  pine: 47,
  rock: 15,
  bush: 15,
  tent: 23,
  fire: 10,
  deadTree: 41,
  log: 13,
  reed: 19,
  flower: 11,
  hayBale: 17,
  fence: 19,
  wall: 21,
  well: 25,
};

const CONTAINER_H: Record<string, number> = {
  crate: 16,
  barrel: 21,
  car: 27,
  backpack: 19,
  locker: 25,
};

export interface Renderer {
  art: Art;
  view: Viewport;
  render(state: GameState, world: World, cam: Camera, elapsed: number): void;
  renderCamper(state: GameState, elapsed: number): void;
  renderMap(canvas: HTMLCanvasElement, state: GameState, world: World): void;
}

function lowerBound(props: Prop[], y: number): number {
  let lo = 0;
  let hi = props.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((props[mid] as Prop).y < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function blit(ctx: Ctx, s: Sprite | undefined, x: number, y: number): void {
  if (!s) return;
  ctx.drawImage(s.canvas, x, y, s.w, s.h);
}

// Large-scale ground light/shade variation: kills the flat repeated-tile look.
// Precomputed once per world at 4-tile blocks, so the per-frame cost is one array read.
const MOTTLE = [
  "rgba(18,32,24,0.07)",
  "rgba(18,32,24,0.04)",
  null,
  "rgba(255,238,196,0.03)",
  "rgba(255,238,196,0.05)",
] as const;
export const ISO_K = 0.82; // isometric zoom: 1 world px -> ISO_K on screen
const MOTTLE_STEP = 2;
const MOTTLE_N = WORLD_TILES / MOTTLE_STEP;

function buildMottle(seed: number): Uint8Array {
  const out = new Uint8Array(MOTTLE_N * MOTTLE_N);
  for (let my = 0; my < MOTTLE_N; my++) {
    for (let mx = 0; mx < MOTTLE_N; mx++) {
      const mo = fbm(mx * 0.11, my * 0.11, seed + 404, 2);
      out[my * MOTTLE_N + mx] = mo < 0.4 ? 0 : mo < 0.46 ? 1 : mo < 0.55 ? 2 : mo < 0.62 ? 3 : 4;
    }
  }
  return out;
}

function timeTint(clock: number): string | null {
  const h = clock / 60;
  if (h >= 5 && h < 8.5) {
    const k = (1 - Math.abs(h - 6.6) / 2.1) * 0.13;
    if (k > 0.01) return `rgba(255,164,96,${k.toFixed(3)})`;
  }
  if (h >= 17 && h < 20.5) {
    const k = (1 - Math.abs(h - 18.7) / 1.9) * 0.14;
    if (k > 0.01) return `rgba(255,138,74,${k.toFixed(3)})`;
  }
  return null;
}

export function createRenderer(f: Factory, target: Ctx, view: Viewport): Renderer {
  const { w: VW, h: VH } = view;
  const art = buildArt(f);
  const light = f(VW, VH);
  // Isometric (2:1) projection. Origin is recomputed each frame from the camera.
  let originX = 0;
  let originY = 0;
  const isoX = (wx: number, wy: number): number => (wx - wy) * ISO_K + originX;
  const isoY = (wx: number, wy: number): number => (wx + wy) * 0.5 * ISO_K + originY;
  const invX = (sx: number, sy: number): number => (sx - originX + 2 * (sy - originY)) / (2 * ISO_K);
  const invY = (sx: number, sy: number): number => (2 * (sy - originY) - (sx - originX)) / (2 * ISO_K);
  let vignette: CanvasGradient | null = null;
  let minimap: { world: World; canvas: HTMLCanvasElement } | null = null;
  let mottle: { world: World; grid: Uint8Array } | null = null;
  let overview: { world: World; canvas: HTMLCanvasElement } | null = null;

  function buildMinimap(world: World): HTMLCanvasElement {
    const N = 88;
    const { canvas, ctx } = f(N, N);
    ctx.imageSmoothingEnabled = false;
    for (let my = 0; my < N; my++) {
      for (let mx = 0; mx < N; mx++) {
        const tx = Math.min(WORLD_TILES - 1, Math.floor((mx / N) * WORLD_TILES));
        const ty = Math.min(WORLD_TILES - 1, Math.floor((my / N) * WORLD_TILES));
        const t = tileAt(world, tx, ty);
        let color: string;
        if (t === G.Water) color = "#2f5a6d";
        else if (t === G.Deep) color = "#1f3d4a";
        else if (t === G.Road) color = "#565651";
        else if (t === G.Rock) color = "#63656d";
        else if (t === G.Scree) color = "#74777d";
        else if (t === G.Wood) color = "#8a6a44";
        else if (t === G.Concrete) color = "#6f6f6a";
        else if (t === G.Wall) color = "#3b3a37";
        else color = (BIOME_INFO[biomeAt(world, tx, ty)] as { minimap: string }).minimap;
        ctx.fillStyle = color;
        ctx.fillRect(mx, my, 1, 1);
      }
    }
    return canvas;
  }

  function buildOverview(world: World): HTMLCanvasElement {
    const N = 256;
    const { canvas, ctx } = f(N, N);
    ctx.imageSmoothingEnabled = false;
    for (let my = 0; my < N; my++) {
      for (let mx = 0; mx < N; mx++) {
        const tx = Math.min(WORLD_TILES - 1, Math.floor((mx / N) * WORLD_TILES));
        const ty = Math.min(WORLD_TILES - 1, Math.floor((my / N) * WORLD_TILES));
        const t = tileAt(world, tx, ty);
        let color: string;
        if (t === G.Water) color = "#2f5a6d";
        else if (t === G.Deep) color = "#1f3d4a";
        else if (t === G.Road) color = "#6a6a62";
        else if (t === G.Rock) color = "#63656d";
        else if (t === G.Scree) color = "#74777d";
        else if (t === G.Wood || t === G.Wall) color = "#7d6040";
        else if (t === G.Concrete) color = "#6f6f6a";
        else color = (BIOME_INFO[biomeAt(world, tx, ty)] as { minimap: string }).minimap;
        ctx.fillStyle = color;
        ctx.fillRect(mx, my, 1, 1);
      }
    }
    return canvas;
  }

  function drawShadow(ctx: Ctx, x: number, y: number, rx: number): void {
    const w = rx * 3.4;
    const h = rx * 1.15;
    ctx.globalAlpha = 0.42;
    ctx.drawImage(art.shadow.canvas, x + rx * 0.45 - w / 2, y + rx * 0.16 - h / 2, w, h);
    ctx.globalAlpha = 0.22;
    ctx.drawImage(art.shadow.canvas, x + rx * 0.2 - w * 0.36, y - rx * 0.12 - h * 0.36, w * 0.72, h * 0.72);
    ctx.globalAlpha = 1;
  }

  function drawFire(ctx: Ctx, x: number, y: number, elapsed: number): void {
    ctx.fillStyle = "rgba(10,14,10,0.3)";
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 7, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3a2a1a";
    ctx.beginPath();
    ctx.ellipse(x, y - 1, 5.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#57402a";
    ctx.beginPath();
    ctx.ellipse(x, y - 2, 3.4, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 3; i++) {
      const ph = elapsed * 8 + i * 2.1;
      const h = 5 + Math.abs(Math.sin(ph)) * 5;
      const ox = Math.sin(ph * 1.7) * 1.4;
      const g = ctx.createRadialGradient(x + ox, y - 3 - h * 0.35, 0.5, x + ox, y - 3 - h * 0.35, h);
      g.addColorStop(0, i === 1 ? "rgba(255,232,150,0.9)" : "rgba(255,186,90,0.85)");
      g.addColorStop(1, "rgba(224,110,40,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x + ox, y - 3 - h * 0.35, 2.4, h, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255,238,176,0.9)";
    ctx.beginPath();
    ctx.ellipse(x, y - 5, 1.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawVehicle(ctx: Ctx, v: Vehicle, x: number, y: number, driving: boolean): void {
    // vehicle art is authored at 16 px units like the rest of the sprites
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(ART, ART);
    drawVehicleArt(ctx, v.kind, v.angle, v.speed, v.hp, v.armor, 0, 0, driving);
    ctx.restore();
  }

  function drawProp(ctx: Ctx, p: Prop, ox: number, oy: number, elapsed: number): void {
    const v = p.v;
    switch (p.kind) {
      case "tree": {
        const sway = Math.sin(elapsed * 0.9 + p.x * 0.05) > 0.6 ? 1 : 0;
        blit(ctx, art.trees[v % art.trees.length], ox - 18 * ART + sway, oy - 41 * ART);
        break;
      }
      case "pine": {
        const sway = Math.sin(elapsed * 0.8 + p.x * 0.04) > 0.65 ? 1 : 0;
        blit(ctx, art.pines[v % art.pines.length], ox - 18 * ART + sway, oy - 47 * ART);
        break;
      }
      case "rock":
        blit(ctx, art.rocks[v % art.rocks.length], ox - 11 * ART, oy - 15 * ART);
        break;
      case "bush":
        blit(ctx, art.bushes[v % art.bushes.length], ox - 12 * ART, oy - 15 * ART);
        break;
      case "deadTree":
        blit(ctx, art.deadTrees[v % art.deadTrees.length], ox - 15 * ART, oy - 41 * ART);
        break;
      case "log":
        blit(ctx, art.logs[v % art.logs.length], ox - 15 * ART, oy - 13 * ART);
        break;
      case "reed":
        blit(ctx, art.reeds[v % art.reeds.length], ox - 9 * ART, oy - 19 * ART);
        break;
      case "flower":
        blit(ctx, art.flowers[v % art.flowers.length], ox - 7 * ART, oy - 11 * ART);
        break;
      case "hayBale":
        blit(ctx, art.hayBales[v % art.hayBales.length], ox - 13 * ART, oy - 17 * ART);
        break;
      case "fence":
        blit(ctx, art.fences[v % art.fences.length], ox - 11 * ART, oy - 19 * ART);
        break;
      case "wall":
        blit(ctx, art.walls[v % art.walls.length], ox - 14 * ART, oy - 21 * ART);
        break;
      case "well":
        blit(ctx, art.wells[0], ox - 14 * ART, oy - 25 * ART);
        break;
      case "tent":
        blit(ctx, art.tent, ox - 16 * ART, oy - 23 * ART);
        break;
      case "bench":
        blit(ctx, art.benches[v % art.benches.length], ox - 13 * ART, oy - 17 * ART);
        break;
      case "bin":
        blit(ctx, art.bins[v % art.bins.length], ox - 7 * ART, oy - 20 * ART);
        break;
      case "lamp":
        blit(ctx, art.lamps[0], ox - 6 * ART, oy - 46 * ART);
        break;
      case "crateStack":
        blit(ctx, art.crateStacks[v % art.crateStacks.length], ox - 10 * ART, oy - 22 * ART);
        break;
      case "sign":
        blit(ctx, art.signs[0], ox - 8 * ART, oy - 28 * ART);
        break;
      case "hydrant":
        blit(ctx, art.hydrants[0], ox - 4.5 * ART, oy - 14 * ART);
        break;
      case "fire":
        drawFire(ctx, ox, oy, elapsed);
        break;
    }
  }

  function containerSprite(c: Container): { sprite: Sprite | undefined; dx: number; dy: number } {
    switch (c.kind) {
      case "crate":
        return { sprite: art.crates[c.v % art.crates.length], dx: 9, dy: 16 };
      case "barrel":
        return { sprite: art.barrels[c.v % art.barrels.length], dx: 9, dy: 21 };
      case "car":
        return { sprite: art.cars[c.v % art.cars.length], dx: 24, dy: 27 };
      case "backpack":
        return { sprite: art.backpacks[c.v % art.backpacks.length], dx: 10, dy: 19 };
      case "locker":
        return { sprite: art.lockers[0], dx: 10, dy: 25 };
      case "shelf":
        return { sprite: art.crates[c.v % art.crates.length], dx: 9, dy: 16 };
      case "fridge":
      case "safe":
        return { sprite: art.lockers[0], dx: 10, dy: 25 };
    }
  }

  function drawContainer(ctx: Ctx, c: Container, ox: number, oy: number, elapsed: number, near: boolean): void {
    const { sprite, dx, dy } = containerSprite(c);
    const shadowR = c.kind === "car" ? 18 : c.kind === "locker" ? 7 : 6;
    drawShadow(ctx, ox, oy, shadowR);
    if (near && (!c.looted || c.loot.length > 0)) {
      const pulse = 0.5 + Math.sin(elapsed * 5) * 0.18;
      ctx.strokeStyle = `rgba(255,220,128,${pulse.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(ox, oy - 1, shadowR + 5, (shadowR + 5) * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    blit(ctx, sprite, ox - dx, oy - dy);
    if (c.looted && c.loot.length === 0) {
      ctx.fillStyle = "rgba(20,22,20,0.35)";
      ctx.beginPath();
      ctx.ellipse(ox, oy - 1, shadowR * 0.9, shadowR * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawDrop(ctx: Ctx, d: DroppedItem, ox: number, oy: number, elapsed: number, near: boolean): void {
    const icon = art.itemIcons[d.item];
    drawShadow(ctx, ox, oy, 4.5);
    if (near) {
      const pulse = 0.5 + Math.sin(elapsed * 5 + d.id) * 0.18;
      ctx.strokeStyle = `rgba(255,220,128,${pulse.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(ox, oy - 1, 10, 5.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const bob = Math.sin(elapsed * 2.8 + d.id) * 0.8;
    if (icon) ctx.drawImage(icon.canvas, ox - 8, oy - 18 + bob, 16, 16);
    if (d.n > 1) {
      ctx.font = "600 7px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = d.n > 99 ? "99+" : String(d.n);
      const tw = ctx.measureText(label).width + 4;
      ctx.fillStyle = "rgba(13,17,16,0.86)";
      ctx.beginPath();
      ctx.roundRect(ox + 2, oy - 12, tw, 8, 4);
      ctx.fill();
      ctx.fillStyle = "#f0c463";
      ctx.fillText(label, ox + 2 + tw / 2, oy - 7.6);
    }
  }

  function drawStructure(ctx: Ctx, st: Structure, ox: number, oy: number, elapsed: number): void {
    if (st.kind === "stairs") {
      const x0 = st.x - TILE / 2;
      const y0 = st.y - TILE / 2;
      const at = (wx: number, wy: number, hh: number): [number, number] => [
        isoX(wx, wy),
        isoY(wx, wy) - hh * ISO_K,
      ];
      const quad = (pts: [number, number][], fill: string): void => {
        ctx.beginPath();
        ctx.moveTo(pts[0]![0], pts[0]![1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      for (let i = 0; i < 4; i++) {
        const ya = y0 + (TILE * i) / 4;
        const yb = y0 + (TILE * (i + 1)) / 4;
        const h = (i + 1) * 3.5;
        quad([at(x0, ya, h), at(x0 + TILE, ya, h), at(x0 + TILE, yb, h), at(x0, yb, h)], i % 2 ? "#93714a" : "#8a6a44");
        quad([at(x0, yb, h), at(x0 + TILE, yb, h), at(x0 + TILE, yb, 0), at(x0, yb, 0)], "#5f472e");
      }
      // a riser post either side so it reads as a staircase
      ctx.fillStyle = "#4d3823";
      const post = at(x0 + 1, y0 + TILE - 1, 14);
      ctx.fillRect(post[0] - 1, post[1], 2, 9);
      return;
    }
    if (st.kind === "wall" || st.kind === "door" || st.kind === "floor") {
      const x0 = st.x - TILE / 2;
      const y0 = st.y - TILE / 2;
      const H = st.kind === "floor" ? 4 : 28;
      const lift = (st.z ?? 0) * 28;
      const at = (wx: number, wy: number, hh: number): [number, number] => [
        isoX(wx, wy),
        isoY(wx, wy) - (lift + hh) * ISO_K,
      ];
      const a = at(x0, y0, H);
      const b = at(x0 + TILE, y0, H);
      const c = at(x0 + TILE, y0 + TILE, H);
      const d = at(x0, y0 + TILE, H);
      const bb = at(x0 + TILE, y0, 0);
      const cc = at(x0 + TILE, y0 + TILE, 0);
      const dd = at(x0, y0 + TILE, 0);
      const hurt = Math.max(0, 1 - st.hp / 220);
      const shaky = st.support === 0;
      if (shaky) {
        const wob = Math.sin(elapsed * 26 + st.id) * 0.9;
        ctx.save();
        ctx.translate(wob, 0);
      }

      const quad = (pts: [number, number][], fill: string): void => {
        ctx.beginPath();
        ctx.moveTo(pts[0]![0], pts[0]![1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };

      if (st.kind === "floor") {
        quad([a, b, c, d], hurt > 0.5 ? "#5b4530" : "#6f5334");
        ctx.strokeStyle = "rgba(38,26,16,0.45)";
        ctx.lineWidth = 0.7;
        for (let i = 1; i < 4; i++) {
          const t = i / 4;
          const p1 = at(x0 + TILE * t, y0, H);
          const p2 = at(x0 + TILE * t, y0 + TILE, H);
          ctx.beginPath();
          ctx.moveTo(p1[0], p1[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.stroke();
        }
        if (shaky) ctx.restore();
        return;
      }

      const open = st.kind === "door" && st.open === true;
      const sideE = hurt > 0.5 ? "#59432c" : "#6d5133";
      const sideS = hurt > 0.5 ? "#624a31" : "#7a5c38";
      const topC = hurt > 0.5 ? "#7c6040" : "#93714a";
      const hOpen = open ? H * 0.55 : H;

      // east + south faces (the two faces the camera can see)
      quad([at(x0 + TILE, y0, hOpen), at(x0 + TILE, y0 + TILE, hOpen), cc, bb], sideE);
      quad([at(x0, y0 + TILE, hOpen), at(x0 + TILE, y0 + TILE, hOpen), cc, dd], sideS);
      // top
      quad([at(x0, y0, hOpen), at(x0 + TILE, y0, hOpen), at(x0 + TILE, y0 + TILE, hOpen), at(x0, y0 + TILE, hOpen)], topC);

      if (st.kind === "door" && open) {
        ctx.fillStyle = "#d8b271";
        const h1 = at(x0 + 2, y0 + TILE - 2, H * 0.5);
        ctx.fillRect(h1[0] - 1, h1[1] - 3, 2.2, 3);
      } else if (st.kind === "door") {
        ctx.strokeStyle = "rgba(28,18,10,0.55)";
        ctx.lineWidth = 0.8;
        const mid = at(x0 + TILE * 0.5, y0 + TILE, H * 0.5);
        ctx.beginPath();
        ctx.moveTo(mid[0], mid[1] - H * ISO_K * 0.45);
        ctx.lineTo(mid[0], mid[1] + 1);
        ctx.stroke();
        ctx.fillStyle = "#e0c07a";
        ctx.beginPath();
        ctx.arc(mid[0] + 2.5, mid[1] - 2, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      if (shaky) ctx.restore();
      // chipped edges when damaged
      if (hurt > 0.45) {
        ctx.fillStyle = "rgba(24,16,10,0.45)";
        for (let i = 0; i < 4; i++) {
          const px = ox - 8 + i * 5;
          ctx.fillRect(px, oy - 6 - (i % 2) * 4, 3, 2.5);
        }
      }
      return;
    }
    if (st.kind === "campfire") {
      ctx.fillStyle = "rgba(60,50,44,0.9)";
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(ox + Math.cos(a) * 8, oy - 1 + Math.sin(a) * 4, 3.4, 2.4, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      drawFire(ctx, ox, oy - 3, elapsed);
      return;
    }
    if (st.kind === "crate") {
      const damage = Math.max(0, 1 - st.hp / 100);
      drawShadow(ctx, ox, oy, 12);
      // body
      const wood = damage > 0.5 ? "#7a5a38" : "#8f6b41";
      const face = ctx.createLinearGradient(0, oy - 20, 0, oy);
      face.addColorStop(0, wood);
      face.addColorStop(1, damage > 0.5 ? "#5c422a" : "#6d4f30");
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.roundRect(ox - 14, oy - 18, 28, 18, 2);
      ctx.fill();
      // lid
      ctx.fillStyle = damage > 0.5 ? "#8a6642" : "#a67c4e";
      ctx.beginPath();
      ctx.roundRect(ox - 15, oy - 22, 30, 5, 2);
      ctx.fill();
      // iron bands and a latch
      ctx.fillStyle = "rgba(48,52,54,0.85)";
      ctx.fillRect(ox - 11, oy - 22, 2, 22);
      ctx.fillRect(ox + 9, oy - 22, 2, 22);
      ctx.fillRect(ox - 2.5, oy - 19, 5, 4);
      if (damage > 0.4) {
        ctx.fillStyle = "rgba(28,20,14,0.55)";
        ctx.fillRect(ox - 8, oy - 12, 6, 3);
      }
      return;
    }
    if (st.kind === "bench") {
      const hurt = Math.max(0, 1 - st.hp / 120);
      // legs
      ctx.fillStyle = hurt > 0.5 ? "#4a3524" : "#5b4129";
      ctx.fillRect(ox - 13, oy - 14, 3.5, 15);
      ctx.fillRect(ox + 10, oy - 14, 3.5, 15);
      ctx.fillRect(ox - 11, oy - 9, 22, 2.5);
      // top slab
      const top = ctx.createLinearGradient(0, oy - 24, 0, oy - 14);
      top.addColorStop(0, hurt > 0.5 ? "#8a6642" : "#a67c4e");
      top.addColorStop(1, hurt > 0.5 ? "#6d4d30" : "#8a6440");
      ctx.fillStyle = top;
      ctx.beginPath();
      ctx.roundRect(ox - 17, oy - 25, 34, 8, 2);
      ctx.fill();
      ctx.fillStyle = "rgba(40,26,14,0.35)";
      for (let i = 0; i < 3; i++) ctx.fillRect(ox - 15 + i * 11, oy - 24, 1, 6);
      // vice + tools on the bench
      ctx.fillStyle = "#5d666b";
      ctx.fillRect(ox + 8, oy - 29, 6, 5);
      ctx.fillStyle = "#3f474b";
      ctx.fillRect(ox + 9, oy - 31, 4, 3);
      ctx.strokeStyle = "#c8ccce";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - 12, oy - 20);
      ctx.lineTo(ox - 6, oy - 27);
      ctx.stroke();
      ctx.fillStyle = "#8c6a3e";
      ctx.fillRect(ox - 15, oy - 20, 4, 1.6);
      return;
    }
    if (st.kind === "barricade") {
      const damage = Math.max(0, 1 - st.hp / 140);
      ctx.fillStyle = "#6d4c2f";
      ctx.fillRect(ox - 13, oy - 20, 5, 22);
      ctx.fillRect(ox + 8, oy - 20, 5, 22);
      ctx.fillStyle = damage > 0.5 ? "#73533a" : "#8a6642";
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(ox, oy - 15 + i * 7);
        ctx.rotate(i % 2 === 0 ? 0.08 : -0.08);
        ctx.fillRect(-15, -3, 30, 5);
        ctx.restore();
      }
      if (damage > 0.5) {
        ctx.fillStyle = "rgba(22,16,12,0.6)";
        ctx.fillRect(ox - 10, oy - 12, 7, 4);
        ctx.fillRect(ox + 3, oy - 4, 6, 5);
      }
      return;
    }
    if (st.kind === "spikes") {
      ctx.fillStyle = "#7b7a70";
      for (let i = 0; i < 5; i++) {
        const sx = ox - 12 + i * 6;
        ctx.beginPath();
        ctx.moveTo(sx, oy);
        ctx.lineTo(sx + 3, oy - 10 - (i % 2) * 2);
        ctx.lineTo(sx + 6, oy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = "rgba(70,30,24,0.5)";
      ctx.fillRect(ox - 10, oy - 2, 4, 2);
      return;
    }
    ctx.fillStyle = "#4c3826";
    ctx.beginPath();
    ctx.ellipse(ox, oy, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    const h = 3 + st.growth * 9;
    ctx.strokeStyle = st.growth >= 1 ? "#a9c766" : "#6f9a4a";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      const px = ox - 8 + i * 4;
      ctx.beginPath();
      ctx.moveTo(px, oy - 1);
      ctx.lineTo(px + (i % 2 === 0 ? 1.5 : -1.5), oy - 1 - h);
      ctx.stroke();
    }
    if (st.growth >= 1) {
      ctx.fillStyle = "#c25b54";
      for (let i = 0; i < 4; i++) ctx.fillRect(ox - 7 + i * 5, oy - 3 - (i % 2) * 2, 2, 2);
    }
  }

  function drawZombieBody(ctx: Ctx, z: Zombie, ox: number, oy: number, elapsed: number): void {
    if (z.dead) {
      blit(ctx, art.corpse, ox - 15 * ART, oy - 12 * ART);
      return;
    }
    drawShadow(ctx, ox, oy, 10);
    const frames = z.kind === "bandit" ? art.bandit : z.kind === "runner" ? art.runner : art.zombie;
    const dir = frames[z.dir] as Sprite[];
    const frame = dir[Math.floor(z.anim) % dir.length] as Sprite;
    if (frame) blit(ctx, frame, ox - frame.w / 2, oy - frame.h + 2);

    if (z.flash > 0) {
      ctx.fillStyle = `rgba(255,240,228,${Math.min(0.65, z.flash * 4).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(ox, oy - 22, 12, 17, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (z.hp < z.maxHp) {
      const w = 22;
      const x = ox - w / 2;
      const y = oy - 70;
      ctx.fillStyle = "rgba(12,14,12,0.7)";
      ctx.fillRect(x - 0.5, y - 0.5, w + 1, 5.4);
      ctx.fillStyle = z.kind === "walker" ? "#c04b3f" : "#d0584a";
      ctx.fillRect(x, y, (w * Math.max(0, z.hp)) / z.maxHp, 4.2);
    }

    if (z.state === "wind") {
      const k = 0.55 + Math.sin(elapsed * 22) * 0.3;
      ctx.fillStyle = `rgba(255,92,70,${k.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(ox, oy - 80);
      ctx.lineTo(ox + 5, oy - 71);
      ctx.lineTo(ox, oy - 62);
      ctx.lineTo(ox - 5, oy - 71);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawSwing(ctx: Ctx, state: GameState, px: number, py: number): void {
    const t = state.player.attackT;
    if (t <= 0) return;
    const k = 1 - t / 0.2;
    const dir = state.player.dir;
    const centre = dir === 0 ? Math.PI / 2 : dir === 1 ? -Math.PI / 2 : dir === 2 ? 0 : Math.PI;
    const spin = dir === 1 || dir === 3 ? -1 : 1;
    const a0 = centre - 0.85 * spin + k * 1.3 * spin;
    ctx.strokeStyle = `rgba(255,246,220,${((1 - k) * 0.7).toFixed(3)})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(px, py - 10, 17, a0, a0 + 0.7);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,220,160,${((1 - k) * 0.35).toFixed(3)})`;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(px, py - 10, 15, a0 + 0.05, a0 + 0.55);
    ctx.stroke();
  }

  function render(state: GameState, world: World, cam: Camera, elapsed: number): void {
    const ctx = target;
    ctx.imageSmoothingEnabled = true;

    const shakeAmt = state.player.hurtT > 0.05 ? Math.min(3.2, state.player.hurtT * 6) : 0;
    const cx = Math.round(cam.x + Math.sin(elapsed * 93) * shakeAmt);
    const cy = Math.round(cam.y + Math.cos(elapsed * 77) * shakeAmt * 0.7);
    const centerX = cx + VW / 2;
    const centerY = cy + VH / 2;
    originX = VW / 2 - (centerX - centerY) * ISO_K;
    originY = VH / 2 - (centerX + centerY) * 0.5 * ISO_K;

    let wxMin = Infinity, wyMin = Infinity, wxMax = -Infinity, wyMax = -Infinity;
    for (const [sx, sy] of [[0, 0], [VW, 0], [0, VH], [VW, VH]] as const) {
      const wx = invX(sx, sy);
      const wy = invY(sx, sy);
      if (wx < wxMin) wxMin = wx;
      if (wx > wxMax) wxMax = wx;
      if (wy < wyMin) wyMin = wy;
      if (wy > wyMax) wyMax = wy;
    }
    const tx0 = Math.max(0, Math.floor(wxMin / TILE) - 2);
    const ty0 = Math.max(0, Math.floor(wyMin / TILE) - 2);
    const tx1 = Math.min(WORLD_TILES - 1, Math.floor(wxMax / TILE) + 2);
    const ty1 = Math.min(WORLD_TILES - 1, Math.floor(wyMax / TILE) + 2);

    ctx.fillStyle = "#0d1210";
    ctx.fillRect(0, 0, VW, VH);

    if (!mottle || mottle.world !== world) mottle = { world, grid: buildMottle(world.seed) };
    const mottleGrid = mottle.grid;

    ctx.save();
    ctx.transform(ISO_K, ISO_K / 2, -ISO_K, ISO_K / 2, originX, originY);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileAt(world, tx, ty);
        const set = art.ground[t];
        if (!set) continue;
        const v = Math.floor(hash2(tx, ty, world.seed + 11) * set.length);
        const px = tx * TILE;
        const py = ty * TILE;
        blit(ctx, set[Math.min(set.length - 1, v)], px, py);

        const right = tileAt(world, tx + 1, ty);
        const left = tileAt(world, tx - 1, ty);
        const down = tileAt(world, tx, ty + 1);
        const up = tileAt(world, tx, ty - 1);
        if (right !== t) blit(ctx, (art.edge[right] as Sprite[])[1], px, py);
        if (left !== t) blit(ctx, (art.edge[left] as Sprite[])[0], px, py);
        if (down !== t) blit(ctx, (art.edge[down] as Sprite[])[3], px, py);
        if (up !== t) blit(ctx, (art.edge[up] as Sprite[])[2], px, py);

        // kerbs and lane paint: the difference between a road and a grey field
        if (t === G.Road) {
          const k = 2.6;
          ctx.fillStyle = "rgba(206,201,186,0.85)";
          if (right !== G.Road) ctx.fillRect(px + TILE - k, py, k, TILE);
          if (left !== G.Road) ctx.fillRect(px, py, k, TILE);
          if (up !== G.Road) ctx.fillRect(px, py, TILE, k);
          if (down !== G.Road) ctx.fillRect(px, py + TILE - k, TILE, k);
          ctx.fillStyle = "rgba(22,20,17,0.4)";
          if (right !== G.Road) ctx.fillRect(px + TILE - k - 1, py, 1, TILE);
          if (left !== G.Road) ctx.fillRect(px + k, py, 1, TILE);
          if (up !== G.Road) ctx.fillRect(px, py + k, TILE, 1);
          if (down !== G.Road) ctx.fillRect(px, py + TILE - k - 1, TILE, 1);
          // worn centre dashes on straight runs
          if (left === G.Road && right === G.Road && tx % 5 < 2) {
            ctx.fillStyle = "rgba(214,196,132,0.5)";
            ctx.fillRect(px + 3, py + TILE / 2 - 1.2, TILE - 6, 2.4);
          } else if (up === G.Road && down === G.Road && ty % 5 < 2) {
            ctx.fillStyle = "rgba(214,196,132,0.5)";
            ctx.fillRect(px + TILE / 2 - 1.2, py + 3, 2.4, TILE - 6);
          }
        }

        if (t <= G.Scree && t !== G.Water && t !== G.Deep && t !== G.Road) {
          const info = BIOME_INFO[biomeAt(world, tx, ty)];
          if (info?.tint) {
            ctx.fillStyle = info.tint;
            ctx.fillRect(px, py, TILE, TILE);
          }
          if (t !== G.Water) {
            const mc = MOTTLE[mottleGrid[((ty >> 1) * MOTTLE_N) + (tx >> 1)] as 0 | 1 | 2 | 3 | 4];
            if (mc) {
              ctx.fillStyle = mc;
              ctx.fillRect(px, py, TILE, TILE);
            }
          }
        }
      }
    }

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const dv = hash2(tx, ty, world.seed + 731);
        if (dv > 0.3) continue;
        const t = tileAt(world, tx, ty);
        if (t === G.Water || t === G.Deep || t === G.Wall) continue;
        const di = Math.floor(hash2(tx, ty, world.seed + 97) * art.decals.length);
        const d = art.decals[Math.min(art.decals.length - 1, di)];
        if (d) blit(ctx, d, tx * TILE + Math.floor(hash2(tx, ty, 5) * 5), ty * TILE + Math.floor(hash2(tx, ty, 9) * 5));
      }
    }

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileAt(world, tx, ty);
        if (t !== G.Water && t !== G.Deep) continue;
        const wob = Math.sin(elapsed * 1.3 + tx * 0.7 + ty * 0.4);
        if (wob < 0.2) continue;
        ctx.strokeStyle = `rgba(196,226,232,${(0.06 + wob * 0.07).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        const px0 = tx * TILE + 3 + wob * 3;
        const py0 = ty * TILE + 6 + Math.sin(elapsed + tx) * 1.2;
        ctx.beginPath();
        ctx.moveTo(px0, py0);
        ctx.lineTo(px0 + 6 + wob * 4, py0);
        ctx.stroke();
      }
    }

    ctx.restore();

    const weather = weatherAt(state.seed, state.day);
    if (weather === "rain" || weather === "fog") {
      ctx.fillStyle = weather === "rain" ? "rgba(90,116,132,0.13)" : "rgba(196,205,198,0.12)";
      ctx.fillRect(0, 0, VW, VH);
    }

    const props = world.props;
    const reach = (VW + VH) / ISO_K;
    const start = lowerBound(props, centerY - reach - 64);
    const end = lowerBound(props, centerY + reach + 64);
    const pzLift = (state.player.pz ?? 0) * 28 * ISO_K;
    const playerX = isoX(state.player.x, state.player.y);
    const playerY = isoY(state.player.x, state.player.y);
    let playerDrawn = false;

    interface Drawable {
      y: number;
      k: number;
      p?: Prop;
      c?: Container;
      z?: Zombie;
      st?: Structure;
      d?: DroppedItem;
      v?: Vehicle;
      fur?: Furniture;
    }
    const drawables: Drawable[] = [];
    for (let i = start; i < end; i++) {
      const p = props[i] as Prop;
      const ox = isoX(p.x, p.y);
      if (ox < -60 || ox > VW + 60) continue;
      drawables.push({ y: p.y, k: p.x + p.y, p });
    }
    for (const c of world.containers) {
      const oy = isoY(c.x, c.y);
      if (oy < -60 || oy > VH + 60) continue;
      const ox = isoX(c.x, c.y);
      if (ox < -60 || ox > VW + 60) continue;
      drawables.push({ y: c.y, k: c.x + c.y, c });
    }
    for (const z of state.zombies) {
      const oy = isoY(z.x, z.y);
      if (oy < -60 || oy > VH + 60) continue;
      const ox = isoX(z.x, z.y);
      if (ox < -60 || ox > VW + 60) continue;
      drawables.push({ y: z.y, k: z.x + z.y, z });
    }
    for (const st of state.structures) {
      const oy = isoY(st.x, st.y);
      if (oy < -60 || oy > VH + 60) continue;
      const ox = isoX(st.x, st.y);
      if (ox < -60 || ox > VW + 60) continue;
      drawables.push({ y: st.y, k: st.x + st.y + (st.z ?? 0) * 6, st });
    }
    for (const v of state.vehicles) {
      if (state.driving && state.vehicle === v) continue;
      const oy = isoY(v.x, v.y);
      const ox = isoX(v.x, v.y);
      if (oy > -80 && oy < VH + 80 && ox > -80 && ox < VW + 80) drawables.push({ y: v.y, k: v.x + v.y, v });
    }
    for (const b of world.buildings) {
      if (isoX(b.x * TILE, b.y * TILE) < -300 && isoX((b.x + b.w) * TILE, (b.y + b.h) * TILE) < -300) continue;
      if (Math.abs((b.x + b.w / 2) * TILE - cam.x) > 900 || Math.abs((b.y + b.h / 2) * TILE - cam.y) > 900) continue;
      for (const f of buildingFurniture(b, world.seed)) {
        const fox = isoX(f.x, f.y);
        const foy = isoY(f.x, f.y);
        if (fox < -60 || fox > VW + 60 || foy < -60 || foy > VH + 60) continue;
        drawables.push({ y: f.y, k: f.x + f.y, fur: f });
      }
    }
    for (const b of world.buildings) {
      if (
        state.player.x >= b.x * TILE &&
        state.player.x <= (b.x + b.w) * TILE &&
        state.player.y >= b.y * TILE &&
        state.player.y <= (b.y + b.h) * TILE
      ) {
        drawInteriorShell(ctx, b);
        break;
      }
    }

    for (const d of state.drops) {
      const oy = isoY(d.x, d.y);
      if (oy < -40 || oy > VH + 40) continue;
      const ox = isoX(d.x, d.y);
      if (ox < -40 || ox > VW + 40) continue;
      drawables.push({ y: d.y, k: d.x + d.y, d });
    }
    drawables.sort((a, b) => a.k - b.k);

    const drawPlayer = (): void => {
      playerDrawn = true;
      if (state.driving && state.vehicle) {
        const v = state.vehicle;
        drawVehicle(ctx, v, isoX(v.x, v.y), isoY(v.x, v.y), true);
        return;
      }
      const py = playerY - pzLift;
      drawShadow(ctx, playerX, py - 1, 10);
      const frameIdx = state.player.moving || state.player.attackT > 0 ? Math.floor(state.player.anim) % 4 : 0;
      const held = state.weapons[state.slot];
      const look = !held ? "none" : held.id === "pistol" || held.id === "smg" ? "pistol" : "long";
      const frame = (art.playerArmed[look][state.player.dir] as Sprite[])[frameIdx];
      if (frame) blit(ctx, frame, playerX - frame.w / 2, py - frame.h + 2);
      drawSwing(ctx, state, playerX, py);
    };

    for (const d of drawables) {
      if (!playerDrawn && d.k > state.player.x + state.player.y + (state.player.pz ?? 0) * 6) drawPlayer();
      if (d.p) {
        const p = d.p;
        const ox = isoX(p.x, p.y);
        const oy = isoY(p.x, p.y);
        if (p.kind !== "bush" && p.kind !== "flower" && p.kind !== "reed") {
          drawShadow(ctx, ox, oy, p.kind === "tree" || p.kind === "pine" ? 10 : p.kind === "tent" ? 12 : 5);
        }
        drawProp(ctx, p, ox, oy, elapsed);
      } else if (d.c) {
        const c = d.c;
        const ox = isoX(c.x, c.y);
        const oy = isoY(c.x, c.y);
        const dx = c.x - state.player.x;
        const dy = c.y - state.player.y;
        const near = dx * dx + dy * dy <= REACH * REACH;
        drawContainer(ctx, c, ox, oy, elapsed, near);
      } else if (d.z) {
        drawZombieBody(ctx, d.z, isoX(d.z.x, d.z.y), isoY(d.z.x, d.z.y), elapsed);
      } else if (d.st) {
        const st = d.st;
        let alpha = 1;
        if (st.kind === "wall" || st.kind === "door") {
          const ddx = st.x - state.player.x;
          const ddy = st.y - state.player.y;
          if (ddx + ddy > 0 && ddx * ddx + ddy * ddy < 78 * 78) alpha = 0.42;
        }
        ctx.globalAlpha = alpha;
        drawStructure(ctx, st, isoX(st.x, st.y), isoY(st.x, st.y), elapsed);
        ctx.globalAlpha = 1;
      } else if (d.d) {
        const drop = d.d;
        const ox = isoX(drop.x, drop.y);
        const oy = isoY(drop.x, drop.y);
        const dx = drop.x - state.player.x;
        const dy = drop.y - state.player.y;
        drawDrop(ctx, drop, ox, oy, elapsed, dx * dx + dy * dy <= 34 * 34);
      } else if (d.v) {
        drawVehicle(ctx, d.v, isoX(d.v.x, d.v.y), isoY(d.v.x, d.v.y), false);
      } else if (d.fur) {
        drawShadow(ctx, isoX(d.fur.x, d.fur.y), isoY(d.fur.x, d.fur.y), 6);
        drawFurniture(ctx, d.fur.kind, isoX(d.fur.x, d.fur.y), isoY(d.fur.x, d.fur.y), elapsed);
      }
    }
    if (!playerDrawn) drawPlayer();
    drawRoofs(ctx, state, world);
    drawHomePlot(ctx, state);
    drawBuildingLabels(ctx, state, world, cx, cy);
    drawPoiLabels(ctx, state, world, cx, cy);

    for (const t of state.tracers) {
      const a = Math.max(0, Math.min(1, t.life / t.max));
      ctx.strokeStyle = `rgba(247,214,143,${(a * 0.75).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(isoX(t.x0, t.y0), isoY(t.x0, t.y0));
      ctx.lineTo(isoX(t.x1, t.y1), isoY(t.x1, t.y1));
      ctx.stroke();
    }

    for (const p of state.particles) {
      const ox = isoX(p.x, p.y);
      const oy = isoY(p.x, p.y);
      if (ox < -20 || ox > VW + 20 || oy < -20 || oy > VH + 20) continue;
      const a = Math.max(0, Math.min(1, p.life / p.max));
      if (p.kind === "flash") ctx.fillStyle = `rgba(255,214,128,${(a * 0.95).toFixed(3)})`;
      else if (p.kind === "spark") ctx.fillStyle = `rgba(236,178,92,${(a * 0.8).toFixed(3)})`;
      else if (p.kind === "blood") ctx.fillStyle = `rgba(122,31,26,${(a * 0.9).toFixed(3)})`;
      else ctx.fillStyle = `rgba(201,189,162,${(a * 0.55).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ox, oy, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    drawFolk(ctx, state, world, elapsed);

    const dog = state.dog;
    if (dog && !dog.down) {
      const dxp = isoX(dog.x, dog.y);
      const dyp = isoY(dog.x, dog.y);
      if (dxp > -40 && dxp < VW + 40 && dyp > -40 && dyp < VH + 40) {
        drawShadow(ctx, dxp, dyp, 5);
        const bob = Math.sin(dog.anim) * 1.2;
        ctx.fillStyle = dog.recruited ? "#8a6136" : "#6f5a44";
        ctx.beginPath();
        ctx.ellipse(dxp, dyp - 6 + bob * 0.2, 8, 4.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(dxp + 7, dyp - 9 + bob * 0.2, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#4e3a24";
        ctx.beginPath();
        ctx.moveTo(dxp + 5, dyp - 12);
        ctx.lineTo(dxp + 7, dyp - 15);
        ctx.lineTo(dxp + 8, dyp - 11);
        ctx.fill();
        ctx.strokeStyle = "#6f5433";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(dxp - 8, dyp - 7);
        ctx.lineTo(dxp - 11, dyp - 11 - bob);
        ctx.stroke();
        ctx.strokeStyle = "#4e3a24";
        ctx.beginPath();
        ctx.moveTo(dxp - 5, dyp - 2);
        ctx.lineTo(dxp - 5, dyp + 1);
        ctx.moveTo(dxp + 4, dyp - 2);
        ctx.lineTo(dxp + 4, dyp + 1);
        ctx.stroke();
      }
    }

    for (const v of state.villagers) {
      const vx = isoX(v.x, v.y);
      const vy = isoY(v.x, v.y);
      if (vx < -50 || vx > VW + 50 || vy < -60 || vy > VH + 60) continue;
      drawShadow(ctx, vx, vy, 9.5);
      const frames = (art.playerArmed.none[v.dir] as Sprite[]) ?? art.player;
      const frame = frames[Math.floor(v.anim) % frames.length] as Sprite;
      if (frame) blit(ctx, frame, vx - frame.w / 2, vy - frame.h + 2);
      ctx.fillStyle = v.recruited ? "#f0c463" : "#6f9a72";
      ctx.fillRect(vx - 9, vy - 26, 7, 3.4);
      if (v.recruited) {
        ctx.strokeStyle = "rgba(240,196,99,0.5)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(vx, vy, 9, 3.4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const dvx = v.x - state.player.x;
      const dvy = v.y - state.player.y;
      if (dvx * dvx + dvy * dvy < 96 * 96) {
        ctx.font = "600 8.5px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const label = v.name;
        const w = ctx.measureText(label).width + 8;
        ctx.fillStyle = "rgba(13,17,16,0.66)";
        ctx.beginPath();
        ctx.roundRect(vx - w / 2, vy - frame.h - 8, w, 11, 3);
        ctx.fill();
        ctx.fillStyle = v.recruited ? "#f0c463" : "#d8e4d4";
        ctx.fillText(label, vx, vy - frame.h - 2.5);
      }
    }

    if (state.aimActive && state.weapons[state.slot]) {
      const ax = isoX(state.aimX, state.aimY);
      const ay = isoY(state.aimX, state.aimY);
      if (ax > -20 && ax < VW + 20 && ay > -20 && ay < VH + 20) {
        ctx.strokeStyle = "rgba(240,196,99,0.7)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ax - 6, ay);
        ctx.lineTo(ax - 2, ay);
        ctx.moveTo(ax + 2, ay);
        ctx.lineTo(ax + 6, ay);
        ctx.moveTo(ax, ay - 6);
        ctx.lineTo(ax, ay - 2);
        ctx.moveTo(ax, ay + 2);
        ctx.lineTo(ax, ay + 6);
        ctx.stroke();
      }
    }

    for (let i = start; i < end; i++) {
      const p = props[i] as Prop;
      if (p.kind !== "fire") continue;
      const ox = isoX(p.x, p.y);
      const oy = isoY(p.x, p.y);
      if (ox < -110 || ox > VW + 110) continue;
      const pulse = 0.075 + Math.sin(elapsed * 5.2 + i) * 0.012;
      const g = ctx.createRadialGradient(ox, oy - 6, 4, ox, oy - 6, 84);
      g.addColorStop(0, `rgba(255,172,84,${pulse.toFixed(3)})`);
      g.addColorStop(0.5, `rgba(232,122,54,${(pulse * 0.55).toFixed(3)})`);
      g.addColorStop(1, "rgba(232,122,54,0)");
      ctx.fillStyle = g;
      ctx.fillRect(ox - 84, oy - 90, 168, 168);
    }

    if (weather === "rain") {
      ctx.strokeStyle = "rgba(196,214,224,0.28)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      const drift = (elapsed * 190) % 64;
      for (let i = 0; i < 64; i++) {
        const rx = (i * 97 + Math.floor(elapsed * 31)) % (VW + 40) - 20;
        const ry = (i * 53 + drift) % (VH + 40) - 20;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 9);
      }
      ctx.stroke();
    } else if (weather === "fog") {
      const drift = Math.sin(elapsed * 0.15) * 20;
      const g = ctx.createRadialGradient(VW / 2 + drift, VH / 2, VH * 0.2, VW / 2 + drift, VH / 2, VH * 0.95);
      g.addColorStop(0, "rgba(206,212,204,0.05)");
      g.addColorStop(1, "rgba(206,212,204,0.19)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VW, VH);
    }

    const season = (state.day - 1) % 4;
    if (season === 3) {
      ctx.fillStyle = "rgba(206,222,238,0.1)";
      ctx.fillRect(0, 0, VW, VH);
      ctx.fillStyle = "rgba(240,248,255,0.75)";
      for (let i = 0; i < 90; i++) {
        const sx = (i * 131 + Math.floor(elapsed * 22) * (1 + (i % 3))) % (VW + 20) - 10;
        const sy = (i * 71 + Math.floor(elapsed * 42) + Math.sin(elapsed + i) * 6) % (VH + 20) - 10;
        ctx.fillRect(sx, sy, 1.2, 1.6);
      }
    } else if (season === 1) {
      ctx.fillStyle = "rgba(255,196,110,0.055)";
      ctx.fillRect(0, 0, VW, VH);
    } else if (season === 2) {
      ctx.fillStyle = "rgba(214,142,64,0.055)";
      ctx.fillRect(0, 0, VW, VH);
      ctx.fillStyle = "rgba(190,120,52,0.5)";
      for (let i = 0; i < 26; i++) {
        const sx = (i * 157 + Math.floor(elapsed * 16)) % (VW + 30) - 15;
        const sy = (i * 89 + Math.floor(elapsed * 26) + Math.sin(elapsed * 1.7 + i) * 10) % (VH + 20) - 10;
        ctx.fillRect(sx, sy, 2.2, 1.2);
      }
    }

    const tint = timeTint(state.clock);
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, VW, VH);
    }

    const n = nightAmount(state.clock);
    if (n > 0.02) {
      const lc = light.ctx;
      lc.clearRect(0, 0, VW, VH);
      lc.fillStyle = `rgba(9, 15, 32, ${(0.7 * n).toFixed(3)})`;
      lc.fillRect(0, 0, VW, VH);
      lc.globalCompositeOperation = "destination-out";
      const glow = (gx: number, gy: number, r: number, a: number): void => {
        const g = lc.createRadialGradient(gx, gy, 4, gx, gy, r);
        g.addColorStop(0, `rgba(0,0,0,${a})`);
        g.addColorStop(0.55, `rgba(0,0,0,${a * 0.8})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        lc.fillStyle = g;
        lc.beginPath();
        lc.arc(gx, gy, r, 0, Math.PI * 2);
        lc.fill();
      };
      glow(playerX, playerY - 8, (state.flashlightOn ? 300 : 150) + Math.sin(elapsed * 2.3) * 2, 0.92);
      for (const c of world.containers) {
        if (c.kind !== "car") continue;
        const ox = isoX(c.x, c.y);
        const oy = isoY(c.x, c.y);
        if (ox < -90 || ox > VW + 90) continue;
        glow(ox, oy - 4, 140, 0.4);
      }
      for (let i = start; i < end; i++) {
        const p = props[i] as Prop;
        if (p.kind !== "fire") continue;
        const ox = isoX(p.x, p.y);
        const oy = isoY(p.x, p.y);
        if (ox < -90 || ox > VW + 90) continue;
        glow(ox, oy - 4, 184 + Math.sin(elapsed * 7 + i) * 6, 0.85);
      }
      for (const st of state.structures) {
        if (st.kind !== "campfire") continue;
        const ox = isoX(st.x, st.y);
        const oy = isoY(st.x, st.y);
        if (ox < -90 || ox > VW + 90) continue;
        glow(ox, oy - 4, 180, 0.8);
      }
      lc.globalCompositeOperation = "source-over";
      ctx.drawImage(light.canvas, 0, 0, VW, VH);
    }

    const grade = ctx.createLinearGradient(0, 0, 0, VH);
    grade.addColorStop(0, "rgba(48,74,104,0.13)");
    grade.addColorStop(0.42, "rgba(0,0,0,0)");
    grade.addColorStop(1, "rgba(92,64,30,0.12)");
    ctx.fillStyle = grade;
    ctx.fillRect(0, 0, VW, VH);

    if (!vignette) {
      const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.4, VW / 2, VH / 2, VH * 0.98);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.3)");
      vignette = g;
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, VW, VH);

    const cold = Math.max(0, Math.min(1, (28 - state.vitals.warmth) / 28));
    if (cold > 0.02 && !state.dead) {
      const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.95);
      g.addColorStop(0, "rgba(120,150,190,0)");
      g.addColorStop(1, `rgba(120,150,190,${(cold * 0.3).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VW, VH);
    }
    if (state.vitals.food < 15 && !state.dead) {
      const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.4, VW / 2, VH / 2, VH * 0.96);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(10,8,4,0.28)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VW, VH);
    }
    if (state.player.hurtT > 0 && !state.dead) {
      const a = Math.min(0.5, state.player.hurtT * 0.85);
      const hurt = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.3, VW / 2, VH / 2, VH * 0.92);
      hurt.addColorStop(0, "rgba(120,20,14,0)");
      hurt.addColorStop(1, `rgba(120,20,14,${a.toFixed(3)})`);
      ctx.fillStyle = hurt;
      ctx.fillRect(0, 0, VW, VH);
    }

    if (!minimap || minimap.world !== world) {
      minimap = { world, canvas: buildMinimap(world) };
    }
    drawMinimap(ctx, state, world, cam, minimap.canvas);
  }

  function drawPoiLabels(ctx: Ctx, state: GameState, world: World, cx: number, cy: number): void {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 8.5px -apple-system, BlinkMacSystemFont, sans-serif";
    for (const poi of world.pois) {
      if (!poi.discovered || poi.kind === "town") continue;
      const dx = poi.x - state.player.x;
      const dy = poi.y - state.player.y;
      if (dx * dx + dy * dy > 280 * 280) continue;
      const ox = isoX(poi.x, poi.y);
      const oy = isoY(poi.x, poi.y);
      if (ox < -80 || ox > VW + 80 || oy < -30 || oy > VH + 40) continue;
      const w = ctx.measureText(poi.name).width + 10;
      ctx.fillStyle = "rgba(13,17,16,0.72)";
      ctx.beginPath();
      ctx.roundRect(ox - w / 2, oy - 26, w, 12, 3);
      ctx.fill();
      ctx.fillStyle = "#f0c463";
      ctx.fillText(poi.name, ox, oy - 20);
    }
  }


  function drawInteriorShell(ctx: Ctx, b: Building): void {
    type V2 = [number, number];
    const lerp2 = (a: V2, c: V2, t: number): V2 => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t];
    const poly = (pts: V2[], fill: string): void => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const line = (a: V2, c: V2, color: string, w: number): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.stroke();
    };

    const x0i = b.x * TILE;
    const y0i = b.y * TILE;
    const x1i = (b.x + b.w) * TILE;
    const y1i = (b.y + b.h) * TILE;
    const HI = 54;
    const upI = (pt: V2, h: number): V2 => [pt[0], pt[1] - h * ISO_K];
    const inw: V2 = [isoX(x0i, y0i), isoY(x0i, y0i)];
    const ine: V2 = [isoX(x1i, y0i), isoY(x1i, y0i)];
    const isw: V2 = [isoX(x0i, y1i), isoY(x0i, y1i)];
    const ise: V2 = [isoX(x1i, y1i), isoY(x1i, y1i)];
    const plaster = b.kind === "house" ? "#a89a80" : "#8f8a80";
    const warm = plaster;
    // far walls, inside faces: light plaster so the room reads enclosed
    poly([inw, ine, upI(ine, HI), upI(inw, HI)], plaster);
    poly([inw, isw, upI(isw, HI), upI(inw, HI)], "#8a7d67");
    // damp patch / shadow gradient in the corner
    ctx.save();
    ctx.globalAlpha = 0.16;
    poly([inw, upI(inw, HI), upI(lerp2(inw, ine, 0.22), HI), lerp2(inw, ine, 0.22)], "rgba(40,32,22,1)");
    ctx.restore();
    // wainscot boards along the base of both walls
    ctx.save();
    ctx.globalAlpha = 0.5;
    poly([upI(inw, 14), upI(ine, 14), ine, inw], "#6b533a");
    poly([upI(inw, 14), upI(isw, 14), isw, inw], "#5d4832");
    ctx.restore();
    // window on the north wall: frame, sky, mullions
    const wa = lerp2(inw, ine, 0.55);
    const wb = lerp2(inw, ine, 0.85);
    const wTop = 46;
    const wBot = 24;
    poly([upI(wa, wTop), upI(wb, wTop), upI(wb, wBot), upI(wa, wBot)], "#3c3020");
    const wi0 = lerp2(upI(wa, wTop), upI(wa, wBot), 0.12);
    const wi1 = lerp2(upI(wb, wTop), upI(wb, wBot), 0.12);
    const wi2 = lerp2(upI(wb, wTop), upI(wb, wBot), 0.88);
    const wi3 = lerp2(upI(wa, wTop), upI(wa, wBot), 0.88);
    poly([wi0, wi1, wi2, wi3], "#b9cdd2");
    ctx.globalAlpha = 0.5;
    poly([wi0, wi1, lerp2(wi1, wi2, 0.5), lerp2(wi3, wi2, 0.5)], "#e7f2f4");
    ctx.globalAlpha = 1;
    line(lerp2(wi0, wi3, 0.5), lerp2(wi1, wi2, 0.5), "#3c3020", 2);
    // wallpaper stripe + chair rail + skirting on both walls
    const rail = (a: V2, bb: V2, col: string, h: number, w: number): void => {
      const a2 = upI(a, h);
      const b2 = upI(bb, h);
      line(a2, b2, col, w);
    };
    rail(inw, ine, "rgba(30,24,16,0.6)", 3, 2);
    rail(inw, isw, "rgba(30,24,16,0.6)", 3, 2);
    rail(inw, ine, "rgba(120,104,80,0.55)", 22, 1.5);
    rail(inw, isw, "rgba(120,104,80,0.55)", 22, 1.5);
    rail(inw, ine, "rgba(226,214,186,0.28)", HI, 2);
    rail(inw, isw, "rgba(226,214,186,0.28)", HI, 2);
    // ceiling shadow falling onto the floor from the far corner
    ctx.save();
    ctx.globalAlpha = 0.22;
    poly([inw, ine, ise, isw], "rgba(18,14,10,1)");
    ctx.globalAlpha = 0.1;
    poly([[inw[0], inw[1]], [ise[0], ise[1]], [isw[0], isw[1]]], "rgba(0,0,0,1)");
    ctx.restore();
    // a framed picture and a shelf bracket so walls are not blank
    const picA = lerp2(inw, ine, 0.32);
    const picB = lerp2(inw, ine, 0.44);
    poly([upI(picA, 40), upI(picB, 40), upI(picB, 31), upI(picA, 31)], "#2a2318");
    poly([upI(picA, 39), upI(picB, 39), upI(picB, 32), upI(picA, 32)], "#8e9578");
    // doorway: the south wall is open to camera, so show the frame + light pool
    const dmid = lerp2(isw, ise, 0.5);
    const dl = lerp2(isw, ise, 0.18);
    const dr = lerp2(isw, ise, 0.82);
    ctx.save();
    ctx.globalAlpha = 0.3;
    poly([[dl[0], dl[1]], [dr[0], dr[1]], [dmid[0], dmid[1] - 34 * ISO_K], [dmid[0] - 6, dmid[1] - 34 * ISO_K]], "rgba(255,236,186,1)");
    ctx.restore();
      }

  function drawFurniture(ctx: Ctx, kind: FurnitureKind, ox: number, oy: number, elapsed: number): void {
    const hw = 7 * ISO_K;
    const hd = 5 * ISO_K * 0.5;
    const box = (h: number, top: string, left: string, right: string): void => {
      ctx.fillStyle = left;
      ctx.beginPath();
      ctx.moveTo(ox - hw, oy - h);
      ctx.lineTo(ox, oy - h + hd);
      ctx.lineTo(ox, oy + hd);
      ctx.lineTo(ox - hw, oy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = right;
      ctx.beginPath();
      ctx.moveTo(ox + hw, oy - h);
      ctx.lineTo(ox, oy - h + hd);
      ctx.lineTo(ox, oy + hd);
      ctx.lineTo(ox + hw, oy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = top;
      ctx.beginPath();
      ctx.moveTo(ox - hw, oy - h);
      ctx.lineTo(ox, oy - h - hd);
      ctx.lineTo(ox + hw, oy - h);
      ctx.lineTo(ox, oy - h + hd);
      ctx.closePath();
      ctx.fill();
    };
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(ART, ART);
    ctx.translate(-ox, -oy);
    // ground contact so furniture does not float on the boards
    ctx.fillStyle = "rgba(24,16,10,0.3)";
    ctx.beginPath();
    ctx.ellipse(ox + 0.6, oy + 1.2, hw * 1.05, hd * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    switch (kind) {
      case "bed": {
        // frame + legs
        ctx.fillStyle = "#3a2f22";
        ctx.fillRect(ox - hw, oy - 3, 1.6, 3.4);
        ctx.fillRect(ox + hw - 1.6, oy - 3, 1.6, 3.4);
        box(3, "#6d5a44", "#4a3d2f", "#3c3226");
        // mattress + duvet
        box(6.5, "#c3bba8", "#8e8a7c", "#6f6b60");
        ctx.fillStyle = "#b9c2c9";
        ctx.beginPath();
        ctx.moveTo(ox - hw + 0.8, oy - 7.6);
        ctx.lineTo(ox, oy - 7.6 + hd);
        ctx.lineTo(ox + hw - 0.8, oy - 7.6);
        ctx.lineTo(ox + hw - 1.6, oy - 5.4);
        ctx.lineTo(ox, oy - 5.4 + hd);
        ctx.lineTo(ox - hw + 1.6, oy - 5.4);
        ctx.closePath();
        ctx.fill();
        // duvet folds
        ctx.strokeStyle = "rgba(84,96,106,0.5)";
        ctx.lineWidth = 0.5;
        for (let k = 0; k < 3; k++) {
          ctx.beginPath();
          ctx.moveTo(ox - hw + 2 + k * 3, oy - 7 + hd * 0.6);
          ctx.lineTo(ox - hw + 1 + k * 3, oy - 5.6);
          ctx.stroke();
        }
        // pillow + headboard
        ctx.fillStyle = "#e6dfcc";
        ctx.beginPath();
        ctx.ellipse(ox - 3.4, oy - 8.2, 4.2, 2.4, -0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath();
        ctx.ellipse(ox - 4.2, oy - 8.6, 2.2, 1.1, -0.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#4b3a29";
        ctx.fillRect(ox - hw + 0.6, oy - 12, hw * 2 - 1.2, 1.8);
        break;
      }
      case "fridge": {
        box(16, "#d6dbd6", "#a3aca8", "#828c8a");
        // door seam + handle
        ctx.fillStyle = "rgba(70,80,78,0.55)";
        ctx.fillRect(ox - hw + 1, oy - 11.4, hw * 2 - 2, 0.7);
        ctx.fillStyle = "#5b6462";
        ctx.fillRect(ox + hw - 3.2, oy - 15.4, 1.5, 3.6);
        ctx.fillRect(ox + hw - 3.2, oy - 10.4, 1.5, 3.2);
        // magnets and a shopping list
        ctx.fillStyle = "#c9603f";
        ctx.fillRect(ox - 2.4, oy - 14.2, 1.2, 1.2);
        ctx.fillStyle = "#e8e2cf";
        ctx.fillRect(ox - 0.4, oy - 15.4, 2.2, 2.6);
        ctx.fillStyle = "rgba(60,50,40,0.4)";
        for (let i = 0; i < 3; i++) ctx.fillRect(ox - 0.1, oy - 15 + i * 0.7, 1.6, 0.3);
        // kick plate
        ctx.fillStyle = "#3f4644";
        ctx.fillRect(ox - hw + 1, oy - 1.2, hw * 2 - 2, 1.2);
        break;
      }
      case "freezer": {
        box(12, "#c6cfd2", "#98a3a6", "#7c878a");
        ctx.fillStyle = "#b3bec2";
        ctx.beginPath();
        ctx.moveTo(ox - hw + 0.6, oy - 11.6);
        ctx.lineTo(ox, oy - 11.6 - hd * 0.9);
        ctx.lineTo(ox + hw - 0.6, oy - 11.6);
        ctx.lineTo(ox, oy - 11.6 + hd * 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#5c6669";
        ctx.fillRect(ox - 2, oy - 15.6, 4, 1);
        // frost creeping at the lid
        ctx.fillStyle = "rgba(226,244,250,0.5)";
        ctx.fillRect(ox - hw + 1.2, oy - 12.4, hw * 1.4, 0.8);
        break;
      }
      case "cooker": {
        box(11, "#4f5457", "#383d3f", "#2c3032");
        // hob rings
        ctx.fillStyle = "#22262a";
        for (const [dx, dy] of [[-3.6, -1.6], [2.6, -2.2], [-2.4, 1.8], [3.4, 1.2]] as Array<[number, number]>) {
          ctx.beginPath();
          ctx.ellipse(ox + dx, oy - 11 + dy, 1.9, 1.1, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // burner glow when in use
        const glow = 0.12 + Math.sin(elapsed * 2.1) * 0.05;
        ctx.fillStyle = `rgba(240,138,64,${glow.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(ox + 2.6, oy - 13.2, 2.2, 1.3, 0, 0, Math.PI * 2);
        ctx.fill();
        // oven door with a smoked window + handle
        ctx.fillStyle = "#31363a";
        ctx.fillRect(ox - hw + 1, oy - 8.4, hw * 2 - 2, 5.4);
        ctx.fillStyle = "rgba(120,140,150,0.35)";
        ctx.fillRect(ox - hw + 2.2, oy - 7.2, hw * 2 - 4.4, 3.2);
        ctx.fillStyle = "#8d949a";
        ctx.fillRect(ox - hw + 2, oy - 8.8, hw * 2 - 4, 0.8);
        // knobs
        ctx.fillStyle = "#20242a";
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.arc(ox - hw + 2.4 + k * 1.9, oy - 1.6, 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "workbench": {
        box(9, "#a67c4e", "#7d5c37", "#5f452a");
        // vice
        ctx.fillStyle = "#596166";
        ctx.fillRect(ox + 3, oy - 13, 3.4, 2.4);
        ctx.fillStyle = "#3d4448";
        ctx.fillRect(ox + 3.6, oy - 14.4, 2.2, 1.6);
        // saw + nails + sawdust
        ctx.strokeStyle = "#c9ced1";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(ox - 5.4, oy - 11.4);
        ctx.lineTo(ox - 1.2, oy - 14.6);
        ctx.stroke();
        ctx.fillStyle = "#b08a52";
        ctx.fillRect(ox - 5.6, oy - 10.6, 4.4, 0.8);
        ctx.fillStyle = "#d8d2c2";
        for (let k = 0; k < 4; k++) ctx.fillRect(ox - 2 + k * 1.2, oy - 11.6 + (k % 2) * 0.5, 0.7, 0.3);
        // apron front panel
        ctx.fillStyle = "rgba(40,28,16,0.35)";
        ctx.fillRect(ox - hw + 1.2, oy - 6.4, hw * 2 - 2.4, 0.9);
        break;
      }
      case "table": {
        // four legs
        ctx.fillStyle = "#4e3a25";
        for (const [dx, dy] of [[-5, -1], [5, -1], [-5, 2.4], [5, 2.4]] as Array<[number, number]>) {
          ctx.fillRect(ox + dx - 0.6, oy - 6 + dy, 1.2, 6.4);
        }
        box(8, "#8a6a44", "#6a4f31", "#523c25");
        // plate, mug, candle
        ctx.fillStyle = "#e8e2d0";
        ctx.beginPath();
        ctx.ellipse(ox - 2, oy - 9.6, 2.6, 1.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(150,140,120,0.8)";
        ctx.beginPath();
        ctx.ellipse(ox - 2, oy - 9.6, 1.5, 0.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#cfd6d8";
        ctx.fillRect(ox + 2.6, oy - 11.4, 1.7, 1.9);
        ctx.strokeStyle = "#cfd6d8";
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.arc(ox + 4.5, oy - 10.4, 0.8, -1.2, 1.2);
        ctx.stroke();
        ctx.fillStyle = "#f2e2b0";
        ctx.fillRect(ox + 5.4, oy - 9.2, 0.9, 1.6);
        break;
      }
      case "shelf": {
        box(14, "#7a5a38", "#563d26", "#43301d");
        // three shelves with goods
        for (let s = 0; s < 3; s++) {
          const y = oy - 13 + s * 3.6;
          ctx.fillStyle = "rgba(28,20,12,0.5)";
          ctx.fillRect(ox - hw + 1, y, hw * 2 - 2, 0.8);
          const r = Math.sin(s * 12.9 + ox) * 0.5 + 0.5;
          ctx.fillStyle = r > 0.5 ? "#8d5f3a" : "#6f7f5c";
          ctx.fillRect(ox - hw + 2, y - 2.2, 1.6, 2.2);
          ctx.fillRect(ox - hw + 3.9, y - 1.8, 1.3, 1.8);
          ctx.fillStyle = "#c9b98d";
          ctx.fillRect(ox + 1.4, y - 2.4, 2.4, 2.4);
          ctx.fillStyle = "#9aa9ae";
          ctx.fillRect(ox + 4.4, y - 1.9, 1.1, 1.9);
        }
        break;
      }
      case "wardrobe": {
        box(16, "#6f5133", "#4e3821", "#3b2a19");
        // two doors with handles + top box
        ctx.fillStyle = "rgba(28,20,12,0.45)";
        ctx.fillRect(ox - 0.35, oy - 15, 0.8, 13);
        ctx.fillStyle = "#c9a24e";
        ctx.fillRect(ox - 1.6, oy - 9.4, 0.7, 1.4);
        ctx.fillRect(ox + 0.9, oy - 9.4, 0.7, 1.4);
        ctx.fillStyle = "#5a4028";
        ctx.fillRect(ox - hw + 0.6, oy - 17.4, hw * 2 - 1.2, 2);
        ctx.fillStyle = "rgba(226,206,164,0.25)";
        ctx.fillRect(ox - hw + 1, oy - 17, 2.6, 1.2);
        break;
      }
      case "counter": {
        box(10, "#a4804f", "#7b5c30", "#5e4620");
        // till, newspaper, mug
        ctx.fillStyle = "#3f4a4c";
        ctx.fillRect(ox - 4.4, oy - 14.4, 3.4, 2.6);
        ctx.fillStyle = "#9fb6b8";
        ctx.fillRect(ox - 4, oy - 15.6, 2.6, 1.4);
        ctx.fillStyle = "#e2dcc8";
        ctx.fillRect(ox + 0.6, oy - 12.4, 3.4, 1.9);
        ctx.fillStyle = "rgba(60,50,40,0.35)";
        ctx.fillRect(ox + 0.9, oy - 11.9, 2.8, 0.3);
        ctx.fillRect(ox + 0.9, oy - 11.2, 2.2, 0.3);
        ctx.fillStyle = "#c8d0d2";
        ctx.fillRect(ox + 4.8, oy - 13.2, 1.4, 1.6);
        break;
      }
      default:
        box(8, "#7d6a4e", "#5c4d38", "#473a29");
        break;
    }
    ctx.restore();
  }

  function drawFolk(
    ctx: Ctx,
    state: GameState,
    world: World,
    elapsed: number,
  ): void {
    for (const f of state.folk) {
      const pose = folkPose(f, state.clock, world);
      const fx = isoX(pose.x, pose.y);
      const fy = isoY(pose.x, pose.y);
      if (fx < -80 || fx > VW + 80 || fy < -90 || fy > VH + 90) continue;
      const dxp = pose.x - state.player.x;
      const dyp = pose.y - state.player.y;
      const dist2 = dxp * dxp + dyp * dyp;
      const look = FOLK_LOOK[f.prof];
      drawShadow(ctx, fx, fy, 6 * ART);
      const bob = pose.working ? Math.sin(elapsed * 2.6 + f.id) * 0.7 : 0;
      const stride = pose.inside ? 0 : Math.sin(elapsed * 5.4 + f.id * 1.7) * 0.9;

      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(ART, ART);

      // legs
      ctx.fillStyle = "#3a3730";
      ctx.beginPath();
      ctx.roundRect(-4 + stride * 0.6, -6, 3.4, 6.4, 1.4);
      ctx.roundRect(0.6 - stride * 0.6, -6, 3.4, 6.4, 1.4);
      ctx.fill();
      // torso
      ctx.fillStyle = look.body;
      ctx.beginPath();
      ctx.roundRect(-4.6, -19 + bob, 9.2, 14, 3);
      ctx.fill();
      // apron / work wear
      ctx.fillStyle = look.apron;
      ctx.beginPath();
      ctx.roundRect(-3.8, -12.5 + bob, 7.6, 7, 1.6);
      ctx.fill();
      // arms
      ctx.fillStyle = look.body;
      ctx.beginPath();
      ctx.roundRect(-6 + stride * 0.4, -18 + bob, 2.2, 8, 1);
      ctx.roundRect(3.8 - stride * 0.4, -18 + bob, 2.2, 8, 1);
      ctx.fill();
      // head + hair
      ctx.fillStyle = "#c9a67e";
      ctx.beginPath();
      ctx.arc(0, -22.4 + bob, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = look.hat;
      ctx.beginPath();
      ctx.ellipse(0, -25 + bob, 5.4, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -25.6 + bob, 2.6, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (pose.working) {
        ctx.strokeStyle = "rgba(240,196,99,0.28)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 16, 6, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (dist2 < 150 * 150) {
        ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const label = `${f.name}`;
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = "rgba(13,17,16,0.7)";
        ctx.beginPath();
        ctx.roundRect(fx - w / 2, fy - 66, w, 13, 3);
        ctx.fill();
        ctx.fillStyle = "#e8dcc0";
        ctx.fillText(label, fx, fy - 59.5);
      }
    }
  }

  type P = [number, number];

  function drawRoofs(ctx: Ctx, state: GameState, world: World): void {
    const pxw = state.player.x;
    const pyw = state.player.y;
    type V2 = [number, number];
    const lerp2 = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const poly = (pts: V2[], fill: string): void => {
      if (pts.length < 3) return;
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1]);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const line = (a: V2, b: V2, color: string, w: number): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    };

    for (const b of world.buildings) {
      const inX = pxw >= b.x * TILE && pxw <= (b.x + b.w) * TILE;
      const inY = pyw >= b.y * TILE && pyw <= (b.y + b.h) * TILE;
      // Standing inside: the roof comes off and you see the room.
      if (inX && inY) continue;
      const x0 = b.x * TILE;
      const y0 = b.y * TILE;
      const x1 = (b.x + b.w) * TILE;
      const y1 = (b.y + b.h) * TILE;
      const nw: V2 = [isoX(x0, y0), isoY(x0, y0)];
      const ne: V2 = [isoX(x1, y0), isoY(x1, y0)];
      const se: V2 = [isoX(x1, y1), isoY(x1, y1)];
      const sw: V2 = [isoX(x0, y1), isoY(x0, y1)];
      if (Math.max(nw[0], ne[0], se[0], sw[0]) < -120) continue;
      if (Math.min(nw[0], ne[0], se[0], sw[0]) > VW + 120) continue;
      if (Math.min(nw[1], ne[1], se[1], sw[1]) > VH + 120) continue;
      if (Math.max(nw[1], ne[1], se[1], sw[1]) < -220) continue;

      const H = 68;
      const up = (p: V2, h: number): V2 => [p[0], p[1] - h * ISO_K];
      const tne = up(ne, H);
      const tse = up(se, H);
      const tsw = up(sw, H);
      const tnw = up(nw, H);

      const solid = b.kind === "shop" || b.kind === "police" || b.kind === "clinic" || b.kind === "pharmacy";
      const barn = b.kind === "barn" || b.kind === "warehouse";
      const brick = b.kind === "apartment" || b.kind === "school" || b.kind === "police";
      const tone = hash2(b.id * 13 + 5, b.x, b.y);

      // ---- contact shadow: buildings must sit in the dirt, not float ----
      ctx.save();
      ctx.globalAlpha = 0.16;
      poly(
        [
          [ne[0] + 6, ne[1] + 5],
          [se[0] + 9, se[1] + 7],
          [sw[0] - 4, sw[1] + 6],
          [sw[0] - 5, sw[1] + 1],
          [se[0] + 3, se[1] + 2],
        ],
        "#000000",
      );
      ctx.restore();

      // ---- wall faces: two visible sides with siding, plinth and trim ----
      const faceWall = (p0: V2, p1: V2, p3: V2, p2: V2, side: number): ((u: number, v: number) => V2) => {
        const at = (u: number, v: number): V2 => lerp2(lerp2(p0, p1, u), lerp2(p3, p2, u), v);
        const lit = side === 0;
        const wall = barn ? (lit ? "#8d6c46" : "#7a5a38") : solid || brick ? (lit ? "#c3b394" : "#a99a7e") : lit ? "#d0bd99" : "#b6a480";
        poly([p0, p1, p2, p3], wall);

        // ambient occlusion under the eaves and at the foot
        ctx.save();
        ctx.globalAlpha = 0.22;
        poly([at(0, 0), at(1, 0), at(1, 0.1), at(0, 0.1)], "#100c08");
        ctx.globalAlpha = 0.18;
        poly([at(0, 0.9), at(1, 0.9), at(1, 1), at(0, 1)], "#120d08");
        ctx.restore();

        // siding: planks on timber, courses on brick/plaster
        const rows = brick ? 12 : barn ? 9 : 7;
        ctx.strokeStyle = "rgba(42,31,20,0.26)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let r = 1; r < rows; r++) {
          const v = r / rows;
          const a0 = at(0, v);
          const a1 = at(1, v);
          ctx.moveTo(a0[0], a0[1]);
          ctx.lineTo(a1[0], a1[1]);
        }
        ctx.stroke();
        if (brick) {
          ctx.strokeStyle = "rgba(58,44,30,0.2)";
          ctx.beginPath();
          for (let r = 0; r < rows; r++) {
            const v0 = r / rows;
            const v1 = (r + 1) / rows;
            const off = r % 2 === 0 ? 0 : 0.5;
            for (let c = 0; c < 6; c++) {
              const u = (c + off) / 6;
              if (u <= 0 || u >= 1) continue;
              const b0 = at(u, v0);
              const b1 = at(u, v1);
              ctx.moveTo(b0[0], b0[1]);
              ctx.lineTo(b1[0], b1[1]);
            }
          }
          ctx.stroke();
        }
        // vertical corner boards
        ctx.globalAlpha = 0.3;
        line(at(0.006, 0), at(0.006, 1), lit ? "#f2e6c8" : "#d8c9a6", 2.2);
        line(at(0.994, 0), at(0.994, 1), lit ? "#3a2c1e" : "#2b2016", 2);
        ctx.globalAlpha = 1;
        // plinth
        poly([at(0, 0.955), at(1, 0.955), at(1, 1), at(0, 1)], solid ? "#5f574b" : barn ? "#4c3a22" : "#6a5d4a");
        // grime streaks under the eaves
        for (let g = 0; g < 5; g++) {
          const gu = 0.1 + ((b.id * 7 + g * 13) % 80) / 100;
          ctx.globalAlpha = 0.12;
          line(at(gu, 0.1), at(gu, 0.45 + ((g * 37) % 30) / 100), "#241a10", 1.4 + (g % 3));
          ctx.globalAlpha = 1;
        }
        return at;
      };

      const eastAt = faceWall(tne, tse, ne, se, 0);
      const southAt = faceWall(tsw, tse, sw, se, 1);

      // ---- windows ----
      const winAt = (at: (u: number, v: number) => V2, u: number): void => {
        const hw = 0.055;
        const v0 = 0.26;
        const v1 = 0.62;
        const corners = [at(u - hw, v0), at(u + hw, v0), at(u + hw, v1), at(u - hw, v1)];
        poly(corners, "#4b3a29");
        const g0 = at(u - hw + 0.012, v0 + 0.04);
        const g1 = at(u + hw - 0.012, v0 + 0.04);
        const g2 = at(u + hw - 0.012, v1 - 0.02);
        const g3 = at(u - hw + 0.012, v1 - 0.02);
        const night = nightAmount(state.clock);
        const warm = night > 0.25 && b.kind !== "barn" && b.kind !== "warehouse";
        const grad = ctx.createLinearGradient(g0[0], g0[1], g3[0], g3[1]);
        if (warm) {
          grad.addColorStop(0, "#f0c274");
          grad.addColorStop(1, "#c98f42");
        } else {
          grad.addColorStop(0, "#6d7d84");
          grad.addColorStop(0.5, "#4c5a63");
          grad.addColorStop(1, "#33404a");
        }
        poly([g0, g1, g2, g3], "#000000");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(g0[0], g0[1]);
        ctx.lineTo(g1[0], g1[1]);
        ctx.lineTo(g2[0], g2[1]);
        ctx.lineTo(g3[0], g3[1]);
        ctx.closePath();
        ctx.fill();
        // reflection streak
        ctx.globalAlpha = 0.18;
        poly([at(u - hw + 0.02, v0 + 0.1), at(u - hw + 0.035, v0 + 0.1), at(u + hw - 0.03, v1 - 0.06), at(u + hw - 0.05, v1 - 0.06)], "#e8f2f4");
        ctx.globalAlpha = 1;
        // muntins
        line(at(u, v0 + 0.04), at(u, v1 - 0.02), "rgba(38,28,18,0.9)", 1.2);
        line(at(u - hw + 0.012, (v0 + v1) / 2), at(u + hw - 0.012, (v0 + v1) / 2), "rgba(38,28,18,0.9)", 1.2);
        // sill + lintel
        poly([at(u - hw - 0.012, v1 - 0.005), at(u + hw + 0.012, v1 - 0.005), at(u + hw + 0.012, v1 + 0.02), at(u - hw - 0.012, v1 + 0.02)], "#e2d3b2");
        poly([at(u - hw - 0.01, v0 - 0.03), at(u + hw + 0.01, v0 - 0.03), at(u + hw + 0.01, v0), at(u - hw - 0.01, v0)], "#3d2e1f");
        // shutters
        if (!solid && !barn) {
          poly([at(u - hw - 0.06, v0 + 0.01), at(u - hw - 0.018, v0 + 0.01), at(u - hw - 0.018, v1), at(u - hw - 0.06, v1)], "#5a4326");
          poly([at(u + hw + 0.018, v0 + 0.01), at(u + hw + 0.06, v0 + 0.01), at(u + hw + 0.06, v1), at(u + hw + 0.018, v1)], "#5a4326");
        }
      };

      const wCountE = Math.max(1, Math.round((b.h * TILE) / 120));
      const wCountS = Math.max(1, Math.round((b.w * TILE) / 120));
      for (let k = 0; k < wCountE; k++) winAt(eastAt, (k + 0.5) / wCountE);
      for (let k = 0; k < wCountS; k++) winAt(southAt, (k + 0.5) / wCountS);

      // ---- door on the south face ----
      const doorU = Math.min(0.85, Math.max(0.15, (b.doorX - x0) / Math.max(1, x1 - x0)));
      const dHalf = 0.062;
      const dv0 = 0.55;
      const d0 = southAt(doorU - dHalf, dv0);
      const d1 = southAt(doorU + dHalf, dv0);
      const d2 = southAt(doorU + dHalf, 1);
      const d3 = southAt(doorU - dHalf, 1);
      poly([d0, d1, d2, d3], "#3a2a1b");
      poly([southAt(doorU - dHalf + 0.008, dv0 + 0.02), southAt(doorU + dHalf - 0.008, dv0 + 0.02), southAt(doorU + dHalf - 0.008, 0.985), southAt(doorU - dHalf + 0.008, 0.985)], barn ? "#6b5232" : "#5b4530");
      // panels
      ctx.globalAlpha = 0.4;
      line(southAt(doorU, dv0 + 0.04), southAt(doorU, 0.98), "#2c2015", 1);
      for (const vv of [0.68, 0.86]) line(southAt(doorU - dHalf + 0.01, vv), southAt(doorU + dHalf - 0.01, vv), "#2c2015", 1);
      ctx.globalAlpha = 1;
      // knob + step + awning
      const knob = southAt(doorU + dHalf - 0.016, 0.78);
      ctx.fillStyle = "#e0be7c";
      ctx.beginPath();
      ctx.arc(knob[0], knob[1], 1.3, 0, Math.PI * 2);
      ctx.fill();
      poly([southAt(doorU - dHalf - 0.02, 0.995), southAt(doorU + dHalf + 0.02, 0.995), southAt(doorU + dHalf + 0.03, 1.02), southAt(doorU - dHalf - 0.03, 1.02)], "#8d8577");
      poly([southAt(doorU - dHalf - 0.025, dv0 - 0.045), southAt(doorU + dHalf + 0.025, dv0 - 0.045), southAt(doorU + dHalf + 0.02, dv0 - 0.01), southAt(doorU - dHalf - 0.02, dv0 - 0.01)], "rgba(30,22,14,0.55)");
      // porch lamp: a warm bead of light over the door, always readable
      const lampP = southAt(doorU, dv0 - 0.075);
      ctx.fillStyle = "#2a2419";
      ctx.beginPath();
      ctx.arc(lampP[0], lampP[1], 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,222,150,0.85)";
      ctx.beginPath();
      ctx.arc(lampP[0], lampP[1], 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Standing in front of the house: cut the roof away so the facade reads,
      // the way PZ drops the roof of the building you walk up to.
      const frontView =
        pyw > y1 && pyw < y1 + TILE * 4 && pxw > x0 - TILE * 1.5 && pxw < x1 + TILE * 1.5;
      if (frontView) {
        // Roof cut away at the eave: keep a dim ghost of the slope plus a
        // clean cut line, so the house still reads as having a roof.
        const ghostA = up(sw, H + 40);
        const ghostB = up(se, H + 40);
        const ridge = lerp2(ghostA, ghostB, 0.5);
        ctx.save();
        ctx.globalAlpha = 0.2;
        poly([tsw, tse, ghostB, ridge, ghostA], "#1a1712");
        ctx.restore();
        line(ghostA, ghostB, "rgba(30,22,14,0.35)", 1);
        line(tsw, tse, "rgba(30,22,14,0.85)", 4);
        line(tsw, tse, "rgba(196,186,160,0.25)", 1);
        continue;
      }

      // ---- roof: ridge along x, gable facing the camera ----
      const eave = 5;
      const ymid = (y0 + y1) / 2;
      const rH = H + 46;
      const rA: V2 = [isoX(x0 - eave, ymid), isoY(x0 - eave, ymid) - rH * ISO_K];
      const rB: V2 = [isoX(x1 + eave, ymid), isoY(x1 + eave, ymid) - rH * ISO_K];
      const swE: V2 = [isoX(x0 - eave, y1 + eave), isoY(x0 - eave, y1 + eave) - H * ISO_K];
      const seE: V2 = [isoX(x1 + eave, y1 + eave), isoY(x1 + eave, y1 + eave) - H * ISO_K];
      const neE: V2 = [isoX(x1 + eave, y0 - eave), isoY(x1 + eave, y0 - eave) - H * ISO_K];

      const roofTop = solid ? "#4c545a" : barn ? "#7d6332" : tone > 0.5 ? "#7d4736" : "#6f4232";
      const roofDark = solid ? "#343a3e" : barn ? "#55421f" : "#4d2b20";
      const roofLite = solid ? "#616b71" : barn ? "#96803f" : "#8f5341";

      // south slope, shaded in courses
      poly([swE, seE, rB, rA], roofTop);
      const courses = 9;
      ctx.strokeStyle = "rgba(21,15,10,0.13)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < courses; i++) {
        const k = i / courses;
        const a1 = lerp2(swE, rA, k);
        const b1 = lerp2(seE, rB, k);
        ctx.moveTo(a1[0], a1[1]);
        ctx.lineTo(b1[0], b1[1]);
      }
      ctx.stroke();
      // staggered shingle tabs
      ctx.strokeStyle = "rgba(26,18,12,0.12)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let i = 0; i < courses; i++) {
        const k0 = i / courses;
        const k1 = (i + 1) / courses;
        const a0 = lerp2(swE, rA, k0);
        const b0 = lerp2(seE, rB, k0);
        const a1 = lerp2(swE, rA, k1);
        const b1 = lerp2(seE, rB, k1);
        const n = 14;
        for (let s = 0; s < n; s++) {
          const u = (s + (i % 2 ? 0.5 : 0)) / n;
          if (u <= 0.02 || u >= 0.98) continue;
          const t0 = lerp2(a0, b0, u);
          const t1 = lerp2(a1, b1, u);
          ctx.moveTo(t0[0], t0[1]);
          ctx.lineTo(t1[0], t1[1]);
        }
      }
      ctx.stroke();
      // a few broken/missing shingles for wear
      ctx.globalAlpha = 0.45;
      for (let i = 0; i < courses; i++) {
        if ((b.id + i) % 4 !== 0) continue;
        const k0 = i / courses;
        const k1 = (i + 1) / courses;
        const a0 = lerp2(swE, rA, k0);
        const b0 = lerp2(seE, rB, k0);
        const a1 = lerp2(swE, rA, k1);
        const b1 = lerp2(seE, rB, k1);
        const u = 0.2 + ((b.id * 7 + i * 11) % 60) / 100;
        poly(
          [lerp2(a1, b1, u), lerp2(a1, b1, Math.min(0.99, u + 0.05)), lerp2(a0, b0, Math.min(0.99, u + 0.05)), lerp2(a0, b0, u)],
          "#2b1c14",
        );
      }
      ctx.globalAlpha = 1;
      // gable end (east) in wall tone with trim
      poly([neE, seE, rB], barn ? "#7a5c3c" : solid ? "#a99a7e" : "#b6a480");
      ctx.globalAlpha = 0.2;
      for (let g = 1; g < 7; g++) {
        const tt = g / 7;
        line(lerp2(neE, seE, tt), lerp2(lerp2(neE, seE, tt), rB, 0.5), "#2a1f14", 0.9);
      }
      ctx.globalAlpha = 1;
      line(neE, rB, "rgba(240,232,208,0.28)", 1.6);
      line(seE, rB, "rgba(30,22,14,0.4)", 1.6);
      // attic vent
      const vent = lerp2(lerp2(neE, seE, 0.45), rB, 0.55);
      ctx.fillStyle = "#2e2418";
      ctx.beginPath();
      ctx.arc(vent[0], vent[1], 2.4, 0, Math.PI * 2);
      ctx.fill();

      // ridge cap + eave board + gutter
      line(rA, rB, roofLite, 3);
      line(rA, rB, "rgba(20,14,9,0.35)", 1);
      line(swE, seE, "#3b3226", 3);
      ctx.globalAlpha = 0.5;
      line(lerp2(swE, seE, 0), lerp2(swE, seE, 1), "#8d949a", 1);
      ctx.globalAlpha = 1;
      // downpipe at the near eave corner
      const dpA = lerp2(seE, [seE[0], seE[1] + H * ISO_K], 0.02);
      line([dpA[0] - 1, dpA[1]], [dpA[0] - 1, dpA[1] + H * ISO_K * 0.92], "rgba(40,36,30,0.65)", 2);

      // chimney
      const chX = isoX(x0 + (x1 - x0) * 0.72, ymid);
      const chY = isoY(x0 + (x1 - x0) * 0.72, ymid) - rH * ISO_K;
      poly([[chX - 5, chY - 16], [chX + 5, chY - 16], [chX + 5, chY + 6], [chX - 5, chY + 6]], solid ? "#6d6255" : "#7a5a44");
      poly([[chX - 6, chY - 18], [chX + 6, chY - 18], [chX + 6, chY - 15], [chX - 6, chY - 15]], "#4b4038");
      if (b.kind === "house" || b.kind === "cabin") {
        ctx.fillStyle = "rgba(214,214,206,0.16)";
        for (let i = 0; i < 3; i++) {
          const s = Math.sin(state.clock * 0.6 + i * 1.7) * 2.5;
          ctx.beginPath();
          ctx.arc(chX + s, chY - 22 - i * 6, 2.6 + i * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  /** Your ground: a staked boundary you can build inside. */
  function drawHomePlot(ctx: Ctx, state: GameState): void {
    const h = state.home;
    if (!h) return;
    const px = isoX(h.x, h.y);
    const py = isoY(h.x, h.y);
    if (px < -220 || px > VW + 220 || py < -220 || py > VH + 220) return;
    const r = 5 * TILE;
    const pts: Array<[number, number]> = [
      [isoX(h.x - r, h.y - r), isoY(h.x - r, h.y - r)],
      [isoX(h.x + r, h.y - r), isoY(h.x + r, h.y - r)],
      [isoX(h.x + r, h.y + r), isoY(h.x + r, h.y + r)],
      [isoX(h.x - r, h.y + r), isoY(h.x - r, h.y + r)],
    ];
    const mine = h.kind === "owned";
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = mine ? "rgba(240,196,99,0.55)" : "rgba(196,212,226,0.35)";
    ctx.beginPath();
    ctx.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    // corner stakes
    ctx.fillStyle = mine ? "#c9a24e" : "#8fa3b4";
    for (const p of pts) ctx.fillRect(p[0] - 1.6, p[1] - 1.6, 3.2, 3.2);
    ctx.font = "600 8.5px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = mine ? (h.town ? `Your lot - ${h.town}` : "Your homestead") : h.kind === "rented" ? "Your rented room" : "A friend's floor";
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = "rgba(13,17,16,0.66)";
    ctx.beginPath();
    ctx.roundRect(px - w / 2, py - 6, w, 12, 3);
    ctx.fill();
    ctx.fillStyle = mine ? "#f0c463" : "#cfdae4";
    ctx.fillText(label, px, py);
    ctx.restore();
  }

  function drawBuildingLabels(ctx: Ctx, state: GameState, world: World, cx: number, cy: number): void {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 8px -apple-system, BlinkMacSystemFont, sans-serif";
    for (const b of world.buildings) {
      const dx = b.doorX - state.player.x;
      const dy = b.doorY - state.player.y;
      if (dx * dx + dy * dy > 300 * 300) continue;
      const ox = isoX(b.doorX, b.doorY);
      const oy = isoY(b.doorX, b.doorY);
      if (ox < -70 || ox > VW + 70 || oy < -30 || oy > VH + 40) continue;
      const name = BUILDING_NAME[b.kind];
      const w = ctx.measureText(name).width + 9;
      ctx.fillStyle = "rgba(13,17,16,0.72)";
      ctx.beginPath();
      ctx.roundRect(ox - w / 2, oy - 31, w, 11, 3);
      ctx.fill();
      ctx.fillStyle = "rgba(246,240,226,0.92)";
      ctx.fillText(name, ox, oy - 25.5);
    }
  }

  function drawMinimap(ctx: Ctx, state: GameState, world: World, cam: Camera, canvas: HTMLCanvasElement): void {
    const size = Math.round(Math.min(104, VW * 0.22));
    const x0 = VW - size - 10;
    const y0 = 10;

    ctx.save();
    ctx.fillStyle = "rgba(13,17,16,0.8)";
    ctx.fillRect(x0 - 3, y0 - 3, size + 6, size + 6);
    ctx.strokeStyle = "rgba(232,226,212,0.22)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 2.5, y0 - 2.5, size + 5, size + 5);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(canvas, x0, y0, size, size);

    for (const poi of world.pois) {
      const mx = x0 + (poi.x / WORLD_PX) * size;
      const my = y0 + (poi.y / WORLD_PX) * size;
      if (poi.discovered) {
        ctx.fillStyle = "#f0c463";
        ctx.beginPath();
        ctx.arc(mx, my, 1.9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(20,24,20,0.85)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = "rgba(16,20,17,0.85)";
        ctx.beginPath();
        ctx.arc(mx, my, 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(240,196,99,0.5)";
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }

    const homeX = x0 + (world.spawn.x / WORLD_PX) * size;
    const homeY = y0 + (world.spawn.y / WORLD_PX) * size;
    ctx.strokeStyle = "rgba(180,205,220,0.85)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(homeX - 2.2, homeY + 2);
    ctx.lineTo(homeX - 2.2, homeY - 0.5);
    ctx.lineTo(homeX, homeY - 2.2);
    ctx.lineTo(homeX + 2.2, homeY - 0.5);
    ctx.lineTo(homeX + 2.2, homeY + 2);
    ctx.closePath();
    ctx.stroke();

    const viewX = x0 + (cam.x / WORLD_PX) * size;
    const viewY = y0 + (cam.y / WORLD_PX) * size;
    const viewW = (VW / WORLD_PX) * size;
    const viewH = (VH / WORLD_PX) * size;
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 0.7;
    ctx.strokeRect(viewX, viewY, Math.max(2, viewW), Math.max(2, viewH));

    const px = x0 + (state.player.x / WORLD_PX) * size;
    const py = y0 + (state.player.y / WORLD_PX) * size;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(px, py, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.fillStyle = "rgba(232,226,212,0.55)";
    ctx.font = "8px Roboto, -apple-system, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const label = biomeName(biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE))).toUpperCase();
    ctx.fillText(label, x0 + 1, y0 + size + 5);
    ctx.restore();
  }

  function renderMap(dest: HTMLCanvasElement, state: GameState, world: World): void {
    const ctx = dest.getContext("2d");
    if (!ctx) return;
    if (!overview || overview.world !== world) overview = { world, canvas: buildOverview(world) };
    const size = Math.min(dest.width, dest.height);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dest.width, dest.height);
    ctx.drawImage(overview.canvas, 0, 0, size, size);

    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    for (const poi of world.pois) {
      const mx = (poi.x / WORLD_PX) * size;
      const my = (poi.y / WORLD_PX) * size;
      if (poi.discovered) {
        ctx.fillStyle = "#f0c463";
        ctx.beginPath();
        ctx.arc(mx, my, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(16,20,17,0.85)";
        ctx.lineWidth = 1;
        ctx.stroke();
        if (poi.kind === "town") {
          ctx.fillStyle = "rgba(13,17,16,0.8)";
          const tw = ctx.measureText(poi.name).width + 8;
          ctx.fillRect(mx - tw / 2, my + 5, tw, 14);
          ctx.fillStyle = "#f6f0e2";
          ctx.fillText(poi.name, mx, my + 12);
        }
      } else {
        ctx.fillStyle = "rgba(16,20,17,0.78)";
        ctx.beginPath();
        ctx.arc(mx, my, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(240,196,99,0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    const camper = state.driving ? state.vehicle : null;
    if (camper) {
      ctx.fillStyle = "#9fc3c9";
      const cx = (camper.x / WORLD_PX) * size;
      const cy = (camper.y / WORLD_PX) * size;
      ctx.fillRect(cx - 3, cy - 2, 6, 4);
    }

    const homeX = (world.spawn.x / WORLD_PX) * size;
    const homeY = (world.spawn.y / WORLD_PX) * size;
    ctx.strokeStyle = "rgba(180,205,220,0.95)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(homeX - 4, homeY + 3);
    ctx.lineTo(homeX - 4, homeY - 1);
    ctx.lineTo(homeX, homeY - 4);
    ctx.lineTo(homeX + 4, homeY - 1);
    ctx.lineTo(homeX + 4, homeY + 3);
    ctx.closePath();
    ctx.stroke();

    const px = (state.player.x / WORLD_PX) * size;
    const py = (state.player.y / WORLD_PX) * size;
    ctx.save();
    ctx.translate(px, py);
    const ang = state.player.dir === 2 ? Math.PI / 2 : state.player.dir === 3 ? -Math.PI / 2 : state.player.dir === 1 ? Math.PI : 0;
    ctx.rotate(ang);
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function renderCamper(state: GameState, elapsed: number): void {
    const ctx = target;
    ctx.imageSmoothingEnabled = true;
    ctx.fillStyle = "#0b0f0d";
    ctx.fillRect(0, 0, VW, VH);
    const cols = 13;
    const rows = 8;
    const ox = Math.round((VW - CAMPER.w) / 2);
    const oy = Math.round((VH - CAMPER.h) / 2);

    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const door = ty === rows - 1 && (tx === 6 || tx === 7);
        const wall = !door && (tx === 0 || ty === 0 || tx === cols - 1 || ty === rows - 1);
        const type = wall ? G.Wall : G.Wood;
        const set = art.ground[type];
        if (!set) continue;
        const v = Math.floor(hash2(tx, ty, state.seed + 71) * set.length);
        blit(ctx, set[Math.min(set.length - 1, v)], ox + tx * TILE, oy + ty * TILE);
      }
    }

    ctx.save();
    ctx.translate(ox, oy);

    const bed = CAMPER.stations.bed;
    ctx.fillStyle = "rgba(70,52,36,0.9)";
    ctx.beginPath();
    ctx.roundRect(bed.x - 22, bed.y - 15, 44, 28, 5);
    ctx.fill();
    ctx.fillStyle = "#c9c3b0";
    ctx.beginPath();
    ctx.roundRect(bed.x - 18, bed.y - 11, 36, 20, 4);
    ctx.fill();
    ctx.fillStyle = "#e6dfcc";
    ctx.beginPath();
    ctx.roundRect(bed.x - 16, bed.y - 9, 14, 16, 3);
    ctx.fill();

    const stove = CAMPER.stations.stove;
    ctx.fillStyle = "#3c3f42";
    ctx.beginPath();
    ctx.roundRect(stove.x - 13, stove.y - 12, 26, 22, 3);
    ctx.fill();
    ctx.fillStyle = "#242728";
    ctx.fillRect(stove.x - 9, stove.y - 8, 18, 14);
    const glow = 0.5 + Math.sin(elapsed * 3.2) * 0.18;
    ctx.fillStyle = `rgba(255,150,60,${glow.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(stove.x, stove.y + 1, 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8a9096";
    ctx.fillRect(stove.x - 12, stove.y - 17, 24, 5);

    const water = CAMPER.stations.water;
    ctx.fillStyle = "#3d5f6e";
    ctx.beginPath();
    ctx.roundRect(water.x - 11, water.y - 18, 22, 32, 5);
    ctx.fill();
    ctx.fillStyle = "rgba(150,205,220,0.35)";
    ctx.beginPath();
    ctx.roundRect(water.x - 8, water.y - 13, 16, 10, 3);
    ctx.fill();
    ctx.fillStyle = "#8a9096";
    ctx.fillRect(water.x - 5, water.y - 22, 10, 4);

    const storage = CAMPER.stations.storage;
    ctx.fillStyle = "#5a4226";
    ctx.beginPath();
    ctx.roundRect(storage.x - 18, storage.y - 14, 36, 26, 3);
    ctx.fill();
    ctx.fillStyle = "#7a5c38";
    ctx.fillRect(storage.x - 16, storage.y - 12, 32, 10);
    ctx.fillStyle = "#c9a24e";
    ctx.fillRect(storage.x - 2, storage.y - 4, 4, 7);

    const door = CAMPER.stations.door;
    ctx.fillStyle = "rgba(180,200,160,0.18)";
    ctx.beginPath();
    ctx.ellipse(door.x, door.y + 6, 20, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,214,140,0.12)";
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, CAMPER.w - 4, CAMPER.h - 4);

    const px = Math.round(state.camper.x);
    const py = Math.round(state.camper.y);
    drawShadow(ctx, px, py - 1, 6);
    const frameIdx = state.player.moving ? Math.floor(state.player.anim) % 4 : 0;
    const frame = (art.playerArmed.none[state.player.dir] as Sprite[])[frameIdx];
    if (frame) blit(ctx, frame, px - frame.w / 2, py - frame.h + 2);
    ctx.restore();
  }

  return { art, view, render, renderCamper, renderMap };
}

export { PROP_H, CONTAINER_H };