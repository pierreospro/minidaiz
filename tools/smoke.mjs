import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const built = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
const m = built.match(/<script[^>]*>([\s\S]*?)<\/script>/);
if (!m) throw new Error("no inline script in build");
const html = built
  .replace(m[0], "")
  .replace("</body>", () => `<script>${m[1]}</script></body>`);
const errors = [];
const vc = new VirtualConsole();
vc.on("jsdomError", (e) => errors.push(`jsdom: ${e.message}`));
vc.on("error", (...a) => errors.push(`console.error: ${a.map(String).join(" ")}`));

const dom = new JSDOM(html, {
  runScripts: "dangerously",
  pretendToBeVisual: true,
  url: "https://localhost/minidaiz/?diag=1",
  virtualConsole: vc,
});
const { window } = dom;
const doc = window.document;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let diag = "";
for (let i = 0; i < 40; i++) {
  await wait(150);
  diag = doc.getElementById("diag")?.textContent ?? "";
  if (diag.startsWith("running") || diag.startsWith("error")) break;
}

const canvas = doc.getElementById("game");
if (!canvas) {
  console.log(JSON.stringify({ ok: false, reason: "no canvas", errors }));
  process.exit(1);
}
const ctx = canvas.getContext("2d");
const w = canvas.width;
const h = canvas.height;
const px = ctx.getImageData(0, 0, w, h).data;

let soft = 0;
let hard = 0;
let edges = 0;
const colors = new Set();
for (let y = 0; y < h; y += 2) {
  for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4;
    colors.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
    if (x + 1 < w) {
      const j = i + 4;
      const d = Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1]) + Math.abs(px[i + 2] - px[j + 2]);
      if (d > 6) {
        edges++;
        if (d < 40) soft++;
        else hard++;
      }
    }
  }
}

const hud = {
  clock: doc.getElementById("clock")?.textContent ?? "",
  day: doc.getElementById("day")?.textContent ?? "",
  biome: doc.getElementById("biome")?.textContent ?? "",
  coords: doc.getElementById("coords")?.textContent ?? "",
  inv: doc.getElementById("inv")?.textContent ?? "",
  poi: doc.getElementById("poi")?.textContent ?? "",
  seed: doc.getElementById("seed")?.textContent ?? "",
  promptHidden: doc.getElementById("prompt")?.hidden ?? null,
};

window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
await wait(350);
const toast = doc.getElementById("toast");
const interactToast = toast && !toast.hidden ? toast.textContent : null;

const api = window.__minidaiz;
let lootFlow = null;
if (api) {
  const list = api.containers();
  const target = list[0];
  api.teleport(target.x, target.y);
  await wait(150);
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
  await wait(350);
  const lootEl = doc.getElementById("loot");
  const invAfter = doc.getElementById("inv")?.textContent ?? "";
  const lootedNow = api.containers()[0]?.looted ?? false;
  const lootRows = lootEl ? lootEl.querySelectorAll(".loot-row").length : 0;
  let savedInv = null;
  try {
    const raw = window.localStorage.getItem("minidaiz.save.v4");
    savedInv = raw ? JSON.parse(raw).inventory.length : null;
  } catch {
    savedInv = "blocked";
  }
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
  await wait(300);
  const reToast = doc.getElementById("toast");
  lootFlow = {
    kind: target.kind,
    lootPopupVisible: lootEl ? !lootEl.hidden : null,
    lootRows,
    invBefore: hud.inv,
    invAfter,
    containerLooted: lootedNow,
    savedInventoryEntries: savedInv,
    reSearchToast: reToast && !reToast.hidden ? reToast.textContent : null,
  };
}

const seedBefore = doc.getElementById("seed")?.textContent ?? "";

let combat = null;
if (api) {
  api.face(2);
  const hpBefore = api.state.player.hp;
  api.damage(30);
  const hpAfter = api.state.player.hp;
  api.give("bandage", 2);
  api.heal();
  const hpHealed = api.state.player.hp;

  api.spawnZombie(api.state.player.x + 20, api.state.player.y, "walker");
  for (let i = 0; i < 6; i++) {
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: " " }));
    await wait(120);
    window.dispatchEvent(new window.KeyboardEvent("keyup", { key: " " }));
    await wait(380);
  }
  await wait(400);
  combat = {
    hpBefore,
    hpAfter,
    hpHealed,
    kills: api.state.kills,
    alive: api.aliveZombies(),
    corpses: api.zombies().filter((z) => z.dead).length,
    hpDom: doc.getElementById("hpnum")?.textContent ?? "",
    killsDom: doc.getElementById("kills")?.textContent ?? "",
  };
}

let death = null;
if (api) {
  const seedAtDeath = doc.getElementById("seed")?.textContent ?? "";
  api.kill();
  await wait(400);
  const deathEl = doc.getElementById("death");
  const deathVisible = deathEl ? !deathEl.hidden : null;
  let saveCleared = null;
  try {
    saveCleared = window.localStorage.getItem("minidaiz.save.v4") === null;
  } catch {
    saveCleared = "blocked";
  }
  doc.getElementById("retry")?.click();
  await wait(500);
  death = {
    deathVisible,
    saveCleared,
    deathHiddenAfterRetry: deathEl ? deathEl.hidden : null,
    seedChanged: seedAtDeath !== (doc.getElementById("seed")?.textContent ?? ""),
    hpAfterRetry: api.state.player.hp,
    killsAfterRetry: api.state.kills,
  };
}

doc.getElementById("newrun")?.click();
await wait(400);
const seedAfter = doc.getElementById("seed")?.textContent ?? "";

let saved = null;
try {
  const raw = window.localStorage.getItem("minidaiz.save.v4");
  saved = raw ? JSON.parse(raw) : null;
} catch {
  saved = "blocked";
}

let survival = null;
if (api) {
  api.state.vitals.food = 30;
  api.state.vitals.water = 30;
  api.state.vitals.bleeding = 1;
  api.useFood();
  api.useWater();
  api.heal();
  await wait(250);
  const raw = window.localStorage.getItem("minidaiz.save.v4");
  const sv = raw ? JSON.parse(raw) : null;
  survival = {
    food: api.state.vitals.food,
    water: api.state.vitals.water,
    bleeding: api.state.vitals.bleeding,
    savedFood: sv?.vitals?.food ?? null,
    status: doc.getElementById("statusline")?.textContent ?? "",
    foodWidth: doc.getElementById("foodfill")?.style.width ?? "",
    weather: doc.getElementById("weather")?.textContent ?? "",
  };
}

let camp = null;
if (api) {
  const props = api.props();
  const tent = props.find((p) => p.kind === "tent");
  const fire = props.find((p) => p.kind === "fire");
  if (tent && fire) {
    api.state.vitals.food = 80;
    api.state.vitals.water = 80;
    api.state.clock = 22 * 60;
    api.state.player.hp = 50;
    const dayBefore = api.state.day;
    const hpBefore = api.state.player.hp;
    const sleepResult = api.sleep();
    await wait(200);
    const sleptClock = api.state.clock;
    const sleptDay = api.state.day;
    const sleptHp = api.state.player.hp;

    api.give("rawMeat", 1);
    const cookedNow = api.cook();
    await wait(200);
    camp = {
      sleepResult,
      cookedNow,
      clockAfterSleep: sleptClock,
      dayAdvanced: sleptDay === dayBefore + 1,
      hpAfterSleep: sleptHp,
      healedWhileSleeping: sleptHp > hpBefore,
      cooked: (api.state.inventory.cookedMeat ?? 0) >= 1,
      rawLeft: api.state.inventory.rawMeat ?? 0,
    };
  }
}

const combatOk =
  !!combat &&
  combat.hpAfter === 70 &&
  combat.hpHealed > combat.hpAfter &&
  combat.kills >= 1 &&
  combat.corpses >= 1 &&
  combat.hpDom !== "" &&
  combat.killsDom === String(combat.kills);

const deathOk =
  !!death &&
  death.deathVisible === true &&
  death.saveCleared === true &&
  death.deathHiddenAfterRetry === true &&
  death.seedChanged === true &&
  death.hpAfterRetry === 100 &&
  death.killsAfterRetry === 0;

const survivalOk =
  !!survival &&
  survival.food > 60 &&
  survival.water > 60 &&
  survival.bleeding === 0 &&
  typeof survival.savedFood === "number" &&
  survival.status.indexOf("Bleeding") < 0 &&
  survival.weather !== "";

const campOk =
  !!camp &&
  typeof camp.clockAfterSleep === "number" &&
  Math.abs(camp.clockAfterSleep - 7 * 60) < 3 &&
  camp.dayAdvanced === true &&
  camp.healedWhileSleeping === true &&
  camp.cooked === true &&
  camp.rawLeft === 0;

const lootOk =
  !!lootFlow &&
  lootFlow.lootPopupVisible === true &&
  lootFlow.lootRows >= 1 &&
  lootFlow.containerLooted === true &&
  lootFlow.invAfter !== lootFlow.invBefore &&
  typeof lootFlow.savedInventoryEntries === "number" &&
  lootFlow.savedInventoryEntries >= 1 &&
  lootFlow.reSearchToast === "Already searched";

const out = {
  ok:
    diag.startsWith("running") &&
    errors.length === 0 &&
    interactToast === "Nothing to cook" &&
    lootOk &&
    survivalOk &&
    campOk &&
    combatOk &&
    deathOk,
  diag,
  canvas: `${w}x${h}`,
  errors: errors.slice(0, 5),
  paletteBuckets5bit: colors.size,
  edgePixels: edges,
  softEdgeRatio: edges ? +(soft / edges).toFixed(3) : null,
  hud,
  hudAfterCombat: {
    hp: doc.getElementById("hpnum")?.textContent ?? "",
    kills: doc.getElementById("kills")?.textContent ?? "",
  },
  interactToast,
  lootFlow,
  combat,
  combatOk,
  survival,
  survivalOk,
  camp,
  campOk,
  death,
  deathOk,
  newRunWorks: seedBefore !== seedAfter && seedAfter.startsWith("seed "),
  savedVersion: saved && saved !== "blocked" ? saved.v : saved,
  savedShape: saved && saved !== "blocked"
    ? {
        hasPlayer: typeof saved.player?.x === "number",
        hasInventory: Array.isArray(saved.inventory),
        hasLooted: Array.isArray(saved.looted),
        hasDiscovered: Array.isArray(saved.discovered),
        hasHp: typeof saved.player?.hp === "number",
        hasKills: typeof saved.kills === "number",
      hasVitals: typeof saved.vitals?.food === "number" && typeof saved.vitals?.stamina === "number",
      }
    : null,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
