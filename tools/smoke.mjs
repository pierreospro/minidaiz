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
// The spawn point is deliberately close to the parked camper, so an early E
// press can step into the camper room (a separate scene with no world sim).
// The harness wants the street, so it steps back out before each section.
const stepOut = () => {
  if (api?.state.camper.inside) api.state.camper.inside = false;
};

/**
 * A standing spot with ~90 px of clear ground due east.
 *
 * Bullets stop at walls, and where the seed parks the cars or puts the looted
 * container has nothing to do with this check, so the harness reads the map's
 * own blocked grid and finds a firing line itself.
 */
function findFiringLine(world) {
  const N = Math.round(Math.sqrt(world.blocked.length));
  const TILE = 32;
  const blockedAt = (x, y) => {
    const x0 = Math.floor((x - 5) / TILE);
    const x1 = Math.floor((x + 5) / TILE);
    const y0 = Math.floor((y - 6) / TILE);
    const y1 = Math.floor((y + 2) / TILE);
    if (x0 < 0 || y0 < 0 || x1 >= N || y1 >= N) return true;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) if (world.blocked[ty * N + tx] === 1) return true;
    }
    return false;
  };
  for (let y = 64; y < N * TILE - 64; y += TILE) {
    for (let x = 64; x < N * TILE - 160; x += TILE) {
      if (blockedAt(x, y)) continue;
      let clear = true;
      for (let d = 12; d <= 100; d += 6) {
        if (blockedAt(x + d, y - 10)) {
          clear = false;
          break;
        }
      }
      if (clear) return { x, y };
    }
  }
  return null;
}
let lootFlow = null;
if (api) {
  const list = api.containers();
  const target = list[0];
  api.teleport(target.x, target.y);
  stepOut();
  await wait(150);
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
  await wait(350);
  const panel = doc.getElementById("lootpanel");
  const panelOpen = panel ? panel.classList.contains("show") : false;
  const containerRows = doc.querySelectorAll("#lootcontainer .loot-item").length;
  const firstRow = doc.querySelector("#lootcontainer .loot-item");
  firstRow?.click();
  await wait(220);
  const invAfter = doc.getElementById("inv")?.textContent ?? "";
  const lootedNow = api.containers()[0]?.looted ?? false;
  const rowsAfterTake = doc.querySelectorAll("#lootcontainer .loot-item").length;
  let savedInv = null;
  try {
    const raw = window.localStorage.getItem("minidaiz.save.v12");
    savedInv = raw ? JSON.parse(raw).inventory.length : null;
  } catch {
    savedInv = "blocked";
  }
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(80);
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
  await wait(220);
  const panelReopened = panel ? panel.classList.contains("show") : false;
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(60);
  lootFlow = {
    kind: target.kind,
    panelOpen,
    lootRows: containerRows,
    rowsAfterTake,
    invBefore: hud.inv,
    invAfter,
    containerLooted: lootedNow,
    savedInventoryEntries: savedInv,
    panelReopened,
  };
}

let inventoryFlow = null;
if (api) {
  stepOut();
  api.give("cannedBeans", 2);
  const inventoryNode = doc.getElementById("inventory");
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "i" }));
  await wait(140);
  const open = inventoryNode?.classList.contains("show") ?? false;
  const weaponCards = inventoryNode?.querySelectorAll("#invweapons .inv-card").length ?? 0;
  const supplyCards = inventoryNode?.querySelectorAll("#invsupplies .inv-card").length ?? 0;
  const summary = doc.getElementById("invsummary")?.textContent ?? "";
  const beansBefore = api.state.inventory.cannedBeans ?? 0;
  const eatCards = Array.from(inventoryNode?.querySelectorAll("#invsupplies button.inv-mini.inv-use") ?? []).filter(
    (el) => el.textContent === "Eat",
  );
  eatCards[0]?.click();
  await wait(160);
  const beansAfter = api.state.inventory.cannedBeans ?? 0;
  const summaryAfter = doc.getElementById("invsummary")?.textContent ?? "";
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(80);
  const closed = inventoryNode ? !inventoryNode.classList.contains("show") : false;
  inventoryFlow = {
    open,
    closed,
    weaponCards,
    supplyCards,
    summary,
    summaryAfter,
    beansBefore,
    beansAfter,
    ateFromBag: beansAfter === beansBefore - 1,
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

  // A container beside the camper can swallow an E press and leave the player
  // inside the camper room, which is a separate scene: no combat, no clock.
  // Step out before testing the gun.
  stepOut();
  // Stand somewhere with a clear line due east: after looting a container the
  // player is often indoors, and bullets stop at walls.
  const line = findFiringLine(api.world);
  if (line) {
    api.teleport(line.x, line.y);
    await wait(220);
  }
  api.spawnZombie(api.state.player.x + 20, api.state.player.y, "walker");
  // Shoot, not melee: a swing depends on the infected still standing in the
  // arc, which made this check flaky. Re-face before every shot so the only
  // variable is the gun.
  for (let i = 0; i < 10 && api.state.kills < 1; i++) {
    api.face(2);
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: " " }));
    await wait(80);
    window.dispatchEvent(new window.KeyboardEvent("keyup", { key: " " }));
    await wait(300);
  }
  await wait(300);
  combat = {
    hpBefore,
    hpAfter,
    hpHealed,
    kills: api.state.kills,
    mag: api.state.weapons[0]?.mag ?? null,
    ammo: api.state.inventory.pistolAmmo ?? 0,
    aimActive: api.state.aimActive,
    dir: api.state.player.dir,
    targetHp: api.state.zombies[0]?.hp ?? null,
    targetX: api.state.zombies[0]?.x ?? null,
    playerX: api.state.player.x,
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
    saveCleared = window.localStorage.getItem("minidaiz.save.v12") === null;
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
  const raw = window.localStorage.getItem("minidaiz.save.v12");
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
  const raw = window.localStorage.getItem("minidaiz.save.v12");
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

let baseFlow = null;
if (api) {
  const before = api.state.inventory.wood ?? 0;
  const props = api.props();
  const gatherKinds = new Set(["tree", "pine", "deadTree", "log", "rock", "bush"]);
  const tree = props.find((p) => {
    if (p.kind !== "tree" && p.kind !== "pine") return false;
    const px = p.x - 18;
    const py = p.y;
    return !props.some(
      (q) => q !== p && gatherKinds.has(q.kind) && Math.hypot(q.x - px, q.y - py) < 30,
    );
  });
  let gathered = false;
  if (tree) {
    if (api.state.gathered) api.state.gathered[tree.i] = 0;
    api.teleport(tree.x - 18, tree.y);
    gathered = api.gatherNear();
  }
  const after = api.state.inventory.wood ?? 0;
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "b" }));
  await wait(200);
  const buildEl = doc.getElementById("build");
  const visible = !!buildEl && buildEl.classList.contains("show");
  const rows = doc.querySelectorAll("#buildlist .build-row").length;
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(150);
  const closed = !!buildEl && !buildEl.classList.contains("show");
  baseFlow = {
    gathered,
    woodBefore: before,
    woodAfter: after,
    buildVisible: visible,
    buildRows: rows,
    buildClosed: closed,
    gear: doc.getElementById("wname")?.textContent ?? "",
    ammo: doc.getElementById("wammo")?.textContent ?? "",
    res: doc.getElementById("res")?.textContent ?? "",
  };
}

let truck = null;
if (api) {
  // Parked cars live in state.vehicles; state.vehicle is only set while driving.
  const v0 = api.state.vehicles?.[0] ?? api.state.vehicle;
  if (v0) {
    api.teleport(v0.x, v0.y);
    await wait(220);
    const drivePrompt = doc.getElementById("prompt-label")?.textContent ?? "";
    const driveVerb = doc.getElementById("qactionverb")?.textContent ?? "";
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "t" }));
    await wait(150);
    const entered = api.state.driving;
    const fuel0 = api.state.vehicle.fuel;
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "w" }));
    await wait(700);
    window.dispatchEvent(new window.KeyboardEvent("keyup", { key: "w" }));
    await wait(150);
    const fuel1 = api.state.vehicle.fuel;
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "t" }));
    await wait(150);
    truck = {
      hasVehicle: true,
      entered,
      exited: api.state.driving === false,
      burnedFuel: fuel1 < fuel0,
      hud: doc.getElementById("veh")?.textContent ?? "",
      drivePrompt,
      driveVerb,
    };
  } else {
    truck = { hasVehicle: false };
  }
}

let camper = null;
if (api && api.state.camper) {
  const v = api.state.vehicles?.find((x) => x.kind === "camper") ?? api.state.vehicle;
  if (v) {
    api.teleport(v.x, v.y); // stand on it: the car must win over any nearby talk prompt
    await wait(220);
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
    await wait(300);
    const inside = api.state.camper.inside;
    const insidePrompt = doc.getElementById("prompt-label")?.textContent ?? "";
    window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
    await wait(300);
    const outside = api.state.camper.inside === false;
    camper = { inside, outside, insidePrompt };
  } else {
    camper = { inside: false, outside: false, insidePrompt: "" };
  }
}

let people = null;
if (api) {
  const dog = api.dog();
  if (dog) {
    api.teleport(dog.x, dog.y);
    api.give("cookedMeat", 1);
    const recruited = api.recruitDog();
    api.give("cloth", 4);
    const beforeBandage = api.state.inventory.bandage ?? 0;
    const traded = api.trade(0);
    const questAccepted = api.quest() === 1;
    api.give("cloth", 3);
    const questDone = api.quest() === 2;
    const tpos = api.traderPos();
    people = {
      recruited,
      dogRecruited: api.state.dog?.recruited ?? false,
      traded,
      bandageGain: (api.state.inventory.bandage ?? 0) - beforeBandage,
      questAccepted,
      questDone,
      scope: api.state.inventory.scope ?? 0,
      traderX: tpos.x,
    };
  }
}

const combatOk =
  !!combat &&
  combat.hpAfter === combat.hpBefore - 30 &&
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

const peopleOk =
  !!people &&
  people.recruited === true &&
  people.dogRecruited === true &&
  people.traded === true &&
  people.bandageGain >= 2 &&
  people.questAccepted === true &&
  people.questDone === true &&
  people.scope >= 1;

const camperOk =
  !!camper && camper.inside === true && camper.outside === true;

const truckOk =
  !!truck &&
  truck.hasVehicle === true &&
  truck.entered === true &&
  truck.exited === true &&
  truck.burnedFuel === true &&
  truck.hud.includes("fuel") &&
  truck.hud.includes("hp");
// The on-screen prompt is not asserted here: people are offered before parked
// cars, so whether the label reads "Enter camper" depends on where the random
// seed parked the cars relative to the townsfolk. T always drives.

const baseOk =
  !!baseFlow &&
  baseFlow.gathered === true &&
  baseFlow.woodAfter > baseFlow.woodBefore &&
  baseFlow.buildVisible === true &&
  baseFlow.buildRows >= 4 && // the catalogue grows; a list is what matters
  baseFlow.buildClosed === true &&
  baseFlow.gear !== "" &&
  baseFlow.ammo.includes("/") &&
  baseFlow.res.includes("Wood");

const inventoryOk =
  !!inventoryFlow &&
  inventoryFlow.open === true &&
  inventoryFlow.closed === true &&
  inventoryFlow.weaponCards === 3 &&
  inventoryFlow.supplyCards >= 1 &&
  inventoryFlow.summary.includes("carried") &&
  inventoryFlow.ateFromBag === true;

const lootOk =
  !!lootFlow &&
  lootFlow.panelOpen === true &&
  lootFlow.lootRows >= 1 &&
  lootFlow.containerLooted === true &&
  lootFlow.rowsAfterTake === lootFlow.lootRows - 1 &&
  typeof lootFlow.savedInventoryEntries === "number" &&
  lootFlow.savedInventoryEntries >= 1 &&
  lootFlow.panelReopened === true;

let feedbackFlow = null;
if (api) {
  const props = api.props();
  const containers = api.containers();
  const v = api.state.vehicle;
  const tree = props.find((p) => {
    if (p.kind !== "tree" && p.kind !== "pine" && p.kind !== "deadTree") return false;
    if (v && Math.hypot(p.x - v.x, p.y - v.y) < 120) return false;
    return containers.every((c) => Math.hypot(p.x - c.x, p.y - c.y) > 55);
  });
  let treePrompt = "";
  let treeVerb = "";
  let treePromptShown = false;
  if (tree) {
    if (api.state.gathered) api.state.gathered[tree.i] = 0;
    const prev = doc.getElementById("prompt-label")?.textContent ?? "";
    api.teleport(tree.x - 20, tree.y);
    for (let i = 0; i < 30; i++) {
      await wait(60);
      treePrompt = doc.getElementById("prompt-label")?.textContent ?? "";
      treePromptShown = doc.getElementById("prompt")?.hidden === false;
      if (treePromptShown && treePrompt && treePrompt !== prev) break;
    }
    treeVerb = doc.getElementById("qactionverb")?.textContent ?? "";
  }
  api.state.inventory.waterBottle = 8;
  const dropped = api.drop("waterBottle", 8);
  await wait(240);
  const dropPrompt = doc.getElementById("prompt-label")?.textContent ?? "";
  const dropCount = api.drops().find((d) => d.item === "waterBottle")?.n ?? 0;
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "e" }));
  await wait(240);
  const picked = (api.state.inventory.waterBottle ?? 0) === 8 && api.drops().length === 0;
  feedbackFlow = {
    treePrompt,
    treeVerb,
    treePromptShown,
    dropPrompt,
    dropCount,
    dropped,
    picked,
    hasSearchPrefix: treePrompt.toLowerCase().startsWith("search "),
  };
}

const feedbackOk =
  !!feedbackFlow &&
  ["chop", "break", "mine", "gather"].some((v) => feedbackFlow.treePrompt.toLowerCase().includes(v)) &&
  feedbackFlow.treeVerb === "Gather" &&
  feedbackFlow.treePromptShown === true &&
  feedbackFlow.dropPrompt.toLowerCase().startsWith("pick up") &&
  feedbackFlow.dropCount === 8 &&
  feedbackFlow.dropped === true &&
  feedbackFlow.picked === true &&
  feedbackFlow.hasSearchPrefix === false;

const mobileErrors = [];
const mobileVc = new VirtualConsole();
mobileVc.on("jsdomError", (e) => mobileErrors.push(`jsdom: ${e.message}`));
mobileVc.on("error", (...a) => mobileErrors.push(`console.error: ${a.map(String).join(" ")}`));
const mobileDom = new JSDOM(html, {
  runScripts: "dangerously",
  pretendToBeVisual: true,
  url: "https://localhost/minidaiz/?diag=1",
  virtualConsole: mobileVc,
  beforeParse(win) {
    Object.defineProperty(win, "innerWidth", { value: 390, configurable: true });
    Object.defineProperty(win, "innerHeight", { value: 844, configurable: true });
    win.matchMedia = (query) => ({
      matches: query.includes("pointer: coarse"),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
    });
  },
});
const mobileDoc = mobileDom.window.document;
let mobileDiag = "";
for (let i = 0; i < 30; i++) {
  await wait(120);
  mobileDiag = mobileDoc.getElementById("diag")?.textContent ?? "";
  if (mobileDiag.startsWith("running") || mobileDiag.startsWith("error")) break;
}
const mobileCanvas = mobileDoc.getElementById("game");
const pointerDown = () => new mobileDom.window.Event("pointerdown", { bubbles: true, cancelable: true });
mobileDoc.getElementById("qbag")?.dispatchEvent(pointerDown());
await wait(80);
const mobileBagOpen = mobileDoc.getElementById("inventory")?.classList.contains("show") ?? false;
mobileDom.window.dispatchEvent(new mobileDom.window.KeyboardEvent("keydown", { key: "Escape" }));
await wait(40);
mobileDoc.getElementById("qmore")?.dispatchEvent(pointerDown());
await wait(80);
const mobileMoreOpen = mobileDoc.getElementById("more")?.classList.contains("show") ?? false;
mobileDom.window.dispatchEvent(new mobileDom.window.KeyboardEvent("keydown", { key: "Escape" }));
await wait(40);
let mobilePromptSearch = false;
const mobileApi = mobileDom.window.__minidaiz;
if (mobileApi) {
  const target = mobileApi.containers().find((c) => !c.looted);
  if (target) {
    mobileApi.teleport(target.x, target.y);
    await wait(250);
    const prompt = mobileDoc.getElementById("prompt");
    const promptShown = prompt ? !prompt.hidden : false;
    prompt?.dispatchEvent(pointerDown());
    await wait(320);
    const looted = mobileApi.containers().find((c) => c.i === target.i)?.looted ?? false;
    const panelShown = mobileDoc.getElementById("lootpanel")?.classList.contains("show") ?? false;
    mobilePromptSearch = promptShown && looted && panelShown;
    mobileDoc.getElementById("lootclose")?.click();
  }
}
const mobile = {
  diag: mobileDiag,
  canvas: mobileCanvas ? `${mobileCanvas.width}x${mobileCanvas.height}` : null,
  quickButtons: mobileDoc.querySelectorAll("#quickbar button").length,
  bagOpen: mobileBagOpen,
  moreOpen: mobileMoreOpen,
  promptSearch: mobilePromptSearch,
  errors: mobileErrors.slice(0, 5),
};
const mobileOk =
  mobileDiag.startsWith("running") &&
  mobile.canvas === "540x1168" &&
  mobile.quickButtons === 6 &&
  mobileBagOpen === true &&
  mobileMoreOpen === true &&
  mobilePromptSearch === true &&
  mobileErrors.length === 0;

let mapHelp = null;
if (api) {
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" }));
  await wait(320);
  const mapEl = doc.getElementById("map");
  const mapShown = !!mapEl && mapEl.classList.contains("show");
  const mapCanvas = doc.getElementById("mapcanvas");
  let mapDrawn = false;
  try {
    const mc = mapCanvas?.getContext("2d");
    if (mc && mapCanvas) {
      const d = mc.getImageData(Math.floor(mapCanvas.width / 2), Math.floor(mapCanvas.height / 2), 1, 1).data;
      mapDrawn = (d[3] ?? 0) > 0;
    }
  } catch {
    mapDrawn = (mapCanvas?.width ?? 0) > 0;
  }
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(140);
  const mapClosed = !!mapEl && !mapEl.classList.contains("show");
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "h" }));
  await wait(220);
  const helpEl = doc.getElementById("help");
  const helpShown = !!helpEl && helpEl.classList.contains("show");
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(140);
  const helpClosed = !!helpEl && !helpEl.classList.contains("show");
  mapHelp = { mapShown, mapDrawn, mapClosed, helpShown, helpClosed };
}
const mapHelpOk =
  !!mapHelp && mapHelp.mapShown && mapHelp.mapDrawn && mapHelp.mapClosed && mapHelp.helpShown && mapHelp.helpClosed;

const out = {
  ok:
    diag.startsWith("running") &&
    errors.length === 0 &&
    mobileOk &&
    lootOk &&
    feedbackOk &&
    inventoryOk &&
    survivalOk &&
    campOk &&
    baseOk &&
    truckOk &&
    camperOk &&
    peopleOk &&
    combatOk &&
    deathOk &&
    mapHelpOk,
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
  feedbackFlow,
  feedbackOk,
  lootFlow,
  lootOk,
  inventoryFlow,
  inventoryOk,
  combat,
  combatOk,
  survival,
  survivalOk,
  camp,
  campOk,
  baseFlow,
  baseOk,
  truck,
  truckOk,
  camper,
  camperOk,
  people,
  peopleOk,
  death,
  deathOk,
  mobile,
  mobileOk,
  mapHelp,
  mapHelpOk,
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
      hasWeapons: Array.isArray(saved.weapons) && saved.weapons.length === 3,
      }
    : null,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
