import { createInput } from "./input";
import { RENDER_SCALE } from "../render/art";
import { createRenderer, type Camera } from "../render/renderer";
import { generateWorld, WORLD_PX, TILE, biomeAt, type World } from "../sim/world";
import {
  clockString,
  createState,
  discoveredCount,
  drainNotices,
  itemTotal,
  nearestContainer,
  searchContainer,
  SIM_DT,
  step,
  type GameState,
} from "../sim/sim";
import { parseSave, restore, SAVE_KEY, LEGACY_KEYS, serialize } from "../sim/save";
import {
  aliveZombies,
  damagePlayer,
  spawnZombie,
  useBandage,
  type ZombieKind,
} from "../sim/combat";
import { biomeName } from "../sim/biomes";
import { CONTAINER_NAME, itemName, type LootStack } from "../sim/loot";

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
const dayEl = document.getElementById("day");
const biomeEl = document.getElementById("biome");
const coordsEl = document.getElementById("coords");
const seedEl = document.getElementById("seed");
const invEl = document.getElementById("inv");
const poiEl = document.getElementById("poi");
const newRunBtn = document.getElementById("newrun");
const diagEl = document.getElementById("diag");
const promptEl = document.getElementById("prompt");
const promptLabel = document.getElementById("prompt-label");
const interactBtn = document.getElementById("interact") as HTMLButtonElement | null;
const lootEl = document.getElementById("loot");
const bannerEl = document.getElementById("banner");
const bannerTitle = document.getElementById("banner-title");
const bannerSub = document.getElementById("banner-sub");
const toastEl = document.getElementById("toast");
const hpFill = document.getElementById("hpfill");
const hpNum = document.getElementById("hpnum");
const killsEl = document.getElementById("kills");
const deathEl = document.getElementById("death");
const deathSub = document.getElementById("deathsub");
const retryBtn = document.getElementById("retry") as HTMLButtonElement | null;
const attackBtn = document.getElementById("attackbtn") as HTMLButtonElement | null;
const healBtn = document.getElementById("healbtn") as HTMLButtonElement | null;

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
    let raw = localStorage.getItem(SAVE_KEY);
    for (const key of LEGACY_KEYS) {
      if (raw) break;
      raw = localStorage.getItem(key);
    }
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
    restore(state, world, loaded.data);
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

  let prevBiome = biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE));
  const visitedBiomes = new Set<number>([prevBiome]);
  const seenPois = new Set<number>();
  for (const p of world.pois) if (p.discovered) seenPois.add(p.id);

  let bannerTimer = 0;
  let toastTimer = 0;
  let lootTimer = 0;
  let promptState = "";
  let deathShown = false;

  function save(): void {
    if (state.dead) return;
    try {
      localStorage.setItem(SAVE_KEY, serialize(state, world));
    } catch {
      /* storage full or blocked, the run continues */
    }
  }

  function clearSave(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
      for (const key of LEGACY_KEYS) localStorage.removeItem(key);
    } catch {
      /* storage blocked */
    }
  }

  function refreshHud(): void {
    if (clockEl) clockEl.textContent = clockString(state.clock);
    if (dayEl) dayEl.textContent = `day ${state.day}`;
    if (biomeEl) {
      biomeEl.textContent = biomeName(
        biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE)),
      );
    }
    if (coordsEl) coordsEl.textContent = `${Math.round(state.player.x / TILE)}, ${Math.round(state.player.y / TILE)}`;
    if (seedEl) seedEl.textContent = `seed ${state.seed}`;
    if (invEl) invEl.textContent = `${itemTotal(state)}`;
    if (poiEl) poiEl.textContent = `${discoveredCount(world)}/${world.pois.length}`;
    if (killsEl) killsEl.textContent = `${state.kills}`;
    if (hpFill) {
      const pct = Math.max(0, Math.min(1, state.player.hp / state.player.maxHp));
      hpFill.style.width = `${(pct * 100).toFixed(1)}%`;
      hpFill.style.background = pct > 0.55 ? "#7fae62" : pct > 0.28 ? "#d9b45a" : "#c8554a";
    }
    if (hpNum) hpNum.textContent = `${Math.max(0, Math.round(state.player.hp))}`;
  }
  refreshHud();

  function showBanner(title: string, sub: string): void {
    if (!bannerEl || !bannerTitle || !bannerSub) return;
    bannerTitle.textContent = title;
    bannerSub.textContent = sub;
    bannerEl.hidden = false;
    bannerEl.classList.add("show");
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      bannerEl.classList.remove("show");
      bannerTimer = window.setTimeout(() => {
        bannerEl.hidden = true;
      }, 500);
    }, 2200);
  }

  function showToast(text: string): void {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastEl.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove("show");
      toastTimer = window.setTimeout(() => {
        toastEl.hidden = true;
      }, 400);
    }, 2600);
  }

  function showLoot(title: string, items: LootStack[]): void {
    if (!lootEl) return;
    lootEl.textContent = "";
    const head = document.createElement("div");
    head.className = "loot-title";
    head.textContent = title;
    lootEl.appendChild(head);
    for (const s of items) {
      const row = document.createElement("div");
      row.className = "loot-row";
      row.textContent = `+ ${s.n}x ${itemName(s.id)}`;
      lootEl.appendChild(row);
    }
    lootEl.hidden = false;
    lootEl.classList.add("show");
    window.clearTimeout(lootTimer);
    lootTimer = window.setTimeout(() => {
      lootEl.classList.remove("show");
      lootTimer = window.setTimeout(() => {
        lootEl.hidden = true;
      }, 400);
    }, 3400);
  }

  function tryHeal(): void {
    if (state.dead) return;
    if (useBandage(state)) {
      refreshHud();
      save();
    } else {
      showToast(state.player.hp >= state.player.maxHp ? "Already at full health" : "No bandages");
    }
  }

  function trySearch(): void {
    if (state.dead) return;
    const idx = nearestContainer(state, world);
    if (idx < 0) {
      showToast("Nothing to search here");
      return;
    }
    const c = world.containers[idx];
    if (!c) return;
    const res = searchContainer(state, world, idx);
    if (!res.ok) {
      showToast("Step closer");
      return;
    }
    if (res.already) {
      showToast("Already searched");
      return;
    }
    showLoot(CONTAINER_NAME[c.kind], res.items);
    refreshHud();
    save();
  }

  if (interactBtn) {
    interactBtn.addEventListener("click", (e) => {
      e.preventDefault();
      trySearch();
    });
  }

  if (attackBtn) {
    attackBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      input.triggerAttack();
    });
  }
  if (healBtn) {
    healBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      tryHeal();
    });
  }

  if (showDiag) {
    (window as unknown as { __minidaiz?: unknown }).__minidaiz = {
      get state() {
        return state;
      },
      get world() {
        return world;
      },
      containers() {
        return world.containers.map((c, i) => ({
          i,
          kind: c.kind,
          x: c.x,
          y: c.y,
          looted: c.looted,
          loot: c.loot,
        }));
      },
      pois() {
        return world.pois.map((p) => ({ x: p.x, y: p.y, name: p.name, discovered: p.discovered }));
      },
      teleport(x: number, y: number) {
        state.player.x = x;
        state.player.y = y;
      },
      search: trySearch,
      zombies() {
        return state.zombies.map((z) => ({
          id: z.id,
          kind: z.kind,
          x: z.x,
          y: z.y,
          hp: z.hp,
          state: z.state,
          dead: z.dead,
        }));
      },
      aliveZombies() {
        return aliveZombies(state);
      },
      spawnZombie(x: number, y: number, kind: ZombieKind = "walker") {
        spawnZombie(state, world, x, y, kind);
      },
      attack() {
        input.triggerAttack();
      },
      heal() {
        tryHeal();
      },
      give(id: string, n: number) {
        state.inventory[id] = (state.inventory[id] ?? 0) + n;
      },
      damage(n: number) {
        state.player.iframe = 0;
        damagePlayer(state, n, state.player.x + 1, state.player.y);
      },
      face(dir: number) {
        state.player.dir = dir === 1 || dir === 2 || dir === 3 ? dir : 0;
      },
      kill() {
        state.player.iframe = 0;
        damagePlayer(state, 9999, state.player.x + 1, state.player.y);
      },
    };
  }

  const newRun = (): void => {
    save();
    const seed = randomSeed();
    world = generateWorld(seed);
    state = createState(world);
    cam.x = Math.min(WORLD_PX - VIEW_W, Math.max(0, state.player.x - VIEW_W / 2));
    cam.y = Math.min(WORLD_PX - VIEW_H, Math.max(0, state.player.y - VIEW_H / 2));
    prevBiome = biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE));
    visitedBiomes.clear();
    visitedBiomes.add(prevBiome);
    seenPois.clear();
    if (lootEl) lootEl.hidden = true;
    if (deathEl) deathEl.hidden = true;
    deathShown = false;
    refreshHud();
    save();
  };

  if (newRunBtn) {
    newRunBtn.addEventListener("click", (e) => {
      e.preventDefault();
      newRun();
    });
  }
  if (retryBtn) {
    retryBtn.addEventListener("click", (e) => {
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

  function updatePrompt(): void {
    if (state.dead) {
      if (promptEl) promptEl.hidden = true;
      promptState = "";
      return;
    }
    const idx = nearestContainer(state, world);
    const c = idx >= 0 ? world.containers[idx] : undefined;
    const next = c && !c.looted ? CONTAINER_NAME[c.kind] : "";
    if (next === promptState) return;
    promptState = next;
    if (promptEl && promptLabel) {
      if (next) {
        promptLabel.textContent = `Search ${next.toLowerCase()}`;
        promptEl.hidden = false;
      } else {
        promptEl.hidden = true;
      }
    }
  }

  function frame(now: number): void {
    const elapsedMs = Math.min(250, now - last);
    last = now;
    acc += elapsedMs / 1000;

    const inp = input.read();
    if (input.consumeInteract()) trySearch();
    if (input.consumeHeal()) tryHeal();
    let steps = 0;
    while (acc >= SIM_DT && steps < 8 && !state.dead) {
      step(state, world, inp);
      acc -= SIM_DT;
      steps++;
      ticks++;
    }
    if (steps === 8 || state.dead) acc = 0;

    for (const note of drainNotices(state)) showToast(note);

    if (state.dead && !deathShown) {
      deathShown = true;
      clearSave();
      if (deathEl) deathEl.hidden = false;
      if (deathSub) {
        deathSub.textContent = `Survived ${state.day === 1 ? "1 day" : `${state.day} days`} and downed ${state.kills} infected. Every run starts again from nothing.`;
      }
    }

    const b = biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE));
    if (b !== prevBiome) {
      prevBiome = b;
      if (!visitedBiomes.has(b)) {
        visitedBiomes.add(b);
        showBanner(biomeName(b), "new region");
      }
    }
    for (const p of world.pois) {
      if (p.discovered && !seenPois.has(p.id)) {
        seenPois.add(p.id);
        showToast(`Discovered: ${p.name}`);
      }
    }

    const k = 1 - Math.exp((-10 * elapsedMs) / 1000);
    cam.x += (desiredX() - cam.x) * k;
    cam.y += (desiredY() - cam.y) * k;

    renderer.render(state, world, cam, now / 1000);
    updatePrompt();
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
