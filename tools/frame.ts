import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RENDER_SCALE } from "../src/render/art";
import { createRenderer } from "../src/render/renderer";
import { generateWorld, G, TILE, WORLD_PX, WORLD_TILES, biomeAt, tileAt, type World } from "../src/sim/world";
import { createState, emptyInput, step, type GameState } from "../src/sim/sim";
import { BIOME, BIOME_INFO, biomeName } from "../src/sim/biomes";

const require = createRequire(import.meta.url);
const canvasLib = require("canvas") as {
  createCanvas: (w: number, h: number) => any;
  registerFont?: (path: string, opts: { family: string }) => void;
};
const { createCanvas } = canvasLib;
const fontFile = join(process.cwd(), "tools/fonts/Roboto-Regular.woff");
if (existsSync(fontFile) && canvasLib.registerFont) {
  try {
    canvasLib.registerFont(fontFile, { family: "Roboto" });
  } catch {
    /* labels fall back to a default font */
  }
}

const VW = 480;
const VH = 270;

const factory = (w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const c = createCanvas(w * RENDER_SCALE, h * RENDER_SCALE);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.scale(RENDER_SCALE, RENDER_SCALE);
  return { canvas: c as unknown as HTMLCanvasElement, ctx: ctx as unknown as CanvasRenderingContext2D };
};

const outDir = process.argv[2] ?? "/tmp/minidaiz-frames";
mkdirSync(outDir, { recursive: true });

const seed = Number(process.argv[3] ?? 20261130);
const world: World = generateWorld(seed);
const state: GameState = createState(world);

const frame = factory(VW, VH);
const renderer = createRenderer(factory, frame.ctx, { w: VW, h: VH });

function camFor(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(WORLD_PX - VW, Math.max(0, x - VW / 2)),
    y: Math.min(WORLD_PX - VH, Math.max(0, y - VH / 2)),
  };
}

function snap(x: number, y: number, clock: number, elapsed: number): any {
  state.player.x = x;
  state.player.y = y;
  state.player.moving = false;
  state.player.dir = 0;
  state.clock = clock;
  renderer.render(state, world, camFor(x, y), elapsed);
  const c = createCanvas(VW * RENDER_SCALE, VH * RENDER_SCALE);
  const ctx = c.getContext("2d");
  ctx.drawImage(frame.canvas, 0, 0);
  return c;
}

function findSpot(biome: number): { x: number; y: number } {
  let fallback: { x: number; y: number } | null = null;
  for (let ty = 18; ty < WORLD_TILES - 18; ty += 3) {
    for (let tx = 18; tx < WORLD_TILES - 18; tx += 3) {
      if (biomeAt(world, tx, ty) !== biome) continue;
      const t = tileAt(world, tx, ty);
      if (t !== G.Grass && t !== G.GrassDark && t !== G.Dirt && t !== G.Sand) continue;
      if (world.blocked[ty * WORLD_TILES + tx] === 1) continue;
      const spot = { x: tx * TILE + TILE / 2, y: ty * TILE + TILE };
      if (biome === BIOME.Highlands) {
        if (!fallback) fallback = spot;
        let rocky = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (tileAt(world, tx + dx, ty + dy) === G.Rock) rocky++;
          }
        }
        if (rocky >= 3) return spot;
        continue;
      }
      return spot;
    }
  }
  return fallback ?? world.spawn;
}

function writePng(name: string, canvas: any): void {
  writeFileSync(join(outDir, name), canvas.toBuffer("image/png"));
  console.log(name);
}

const spawn = world.spawn;
const poi = world.pois[0] ?? { x: spawn.x, y: spawn.y, name: "Camp" };
const forest = findSpot(BIOME.Forest);
const marsh = findSpot(BIOME.Marsh);
const highlands = findSpot(BIOME.Highlands);
const farmland = findSpot(BIOME.Farmland);

const cells: Array<{ label: string; canvas: any }> = [];
cells.push({ label: `Spawn camp, day 1, Meadow`, canvas: snap(spawn.x, spawn.y + 6, 8 * 60, 8.4) });
cells.push({ label: `Deep Forest`, canvas: snap(forest.x, forest.y, 10 * 60 + 20, 20.2) });
cells.push({ label: `Marsh`, canvas: snap(marsh.x, marsh.y, 11 * 60 + 10, 32.1) });
cells.push({ label: `Highlands`, canvas: snap(highlands.x, highlands.y, 12 * 60 + 40, 44.6) });
cells.push({ label: `Farmland`, canvas: snap(farmland.x, farmland.y, 14 * 60, 56.8) });
cells.push({ label: `${poi.name}, point of interest`, canvas: snap(poi.x, poi.y + 36, 15 * 60 + 30, 68.2) });
cells.push({ label: `Dusk over the Meadow`, canvas: snap(spawn.x, spawn.y + 6, 19 * 60 + 30, 82.4) });
cells.push({ label: `Night, campfire light`, canvas: snap(spawn.x, spawn.y + 6, 23 * 60 + 5, 96.7) });

const cw = 480;
const ch = 270;
const labelH = 22;
const cols = 2;
const rows = Math.ceil(cells.length / cols);
const sheet = createCanvas(cw * cols, (ch + labelH) * rows);
const sctx = sheet.getContext("2d");
sctx.fillStyle = "#0d1110";
sctx.fillRect(0, 0, sheet.width, sheet.height);
sctx.imageSmoothingEnabled = true;
sctx.textBaseline = "middle";
cells.forEach((cell, i) => {
  const col = i % cols;
  const row = Math.floor(i / cols);
  const x = col * cw;
  const y = row * (ch + labelH);
  sctx.drawImage(cell.canvas, x, y, cw, ch);
  sctx.fillStyle = "#f0c463";
  sctx.font = "600 11px Roboto, sans-serif";
  sctx.fillText(String(i + 1).padStart(2, "0"), x + 10, y + ch + 11);
  sctx.fillStyle = "#ece6d8";
  sctx.font = "12px Roboto, sans-serif";
  sctx.fillText(cell.label, x + 30, y + ch + 11);
});
writePng("minidaiz-m1-world.png", sheet);

writePng("minidaiz-m1-poi.png", cells[5]!.canvas);
writePng("minidaiz-m1-night.png", cells[7]!.canvas);

const counts = new Array(BIOME_INFO.length).fill(0) as number[];
for (const b of world.biome) counts[b] = (counts[b] as number) + 1;
const total = world.biome.length;
const stats = {
  seed,
  pois: world.pois.length,
  poiNames: world.pois.map((p) => p.name),
  containers: world.containers.length,
  props: world.props.length,
  biomes: counts.map((c, i) => `${biomeName(i)} ${((c / total) * 100).toFixed(1)}%`),
  spawn: { x: Math.round(spawn.x), y: Math.round(spawn.y) },
};
console.log(JSON.stringify(stats));

step(state, world, emptyInput());
