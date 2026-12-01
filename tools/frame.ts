import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RENDER_SCALE } from "../src/render/art";
import { createRenderer } from "../src/render/renderer";
import { generateWorld, G, TILE, WORLD_PX, WORLD_TILES, biomeAt, tileAt, walkableNear, type World } from "../src/sim/world";
import { createState, emptyInput, step, type GameState } from "../src/sim/sim";
import { spawnZombie, type ZombieKind } from "../src/sim/combat";
import { BIOME, BIOME_INFO, biomeName } from "../src/sim/biomes";
import { weatherAt } from "../src/sim/survival";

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

function copyFrame(): any {
  const c = createCanvas(VW * RENDER_SCALE, VH * RENDER_SCALE);
  const ctx = c.getContext("2d");
  ctx.drawImage(frame.canvas, 0, 0);
  return c;
}

function placePlayer(x: number, y: number): void {
  const p = walkableNear(world, x, y);
  state.player.x = p.x;
  state.player.y = p.y;
}

function clearFight(): void {
  state.zombies = [];
  state.particles = [];
  state.player.attackT = 0;
  state.player.hurtT = 0;
  state.player.dir = 0;
  state.player.hp = state.player.maxHp;
}

function addInfected(kind: ZombieKind, x: number, y: number, dir: number, patch: (z: ReturnType<typeof spawnZombie>) => void = () => {}): void {
  const p = walkableNear(world, x, y);
  const z = spawnZombie(state, world, p.x, p.y, kind);
  z.dir = dir as 0 | 1 | 2 | 3;
  patch(z);
}

function fightShot(clock: number, elapsed: number, pose: () => void): any {
  state.clock = clock;
  clearFight();
  pose();
  renderer.render(state, world, camFor(state.player.x, state.player.y), elapsed);
  return copyFrame();
}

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

function findWeather(want: "rain" | "fog"): number {
  for (let d = 2; d < 90; d++) if (weatherAt(seed, d) === want) return d;
  return 1;
}
const baseDay = state.day;
state.day = findWeather("rain");
cells.push({ label: `Rain over the Meadow`, canvas: snap(spawn.x, spawn.y + 6, 9 * 60 + 20, 108.3) });
state.day = findWeather("fog");
cells.push({ label: `Fog in the trees`, canvas: snap(forest.x, forest.y, 7 * 60 + 40, 120.8) });
state.day = baseDay;

placePlayer(spawn.x + 6, spawn.y + 18);
state.vitals.food = 9;
state.vitals.water = 14;
state.vitals.warmth = 16;
state.vitals.infection = 72;
state.player.hp = 34;
state.player.hurtT = 0;
cells.push({ label: `Cold, hungry and infected at dusk`, canvas: snap(spawn.x + 6, spawn.y + 18, 20 * 60 + 30, 133.2) });
state.vitals.food = 100;
state.vitals.water = 100;
state.vitals.warmth = 100;
state.vitals.infection = 0;
state.player.hp = state.player.maxHp;

placePlayer(spawn.x + 24, spawn.y + 20);
const infected = fightShot(16 * 60 + 20, 104.2, () => {
  addInfected("walker", state.player.x + 34, state.player.y - 6, 2, (z) => { z.anim = 1.6; });
  addInfected("walker", state.player.x - 46, state.player.y + 18, 2, (z) => { z.anim = 0.4; });
  addInfected("walker", state.player.x + 6, state.player.y - 54, 0, (z) => { z.anim = 2.6; });
  addInfected("runner", state.player.x + 62, state.player.y + 30, 3, (z) => { z.anim = 3.1; });
});
cells.push({ label: `Infected at the camp edge`, canvas: infected });

placePlayer(spawn.x + 10, spawn.y + 26);
const swing = fightShot(12 * 60 + 10, 116.7, () => {
  state.player.dir = 2;
  state.player.attackT = 0.13;
  addInfected("walker", state.player.x + 26, state.player.y - 2, 3, (z) => {
    z.anim = 1.1;
    z.hp = 40;
    z.flash = 0.1;
    z.state = "chase";
  });
  addInfected("walker", state.player.x + 70, state.player.y + 12, 3, (z) => { z.hp = 66; z.state = "chase"; });
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    state.particles.push({
      x: state.player.x + 30 + Math.cos(a) * 8,
      y: state.player.y - 12 + Math.sin(a) * 5,
      vx: 20 + i * 3,
      vy: -10 + i,
      life: 0.3 + i * 0.03,
      max: 0.6,
      size: 1.2,
      kind: "blood",
    });
  }
});
cells.push({ label: `Melee swing, blood in the air`, canvas: swing });

placePlayer(spawn.x - 4, spawn.y + 12);
const horde = fightShot(23 * 60 + 12, 130.4, () => {
  const ring = [
    [38, -16, 2],
    [-42, 6, 3],
    [8, -52, 0],
    [-20, -44, 0],
    [52, 34, 3],
    [-54, 36, 2],
    [24, 46, 1],
  ] as Array<[number, number, number]>;
  ring.forEach(([dx, dy, dir], i) => {
    addInfected(i % 4 === 3 ? "runner" : "walker", state.player.x + dx, state.player.y + dy, dir, (z) => {
      z.anim = i * 0.7;
      z.state = i === 0 ? "wind" : "chase";
    });
  });
});
cells.push({ label: `Night horde by the campfire`, canvas: horde });

placePlayer(spawn.x + 18, spawn.y + 30);
const aftermath = fightShot(10 * 60 + 40, 144.9, () => {
  addInfected("walker", state.player.x + 30, state.player.y - 4, 2, (z) => { z.dead = true; z.corpse = 6; });
  addInfected("walker", state.player.x - 34, state.player.y + 10, 3, (z) => { z.dead = true; z.corpse = 6; });
  addInfected("runner", state.player.x + 64, state.player.y + 22, 3, (z) => {
    z.dead = true;
    z.corpse = 6;
  });
  addInfected("walker", state.player.x - 58, state.player.y - 30, 3, (z) => { z.hp = 28; z.state = "chase"; });
});
cells.push({ label: `After the fight`, canvas: aftermath });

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
writePng("minidaiz-m3-world.png", sheet);

const byLabel = (text: string): any => cells.find((c) => c.label.includes(text))?.canvas;
writePng("minidaiz-m3-poi.png", byLabel("point of interest"));
writePng("minidaiz-m3-night.png", byLabel("Night, campfire"));
writePng("minidaiz-m3-rain.png", byLabel("Rain over"));
writePng("minidaiz-m3-fog.png", byLabel("Fog in the trees"));
writePng("minidaiz-m3-lowvitals.png", byLabel("Cold, hungry"));
writePng("minidaiz-m3-infected.png", byLabel("Infected at the camp"));
writePng("minidaiz-m3-combat.png", byLabel("Melee swing"));
writePng("minidaiz-m3-horde.png", byLabel("Night horde"));
writePng("minidaiz-m3-after.png", byLabel("After the fight"));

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
