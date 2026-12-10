import "../fonts.css";
import { createInput } from "./input";
import { createAudio } from "./audio";
import { RENDER_SCALE } from "../render/art";
import { ISO_K, createRenderer, screenToWorld, type Camera } from "../render/renderer";
import { generateWorld, nearbyPropIndices, WORLD_PX, WORLD_TILES, TILE, biomeAt, walkableNear, type World } from "../sim/world";
import {
  clockString,
  createState,
  discoveredCount,
  drainNotices,
  inventoryList,
  itemTotal,
  nearestContainer,
  affordable,
  nearestDrop,
  openContainer,
  lootSourceItems,
  takeLoot,
  takeAllLoot,
  storeLoot,
  storeAllLoot,
  dropItem,
  dropWeapon,
  pickupDrop,
  fitCarriedAttachment,
  stowCarriedWeapon,
  CAMPER,
  SIM_DT,
  step,
  stepCamper,
  type DroppedItem,
  type GameState,
  type LootSource,
} from "../sim/sim";
import { parseSave, parseSaveReport, restore, SAVE_KEY, SAVE_BACKUP_KEY, LEGACY_KEYS, serialize, loadSave as loadSaveStore, clearSave as clearSaveStore, writeSave, type SaveStore } from "../sim/save";
import {
  aliveZombies,
  damagePlayer,
  spawnZombie,
  useBandage,
  ZOMBIE_NAME,
  type ZombieKind,
} from "../sim/combat";
import {
  LIMB_ZONES,
  SEASONS,
  WOUND_ZONES,
  applyTourniquet,
  bloodLitres,
  canSleep,
  cook,
  fireNear,
  sleepUntilMorning,
  takeAntibiotics,
  useFood,
  useMed,
  useWater,
  vitalsSummary,
  warmUp,
  weatherAt,
} from "../sim/survival";
import { profProgress } from "../sim/proficiency";
import { RECRUIT_REP, nearestVillager, recruitVillager, reputationLine, talkTo } from "../sim/villagers";
import { biomeName } from "../sim/biomes";
import {
  VEHICLE_ARMOR_COST,
  VEHICLE_ARMOR_MAX,
  enterVehicle,
  exitVehicle,
  nearestVehicle,
  vehicleName,
  refuel,
  upgradeVehicle,
  vehicleNear,
} from "../sim/vehicles";
import {
  QUEST_STEPS,
  TRADES,
  acceptQuest,
  claimQuest,
  currentQuest,
  nearDog,
  questReady,
  recruitDog,
  trade,
  nearestTrader,
  traderPos,
} from "../sim/people";
import {
  buyGood,
  sellGood,
  sellRows,
  shopOpen,
  shopRows,
  syncShop,
  type Shop,
  supplyFactor,
  upgradeOffer,
  upgradeShop,
} from "../sim/shops";
import { addFriendship, chatter, folkNear, friendTitle, friendship, professionLabel } from "../sim/townsfolk";
import {
  FRIEND_GATE,
  canRentRoom,
  canStayWith,
  claimPlot,
  claimWild,
  giftItem,
  homeLabel,
  rentRoom,
  stayWith,
} from "../sim/housing";
import { goldTotal } from "../sim/economy";
import { shelterAt } from "../sim/shelter";
import { buildingFurniture, type FurnitureKind } from "../sim/world";
import {
  BUILDS,
  build as placeStructure,
  canAfford,
  costString,
  dismantle as dismantlePiece,
  gather as doGather,
  gatherLabel,
  gatherableAt,
  harvestCrop,
  nearestCrop,
  nearestHurtStructure,
  nearestStructure,
  nearestStructureKind,
  repairStructure,
  structureMaxHp,
  toggleDoor,
  type BuildKind,
} from "../sim/base";
import {
  ATTACHMENT_NAME,
  WEAPONS,
  activeWeapon,
  ammoFor,
  isAttachmentItem,
  isWeaponItem,
  magCapacity,
  repairWeapon,
  startReload,
  switchWeapon,
  type WeaponId,
} from "../sim/weapons";
import { CONTAINER_NAME, ITEMS, itemName, type ItemKind, type LootStack } from "../sim/loot";
import { PERKS, carryBonus, levelForXp, xpProgress } from "../sim/progression";
import { CATEGORY_LABEL, isMeleeItem, isWearable, itemCategory, itemTier } from "../sim/loot";
import { RECIPES, CRAFT_SKILL, STATION_LABEL, blockReason, canCraft, craft, stationReady } from "../sim/craft";
import { profLevel } from "../sim/proficiency";
import {
  EQUIP_SLOTS,
  SLOT_LABEL,
  armorOf,
  capacityOf,
  carriedSize,
  equipItem,
  equipKnifeToShoe,
  meleeBonusOf,
  shoesAllowKnife,
  unequipSlot,
  unequipShoeKnife,
  warmthOf,
  type EquipSlot,
} from "../sim/equipment";

let VIEW_W = 480;
let VIEW_H = 270;

function mobileViewport(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function viewForViewport(): { w: number; h: number } {
  if (!mobileViewport()) return { w: 480, h: 270 };
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const short = Math.min(420, Math.max(270, Math.min(width, height) / 1.45));
  if (width >= height) return { w: Math.round(short * (width / height)), h: Math.round(short) };
  return { w: Math.round(short), h: Math.round(short * (height / width)) };
}

const initialView = viewForViewport();
VIEW_W = initialView.w;
VIEW_H = initialView.h;

// With the isometric camera the visible world diamond is wider than the view rect,
// so the camera has to stay this far from the map border or the void shows.
const isoMargin = Math.round((VIEW_W + VIEW_H) / (2 * ISO_K));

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
const lootPanelEl = document.getElementById("lootpanel");
const lootTitleEl = document.getElementById("loottitle");
const lootSubEl = document.getElementById("lootsub");
const lootContainerEl = document.getElementById("lootcontainer");
const lootBagEl = document.getElementById("lootbag");
const lootClose = document.getElementById("lootclose");
const lootTakeAll = document.getElementById("loottakeall") as HTMLButtonElement | null;
const lootStoreAll = document.getElementById("lootstoreall") as HTMLButtonElement | null;
const bannerEl = document.getElementById("banner");
const bannerTitle = document.getElementById("banner-title");
const bannerSub = document.getElementById("banner-sub");
const toastEl = document.getElementById("toast");
const hpFill = document.getElementById("hpfill");
const hpNum = document.getElementById("hpnum");
const levelEl = document.getElementById("level");
const xpFill = document.getElementById("xpfill");
const foodFill = document.getElementById("foodfill");
const waterFill = document.getElementById("waterfill");
const heatFill = document.getElementById("heatfill");
const stamFill = document.getElementById("stamfill");
const statusLine = document.getElementById("statusline");
const weatherEl = document.getElementById("weather");
const wNameEl = document.getElementById("wname");
const wAmmoEl = document.getElementById("wammo");
const wSymEls = Array.from(document.querySelectorAll<HTMLElement>("#wsyms .wslot"));
const resEl = document.getElementById("res");
const buildEl = document.getElementById("build");
const craftEl = document.getElementById("craft");
const craftListEl = document.getElementById("craftlist");
const craftStationEl = document.getElementById("craftstation");
const buildListEl = document.getElementById("buildlist");
const buildBtn = document.getElementById("buildbtn") as HTMLButtonElement | null;
const craftBtn = document.getElementById("craftbtn") as HTMLButtonElement | null;
const vehEl = document.getElementById("veh");
const reloadBtn = document.getElementById("reloadbtn") as HTMLButtonElement | null;
const driveBtn = document.getElementById("drivebtn") as HTMLButtonElement | null;
const gasPedalEl = document.getElementById("gaspedal") as HTMLButtonElement | null;
const brakePedalEl = document.getElementById("brakepedal") as HTMLButtonElement | null;
let gasHeld = false;
let brakeHeld = false;

function bindPedal(el: HTMLButtonElement | null, set: (on: boolean) => void): void {
  if (!el) return;
  const on = (e: Event): void => {
    e.preventDefault();
    set(true);
    el.classList.add("on");
  };
  const off = (e: Event): void => {
    e.preventDefault();
    set(false);
    el.classList.remove("on");
  };
  el.addEventListener("pointerdown", on);
  el.addEventListener("pointerup", off);
  el.addEventListener("pointercancel", off);
  el.addEventListener("pointerleave", off);
}
const audio = createAudio();
const tradeEl = document.getElementById("trade");
const tradeListEl = document.getElementById("tradelist");
  const tradeTitleEl = document.getElementById("tradetitle");
  const tradeSubEl = document.getElementById("tradesub");
  let activeShop: Shop | null = null;
const tradeClose = document.getElementById("tradeclose") as HTMLButtonElement | null;
const questBtn = document.getElementById("questbtn") as HTMLButtonElement | null;
const killsEl = document.getElementById("kills");
const deathEl = document.getElementById("death");
const deathSub = document.getElementById("deathsub");
const retryBtn = document.getElementById("retry") as HTMLButtonElement | null;
const attackBtn = document.getElementById("attackbtn") as HTMLButtonElement | null;
const eatBtn = document.getElementById("eatbtn") as HTMLButtonElement | null;
const drinkBtn = document.getElementById("drinkbtn") as HTMLButtonElement | null;
const bandageBtn = document.getElementById("bandagebtn") as HTMLButtonElement | null;
const medsBtn = document.getElementById("medsbtn") as HTMLButtonElement | null;
const bagBtn = document.getElementById("bagbtn") as HTMLButtonElement | null;
const bagStat = document.getElementById("bagstat") as HTMLElement | null;
const inventoryEl = document.getElementById("inventory");
const invSummary = document.getElementById("invsummary");
const invWeapons = document.getElementById("invweapons");
const invDoll = document.getElementById("invdoll");
const invSupplies = document.getElementById("invsupplies");
const invClose = document.getElementById("invclose") as HTMLButtonElement | null;
const invCloseBtn = document.getElementById("invclosebtn") as HTMLButtonElement | null;
const invNewRun = document.getElementById("invnewrun") as HTMLButtonElement | null;
const invCraft = document.getElementById("invcraft") as HTMLButtonElement | null;
const moveStickEl = document.getElementById("movestick");
const aimStickEl = document.getElementById("aimstick");
const quickHeal = document.getElementById("qheal") as HTMLButtonElement | null;
const quickReload = document.getElementById("qreload") as HTMLButtonElement | null;
const quickMelee = document.getElementById("qmelee") as HTMLButtonElement | null;
const quickAction = document.getElementById("qaction") as HTMLButtonElement | null;
const qActionVerb = document.getElementById("qactionverb");
const quickBag = document.getElementById("qbag") as HTMLButtonElement | null;
const quickMore = document.getElementById("qmore") as HTMLButtonElement | null;
const qHealCount = document.getElementById("qhealcount");
const qBagCount = document.getElementById("qbagcount");
const moreEl = document.getElementById("more");
const moreClose = document.getElementById("moreclose") as HTMLButtonElement | null;
const moreEat = document.getElementById("moreEat") as HTMLButtonElement | null;
const moreDrink = document.getElementById("moreDrink") as HTMLButtonElement | null;
const moreMeds = document.getElementById("moreMeds") as HTMLButtonElement | null;
const moreBuild = document.getElementById("moreBuild") as HTMLButtonElement | null;
const moreDrive = document.getElementById("moreDrive") as HTMLButtonElement | null;
const moreSound = document.getElementById("moreSound") as HTMLButtonElement | null;
const moreInstall = document.getElementById("moreInstall") as HTMLButtonElement | null;
const moreHelp = document.getElementById("moreHelp") as HTMLButtonElement | null;
const moreMap = document.getElementById("moreMap") as HTMLButtonElement | null;
const moreLight = document.getElementById("moreLight") as HTMLButtonElement | null;
const moreLot = document.getElementById("moreLot") as HTMLButtonElement | null;
const moreClaim = document.getElementById("moreClaim") as HTMLButtonElement | null;
const moreSub = document.getElementById("moresub");
const helpEl = document.getElementById("help");
const helpsheet = document.getElementById("helpsheet");
const helpClose = document.getElementById("helpclose") as HTMLButtonElement | null;
const helpOk = document.getElementById("helpok") as HTMLButtonElement | null;
const mapEl = document.getElementById("map");
const mapClose = document.getElementById("mapclose") as HTMLButtonElement | null;
const mapCanvas = document.getElementById("mapcanvas") as HTMLCanvasElement | null;
const mapSub = document.getElementById("mapsub");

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

function loadSave(): { seed: number; data: ReturnType<typeof parseSave>; recovered: boolean } {
  try {
    const outcome = loadSaveStore(localStorage as unknown as SaveStore, SAVE_KEY, LEGACY_KEYS);
    return {
      seed: outcome.data ? outcome.data.seed : randomSeed(),
      data: outcome.data,
      recovered: outcome.recovered,
    };
  } catch {
    return { seed: randomSeed(), data: null, recovered: false };
  }
}

function start(ctx: CanvasRenderingContext2D): void {
  const loaded = loadSave();
  const firstRun = !loaded.data;
  let world: World = generateWorld(loaded.seed);
  let state: GameState = createState(world);
  if (loaded.data) {
    restore(state, world, loaded.data);
  }
  if (loaded.recovered) {
    state.notices.push("Your last save was damaged — the previous copy was restored.");
  }

  let renderer = createRenderer(domFactory, ctx, { w: VIEW_W, h: VIEW_H });
  const input = createInput(canvas as HTMLCanvasElement);

  const cam: Camera = {
    x: Math.min(WORLD_PX - VIEW_W, Math.max(0, state.player.x - VIEW_W / 2)),
    y: Math.min(WORLD_PX - VIEW_H, Math.max(0, state.player.y - VIEW_H / 2)),
  };

  let resizeRaf = 0;
  const resizeView = (): void => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (!canvas) return;
      const next = viewForViewport();
      if (next.w === VIEW_W && next.h === VIEW_H) return;
      VIEW_W = next.w;
      VIEW_H = next.h;
      canvas.width = VIEW_W * RENDER_SCALE;
      canvas.height = VIEW_H * RENDER_SCALE;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(RENDER_SCALE, RENDER_SCALE);
      ctx.imageSmoothingEnabled = true;
      renderer = createRenderer(domFactory, ctx, { w: VIEW_W, h: VIEW_H });
      cam.x = Math.min(WORLD_PX - VIEW_W - isoMargin, Math.max(isoMargin, state.player.x - VIEW_W / 2));
      cam.y = Math.min(WORLD_PX - VIEW_H - isoMargin, Math.max(isoMargin, state.player.y - VIEW_H / 2));
    });
  };
  window.addEventListener("resize", resizeView);
  window.addEventListener("orientationchange", resizeView);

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

  let lastKills = state.kills;
  let lastMag = activeWeapon(state)?.mag ?? -1;
  let lastReloading = false;
  let lastHp = state.player.hp;
  let lastPickupAt = 0;
  let lastFireAt = 0;

  let bannerTimer = 0;
  let toastTimer = 0;
  let lootTimer = 0;
  let promptState = "";
  let deathShown = false;

  let savedNeverFailed = true;
  function save(): void {
    if (state.dead) return;
    const outcome = writeSave(localStorage as unknown as SaveStore, SAVE_KEY, serialize(state, world));
    if (outcome !== "ok") {
      if (savedNeverFailed) {
        savedNeverFailed = false;
        state.notices.push(outcome === "quota" ? "Save failed: storage is full." : "Save failed: storage is blocked.");
      }
    } else {
      savedNeverFailed = true;
    }
  }

  function clearSave(): void {
    try {
      clearSaveStore(localStorage as unknown as SaveStore, SAVE_KEY, LEGACY_KEYS);
    } catch {
      /* storage blocked */
    }
  }

  function refreshHud(): void {
    if (clockEl) clockEl.textContent = clockString(state.clock);
    if (dayEl) dayEl.textContent = `${SEASONS[(state.day - 1) % 4]} \u00b7 day ${state.day}`;
    if (biomeEl) {
      biomeEl.textContent = biomeName(
        biomeAt(world, Math.floor(state.player.x / TILE), Math.floor(state.player.y / TILE)),
      );
    }
    if (coordsEl) coordsEl.textContent = `${Math.round(state.player.x / TILE)}, ${Math.round(state.player.y / TILE)}`;
    if (seedEl) seedEl.textContent = `seed ${state.seed}`;
    if (invEl) invEl.textContent = `${itemTotal(state)}`;
    if (qBagCount) qBagCount.textContent = `${itemTotal(state)}`;
    if (qHealCount) qHealCount.textContent = `${state.inventory.bandage ?? 0}`;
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
    const prog = xpProgress(state.xp);
    if (levelEl) levelEl.textContent = `Lv ${prog.level}`;
    if (xpFill) xpFill.style.width = `${(prog.pct * 100).toFixed(1)}%`;
    const weapon = activeWeapon(state);
    if (wNameEl) {
      const mk = weapon ? profProgress(state, weapon.id).level : 0;
      wNameEl.textContent = weapon ? `${WEAPONS[weapon.id].name}${mk > 0 ? ` Mk ${mk}` : ""}` : "Unarmed";
    }
    if (wAmmoEl) {
      wAmmoEl.textContent = weapon
        ? `${weapon.mag} / ${Math.max(0, magCapacity(weapon) - weapon.mag)} + ${ammoFor(state, weapon)}`
        : `${state.vitals.stamina.toFixed(0)} stamina`;
    }
    wSymEls.forEach((el, i) => {
      const carried = state.weapons[i];
      el.className = `wslot${carried ? " full" : ""}${i === state.slot && carried ? " on" : ""}`;
      el.textContent = carried ? String(i + 1) : "-";
    });
    if (resEl) resEl.textContent = `Wood ${state.inventory.wood ?? 0} \u00b7 Scrap ${state.inventory.scrap ?? 0}`;
    if (vehEl) {
      const near = state.driving ? state.vehicle : nearestVehicle(state);
      vehEl.hidden = !near;
      vehEl.textContent = near
        ? `${vehicleName(near)} ${Math.round(near.hp)}hp \u00b7 fuel ${Math.round(near.fuel)} \u00b7 armour ${near.armor ?? 0}/${VEHICLE_ARMOR_MAX}`
        : "";
    }
    if (buildOpen) refreshBuildList();
    if (craftOpen) refreshCraftList();
  }

  let buildOpen = false;
  let tradeOpen = false;
  let inventoryOpen = false;
  let moreOpen = false;
  let helpOpen = false;
  let mapOpen = false;
  let lootOpen = false;
  let lootSource: LootSource | null = null;
  const iconUrls = new Map<string, string>();

  function tradeHead(text: string): void {
    if (!tradeListEl) return;
    const h = document.createElement("div");
    h.className = "craft-head";
    h.textContent = text;
    tradeListEl.appendChild(h);
  }

  function refreshTradeList(): void {
    if (!tradeListEl) return;
    tradeListEl.textContent = "";
    const shop = activeShop;
    if (shop) {
      syncShop(shop, state.day);
      // Opening hours gate every trade: the keeper's shelves still advance with
      // the day, but money only changes hands 09:00-19:00. Computed once per
      // rebuild so the label, the buttons and the click guard cannot disagree.
      const open = shopOpen(state.clock);
      if (tradeTitleEl) tradeTitleEl.textContent = shop.name;
      if (tradeSubEl) {
        tradeSubEl.textContent = open
          ? `${goldTotal(state.inventory)} gold on you - the keeper holds ${Math.floor(shop.gold)} gold`
          : `Closed - the keeper is back at 09:00 (it is ${clockString(state.clock)})`;
      }
      const offer = upgradeOffer(shop);
      if (offer) {
        tradeHead("Invest in the shop");
        const b = document.createElement("button");
        b.type = "button";
        b.className = "build-row";
        b.disabled = goldTotal(state.inventory) < offer.cost;
        const left = document.createElement("span");
        const nm = document.createElement("div");
        nm.className = "bn";
        nm.textContent = offer.label;
        const meta = document.createElement("div");
        meta.className = "bc";
        meta.textContent = `supply up ${Math.round((supplyFactor(shop) - 1) * 100)}% so far`;
        left.append(nm, meta);
        const price = document.createElement("span");
        price.className = "bd";
        price.textContent = `${offer.cost} gold`;
        b.append(left, price);
        b.addEventListener("click", () => {
          const r = upgradeShop(shop, state.inventory);
          showToast(r.msg);
          refreshTradeList();
          refreshHud();
          save();
        });
        tradeListEl.appendChild(b);
      }
      tradeHead("For sale");
      for (const row of shopRows(shop, state.day)) {
        // Bag capacity applies to purchases too: free loot is capped by
        // `affordable()`, and a shop must not be a hole in the same rule.
        const room = affordable(state, row.id, 1);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "build-row";
        b.disabled = !open || row.stock <= 0 || room <= 0 || goldTotal(state.inventory) < row.price;
        const left = document.createElement("span");
        const nm = document.createElement("div");
        nm.className = "bn";
        nm.textContent = itemName(row.id);
        const meta = document.createElement("div");
        meta.className = "bc";
        meta.textContent = !open
          ? "closed until 09:00"
          : row.stock <= 0
            ? "sold out"
            : room <= 0
              ? "your bag is full"
              : `${row.stock} of ${row.capped} left`;
        left.append(nm, meta);
        const price = document.createElement("span");
        price.className = "bd";
        price.textContent = `${row.price} gold`;
        b.append(left, price);
        b.addEventListener("click", () => {
          // The button is already disabled while closed, but the guard keeps the
          // rule enforced even if a future caller re-enables the row: no trade
          // outside opening hours, whatever the UI says.
          if (!open) {
            showToast(`${shop.name} is closed until 09:00`);
            return;
          }
          const r = buyGood(shop, state.inventory, row.id, 1, state.day, affordable(state, row.id, 1));
          // A gun or a scope bought over the counter belongs in a slot, not in
          // the bag: buyGood() only moves item counts, so hand it over here.
          if (r.ok) {
            if (isWeaponItem(row.id)) stowCarriedWeapon(state, row.id);
            else if (isAttachmentItem(row.id)) fitCarriedAttachment(state, row.id);
          }
          showToast(r.msg);
          refreshTradeList();
          refreshHud();
          save();
        });
        tradeListEl.appendChild(b);
      }
      tradeHead("Sell");
      const sells = sellRows(shop, state.inventory);
      if (sells.length === 0) {
        const empty = document.createElement("div");
        empty.className = "inv-empty";
        empty.textContent = "Nothing in the bag worth selling.";
        tradeListEl.appendChild(empty);
      }
      for (const row of sells.slice(0, 20)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "build-row";
        b.disabled = !open || shop.gold < row.price;
        const left = document.createElement("span");
        const nm = document.createElement("div");
        nm.className = "bn";
        nm.textContent = itemName(row.id);
        const meta = document.createElement("div");
        meta.className = "bc";
        meta.textContent = `you carry ${row.have}`;
        left.append(nm, meta);
        const price = document.createElement("span");
        price.className = "bd";
        price.textContent = `${row.price} gold`;
        b.append(left, price);
        b.addEventListener("click", () => {
          const r = sellGood(shop, state.inventory, row.id, 1, state.day);
          showToast(r.msg);
          refreshTradeList();
          refreshHud();
          save();
        });
        tradeListEl.appendChild(b);
      }
      const keeper = state.folk.find((f) => f.shop === shop.id);
      if (keeper) {
        const best = sellRows(shop, state.inventory)[0];
        tradeHead("Keep the keeper sweet");
        const gb = document.createElement("button");
        gb.type = "button";
        gb.className = "build-row";
        gb.disabled = !best;
        const gleft = document.createElement("span");
        const gnm = document.createElement("div");
        gnm.className = "bn";
        gnm.textContent = best ? `Gift ${itemName(best.id)} to ${keeper.name}` : `Nothing to gift ${keeper.name}`;
        const gmeta = document.createElement("div");
        gmeta.className = "bc";
        gmeta.textContent = `friendship ${friendship(state, keeper)} - ${friendTitle(friendship(state, keeper))}`;
        gleft.append(gnm, gmeta);
        const gprice = document.createElement("span");
        gprice.className = "bd";
        gprice.textContent = best ? `+${Math.max(1, Math.min(12, Math.round(best.price / 3)))}` : "";
        gb.append(gleft, gprice);
        gb.addEventListener("click", () => {
          if (!best) return;
          const r = giftItem(state, keeper, best.id, best.price);
          showToast(r.msg);
          refreshTradeList();
          refreshHud();
          save();
        });
        tradeListEl.appendChild(gb);
      }
      return;
    }
    if (tradeTitleEl) tradeTitleEl.textContent = "Trader";
    if (tradeSubEl) tradeSubEl.textContent = "Scrap, cloth and food for what keeps you alive.";
    TRADES.forEach((t, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "build-row";
      row.disabled = (state.inventory[t.give.id] ?? 0) < t.give.n;
      const name = document.createElement("div");
      name.className = "bn";
      name.textContent = t.label;
      const cost = document.createElement("div");
      cost.className = "bc";
      cost.textContent = `you have ${state.inventory[t.give.id] ?? 0}`;
      row.append(name, cost);
      row.addEventListener("click", () => {
        if (trade(state, i)) {
          refreshTradeList();
          refreshHud();
          save();
        }
        renderQuestBtn();
      });
      tradeListEl.appendChild(row);
    });
    renderQuestBtn();
  }

  function renderQuestBtn(): void {
    if (!questBtn) return;
    if (state.questStage === 0) {
      const q = QUEST_STEPS[0]!;
      questBtn.disabled = false;
      questBtn.textContent = `Accept work: bring ${q.n} ${q.itemLabel} for a ${q.rewardLabel}`;
    } else {
      const q = currentQuest(state);
      if (!q) {
        questBtn.disabled = true;
        questBtn.textContent = "All work complete";
        return;
      }
      const have = state.inventory[q.item] ?? 0;
      const ready = questReady(state);
      questBtn.disabled = !ready;
      questBtn.textContent = ready
        ? `Hand over ${q.n} ${q.itemLabel}: claim ${q.rewardLabel}`
        : `Bring ${q.n} ${q.itemLabel} (${Math.min(q.n, have)}/${q.n})`;
    }
  }

  function toggleTrade(open = !tradeOpen): void {
    if (open) input.reset();
    if (!open) activeShop = null;
    tradeOpen = open;
    if (tradeOpen && inventoryOpen) toggleInventory(false);
    if (tradeOpen && moreOpen) toggleMore(false);
    if (tradeOpen && lootOpen) closeLoot();
    if (!tradeEl) return;
    tradeEl.classList.toggle("show", tradeOpen);
    if (tradeOpen) refreshTradeList();
  }

  if (tradeClose) tradeClose.addEventListener("click", () => toggleTrade(false));
  if (questBtn) {
    questBtn.addEventListener("click", () => {
      if (state.questStage === 0) acceptQuest(state);
      else claimQuest(state);
      refreshTradeList();
      refreshHud();
      save();
    });
  }

  function refreshBuildList(): void {
    if (!buildListEl) return;
    buildListEl.textContent = "";
    for (const def of BUILDS) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "build-row";
      row.disabled = !canAfford(state, def.kind);
      const left = document.createElement("span");
      const name = document.createElement("div");
      name.className = "bn";
      name.textContent = def.name;
      const cost = document.createElement("div");
      cost.className = "bc";
      cost.textContent = costString(def.kind);
      left.append(name, cost);
      const desc = document.createElement("span");
      desc.className = "bd";
      desc.textContent = def.desc;
      row.append(left, desc);
      row.addEventListener("click", () => tryBuild(def.kind));
      buildListEl.appendChild(row);
    }
  }

  function toggleBuild(open = !buildOpen): void {
    if (open) input.reset();
    buildOpen = open;
    if (buildOpen) refreshLevelBar();
    if (buildOpen && inventoryOpen) toggleInventory(false);
    if (buildOpen && moreOpen) toggleMore(false);
    if (buildOpen && lootOpen) closeLoot();
    if (!buildEl) return;
    buildEl.classList.toggle("show", buildOpen);
    if (buildOpen) refreshBuildList();
  }

  let craftOpen = false;

  function refreshCraftList(): void {
    if (!craftListEl) return;
    craftListEl.textContent = "";
    if (craftStationEl) {
      craftStationEl.textContent = "";
      for (const st of ["hand", "campfire", "bench"] as const) {
        const chip = document.createElement("span");
        chip.className = `st${stationReady(state, world, st) ? " on" : ""}`;
        chip.textContent = STATION_LABEL[st];
        craftStationEl.appendChild(chip);
      }
      // Tier 2 is gated by this number: show it so the gate is visible.
      const skill = document.createElement("span");
      skill.className = "st on";
      skill.textContent = `Crafting ${profLevel(state, CRAFT_SKILL)}`;
      craftStationEl.appendChild(skill);
    }
    for (const station of ["hand", "campfire", "bench"] as const) {
      const rows = RECIPES.filter((r) => r.station === station);
      if (rows.length === 0) continue;
      const head = document.createElement("div");
      head.className = "craft-head";
      head.textContent = STATION_LABEL[station];
      craftListEl.appendChild(head);
      for (const r of rows) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "craft-row";
        const reason = blockReason(state, world, r.id);
        row.disabled = reason !== "";
        const left = document.createElement("span");
        const name = document.createElement("div");
        name.className = "cn";
        // Tier is part of the label: a tier-2 row that is locked must look
        // different from a tier-1 row that is merely short of cloth.
        name.textContent = r.tier > 1 ? `${r.label}  ·  II` : r.label;
        const need = document.createElement("div");
        need.className = "cr";
        need.textContent = r.need
          .map(([id, n]) => `${n}x ${itemName(id)} (${state.inventory[id] ?? 0})`)
          .join(" + ")
          .concat((r.tools ?? []).length ? ` + ${(r.tools ?? []).map((t) => itemName(t)).join(", ")}` : "");
        left.append(name, need);
        const why = document.createElement("span");
        why.className = "cb";
        why.textContent = reason || `+${r.xp} xp`;
        row.append(left, why);
        row.addEventListener("click", () => {
          if (craft(state, r.id, world)) {
            // craft() already routes the result to the right place: a gun into
            // a weapon slot, an attachment onto the gun in hand.
            refreshCraftList();
            refreshHud();
            save();
          } else {
            showToast(blockReason(state, world, r.id) || "Cannot craft that");
          }
        });
        craftListEl.appendChild(row);
      }
    }
  }

  function toggleCraft(open = !craftOpen): void {
    if (open) input.reset();
    craftOpen = open;
    if (craftOpen && inventoryOpen) toggleInventory(false);
    if (craftOpen && moreOpen) toggleMore(false);
    if (craftOpen && buildOpen) toggleBuild(false);
    if (craftOpen && lootOpen) closeLoot();
    if (!craftEl) return;
    craftEl.classList.toggle("show", craftOpen);
    if (craftOpen) refreshCraftList();
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      toggleCraft();
    } else if (e.key === "Escape" && craftOpen) {
      toggleCraft(false);
    }
  });

  let buildLevel = 0;

  function refreshLevelBar(): void {
    const el = document.getElementById("buildlevel");
    if (!el) return;
    el.textContent = "";
    const label = document.createElement("span");
    label.className = "lvl-label";
    label.textContent = "Level";
    el.append(label);
    for (const [lvl, name] of [[0, "Ground"], [1, "Upper"]] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "lvl" + (buildLevel === lvl ? " on" : "");
      b.textContent = name;
      b.addEventListener("click", () => {
        buildLevel = lvl;
        refreshLevelBar();
        refreshBuildList();
      });
      el.append(b);
    }
    const hint = document.createElement("span");
    hint.className = "lvl-hint";
    hint.textContent = buildLevel === 0 ? "on the dirt" : "needs a wall below";
    el.append(hint);
  }

  function tryBuild(kind: (typeof BUILDS)[number]["kind"]): void {
    if (placeStructure(state, world, kind, undefined, undefined, buildLevel)) {
      toggleBuild(false);
      refreshHud();
      save();
    } else {
      refreshBuildList();
    }
  }

  const EATABLE = new Set([
    "cannedBeans", "cannedTuna", "cannedCorn", "cannedPeaches", "driedMeat", "energyBar",
    "proteinBar", "berries", "rawMeat", "cookedMeat", "apple", "chocolate", "cereal",
    "riceBag", "jerky", "freshVegetables", "dogFood", "militaryRation", "coffee",
  ]);
  const DRINKABLE = new Set(["waterBottle", "soda", "energyDrink", "juice", "milk", "waterJug"]);
  const APPLY_MED = new Set([
    "painkillers", "vitamins", "antiseptic", "morphine", "adrenaline", "bloodBag",
    "medkit", "surgicalKit", "splint",
  ]);
  const KIND_LABEL: Record<ItemKind, string> = {
    food: "Food",
    water: "Water",
    med: "Medical",
    ammo: "Ammo",
    tool: "Tool",
    material: "Material",
    rare: "Valuable",
    weapon: "Weapon",
  };

  function itemAction(id: string): string | null {
    if (EATABLE.has(id)) return "Eat";
    if (DRINKABLE.has(id)) return "Drink";
    if (id === "bandage" || id === "antibiotics" || id === "tourniquet" || APPLY_MED.has(id)) return "Use";
    if (isWearable(id)) return "Wear";
    if (isMeleeItem(id)) return "Equip";
    return null;
  }

  function wearFromBag(id: string): void {
    const r = equipItem(state.equipment, state.inventory, id);
    if (r.ok) {
      state.notices.push(`Equipped ${itemName(id)}`);
      afterUse();
      refreshInventory();
      save();
    } else {
      showToast(r.reason ?? "Cannot equip that");
    }
  }

  function stowKnife(): void {
    if (equipKnifeToShoe(state.equipment, state.inventory, "knife")) {
      state.notices.push("Knife stowed in boot");
      afterUse();
      refreshInventory();
      save();
    }
  }

  function useInventoryItem(id: string): void {
    if (EATABLE.has(id)) useFood(state, id);
    else if (DRINKABLE.has(id)) useWater(state, id);
    else if (id === "bandage") useBandage(state);
    else if (id === "antibiotics") takeAntibiotics(state);
    else if (id === "tourniquet") applyTourniquet(state);
    else if (APPLY_MED.has(id)) useMed(state, id);
    else if (isWearable(id) || isMeleeItem(id)) {
      wearFromBag(id);
      return;
    }
    afterUse();
    refreshInventory();
  }

  function invAction(text: string, className: string, run: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `inv-mini ${className}`;
    btn.textContent = text;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      run();
    });
    return btn;
  }

  function itemCard(id: string, n: number): HTMLElement {
    const def = ITEMS[id];
    const kind = (def?.kind ?? "material") as ItemKind;
    const cat = itemCategory(id);
    const tier = itemTier(id);
    const action = itemAction(id);
    const el = document.createElement("div");
    el.className = "inv-card";
    const main = document.createElement("span");
    main.className = "inv-main";
    const name = document.createElement("span");
    name.className = "inv-name";
    name.textContent = itemName(id);
    const meta = document.createElement("span");
    meta.className = "inv-meta";
    const capText = def?.capacity ? ` - ${def.capacity} slots` : "";
    const armorText = def?.armor ? ` - ${Math.round(def.armor * 100)}% armor` : "";
    meta.textContent = `${CATEGORY_LABEL[cat]} T${tier} - ${n}${capText}${armorText}`;
    main.append(name, meta);
    const actions = document.createElement("span");
    actions.className = "inv-actions";
    if (action) actions.appendChild(invAction(action, "inv-use", () => useInventoryItem(id)));
    if (id === "knife" && shoesAllowKnife(state.equipment)) {
      actions.appendChild(invAction("Shoe", "inv-use", () => stowKnife()));
    }
    actions.appendChild(
      invAction("Drop", "inv-drop", () => {
        if (dropItem(state, id, n)) {
          afterUse();
          refreshInventory();
        }
      }),
    );
    el.append(iconNode(id, kind), main, actions);
    return el;
  }

  const WEAPON_SLOT_LABEL = ["Primary I", "Primary II", "Sidearm"];

  function weaponCard(i: number): HTMLElement {
    const w = state.weapons[i];
    const slotName = WEAPON_SLOT_LABEL[i] ?? `Gun ${i + 1}`;
    const el = document.createElement("div");
    el.className = `inv-card inv-weapon${w && i === state.slot ? " equipped" : ""}`;
    const main = document.createElement("span");
    main.className = "inv-main";
    const name = document.createElement("span");
    name.className = "inv-name";
    name.textContent = w ? WEAPONS[w.id].name : slotName;
    const meta = document.createElement("span");
    meta.className = "inv-meta";
    if (w) {
      const attachments = w.attachments.map((a) => ATTACHMENT_NAME[a]).join(", ") || "no attachments";
      const prof = profProgress(state, w.id);
      const mark = prof.level > 0 ? ` - Mk ${prof.level}` : "";
      meta.textContent = `${w.mag}/${magCapacity(w)} mag - ${Math.round(w.condition)}%${mark} - ${attachments}`;
    } else {
      meta.textContent = `${slotName} - find a gun to fill it`;
    }
    main.append(name, meta);
    const actions = document.createElement("span");
    actions.className = "inv-actions";
    if (w) {
      actions.appendChild(
        invAction(i === state.slot ? "Equipped" : "Equip", "inv-use", () => {
          if (switchWeapon(state, i)) {
            refreshHud();
            refreshInventory();
            save();
          }
        }),
      );
      if (w.condition < 99.5 && (state.inventory.ductTape ?? 0) > 0) {
        actions.appendChild(
          invAction("Repair", "inv-use", () => {
            if (repairWeapon(state, i)) {
              afterUse();
              refreshInventory();
            }
          }),
        );
      }
      actions.appendChild(
        invAction("Drop", "inv-drop", () => {
          if (dropWeapon(state, i)) {
            afterUse();
            refreshInventory();
          }
        }),
      );
    }
    if (w) {
      el.append(iconNode(w.id, "weapon"), main, actions);
    } else {
      const emptyIcon = document.createElement("span");
      emptyIcon.className = "inv-icon weapon";
      emptyIcon.textContent = String(i + 1);
      el.append(emptyIcon, main, actions);
    }
    return el;
  }

  function dollSlot(slot: EquipSlot): HTMLElement {
    const id = state.equipment[slot];
    const def = id ? ITEMS[id] : undefined;
    const el = document.createElement("div");
    el.className = `doll-slot${id ? " filled" : ""}`;
    const k = document.createElement("span");
    k.className = "doll-k";
    k.textContent = SLOT_LABEL[slot];
    const main = document.createElement("span");
    main.className = "inv-main";
    const name = document.createElement("span");
    name.className = "inv-name";
    name.textContent = id ? itemName(id) : "Empty";
    const meta = document.createElement("span");
    meta.className = "inv-meta";
    const parts: string[] = [];
    if (def?.capacity) parts.push(`${def.capacity} slots`);
    if (def?.armor) parts.push(`${Math.round(def.armor * 100)}% armor`);
    if (def?.warmth) parts.push(`${Math.round(def.warmth * 100)}% warm`);
    if (def?.melee) parts.push(`+${def.melee} melee`);
    let metaText = parts.join(" - ");
    if (!metaText) metaText = id ? CATEGORY_LABEL[itemCategory(id)] : slot === "melee" ? "Fists" : "Nothing worn";
    if (slot === "shoes" && state.equipment.shoeKnife) metaText += ` - knife: ${itemName(state.equipment.shoeKnife)}`;
    meta.textContent = metaText;
    main.append(name, meta);
    const actions = document.createElement("span");
    actions.className = "doll-actions";
    if (id) {
      actions.appendChild(
        invAction("Off", "inv-drop", () => {
          if (unequipSlot(state.equipment, state.inventory, slot)) {
            afterUse();
            refreshInventory();
            save();
          }
        }),
      );
    }
    if (slot === "shoes" && state.equipment.shoeKnife) {
      actions.appendChild(
        invAction("Knife", "inv-drop", () => {
          if (unequipShoeKnife(state.equipment, state.inventory)) {
            afterUse();
            refreshInventory();
            save();
          }
        }),
      );
    }
    el.append(k, main, actions);
    return el;
  }

  function refreshDoll(): void {
    if (!invDoll) return;
    invDoll.textContent = "";
    for (const slot of EQUIP_SLOTS) invDoll.appendChild(dollSlot(slot));
    const level = levelForXp(state.xp);
    const cap = capacityOf(state.equipment, carryBonus(level));
    const used = carriedSize(state.inventory);
    const wrap = document.createElement("div");
    wrap.className = "doll-cap";
    const top = document.createElement("div");
    top.className = "cap-top";
    const load = document.createElement("span");
    load.textContent = `${Math.round(used)}/${cap} carried`;
    const bonus = document.createElement("span");
    bonus.textContent = `${Math.round(armorOf(state.equipment) * 100)}% armor - ${Math.round(warmthOf(state.equipment) * 100)}% warm`;
    top.append(load, bonus);
    const bar = document.createElement("div");
    bar.className = `doll-bar${used > cap ? " over" : ""}`;
    const fill = document.createElement("i");
    fill.style.width = `${Math.min(100, cap > 0 ? (used / cap) * 100 : 100).toFixed(1)}%`;
    bar.appendChild(fill);
    const next = PERKS.find((p) => p.level === level + 1);
    const perkLine = document.createElement("div");
    perkLine.className = "cap-perk";
    perkLine.textContent = next ? `Lv ${level} - next: ${next.name} (${next.desc})` : `Lv ${level} - all perks unlocked`;
    wrap.append(top, bar, perkLine);
    invDoll.appendChild(wrap);

    const wounds = document.createElement("div");
    wounds.className = "doll-wounds";
    const head = document.createElement("div");
    head.className = "wound-title";
    const bleeding = state.player.wounds.filter((w) => w.sev > 0 && w.tourniquet === 0).length;
    head.textContent = bleeding > 0 ? `Wounds - bleeding (${bloodLitres(state)} L blood)` : "No open wounds";
    wounds.appendChild(head);
    for (const w of state.player.wounds) {
      if (w.sev <= 0) continue;
      const row = document.createElement("div");
      row.className = "wound-row";
      const label = document.createElement("span");
      const pips = "●".repeat(w.sev) + "○".repeat(3 - w.sev);
      label.textContent = `${WOUND_ZONES[w.zone] ?? "Body"} ${pips}${w.tourniquet > 0 ? " - strapped" : ""}`;
      row.appendChild(label);
      if (w.tourniquet === 0 && LIMB_ZONES.includes(w.zone) && (state.inventory.tourniquet ?? 0) > 0) {
        row.appendChild(
          invAction("Strap", "inv-use", () => {
            applyTourniquet(state, w.zone);
            afterUse();
            refreshInventory();
            save();
          }),
        );
      }
      wounds.appendChild(row);
    }
    invDoll.appendChild(wounds);
  }

  function refreshInventory(): void {
    if (!invWeapons || !invSupplies || !invSummary) return;
    const guns = state.weapons.filter(Boolean).length;
    const prog = xpProgress(state.xp);
    const cap = capacityOf(state.equipment, carryBonus(prog.level));
    const used = carriedSize(state.inventory);
    invSummary.textContent = `Lv ${prog.level} - ${Math.round(used)}/${cap} carried - ${goldTotal(state.inventory)} gold - ${bloodLitres(state)} L blood - ${guns}/3 guns - ${reputationLine(state)} (${state.reputation})`;
    if (invCraft) {
      const cloth = state.inventory.cloth ?? 0;
      invCraft.disabled = !canCraft(state, "bandage");
      invCraft.textContent = `Craft bandage (${Math.min(2, cloth)}/2 cloth)`;
    }
    invWeapons.textContent = "";
    for (let i = 0; i < 3; i++) invWeapons.appendChild(weaponCard(i));
    refreshDoll();

    invSupplies.textContent = "";
    const items = inventoryList(state);
    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "inv-empty";
      empty.textContent = "Bag is empty. Search crates, shelves, cars and lockers.";
      invSupplies.appendChild(empty);
      return;
    }
    const groups: Array<{ title: string; cats: string[] }> = [
      { title: "Clothing & gear", cats: ["headwear", "top", "vest", "backpack", "pants", "shoes"] },
      { title: "Melee", cats: ["melee"] },
      { title: "Guns in bag", cats: ["gun"] },
      { title: "Food & water", cats: ["food", "water"] },
      { title: "Medical", cats: ["med"] },
      { title: "Ammo & attachments", cats: ["ammo", "attachment"] },
      { title: "Tools & materials", cats: ["tool", "material"] },
      { title: "Valuables", cats: ["rare"] },
    ];
    const nearVeh = state.driving ? state.vehicle : nearestVehicle(state);
    if (nearVeh) {
      const v = nearVeh;
      const section = document.createElement("div");
      const title = document.createElement("div");
      title.className = "inv-section-title";
      title.textContent = "Camper";
      const grid = document.createElement("div");
      grid.className = "inv-grid";
      const card = document.createElement("div");
      card.className = "inv-card";
      const main = document.createElement("span");
      main.className = "inv-main";
      const name = document.createElement("span");
      name.className = "inv-name";
      name.textContent = `Armour ${v.armor}/${VEHICLE_ARMOR_MAX}`;
      const meta = document.createElement("span");
      meta.className = "inv-meta";
      meta.textContent = `Hull ${Math.round(v.hp)} - fuel ${Math.round(v.fuel)} - ${VEHICLE_ARMOR_COST.scrap} scrap + ${VEHICLE_ARMOR_COST.wood} wood per plate`;
      main.append(name, meta);
      const actions = document.createElement("span");
      actions.className = "inv-actions";
      if (v.armor < VEHICLE_ARMOR_MAX) {
        actions.appendChild(
          invAction("Weld", "inv-use", () => {
            if (upgradeVehicle(state)) {
              afterUse();
              refreshInventory();
              save();
            } else {
              showToast("Need scrap and wood");
            }
          }),
        );
      }
      card.append(iconNode("scrap", "material"), main, actions);
      grid.appendChild(card);
      section.append(title, grid);
      invSupplies.appendChild(section);
    }

    for (const group of groups) {
      const rows = items.filter((x) => group.cats.includes(itemCategory(x.id)));
      if (rows.length === 0) continue;
      const section = document.createElement("div");
      const title = document.createElement("div");
      title.className = "inv-section-title";
      title.textContent = group.title;
      const grid = document.createElement("div");
      grid.className = "inv-grid";
      for (const row of rows) grid.appendChild(itemCard(row.id, row.n));
      section.append(title, grid);
      invSupplies.appendChild(section);
    }
  }

  function toggleInventory(open = !inventoryOpen): void {
    if (open && state.dead) return;
    if (open) input.reset();
    inventoryOpen = open;
    if (inventoryEl) inventoryEl.classList.toggle("show", inventoryOpen);
    if (inventoryOpen) {
      if (buildOpen) toggleBuild(false);
      if (tradeOpen) toggleTrade(false);
      if (moreOpen) toggleMore(false);
      if (lootOpen) closeLoot();
      refreshInventory();
    }
  }

  function openBuild(): void {
    if (inventoryOpen) toggleInventory(false);
    if (moreOpen) toggleMore(false);
    if (lootOpen) closeLoot();
    toggleBuild(true);
  }

  function toggleMore(open = !moreOpen): void {
    if (open) input.reset();
    moreOpen = open;
    if (moreEl) moreEl.classList.toggle("show", moreOpen);
    if (!moreOpen) return;
    if (moreSub) moreSub.textContent = `Home: ${homeLabel(state)}. ${Math.floor(state.clock / 60)}:${String(Math.floor(state.clock % 60)).padStart(2, "0")}, day ${state.day}.`;
    if (buildOpen) toggleBuild(false);
    if (tradeOpen) toggleTrade(false);
    if (inventoryOpen) toggleInventory(false);
    if (lootOpen) closeLoot();
  }

  function toggleHelp(open = !helpOpen): void {
    if (open) input.reset();
    helpOpen = open;
    if (helpEl) helpEl.classList.toggle("show", helpOpen);
    if (!helpOpen) return;
    if (mapOpen) toggleMap(false);
    if (moreOpen) toggleMore(false);
    if (inventoryOpen) toggleInventory(false);
    if (lootOpen) closeLoot();
  }

  function toggleMap(open = !mapOpen): void {
    if (open) input.reset();
    mapOpen = open;
    if (mapEl) mapEl.classList.toggle("show", mapOpen);
    if (!mapOpen) return;
    if (helpOpen) toggleHelp(false);
    if (moreOpen) toggleMore(false);
    if (inventoryOpen) toggleInventory(false);
    if (buildOpen) toggleBuild(false);
    if (tradeOpen) toggleTrade(false);
    if (lootOpen) closeLoot();
    if (mapCanvas) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = Math.round(Math.min(620, Math.max(240, window.innerWidth - 56)) * dpr);
      mapCanvas.width = size;
      mapCanvas.height = size;
      renderer.renderMap(mapCanvas, state, world);
    }
    const found = world.pois.filter((p) => p.discovered).length;
    if (mapSub) mapSub.textContent = `${world.pois.length} places - ${found} found. Towns are labelled once discovered.`;
  }

  if (quickHeal) {
    quickHeal.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      tryHeal();
    });
  }
  if (quickReload) {
    quickReload.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      startReload(state);
      refreshHud();
    });
  }
  if (quickMelee) {
    quickMelee.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      input.triggerMelee();
    });
  }
  if (quickAction) {
    quickAction.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      tryInteract();
    });
  }
  if (quickBag) {
    quickBag.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      toggleInventory();
    });
  }
  if (quickMore) {
    quickMore.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      toggleMore();
    });
  }
  if (lootClose) lootClose.addEventListener("click", () => closeLoot());
  if (lootPanelEl) {
    lootPanelEl.addEventListener("click", (e) => {
      if (e.target === lootPanelEl) closeLoot();
    });
  }
  if (lootTakeAll) {
    lootTakeAll.addEventListener("click", () => {
      if (lootSource && takeAllLoot(state, world, lootSource) > 0) afterLoot();
    });
  }
  if (lootStoreAll) {
    lootStoreAll.addEventListener("click", () => {
      if (lootSource && storeAllLoot(state, world, lootSource) > 0) afterLoot();
    });
  }

  if (moreClose) moreClose.addEventListener("click", () => toggleMore(false));
  if (moreEat) {
    moreEat.addEventListener("click", () => {
      input.triggerUse("eat");
      toggleMore(false);
    });
  }
  if (moreDrink) {
    moreDrink.addEventListener("click", () => {
      input.triggerUse("drink");
      toggleMore(false);
    });
  }
  if (moreMeds) {
    moreMeds.addEventListener("click", () => {
      input.triggerUse("meds");
      toggleMore(false);
    });
  }
  if (moreBuild) {
    moreBuild.addEventListener("click", () => {
      toggleMore(false);
      openBuild();
    });
  }
  if (moreDrive) {
    moreDrive.addEventListener("click", () => {
      toggleMore(false);
      if (state.driving) exitVehicle(state);
      else enterVehicle(state);
      refreshHud();
      save();
    });
  }
  if (moreSound) {
    moreSound.addEventListener("click", () => {
      const on = audio.toggle();
      const sub = moreSound.querySelector("small");
      if (sub) sub.textContent = on ? "on" : "off";
    });
  }
  if (moreHelp) {
    moreHelp.addEventListener("click", () => {
      toggleMore(false);
      toggleHelp(true);
    });
  }
  if (moreMap) {
    moreMap.addEventListener("click", () => {
      toggleMore(false);
      toggleMap(true);
    });
  }
  if (moreLot) {
    moreLot.addEventListener("click", () => {
      const r = claimPlot(state, world);
      showToast(r.msg);
      if (r.ok) {
        toggleMore(false);
        afterUse();
      }
    });
  }
  if (moreClaim) {
    moreClaim.addEventListener("click", () => {
      const r = claimWild(state, world);
      showToast(r.msg);
      if (r.ok) {
        toggleMore(false);
        afterUse();
      }
    });
  }
  if (moreLight) {
    moreLight.addEventListener("click", () => {
      if ((state.inventory.flashlight ?? 0) > 0) {
        state.flashlightOn = !state.flashlightOn;
        showToast(state.flashlightOn ? "Flashlight on" : "Flashlight off");
      } else {
        showToast("No flashlight in your bag");
      }
      const sub = moreLight.querySelector("small");
      if (sub) sub.textContent = state.flashlightOn ? "on" : "off";
    });
  }
  if (helpClose) helpClose.addEventListener("click", () => toggleHelp(false));
  if (helpOk) helpOk.addEventListener("click", () => toggleHelp(false));
  if (mapClose) mapClose.addEventListener("click", () => toggleMap(false));
  interface InstallPrompt extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  }
  let installPrompt: InstallPrompt | null = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e as InstallPrompt;
    if (moreInstall) moreInstall.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    if (moreInstall) moreInstall.hidden = true;
  });
  if (moreInstall) {
    moreInstall.addEventListener("click", async () => {
      if (!installPrompt) return;
      await installPrompt.prompt();
      installPrompt = null;
      moreInstall.hidden = true;
    });
  }

  if (buildBtn) {
    buildBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      openBuild();
    });
  }
  if (craftBtn) {
    craftBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      toggleMore(false);
      toggleCraft(true);
    });
  }
  if (bagBtn) {
    bagBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      toggleInventory();
    });
  }
  if (bagStat) bagStat.addEventListener("click", () => toggleInventory());
  if (invClose) invClose.addEventListener("click", () => toggleInventory(false));
  if (invCloseBtn) invCloseBtn.addEventListener("click", () => toggleInventory(false));
  if (invNewRun) {
    invNewRun.addEventListener("click", () => {
      toggleInventory(false);
      newRun();
    });
  }
  if (invCraft) {
    invCraft.addEventListener("click", () => {
      if (craft(state, "bandage")) {
        showToast("Crafted a bandage");
        afterUse();
        refreshInventory();
        save();
      } else {
        showToast("Need 2 cloth");
      }
    });
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "i" || e.key === "I") {
      if (!e.repeat) {
        e.preventDefault();
        toggleInventory();
      }
      return;
    }
    if (e.key === "h" || e.key === "H" || e.key === "?") {
      if (!e.repeat) {
        e.preventDefault();
        toggleHelp();
      }
      return;
    }
    if (e.key === "p" || e.key === "P") {
      if (!e.repeat) {
        e.preventDefault();
        toggleMap();
      }
      return;
    }
    if (e.key === "Escape") {
      if (lootOpen) closeLoot();
      if (inventoryOpen) toggleInventory(false);
      if (buildOpen) toggleBuild(false);
      if (tradeOpen) toggleTrade(false);
      if (moreOpen) toggleMore(false);
      if (helpOpen) toggleHelp(false);
      if (mapOpen) toggleMap(false);
    }
  });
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

  function iconUrl(id: string, kind: ItemKind): string {
    const key = `${id}:${kind}`;
    const cached = iconUrls.get(key);
    if (cached !== undefined) return cached;
    const spr = renderer.art.itemIcons[id] ?? renderer.art.itemIconsByKind[kind];
    const url = spr ? spr.canvas.toDataURL() : "";
    iconUrls.set(key, url);
    return url;
  }

  function iconNode(id: string, kind: ItemKind): HTMLElement {
    const icon = document.createElement("span");
    icon.className = `inv-icon ${kind}`;
    const url = iconUrl(id, kind);
    if (url) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      icon.appendChild(img);
    } else {
      icon.textContent = kind.slice(0, 2).toUpperCase();
    }
    return icon;
  }

  function lootInfo(source: LootSource): { title: string; sub: string; items: LootStack[] } | null {
    if (source.type === "camper") {
      return {
        title: "Camper Storage",
        sub: state.camper.stash.length === 0 ? "Empty. Store supplies for the road." : "Tap an item to take it.",
        items: state.camper.stash,
      };
    }
    if (source.type === "crate") {
      const st = state.structures.find((x) => x.id === source.id && x.kind === "crate");
      if (!st) return null;
      const items = st.contents ?? (st.contents = []);
      return {
        title: "Storage Crate",
        sub: items.length === 0 ? "Empty. Store what your bag cannot hold." : "Tap an item to take it.",
        items,
      };
    }
    if (source.type === "container") {
      const c = source.index === undefined ? undefined : world.containers[source.index];
      if (!c) return null;
      return {
        title: CONTAINER_NAME[c.kind],
        sub: c.loot.length === 0 ? "Empty. You can store items here." : "Tap an item to take it.",
        items: c.loot,
      };
    }
    const z = state.zombies.find((x) => x.id === source.id);
    if (!z) return null;
    return {
      title: `${ZOMBIE_NAME[z.kind]} body`,
      sub: z.loot.length === 0 ? "Nothing left." : "Tap an item to loot it.",
      items: z.loot,
    };
  }

  function lootRow(id: string, n: number, action: "Take" | "Store", run: () => void, disabled = false): HTMLElement {
    const kind = (ITEMS[id]?.kind ?? "material") as ItemKind;
    const row = document.createElement("button");
    row.type = "button";
    row.className = "loot-item";
    row.append(iconNode(id, kind));
    const main = document.createElement("span");
    main.className = "loot-main";
    const name = document.createElement("span");
    name.className = "loot-name";
    name.textContent = itemName(id);
    const meta = document.createElement("span");
    meta.className = "loot-meta";
    meta.textContent = `${kind} - ${n}`;
    main.append(name, meta);
    const tag = document.createElement("span");
    tag.className = "loot-tag";
    tag.textContent = disabled && action === "Take" ? "Full" : action;
    row.append(main, tag);
    if (disabled) row.disabled = true;
    else row.addEventListener("click", run);
    return row;
  }

  function refreshLoot(): void {
    if (!lootOpen || !lootSource) return;
    const info = lootInfo(lootSource);
    if (!info) {
      closeLoot();
      return;
    }
    if (lootTitleEl) lootTitleEl.textContent = info.title;
    const cap = capacityOf(state.equipment, carryBonus(levelForXp(state.xp)));
    const used = Math.round(carriedSize(state.inventory));
    if (lootSubEl) lootSubEl.textContent = `${info.sub} Bag ${used}/${cap}${used >= cap ? " (full)" : ""}.`;
    if (lootContainerEl) {
      lootContainerEl.textContent = "";
      if (info.items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "inv-empty";
        empty.textContent = "Empty";
        lootContainerEl.appendChild(empty);
      } else {
        for (const stack of info.items) {
          const fits = affordable(state, stack.id, stack.n) > 0;
          lootContainerEl.appendChild(
            lootRow(stack.id, stack.n, "Take", () => {
              if (lootSource && takeLoot(state, world, lootSource, stack.id)) afterLoot();
            }, !fits),
          );
        }
      }
    }
    if (lootBagEl) {
      lootBagEl.textContent = "";
      const items = inventoryList(state);
      if (items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "inv-empty";
        empty.textContent = "Bag is empty";
        lootBagEl.appendChild(empty);
      } else {
        for (const stack of items) {
          lootBagEl.appendChild(
            lootRow(stack.id, stack.n, "Store", () => {
              if (lootSource && storeLoot(state, world, lootSource, stack.id)) afterLoot();
            }),
          );
        }
      }
    }
    if (lootTakeAll) lootTakeAll.disabled = info.items.length === 0;
    if (lootStoreAll) lootStoreAll.disabled = itemTotal(state) === 0;
  }

  function afterLoot(): void {
    refreshHud();
    refreshLoot();
    save();
  }

  function openLoot(source: LootSource): void {
    if (state.dead) return;
    input.reset();
    lootSource = source;
    lootOpen = true;
    if (inventoryOpen) toggleInventory(false);
    if (buildOpen) toggleBuild(false);
    if (tradeOpen) toggleTrade(false);
    if (moreOpen) toggleMore(false);
    if (lootPanelEl) lootPanelEl.classList.add("show");
    refreshLoot();
  }

  function closeLoot(): void {
    lootOpen = false;
    lootSource = null;
    if (lootPanelEl) lootPanelEl.classList.remove("show");
  }

  function afterUse(): void {
    refreshHud();
    if (inventoryOpen) refreshInventory();
    save();
  }

  function paintStick(el: HTMLElement | null, s: { active: boolean; ox: number; oy: number; dx: number; dy: number }): void {
    if (!el) return;
    el.classList.toggle("active", s.active);
    if (!s.active) return;
    el.style.left = `${s.ox}px`;
    el.style.top = `${s.oy}px`;
    const knob = el.firstElementChild as HTMLElement | null;
    if (knob) knob.style.transform = `translate(calc(-50% + ${s.dx}px), calc(-50% + ${s.dy}px))`;
  }

  function tryHeal(): void {
    if (state.dead) return;
    useBandage(state);
    afterUse();
  }

  function nearestTent(maxD: number): number {
    let best = -1;
    let bestD = maxD * maxD;
    for (const i of nearbyPropIndices(world, state.player.x, state.player.y, maxD)) {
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
    | { kind: "drop"; id: number; label: string; verb: string }
    | { kind: "body"; id: number; label: string; verb: string }
    | { kind: "container"; idx: number; label: string; verb: string }
    | { kind: "vehicle"; camper?: boolean; label: string; verb: string }
    | { kind: "dog"; label: string; verb: string }
    | { kind: "trader"; label: string; verb: string }
    | { kind: "folk"; id: number; act: "trade" | "talk" | "rent" | "stay"; label: string; verb: string }
    | { kind: "furn"; fk: "cooker" | "workbench" | "bed"; label: string; verb: string }
    | { kind: "villager"; id: number; label: string; verb: string }
    | { kind: "cook"; label: string; verb: string }
    | { kind: "sleep"; label: string; verb: string }
    | { kind: "gather"; idx: number; label: string; verb: string }
    | { kind: "door"; id: number; label: string; verb: string }
    | { kind: "crate"; id: number; label: string; verb: string }
    | { kind: "dismantle"; id: number; label: string; verb: string }
    | { kind: "repair"; id: number; label: string; verb: string }
    | { kind: "harvest"; label: string; verb: string }
    | { kind: "camperEnter"; label: string; verb: string }
    | { kind: "camperExit"; label: string; verb: string }
    | { kind: "camperSleep"; label: string; verb: string }
    | { kind: "camperCook"; label: string; verb: string }
    | { kind: "camperWater"; label: string; verb: string }
    | { kind: "camperStorage"; label: string; verb: string }
    | null;

  function nearestBody(): number {
    let best = -1;
    let bestD = 34 * 34;
    for (let i = 0; i < state.zombies.length; i++) {
      const z = state.zombies[i];
      if (!z || !z.dead || z.loot.length === 0) continue;
      const dx = z.x - state.player.x;
      const dy = z.y - state.player.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function containerText(idx: number): { label: string; verb: string } {
    const c = world.containers[idx];
    if (!c) return { label: "Open", verb: "Open" };
    if (c.kind === "car") {
      return c.looted ? { label: "Open trunk", verb: "Open" } : { label: "Search trunk", verb: "Search" };
    }
    const name = CONTAINER_NAME[c.kind].toLowerCase();
    return c.looted ? { label: `Open ${name}`, verb: "Open" } : { label: `Search ${name}`, verb: "Search" };
  }

  function nearStation(st: { x: number; y: number }, r = 32): boolean {
    const dx = state.camper.x - st.x;
    const dy = state.camper.y - st.y;
    return dx * dx + dy * dy < r * r;
  }

  function camperTarget(): Interaction {
    const st = CAMPER.stations;
    if (nearStation(st.door, 30)) return { kind: "camperExit", label: "Step outside", verb: "Exit" };
    if (nearStation(st.bed, 34 * 2)) return { kind: "camperSleep", label: "Sleep in the camper", verb: "Sleep" };
    if (nearStation(st.stove, 32))
      return { kind: "camperCook", label: (state.inventory.rawMeat ?? 0) > 0 ? "Cook on the stove" : "Warm by the stove", verb: "Use" };
    if (nearStation(st.water, 32)) return { kind: "camperWater", label: "Drink from the tank", verb: "Drink" };
    if (nearStation(st.storage, 34 * 2)) return { kind: "camperStorage", label: "Open camper storage", verb: "Open" };
    return null;
  }

  function enterCamper(): void {
    const near = nearestVehicle(state);
    // Any parked car used to open the campervan interior.
    if (state.driving || !near || near.kind !== "camper") {
      showToast("No camper nearby");
      return;
    }
    state.camper.inside = true;
    state.camper.x = 104;
    state.camper.y = 96;
    acc = 0;
    showToast("Inside the camper. Use the bed, stove, tank and storage.");
    refreshHud();
    save();
  }

  function exitCamper(): void {
    state.camper.inside = false;
    const v = state.vehicles.find((x) => x.kind === "camper") ?? nearestVehicle(state);
    if (v) {
      const spot = walkableNear(world, v.x - 26, v.y + 18);
      state.player.x = spot.x;
      state.player.y = spot.y;
    }
    acc = 0;
    refreshHud();
    save();
  }

  function nearestFurniture(): { kind: FurnitureKind; x: number; y: number } | null {
    let best: { kind: FurnitureKind; x: number; y: number } | null = null;
    let bestD = 30 * 30;
    for (const b of world.buildings) {
      if (Math.abs(b.doorX - state.player.x) > 280 || Math.abs(b.doorY - state.player.y) > 280) continue;
      for (const f of buildingFurniture(b, world.seed)) {
        const d = (f.x - state.player.x) ** 2 + (f.y - state.player.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { kind: f.kind, x: f.x, y: f.y };
        }
      }
    }
    return best;
  }

  /**
   * One label per body. Only the campervan has an interior to step into; a
   * pickup used to offer "Enter pickup" and then drop you inside the camper
   * room, where the world stops simulating (zombies, clock, combat).
   */
  function vehicleTarget(v: { kind: string }): Interaction {
    if (v.kind === "camper") return { kind: "vehicle", camper: true, label: "Step inside the camper", verb: "Enter" };
    return { kind: "vehicle", label: `Drive the ${vehicleName(v as never).toLowerCase()}`, verb: "Drive" };
  }

  function interactionTarget(): Interaction {
    if (state.camper.inside) return camperTarget();
    const drop = nearestDrop(state);
    if (drop) {
      return { kind: "drop", id: drop.id, label: `Pick up ${itemName(drop.item)}${drop.n > 1 ? ` x${drop.n}` : ""}`, verb: "Pick up" };
    }
    const body = nearestBody();
    if (body >= 0) {
      const z = state.zombies[body]!;
      return { kind: "body", id: z.id, label: `Loot ${ZOMBIE_NAME[z.kind].toLowerCase()} body`, verb: "Loot" };
    }
    if (state.driving) return { kind: "vehicle", label: "Get out", verb: "Exit" };
    // People come first: a shopkeeper stands behind a counter, and the counter
    // should not swallow the conversation. Unless the player is standing on a
    // car: your own camper used to be unreachable when a townsfolk happened to
    // be within 68 px, because the talk prompt always won.
    const near = folkNear(state.folk, state.player.x, state.player.y, state.clock, 34 * 2, world);
    const closeTruck = nearestVehicle(state);
    const truckD = closeTruck ? Math.hypot(closeTruck.x - state.player.x, closeTruck.y - state.player.y) : Infinity;
    const folkD = near ? Math.hypot(near.pose.x - state.player.x, near.pose.y - state.player.y) : Infinity;
    if (near && folkD <= truckD) {
      const f = near.folk;
      if (f.prof === "innkeeper") {
        const room = canRentRoom(state, f);
        // A player who already owns a bed is not offered the room (renting
        // would replace a 3000 gold lot); everyone else still sees the price,
        // even when short of coin, so pressing E explains what is missing.
        if (state.home?.kind !== "owned") {
          return { kind: "folk", id: f.id, act: "rent", label: `Rent a room from ${f.name} (${room.cost} gold)`, verb: "Rent" };
        }
      }
      if (f.shop >= 0 && state.shops.some((sh) => sh.id === f.shop)) {
        return { kind: "folk", id: f.id, act: "trade", label: `Trade with ${f.name} (${professionLabel(f.prof)})`, verb: "Trade" };
      }
      if (canStayWith(state, f).ok) {
        return { kind: "folk", id: f.id, act: "stay", label: `Ask ${f.name} to put you up`, verb: "Ask" };
      }
      return { kind: "folk", id: f.id, act: "talk", label: `Talk to ${f.name} (${professionLabel(f.prof)})`, verb: "Talk" };
    }
    const idx = nearestContainer(state, world);
    const truck = nearestVehicle(state);
    if (idx >= 0 && truck) {
      const c = world.containers[idx]!;
      const cd = (c.x - state.player.x) ** 2 + (c.y - state.player.y) ** 2;
      const td = (truck.x - state.player.x) ** 2 + (truck.y - state.player.y) ** 2;
      if (td < cd) return vehicleTarget(truck);
    }
    if (idx >= 0) {
      const text = containerText(idx);
      return { kind: "container", idx, ...text };
    }
    if (truck) return vehicleTarget(truck);
    if (nearDog(state) && state.dog && !state.dog.recruited) {
      return { kind: "dog", label: "Feed the dog", verb: "Feed" };
    }
    const furn = nearestFurniture();
    if (furn) {
      if (furn.kind === "cooker") {
        return { kind: "furn", fk: "cooker", label: (state.inventory.rawMeat ?? 0) > 0 ? "Cook on the cooker" : "Warm by the cooker", verb: "Use" };
      }
      if (furn.kind === "workbench") return { kind: "furn", fk: "workbench", label: "Use the workbench", verb: "Craft" };
      if (furn.kind === "bed") return { kind: "furn", fk: "bed", label: "Sleep in the bed", verb: "Sleep" };
    }
    const townTrader = nearestTrader(world, state.player.x, state.player.y);
    if (townTrader) return { kind: "trader", label: `Trade with ${townTrader.name}`, verb: "Trade" };
    const villager = nearestVillager(state);
    if (villager) {
      const canJoin = !villager.recruited && state.reputation >= RECRUIT_REP;
      return {
        kind: "villager",
        id: villager.id,
        label: canJoin ? `Ask ${villager.name} to join` : `Talk to ${villager.name}`,
        verb: canJoin ? "Ask" : "Talk",
      };
    }
    const crate = nearestStructureKind(state, "crate", 44);
    if (crate) return { kind: "crate", id: crate.id, label: "Open the storage crate", verb: "Open" };
    const hurt = nearestHurtStructure(state, 44);
    if (hurt) {
      const pct = Math.round((hurt.hp / structureMaxHp(hurt)) * 100);
      return { kind: "repair", id: hurt.id, label: `Repair ${hurt.kind} (${pct}%)`, verb: "Repair" };
    }
    const door = nearestStructureKind(state, "door", 40);
    if (door) {
      return {
        kind: "door",
        id: door.id,
        label: door.open ? "Close door" : "Open door",
        verb: door.open ? "Close" : "Open",
      };
    }
    const crop = nearestCrop(state);
    if (crop && crop.growth >= 1) return { kind: "harvest", label: "Harvest berries", verb: "Harvest" };
    if (fireNear(state, world, 52)) {
      if ((state.inventory.rawMeat ?? 0) > 0) return { kind: "cook", label: "Cook meat", verb: "Cook" };
      return { kind: "cook", label: "Warm by the fire", verb: "Warm" };
    }
    if (nearestTent(48) >= 0) return { kind: "sleep", label: "Sleep until morning", verb: "Sleep" };
    const g = gatherableAt(state, world);
    if (g >= 0) return { kind: "gather", idx: g, label: gatherLabel(world, g), verb: "Gather" };
    // Last resort: a piece of your own build within arm's reach. It is offered
    // after everything else so it never steals the prompt from a fire, a crate
    // or a door; that is also how you clear a wall you placed by mistake.
    const own = nearestStructure(state, 44);
    if (own) return { kind: "dismantle", id: own.id, label: `Tear down the ${own.kind}`, verb: "Tear down" };
    return null;
  }

  function tryInteract(): void {
    if (state.dead) return;
    const target = interactionTarget();
    if (!target) {
      showToast("Nothing to interact with");
      return;
    }
    if (target.kind === "repair") {
      const st = state.structures.find((q) => q.id === target.id);
      if (!st) {
        showToast("Structure is gone");
        return;
      }
      if (repairStructure(state, st)) afterUse();
      else refreshHud();
      return;
    }
    if (target.kind === "crate") {
      const st = state.structures.find((q) => q.id === target.id && q.kind === "crate");
      if (!st) {
        showToast("The crate is gone");
        return;
      }
      openLoot({ type: "crate", id: st.id });
      return;
    }
    if (target.kind === "dismantle") {
      const st = state.structures.find((q) => q.id === target.id);
      if (!st) {
        showToast("That is already gone");
        return;
      }
      if (dismantlePiece(state, world, st)) afterUse();
      else refreshHud();
      return;
    }
    if (target.kind === "door") {
      const st = state.structures.find((q) => q.id === target.id);
      if (!st) {
        showToast("Door is gone");
        return;
      }
      if (toggleDoor(state, world, st) === null) {
        showToast("Step closer");
        return;
      }
      afterUse();
      return;
    }
    if (target.kind === "drop") {
      if (!pickupDrop(state, target.id)) showToast("Step closer");
      afterUse();
      return;
    }
    if (target.kind === "body") {
      openLoot({ type: "body", id: target.id });
      return;
    }
    if (target.kind === "container") {
      if (!openContainer(state, world, target.idx)) {
        showToast("Step closer");
        return;
      }
      openLoot({ type: "container", index: target.idx });
      save();
      return;
    }
    if (target.kind === "vehicle") {
      if (state.driving) exitVehicle(state);
      else if (target.camper) enterCamper();
      else enterVehicle(state);
      afterUse();
      return;
    }
    if (target.kind === "dog") {
      recruitDog(state);
      afterUse();
      return;
    }
    if (target.kind === "trader") {
      activeShop = null;
      toggleTrade(true);
      return;
    }
    if (target.kind === "folk") {
      const f = state.folk.find((x) => x.id === target.id);
      if (!f) return;
      if (target.act === "rent") {
        const r = rentRoom(state, f);
        showToast(r.msg);
        if (r.ok) afterUse();
        return;
      }
      if (target.act === "stay") {
        const r = stayWith(state, f);
        showToast(r.msg);
        if (r.ok) afterUse();
        return;
      }
      if (target.act === "trade" && f.shop >= 0) {
        const keeper = state.shops.find((sh) => sh.id === f.shop);
        if (keeper) {
          activeShop = keeper;
          toggleTrade(true);
          return;
        }
      }
      const v = addFriendship(state, f, 2);
      state.notices.push(`${f.name} (${friendTitle(v)}): ${chatter(f, state.clock)}`);
      afterUse();
      return;
    }
    if (target.kind === "furn") {
      if (target.fk === "cooker") {
        if ((state.inventory.rawMeat ?? 0) > 0) cook(state);
        else warmUp(state);
      } else if (target.fk === "workbench") {
        toggleCraft(true);
        return;
      } else {
        const check = canSleep(state);
        if (!check.ok) {
          showToast(check.reason);
          return;
        }
        sleepUntilMorning(state);
      }
      afterUse();
      return;
    }
    if (target.kind === "villager") {
      const v = state.villagers.find((x) => x.id === target.id);
      if (v) {
        if (!v.recruited && state.reputation >= RECRUIT_REP) recruitVillager(state, v);
        else talkTo(state, v);
      }
      afterUse();
      return;
    }
    if (target.kind === "gather") {
      doGather(state, world, target.idx);
      afterUse();
      return;
    }
    if (target.kind === "harvest") {
      const crop = nearestCrop(state);
      if (crop) harvestCrop(state, crop);
      afterUse();
      return;
    }
    if (target.kind === "cook") {
      if ((state.inventory.rawMeat ?? 0) > 0) cook(state);
      else warmUp(state);
      afterUse();
      return;
    }
    if (target.kind === "camperExit") {
      exitCamper();
      return;
    }
    if (target.kind === "camperSleep") {
      sleepUntilMorning(state, true);
      afterUse();
      return;
    }
    if (target.kind === "camperCook") {
      if ((state.inventory.rawMeat ?? 0) > 0) cook(state);
      else warmUp(state);
      afterUse();
      return;
    }
    if (target.kind === "camperWater") {
      state.vitals.water = Math.min(100, state.vitals.water + 28);
      state.notices.push("Drank from the camper tank");
      afterUse();
      return;
    }
    if (target.kind === "camperStorage") {
      openLoot({ type: "camper" });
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
    }
  }

  const unlockAudio = (): void => audio.unlock();
  window.addEventListener("pointerdown", unlockAudio, { once: true });
  window.addEventListener("keydown", unlockAudio, { once: true });
  window.addEventListener("keydown", (e) => {
    if (e.key === "m" || e.key === "M") {
      const on = audio.toggle();
      showToast(on ? "Sound on" : "Sound off");
    }
  });

  wSymEls.forEach((el, i) => {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (switchWeapon(state, i)) {
        refreshHud();
        save();
      }
    });
  });

  if (reloadBtn) {
    reloadBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      startReload(state);
      refreshHud();
    });
  }
  if (driveBtn) {
    driveBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (state.driving) exitVehicle(state);
      else enterVehicle(state);
      refreshHud();
      save();
    });
  }

  if (canvas) {
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W;
      const sy = ((e.clientY - rect.top) / rect.height) * VIEW_H;
      const world = screenToWorld(sx, sy, cam.x, cam.y, VIEW_W, VIEW_H);
      state.aimX = world.x;
      state.aimY = world.y;
      state.aimActive = true;
    });
  }

  const onInteract = (e: Event): void => {
    e.preventDefault();
    tryInteract();
  };
  if (promptEl) promptEl.addEventListener("pointerdown", onInteract);
  if (interactBtn) interactBtn.addEventListener("click", onInteract);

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
        if (idx >= 0 && openContainer(state, world, idx)) openLoot({ type: "container", index: idx });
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
      drop(id: string, n: number) {
        return dropItem(state, id, n);
      },
      drops() {
        return state.drops.map((d) => ({ id: d.id, item: d.item, n: d.n, x: d.x, y: d.y }));
      },
      giveWeapon(id: WeaponId) {
        const empty = state.weapons.findIndex((w) => !w);
        if (empty >= 0) {
          state.weapons[empty] = { id, mag: WEAPONS[id].mag, condition: 100, attachments: [] };
          state.slot = empty;
          return true;
        }
        return false;
      },
      switchWeapon(slot: number) {
        return switchWeapon(state, slot);
      },
      reload() {
        return startReload(state);
      },
      fire() {
        input.triggerAttack();
      },
      build(kind: BuildKind) {
        const ok = placeStructure(state, world, kind, undefined, undefined, buildLevel);
        afterUse();
        return ok;
      },
      /** Shelter class of the spot the player stands on: open / interior / vehicle. */
      shelter() {
        return shelterAt(state, world);
      },
      /** Player-built pieces, with the crate contents when there are any. */
      structures() {
        return state.structures.map((st) => ({
          id: st.id,
          kind: st.kind,
          x: st.x,
          y: st.y,
          hp: st.hp,
          open: st.open === true,
          contents: st.contents ? st.contents.map((x) => ({ id: x.id, n: x.n })) : null,
        }));
      },
      /** Tear down the nearest piece of your own build; false when there is none. */
      dismantleNear() {
        const st = nearestStructure(state, 44);
        if (!st) return false;
        const ok = dismantlePiece(state, world, st);
        afterUse();
        return ok;
      },
      /** True when the tile under x,y is claimed by a player-built solid. */
      buildBlocked(x: number, y: number) {
        const tx = Math.floor(x / TILE);
        const ty = Math.floor(y / TILE);
        return (world.buildBlocks[ty * WORLD_TILES + tx] ?? 0) > 0;
      },
      craft(id: string) {
        const ok = craft(state, id, world);
        afterUse();
        return ok;
      },
      craftReason(id: string) {
        return blockReason(state, world, id);
      },
      gatherNear() {
        const i = gatherableAt(state, world);
        if (i < 0) return false;
        const ok = doGather(state, world, i);
        afterUse();
        return ok;
      },
      recruitDog() {
        const ok = recruitDog(state);
        afterUse();
        return ok;
      },
      trader() {
        toggleTrade(true);
      },
      trade(i: number) {
        const ok = trade(state, i);
        afterUse();
        return ok;
      },
      quest() {
        if (state.questStage === 0) acceptQuest(state);
        else claimQuest(state);
        afterUse();
        return state.questStage;
      },
      dog() {
        return state.dog ? { ...state.dog } : null;
      },
      traderPos() {
        return traderPos(world);
      },
      structs() {
        return state.structures.map((st) => ({ kind: st.kind, x: st.x, y: st.y, hp: st.hp, growth: st.growth }));
      },
      melee() {
        input.triggerMelee();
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
    lastKills = state.kills;
    lastMag = activeWeapon(state)?.mag ?? -1;
    lastHp = state.player.hp;
    visitedBiomes.clear();
    visitedBiomes.add(prevBiome);
    seenPois.clear();
    if (lootEl) lootEl.hidden = true;
    if (lootOpen) closeLoot();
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

  const desiredX = (): number =>
    Math.min(WORLD_PX - VIEW_W - isoMargin, Math.max(isoMargin, state.player.x - VIEW_W / 2));
  const desiredY = (): number =>
    Math.min(WORLD_PX - VIEW_H - isoMargin, Math.max(isoMargin, state.player.y - VIEW_H / 2));

  function updatePrompt(): void {
    const menu = lootOpen || inventoryOpen || buildOpen || tradeOpen || moreOpen || helpOpen || mapOpen;
    if (state.dead || menu) {
      if (promptEl) promptEl.hidden = true;
      if (quickAction) quickAction.disabled = true;
      if (qActionVerb) qActionVerb.textContent = "";
      promptState = "";
      return;
    }
    const target = interactionTarget();
    const next = target?.label ?? "";
    if (quickAction) quickAction.disabled = !target;
    if (qActionVerb) qActionVerb.textContent = target?.verb ?? "";
    if (next === promptState) return;
    promptState = next;
    if (promptEl && promptLabel) {
      if (next) {
        promptLabel.textContent = next;
        promptEl.hidden = false;
      } else {
        promptEl.hidden = true;
      }
    }
  }

  bindPedal(gasPedalEl, (on) => {
    gasHeld = on;
  });
  bindPedal(brakePedalEl, (on) => {
    brakeHeld = on;
  });

  function frame(now: number): void {
    const elapsedMs = Math.min(250, now - last);
    last = now;
    acc += elapsedMs / 1000;

    if (document.body.classList.contains("driving") !== state.driving) {
      document.body.classList.toggle("driving", state.driving);
    }
    const inp = input.read();
    if (state.driving) {
      // Left stick is the wheel, right side holds the pedals.
      const wheel = input.sticks().move;
      if (gasHeld || brakeHeld || wheel.active) {
        inp.up = gasHeld;
        inp.down = brakeHeld;
        inp.left = wheel.active && wheel.dx < -6;
        inp.right = wheel.active && wheel.dx > 6;
        inp.sprint = false;
        inp.attack = false;
        inp.melee = false;
      }
    }
    const stickAim = input.readAim();
    if (stickAim) {
      state.aimX = state.player.x + stickAim.x * 240;
      state.aimY = state.player.y - 10 + stickAim.y * 240;
      state.aimActive = true;
    }
    const sticks = input.sticks();
    paintStick(moveStickEl, sticks.move);
    paintStick(aimStickEl, sticks.aim);
    if (input.consumeBuild()) toggleBuild();
    if (input.consumeVehicle()) {
      if (state.camper.inside) showToast("Step outside first");
      else {
        if (state.driving) exitVehicle(state);
        else enterVehicle(state);
        refreshHud();
        save();
      }
    }
    if (input.consumeLight()) {
      if (!state.camper.inside) {
        if ((state.inventory.flashlight ?? 0) > 0) {
          state.flashlightOn = !state.flashlightOn;
          showToast(state.flashlightOn ? "Flashlight on" : "Flashlight off");
        } else {
          showToast("No flashlight");
        }
      }
    }
    if (input.consumeRefuel()) {
      if (!state.camper.inside) {
        refuel(state);
        refreshHud();
        save();
      }
    }
    if (input.consumeInteract()) tryInteract();
    if (input.consumeHeal()) tryHeal();
    let steps = 0;
    const menuOpen = buildOpen || craftOpen || tradeOpen || inventoryOpen || moreOpen || lootOpen || helpOpen || mapOpen;
    if (menuOpen) acc = 0;
    while (acc >= SIM_DT && steps < 8 && !state.dead && !menuOpen) {
      if (state.camper.inside) stepCamper(state, world, inp);
      else step(state, world, inp);
      acc -= SIM_DT;
      steps++;
      ticks++;
    }
    if (steps === 8 || state.dead || menuOpen) acc = 0;

    const nowMs0 = performance.now();
    if (!state.camper.inside && nowMs0 - lastFireAt > 1500 && fireNear(state, world, 78)) {
      lastFireAt = nowMs0;
      audio.play("fire");
    }

    for (const note of drainNotices(state)) {
      showToast(note);
      if (note.startsWith("Level")) {
        const parts = note.split(" - ");
        showBanner(parts[0] ?? note, parts.slice(1).join(" - "));
      }
      const nowMs = performance.now();
      if (nowMs - lastPickupAt > 90) {
        if (note.startsWith("+") || note.startsWith("Picked up") || note.startsWith("Traded") || note.startsWith("Loaded")) {
          audio.play("pickup");
          lastPickupAt = nowMs;
        } else if (note.startsWith("Built")) audio.play("build");
        else if (note.startsWith("Downed") || note.startsWith("Spikes")) audio.play("hit");
        else if (note.startsWith("The dog")) audio.play("bark");
        else if (note.startsWith("Level")) audio.play("levelup");
      }
    }

    const weapon = activeWeapon(state);
    const mag = weapon?.mag ?? -1;
    if (mag >= 0 && lastMag >= 0 && mag < lastMag) audio.play("shot");
    lastMag = mag;
    const reloading = state.reloadT > 0;
    if (reloading && !lastReloading) audio.play("reload");
    lastReloading = reloading;
    if (state.kills > lastKills) audio.play("hit");
    lastKills = state.kills;
    if (state.player.hp < lastHp - 0.5) audio.play("hurt");
    lastHp = state.player.hp;

    if (state.dead && !deathShown) {
      deathShown = true;
      clearSave();
      if (deathEl) deathEl.hidden = false;
      if (deathSub) {
        const cause = state.deathCause || "Killed by the infected";
        deathSub.textContent = `${cause}. Level ${levelForXp(state.xp)}, survived ${state.day === 1 ? "1 day" : `${state.day} days`}, downed ${state.kills} infected. Every run starts again from nothing.`;
      }
    }

    if (!state.camper.inside) {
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
    } else {
      renderer.renderCamper(state, now / 1000);
    }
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

  if (firstRun && !/jsdom/i.test(navigator.userAgent)) {
    window.setTimeout(() => toggleHelp(true), 900);
  }

  if (boot) {
    requestAnimationFrame(() => {
      boot.classList.add("done");
    });
  }
}
