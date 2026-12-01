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
import {
  canSleep,
  cook,
  fireNear,
  sleepUntilMorning,
  takeAntibiotics,
  useFood,
  useWater,
  vitalsSummary,
  weatherAt,
} from "../sim/survival";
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
const foodFill = document.getElementById("foodfill");
const waterFill = document.getElementById("waterfill");
const heatFill = document.getElementById("heatfill");
const stamFill = document.getElementById("stamfill");
const statusLine = document.getElementById("statusline");
const weatherEl = document.getElementById("weather");
const killsEl = document.getElementById("kills");
const deathEl = document.getElementById("death");
const deathSub = document.getElementById("deathsub");
const retryBtn = document.getElementById("retry") as HTMLButtonElement | null;
const attackBtn = document.getElementById("attackbtn") as HTMLButtonElement | null;
const eatBtn = document.getElementById("eatbtn") as HTMLButtonElement | null;
const drinkBtn = document.getElementById("drinkbtn") as HTMLButtonElement | null;
const bandageBtn = document.getElementById("bandagebtn") as HTMLButtonElement | null;
const medsBtn = document.getElementById("medsbtn") as HTMLButtonElement | null;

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
    const v = state.vitals;
    if (foodFill) foodFill.style.width = `${v.food.toFixed(1)}%`;
    if (waterFill) waterFill.style.width = `${v.water.toFixed(1)}%`;
    if (heatFill) heatFill.style.width = `${v.warmth.toFixed(1)}%`;
    if (stamFill) stamFill.style.width = `${v.stamina.toFixed(1)}%`;
    if (statusLine) statusLine.textContent = vitalsSummary(state).join(" \u00b7 ");
    if (weatherEl) weatherEl.textContent = weatherAt(state.seed, state.day);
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

  function afterUse(): void {
    refreshHud();
    save();
  }

  function tryHeal(): void {
    if (state.dead) return;
    useBandage(state);
    afterUse();
  }

  function nearestTent(maxD: number): number {
    let best = -1;
    let bestD = maxD * maxD;
    for (let i = 0; i < world.props.length; i++) {
      const p = world.props[i];
      if (!p || p.kind !== "tent") continue;
      const dx = p.x - state.player.x;
      const dy = p.y - state.player.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  type Interaction =
    | { kind: "search"; idx: number; label: string }
    | { kind: "looted"; idx: number; label: string }
    | { kind: "cook"; label: string }
    | { kind: "sleep"; label: string }
    | null;

  function interactionTarget(): Interaction {
    const idx = nearestContainer(state, world);
    if (idx >= 0) {
      const c = world.containers[idx];
      if (c) {
        return c.looted
          ? { kind: "looted", idx, label: "Already searched" }
          : { kind: "search", idx, label: `Search ${CONTAINER_NAME[c.kind].toLowerCase()}` };
      }
    }
    if (fireNear(state, world, 52)) {
      return { kind: "cook", label: (state.inventory.rawMeat ?? 0) > 0 ? "Cook meat" : "Warm by the fire" };
    }
    if (nearestTent(48) >= 0) return { kind: "sleep", label: "Sleep until morning" };
    return null;
  }

  function tryInteract(): void {
    if (state.dead) return;
    const target = interactionTarget();
    if (!target) {
      showToast("Nothing to interact with");
      return;
    }
    if (target.kind === "looted") {
      showToast("Already searched");
      return;
    }
    if (target.kind === "cook") {
      if ((state.inventory.rawMeat ?? 0) <= 0) {
        showToast("Nothing to cook");
        return;
      }
      cook(state);
      afterUse();
      return;
    }
    if (target.kind === "sleep") {
      const check = canSleep(state);
      if (!check.ok) {
        showToast(check.reason);
        return;
      }
      sleepUntilMorning(state);
      afterUse();
      return;
    }
    trySearch(target.idx);
  }

  function trySearch(idx: number): void {
    if (state.dead) return;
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
      tryInteract();
    });
  }

  function wireUse(btn: HTMLButtonElement | null, what: "eat" | "drink" | "bandage" | "meds"): void {
    if (!btn) return;
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      input.triggerUse(what);
    });
  }
  wireUse(eatBtn, "eat");
  wireUse(drinkBtn, "drink");
  wireUse(bandageBtn, "bandage");
  wireUse(medsBtn, "meds");

  if (attackBtn) {
    attackBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      input.triggerAttack();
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
      props() {
        return world.props.map((p, i) => ({ i, kind: p.kind, x: p.x, y: p.y }));
      },
      pois() {
        return world.pois.map((p) => ({ x: p.x, y: p.y, name: p.name, discovered: p.discovered }));
      },
      teleport(x: number, y: number) {
        state.player.x = x;
        state.player.y = y;
      },
      search: () => {
        const idx = nearestContainer(state, world);
        if (idx >= 0) trySearch(idx);
      },
      interact: tryInteract,
      useFood() {
        useFood(state);
        afterUse();
      },
      useWater() {
        useWater(state);
        afterUse();
      },
      useMeds() {
        takeAntibiotics(state);
        afterUse();
      },
      sleep() {
        const check = canSleep(state);
        if (!check.ok) return check.reason;
        sleepUntilMorning(state);
        afterUse();
        return "slept";
      },
      cook() {
        const ok = cook(state);
        afterUse();
        return ok;
      },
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
    const next = interactionTarget()?.label ?? "";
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
    if (input.consumeInteract()) tryInteract();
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
        const cause = state.deathCause || "Killed by the infected";
        deathSub.textContent = `${cause}. Survived ${state.day === 1 ? "1 day" : `${state.day} days`} and downed ${state.kills} infected. Every run starts again from nothing.`;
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
