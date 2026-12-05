import { createRequire } from "node:module";
import { RENDER_SCALE } from "../src/render/art";
import { createRenderer } from "../src/render/renderer";
import { generateWorld, WORLD_PX } from "../src/sim/world";
import { createState, emptyInput, step } from "../src/sim/sim";
import { spawnZombie } from "../src/sim/combat";
import { weatherAt } from "../src/sim/survival";

const require = createRequire(import.meta.url);
const { createCanvas } = require("canvas") as {
  createCanvas: (w: number, h: number) => any;
};

const VW = 480;
const VH = 270;

const factory = (w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  const c = createCanvas(w * RENDER_SCALE, h * RENDER_SCALE);
  const ctx = c.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.scale(RENDER_SCALE, RENDER_SCALE);
  return { canvas: c as unknown as HTMLCanvasElement, ctx: ctx as unknown as CanvasRenderingContext2D };
};

const world = generateWorld(20261130);
const state = createState(world);

function setVehicle(v: { x: number; y: number; angle: number; speed: number; fuel: number; hp: number; armor: number }) {
  const full = { id: 90, kind: "camper" as const, ...v };
  state.vehicles = [full];
  state.vehicle = full;
  return full;
}

state.spawnTimer = 1e9;
state.clock = 12 * 60;

const frame = factory(VW, VH);
const renderer = createRenderer(factory, frame.ctx, { w: VW, h: VH });
const cam = {
  x: Math.min(WORLD_PX - VW, Math.max(0, state.player.x - VW / 2)),
  y: Math.min(WORLD_PX - VH, Math.max(0, state.player.y - VH / 2)),
};

function grab(): Buffer {
  return (frame.ctx as any).getImageData(0, 0, VW * RENDER_SCALE, VH * RENDER_SCALE).data as Buffer;
}

function diff(a: Buffer, b: Buffer): { pixels: number; x0: number; y0: number; x1: number; y1: number } {
  let pixels = 0;
  let x0 = 1e9;
  let y0 = 1e9;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < VH * RENDER_SCALE; y++) {
    for (let x = 0; x < VW * RENDER_SCALE; x++) {
      const i = (y * VW * RENDER_SCALE + x) * 4;
      const d =
        Math.abs((a[i] as number) - (b[i] as number)) +
        Math.abs((a[i + 1] as number) - (b[i + 1] as number)) +
        Math.abs((a[i + 2] as number) - (b[i + 2] as number));
      if (d > 24) {
        pixels++;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  return { pixels, x0, y0, x1, y1 };
}

function shot(): Buffer {
  renderer.render(state, world, cam, 7.5);
  return grab();
}

const playerScreenX = (state.player.x - cam.x) * RENDER_SCALE;
const playerScreenY = (state.player.y - cam.y) * RENDER_SCALE;

const base = shot();

const walker = spawnZombie(state, world, state.player.x + 52, state.player.y - 4, "walker");
const runner = spawnZombie(state, world, state.player.x - 58, state.player.y + 8, "runner");
const withInfected = shot();
const infectedDiff = diff(base, withInfected);

state.zombies = [walker, runner];
walker.state = "wind";
runner.hp = 20;
const wind = shot();
const windDiff = diff(withInfected, wind);

state.zombies = [];
state.player.attackT = 0.14;
state.player.dir = 2;
const swing = shot();
const swingDiff = diff(base, swing);
state.player.attackT = 0;

const corpse = spawnZombie(state, world, state.player.x + 40, state.player.y + 10, "walker");
corpse.dead = true;
corpse.corpse = 5;
const withCorpse = shot();
const corpseDiff = diff(base, withCorpse);

function spritePixels(sprite: { canvas: any }): number {
  const ctx = sprite.canvas.getContext("2d");
  const data = ctx.getImageData(0, 0, sprite.canvas.width, sprite.canvas.height).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 8) n++;
  return n;
}

function avgBlue(buf: Buffer): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < buf.length; i += 16) {
    sum += buf[i + 2] as number;
    n++;
  }
  return sum / n;
}

function findWeather(want: "rain" | "fog"): number {
  for (let d = 2; d < 90; d++) if (weatherAt(world.seed, d) === want) return d;
  return 1;
}

state.zombies = [];
state.player.attackT = 0;
const clear = shot();
const clearBlue = avgBlue(clear);
const baseDay = state.day;
state.day = findWeather("rain");
const rain = shot();
const rainDiff = diff(clear, rain);
const rainBlue = avgBlue(rain);
state.day = findWeather("fog");
const fog = shot();
const fogDiff = diff(clear, fog);
state.day = baseDay;
state.vitals.warmth = 4;
const cold = shot();
const coldDiff = diff(clear, cold);
state.vitals.warmth = 100;

state.structures = [
  { id: 1, kind: "barricade", x: state.player.x + 54, y: state.player.y - 2, hp: 120, fuel: 0, growth: 0, done: false },
  { id: 2, kind: "spikes", x: state.player.x - 58, y: state.player.y + 10, hp: 90, fuel: 0, growth: 0, done: false },
  { id: 3, kind: "crop", x: state.player.x + 20, y: state.player.y + 34, hp: 40, fuel: 0, growth: 1, done: false },
];
const built = shot();
const buildDiff = diff(base, built);
state.structures = [];

setVehicle({ x: state.player.x - 46, y: state.player.y + 8, angle: -0.2, speed: 40, fuel: 70, hp: 110, armor: 0 });
state.driving = true;
const truckShot = shot();
const truckDiff = diff(base, truckShot);
state.driving = false;
state.vehicle = null;
const noVehicle = shot();
setVehicle({ x: state.player.x - 46, y: state.player.y + 8, angle: -0.2, speed: 0, fuel: 70, hp: 110, armor: 0 });
const parkedShot = shot();
const parkedDiff = diff(noVehicle, parkedShot);
state.vehicle = null;

state.dog = { x: state.player.x + 36, y: state.player.y + 12, hp: 60, recruited: true, down: false, cool: 0, anim: 1.2 };
const dogShot = shot();
const dogDiff = diff(base, dogShot);
state.dog = null;

state.tracers = [
  { x0: state.player.x + 8, y0: state.player.y - 10, x1: state.player.x + 120, y1: state.player.y - 14, life: 0.06, max: 0.07 },
];
state.aimActive = true;
state.aimX = state.player.x + 120;
state.aimY = state.player.y - 14;
const aimed = shot();
const tracerDiff = diff(base, aimed);
state.tracers = [];
state.aimActive = false;

state.camper.inside = true;
state.camper.x = 60;
state.player.dir = 2;
renderer.renderCamper(state, 3.3);
const camperA = grab();
state.camper.x = 150;
renderer.renderCamper(state, 3.3);
const camperB = grab();
const camperDiff = diff(camperA, camperB);
state.camper.inside = false;

const checks = {
  camperInteriorVisible: camperDiff.pixels > 200,
  dogVisible: dogDiff.pixels > 60,
  truckVisible: truckDiff.pixels > 250,
  parkedCamperVisible: parkedDiff.pixels > 250,
  structuresVisible: buildDiff.pixels > 400,
  tracerVisible: tracerDiff.pixels > 80,
  rainVisible: rainDiff.pixels > 1500 && rainBlue > clearBlue + 1,
  fogVisible: fogDiff.pixels > 8000,
  coldVignette: coldDiff.pixels > 4000,
  zombieSprites: {
    walkerPixels: spritePixels((renderer.art.zombie[0] as any)[0]),
    runnerPixels: spritePixels((renderer.art.runner[0] as any)[0]),
    corpsePixels: spritePixels(renderer.art.corpse),
  },
  infectedVisible: infectedDiff.pixels > 900,
  infectedLeftOfPlayer: infectedDiff.x0 < playerScreenX,
  infectedRightOfPlayer: infectedDiff.x1 > playerScreenX,
  woundedStateChanges: windDiff.pixels > 60,
  swingOfScreen: swingDiff.pixels > 120 && swingDiff.x1 > playerScreenX,
  corpseVisible: corpseDiff.pixels > 300,
};

const ok = Object.entries(checks)
  .filter(([k]) => k !== "zombieSprites")
  .every(([, v]) => v === true) &&
  checks.zombieSprites.walkerPixels > 120 &&
  checks.zombieSprites.runnerPixels > 120 &&
  checks.zombieSprites.corpsePixels > 200;

console.log(
  JSON.stringify(
    {
      ok,
      checks,
      spriteCounts: checks.zombieSprites,
      infectedDiff,
      rainDiff,
      rainBlue,
      clearBlue,
      fogDiff,
      coldDiff,
      windDiff,
      swingDiff,
      corpseDiff,
      tracerDiff,
      buildDiff,
      truckDiff,
      parkedDiff,
      dogDiff,
      camperDiff,
      playerScreen: { x: playerScreenX, y: playerScreenY },
    },
    null,
    2,
  ),
);
process.exit(ok ? 0 : 1);