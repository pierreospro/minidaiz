import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RENDER_SCALE } from "../src/render/art";
import { createRenderer } from "../src/render/renderer";
import { generateWorld, WORLD_PX, type World } from "../src/sim/world";
import { createState, emptyInput, step, type GameState, type InputState } from "../src/sim/sim";

const require = createRequire(import.meta.url);
const { createCanvas } = require("canvas") as { createCanvas: (w: number, h: number) => any };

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

function walk(s: GameState, w: World, ticks: number, inp: InputState): void {
  for (let i = 0; i < ticks; i++) step(s, w, inp);
}

const frame = factory(VW, VH);
const renderer = createRenderer(factory, frame.ctx, { w: VW, h: VH });

function saveScaled(path: string, scale: number, srcX = 0, srcY = 0, srcW = VW, srcH = VH): void {
  const out = createCanvas(srcW * scale, srcH * scale);
  const c = out.getContext("2d");
  c.imageSmoothingEnabled = true;
  c.drawImage(
    frame.canvas,
    srcX * RENDER_SCALE,
    srcY * RENDER_SCALE,
    srcW * RENDER_SCALE,
    srcH * RENDER_SCALE,
    0,
    0,
    srcW * scale,
    srcH * scale,
  );
  writeFileSync(path, out.toBuffer("image/png"));
  console.log(path, srcW * scale + "x" + srcH * scale);
}

function camFor(s: GameState): { x: number; y: number } {
  return {
    x: Math.min(WORLD_PX - VW, Math.max(0, s.player.x - VW / 2)),
    y: Math.min(WORLD_PX - VH, Math.max(0, s.player.y - VH / 2)),
  };
}

walk(state, world, 40, { ...emptyInput(), down: true, right: true });

state.clock = 8 * 60;
renderer.render(state, world, camFor(state), 12.5);
saveScaled(join(outDir, "minidaiz-m0-day.png"), 2);

state.clock = 19 * 60 + 40;
renderer.render(state, world, camFor(state), 40.2);
saveScaled(join(outDir, "minidaiz-m0-dusk.png"), 2);

state.clock = 23 * 60 + 10;
renderer.render(state, world, camFor(state), 90.7);
saveScaled(join(outDir, "minidaiz-m0-night.png"), 2);

state.clock = 15 * 60;
camFor(state);
const zoom = 150;
const zoomH = 84;
const cam = camFor(state);
const zx = Math.round(VW / 2 - zoom / 2);
const zy = Math.round(Math.max(0, Math.min(VH - zoomH, state.player.y - cam.y - zoomH / 2)));
renderer.render(state, world, cam, 21.3);
saveScaled(join(outDir, "minidaiz-m0-detail.png"), 3, zx, zy, zoom, zoomH);

const stats = {
  props: world.props.length,
  trees: world.props.filter((p) => p.kind === "tree").length,
  day: state.day,
  clock: state.clock,
  player: { x: Math.round(state.player.x), y: Math.round(state.player.y) },
};
console.log(JSON.stringify(stats));
