import { createInput } from "./input";
import { RENDER_SCALE } from "../render/art";
import { createRenderer, type Camera } from "../render/renderer";
import { generateWorld, WORLD_PX, type World } from "../sim/world";
import { clockString, createState, SIM_DT, step, type GameState } from "../sim/sim";
import { parseSave, restore, SAVE_KEY, serialize } from "../sim/save";

const VIEW_W = 480;
const VIEW_H = 270;

function domFactory(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w * RENDER_SCALE;
  canvas.height = h * RENDER_SCALE;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("2d context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.scale(RENDER_SCALE, RENDER_SCALE);
  return { canvas, ctx };
}

const canvas = document.getElementById("game") as HTMLCanvasElement | null;
const boot = document.getElementById("boot");
const clockEl = document.getElementById("clock");
const coordsEl = document.getElementById("coords");
const seedEl = document.getElementById("seed");
const newRunBtn = document.getElementById("newrun");
const diagEl = document.getElementById("diag");
let errorCount = 0;
const showDiag = typeof location !== "undefined" && location.search.includes("diag");
if (diagEl && showDiag) diagEl.hidden = false;

function fail(message: string): void {
  errorCount++;
  if (boot) {
    boot.classList.remove("done");
    boot.textContent = message;
  }
  if (diagEl && showDiag) diagEl.textContent = `error ${errorCount}: ${message}`;
  console.error(message);
}

window.addEventListener("error", (e) => fail(`error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) => fail(`error: ${String(e.reason)}`));

if (!canvas) {
  fail("no canvas");
} else {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    fail("no 2d context");
  } else {
    canvas.width = VIEW_W * RENDER_SCALE;
    canvas.height = VIEW_H * RENDER_SCALE;
    ctx.imageSmoothingEnabled = true;
    ctx.scale(RENDER_SCALE, RENDER_SCALE);
    start(ctx);
  }
}

function randomSeed(): number {
  return (Math.floor(Math.random() * 0xfffffff) ^ (Date.now() & 0xffff)) >>> 0;
}

function loadSave(): { seed: number; data: ReturnType<typeof parseSave> } {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const data = parseSave(raw);
    return { seed: data ? data.seed : randomSeed(), data };
  } catch {
    return { seed: randomSeed(), data: null };
  }
}

function start(ctx: CanvasRenderingContext2D): void {
  const loaded = loadSave();
  let world: World = generateWorld(loaded.seed);
  let state: GameState = createState(world);
  if (loaded.data) {
    restore(state, loaded.data);
    if (Number.isFinite(state.player.x) && Number.isFinite(state.player.y)) {
      state.player.moving = false;
    }
  }

  const renderer = createRenderer(domFactory, ctx, { w: VIEW_W, h: VIEW_H });
  const input = createInput(canvas as HTMLCanvasElement);

  const cam: Camera = {
    x: Math.min(WORLD_PX - VIEW_W, Math.max(0, state.player.x - VIEW_W / 2)),
    y: Math.min(WORLD_PX - VIEW_H, Math.max(0, state.player.y - VIEW_H / 2)),
  };

  let acc = 0;
  let last = performance.now();
  let savedAt = last;
  let ticks = 0;
  let frames = 0;
  let fpsAt = last;

  function save(): void {
    try {
      localStorage.setItem(SAVE_KEY, serialize(state));
    } catch {
      /* storage full or blocked, the run continues */
    }
  }

  function refreshHud(): void {
    if (clockEl) clockEl.textContent = clockString(state.clock);
    if (coordsEl) {
      coordsEl.textContent = `${Math.round(state.player.x / 16)}, ${Math.round(state.player.y / 16)}`;
    }
    if (seedEl) seedEl.textContent = `seed ${state.seed}`;
  }
  refreshHud();

  const newRun = (): void => {
    save();
    const seed = randomSeed();
    world = generateWorld(seed);
    state = createState(world);
    cam.x = Math.min(WORLD_PX - VIEW_W, Math.max(0, state.player.x - VIEW_W / 2));
    cam.y = Math.min(WORLD_PX - VIEW_H, Math.max(0, state.player.y - VIEW_H / 2));
    refreshHud();
    save();
  };

  if (newRunBtn) {
    newRunBtn.addEventListener("click", (e) => {
      e.preventDefault();
      newRun();
    });
  }
  if (seedEl) {
    seedEl.addEventListener("click", () => {
      const range = document.createRange();
      range.selectNodeContents(seedEl);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    });
  }

  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save();
  });
  setInterval(save, 5000);

  const desiredX = (): number => Math.min(WORLD_PX - VIEW_W, Math.max(0, state.player.x - VIEW_W / 2));
  const desiredY = (): number => Math.min(WORLD_PX - VIEW_H, Math.max(0, state.player.y - VIEW_H / 2));

  function frame(now: number): void {
    const elapsedMs = Math.min(250, now - last);
    last = now;
    acc += elapsedMs / 1000;

    const inp = input.read();
    let steps = 0;
    while (acc >= SIM_DT && steps < 8) {
      step(state, world, inp);
      acc -= SIM_DT;
      steps++;
      ticks++;
    }
    if (steps === 8) acc = 0;

    const k = 1 - Math.exp((-10 * elapsedMs) / 1000);
    cam.x += (desiredX() - cam.x) * k;
    cam.y += (desiredY() - cam.y) * k;

    renderer.render(state, world, cam, now / 1000);
    refreshHud();

    frames++;
    if (now - fpsAt > 1000) {
      const fps = Math.round((frames * 1000) / (now - fpsAt));
      frames = 0;
      fpsAt = now;
      if (diagEl && showDiag) {
        diagEl.textContent = `running fps ${fps} tick ${ticks} err ${errorCount} ${VIEW_W * RENDER_SCALE}x${VIEW_H * RENDER_SCALE}`;
      }
    }

    if (now - savedAt > 5000) {
      savedAt = now;
      save();
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);

  if (boot) {
    requestAnimationFrame(() => {
      boot.classList.add("done");
    });
  }
}
