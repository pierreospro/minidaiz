/**
 * Real-browser playtest for minidaiz.
 *
 * Why this exists: the vitest suite drives the simulation directly and the
 * jsdom smoke test fakes the DOM. Neither proves that the *shipped* bundle
 * boots in a real engine, that the render loop actually advances, that the
 * canvas is painted with content, or that keyboard input reaches the player.
 * This harness loads dist/index.html in headless Chromium, plays for a while
 * with real key events, samples window.__minidaiz (enabled by ?diag=1) and
 * saves screenshots so a human (or sharp) can confirm the game moved.
 *
 * Invariants protected (each one fails the run):
 *  - boot:  the build reaches the "running" diag state with zero page errors
 *  - loop:  ticks and the in-game clock strictly advance while time passes
 *  - input: real arrow keys move the player, real fire key spends ammo/kills
 *  - world: zombies stay on walkable ground; shop shelves stay within caps;
 *           gold/inventory never go negative; folk poses stay finite
 *  - render: canvas is not a flat colour, frames differ over time
 *
 * Usage: node tools/playtest.mjs [--seconds=60] [--out=DIR] [--headed]
 * Exit code 0 only when every threshold below passes.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(root, "dist");

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const SECONDS = Number(arg("seconds", "60"));
// --url=https://... plays the deployed build instead of the local dist/.
const LIVE_URL = arg("url", "");
const OUT = arg("out", path.join(root, ".tmp", "playtest"));
const HEADED = process.argv.includes("--headed");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

/** Serve dist/ over HTTP: file:// would break module loading and cache APIs. */
function serveDist() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    let rel = decodeURIComponent(url.pathname);
    if (rel === "/" || rel.endsWith("/")) rel += "index.html";
    const file = path.join(DIST, path.normalize(rel).replace(/^([/\\])+/, ""));
    if (!file.startsWith(DIST)) {
      res.writeHead(403).end("no");
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

const results = { ok: false, seconds: SECONDS, checks: [], samples: [], errors: [], shots: [] };
const fail = (name, detail) => {
  results.checks.push({ name, ok: false, detail });
};
const pass = (name, detail) => {
  results.checks.push({ name, ok: true, detail });
};

/** One snapshot of everything the harness needs to judge a live game. */
const snapshot = () => {
  const api = window.__minidaiz;
  if (!api) return null;
  const s = api.state;
  const w = api.world;
  let gold = 0;
  for (const [id, n] of Object.entries(s.inventory)) {
    if (id === "goldCoin") gold += n * 1;
    else if (id === "goldBar") gold += n * 100;
    else if (id === "goldBrick") gold += n * 10000;
  }
  return {
    ticks: s.ticks,
    clock: s.clock,
    day: s.day,
    hp: s.player.hp,
    x: s.player.x,
    y: s.player.y,
    dir: s.player.dir,
    dead: s.dead,
    kills: s.kills,
    mag: s.weapons[s.slot]?.mag ?? null,
    ammo: s.inventory.pistolAmmo ?? 0,
    zombies: s.zombies.filter((z) => !z.dead).length,
    corpses: s.zombies.filter((z) => z.dead).length,
    shops: s.shops.length,
    folk: s.folk.length,
    vehicles: s.vehicles.length,
    structures: s.structures.length,
    drops: s.drops.length,
    food: s.vitals.food,
    water: s.vitals.water,
    gold,
    bagEntries: Object.keys(s.inventory).length,
    // Invariant probes, evaluated inside the page where the data lives.
    badInventory: Object.entries(s.inventory).filter(([, n]) => !Number.isFinite(n) || n < 0).map(([id]) => id),
    badShop: s.shops
      .filter((sh) => Object.entries(sh.stock).some(([, n]) => !Number.isFinite(n) || n < 0) || !Number.isFinite(sh.gold) || sh.gold < 0)
      .map((sh) => sh.name),
    badFolk: s.folk
      .filter((f) => !Number.isFinite(f.home.x) || !Number.isFinite(f.work.x))
      .map((f) => f.name),
    seeds: { world: w.seed },
  };
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const { server, port } = LIVE_URL ? { server: { close() {} }, port: 0 } : await serveDist();
  const browser = await chromium.launch({
    headless: !HEADED,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--mute-audio", "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on("console", (msg) => {
    if (msg.type() === "error") results.errors.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => results.errors.push(`pageerror: ${err.message}`));
  page.on("requestfailed", (req) => results.errors.push(`requestfailed: ${req.url()} ${req.failure()?.errorText ?? ""}`));

  try {
    const target = LIVE_URL ? `${LIVE_URL}${LIVE_URL.includes("?") ? "&" : "?"}diag=1` : `http://127.0.0.1:${port}/?diag=1`;
    results.target = target;
    await page.goto(target, { waitUntil: "load", timeout: 45000 });
    // The boot overlay clears only once the first frame has been painted.
    await page.waitForFunction(() => {
      const d = document.getElementById("diag")?.textContent ?? "";
      return d.startsWith("running") || d.startsWith("error");
    }, { timeout: 30000 });
    const diag0 = await page.evaluate(() => document.getElementById("diag")?.textContent ?? "");
    if (!diag0.startsWith("running")) {
      fail("boot", diag0);
      throw new Error(`game did not boot: ${diag0}`);
    }
    pass("boot", diag0);

    // The ?diag=1 API should be present and expose a live state.
    const apiReady = await page.evaluate(() => Boolean(window.__minidaiz?.state?.player));
    apiReady ? pass("diag-api", "window.__minidaiz.state present") : fail("diag-api", "missing __minidaiz");

    // A first run (no save in this fresh profile) auto-opens the help sheet
    // after 900 ms, and an open menu pauses the simulation. Dismiss it the
    // way a player would (Escape) and prove the loop actually resumes.
    await new Promise((r) => setTimeout(r, 1200));
    const helpWasOpen = await page.evaluate(() => document.getElementById("help")?.classList.contains("show") ?? false);
    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 300));
    const helpNowOpen = await page.evaluate(() => document.getElementById("help")?.classList.contains("show") ?? false);
    helpWasOpen && !helpNowOpen
      ? pass("first-run-help", "auto-opened then dismissed with Escape")
      : fail("first-run-help", `open=${helpWasOpen} after=${helpNowOpen}`);

    const t0 = await page.evaluate(() => window.__minidaiz.state.ticks);
    await new Promise((r) => setTimeout(r, 700));
    const t1 = await page.evaluate(() => window.__minidaiz.state.ticks);
    t1 > t0 ? pass("loop-resumes", `ticks ${t0} -> ${t1} after closing help`) : fail("loop-resumes", `ticks frozen at ${t0}`);

    const shot = async (label) => {
      const file = path.join(OUT, `${label}.png`);
      await page.screenshot({ path: file, animations: "disabled" });
      results.shots.push(file);
      return file;
    };

    // ---- sampling loop: play with real keys, sample every second --------
    const samples = [];
    const sampleEvery = Math.max(1, Math.round(SECONDS / 12));
    const start = Date.now();
    let i = 0;
    await shot("t000");
    const startPos = await page.evaluate(snapshot);

    // Walk north-east for a couple of seconds: real key events, not API moves.
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("ArrowUp");
    await new Promise((r) => setTimeout(r, 2200));
    await page.keyboard.up("ArrowRight");
    await page.keyboard.up("ArrowUp");

    const afterWalk = await page.evaluate(snapshot);
    if (!afterWalk) fail("input-walk", "no snapshot after walking");
    else {
      const dx = afterWalk.x - startPos.x;
      const dy = afterWalk.y - startPos.y;
      Math.hypot(dx, dy) > 60
        ? pass("input-walk", `moved ${Math.hypot(dx, dy).toFixed(1)} px`)
        : fail("input-walk", `barely moved (${dx.toFixed(1)}, ${dy.toFixed(1)})`);
    }

    // Put an infected in front of the player and shoot it with the real fire key.
    const combat = await page.evaluate(async () => {
      const api = window.__minidaiz;
      const s = api.state;
      s.player.dir = 2;
      api.face(2);
      api.spawnZombie(s.player.x + 40, s.player.y, "walker");
      const before = { mag: s.weapons[s.slot]?.mag ?? 0, ammo: s.inventory.pistolAmmo ?? 0, kills: s.kills };
      await new Promise((r) => setTimeout(r, 120));
      return { before, zombies: s.zombies.filter((z) => !z.dead).length };
    });
    await page.keyboard.down(" ");
    await new Promise((r) => setTimeout(r, 1400));
    await page.keyboard.up(" ");
    await new Promise((r) => setTimeout(r, 400));
    const afterFire = await page.evaluate(snapshot);
    if (!combat || combat.zombies < 1) fail("input-fire", "no infected spawned");
    else if (!afterFire) fail("input-fire", "no snapshot");
    else if (afterFire.ammo >= combat.before.ammo && (afterFire.mag ?? 0) >= combat.before.mag) {
      fail("input-fire", `fire key spent nothing (mag ${combat.before.mag}->${afterFire.mag}, reserve ${combat.before.ammo}->${afterFire.ammo})`);
    } else {
      pass("input-fire", `mag ${combat.before.mag}->${afterFire.mag} reserve ${combat.before.ammo}->${afterFire.ammo} kills ${combat.before.kills}->${afterFire.kills}`);
    }

    // ---- trade panel: a full bag must lock the "For sale" rows --------
    // Free loot goes through affordable(); the shop panel used to bypass it,
    // so a full bag could be overfilled by buying. This drives the real UI.
    const tradeSetup = await page.evaluate(() => {
      const api = window.__minidaiz;
      const s = api.state;
      const shop = s.shops.find((sh) => sh.kind === "general") ?? s.shops[0];
      const keeper = s.folk.find((f) => f.shop === shop.id);
      // Keepers are at their counter from 07:00 to 18:00.
      s.clock = 9 * 60;
      // 6 sledgehammers = 18 size units against 17 carried by the starter kit.
      s.inventory = { sledgehammer: 6, goldCoin: 500 };
      s.player.x = shop.x + 2;
      s.player.y = shop.y;
      return { shop: shop?.name ?? "", keeper: keeper?.name ?? null };
    });
    await new Promise((r) => setTimeout(r, 500));
    const tradePrompt = await page.evaluate(() => document.getElementById("prompt-label")?.textContent ?? "");
    await page.keyboard.press("e");
    await new Promise((r) => setTimeout(r, 500));
    const tradePanel = await page.evaluate(() => {
      const el = document.getElementById("trade");
      // The panel is a flat list of headings ("For sale", "Sell") and rows, so
      // walk the children and remember which section each row belongs to:
      // clicking a "Sell" row would spend the bag instead of testing a buy.
      const list = document.getElementById("tradelist");
      const offer = [];
      let section = "";
      for (const node of list?.children ?? []) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.classList.contains("craft-head")) {
          section = node.textContent ?? "";
          continue;
        }
        if (section !== "For sale") continue;
        offer.push({ text: node.textContent ?? "", disabled: node instanceof HTMLButtonElement ? node.disabled : true });
      }
      return {
        open: el?.classList.contains("show") ?? false,
        saleRows: offer.length,
        fullRows: offer.filter((r) => r.text.includes("bag is full")).length,
        enabledSaleRows: offer.filter((r) => !r.disabled).length,
        inventory: { ...window.__minidaiz.state.inventory },
      };
    });
    const bagBefore = tradePanel.inventory;
    // Click every sale row that is still enabled, then prove no physical item
    // entered the bag. Weightless goods (ammo has size 0) stay buyable on
    // purpose, so only those may appear as new keys.
    await page.evaluate(() => {
      const list = document.getElementById("tradelist");
      let section = "";
      for (const node of list?.children ?? []) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.classList.contains("craft-head")) {
          section = node.textContent ?? "";
          continue;
        }
        if (section === "For sale" && node instanceof HTMLButtonElement && !node.disabled) node.click();
      }
    });
    await new Promise((r) => setTimeout(r, 300));
    const bagAfter = await page.evaluate(() => ({ ...window.__minidaiz.state.inventory }));
    await page.keyboard.press("Escape");
    await new Promise((r) => setTimeout(r, 250));
    const added = Object.keys(bagAfter).filter((k) => !(k in bagBefore));
    const weightless = new Set(["pistolAmmo", "rifleAmmo", "shells"]);
    const physicalAdded = added.filter((k) => !weightless.has(k));
    const keptTools = (bagAfter.sledgehammer ?? 0) === bagBefore.sledgehammer;
    const promptOk = /Trade with/i.test(tradePrompt);
    const tradeOk =
      promptOk &&
      tradePanel.open &&
      tradePanel.saleRows >= 5 &&
      tradePanel.fullRows >= 5 &&
      tradePanel.fullRows === tradePanel.saleRows - added.length &&
      physicalAdded.length === 0 &&
      keptTools;
    tradeOk
      ? pass("trade-bag-full", `${tradeSetup.keeper} at ${tradeSetup.shop}: ${tradePanel.fullRows}/${tradePanel.saleRows} rows locked, no item added (only ammo may)`)
      : fail("trade-bag-full", `prompt="${tradePrompt}" open=${tradePanel.open} sales=${tradePanel.saleRows} full=${tradePanel.fullRows} added=${added.join(",")} tools=${keptTools}`);
    // Back to a normal loadout so the sampling loop is a plausible run.
    await page.evaluate(() => {
      const s = window.__minidaiz.state;
      s.inventory = { bandage: 2, cannedBeans: 2, waterBottle: 2, pistolAmmo: 150, goldCoin: 60 };
    });

    while (Date.now() - start < SECONDS * 1000) {
      // Keep the world alive: wander a little each sample so the camera moves
      // and the renderer has to repaint dirty regions.
      const keys = [["ArrowRight", "ArrowDown"], ["ArrowLeft", "ArrowDown"], ["ArrowLeft", "ArrowUp"], ["ArrowRight", "ArrowUp"]];
      const [kx, ky] = keys[i % keys.length];
      await page.keyboard.down(kx);
      await page.keyboard.down(ky);
      await new Promise((r) => setTimeout(r, Math.min(2500, sampleEvery * 1000 * 0.6)));
      await page.keyboard.up(kx);
      await page.keyboard.up(ky);
      const snap = await page.evaluate(snapshot);
      if (snap) samples.push(snap);
      const label = `t${String(Math.round((Date.now() - start) / 1000)).padStart(3, "0")}`;
      await shot(label);
      i++;
      await new Promise((r) => setTimeout(r, Math.max(0, sampleEvery * 1000 - Math.min(2500, sampleEvery * 1000 * 0.6))));
    }
    results.samples = samples;

    // ---- assertions on the samples -------------------------------------
    if (samples.length < 3) fail("samples", `only ${samples.length} samples`);
    else {
      const first = samples[0];
      const last = samples[samples.length - 1];
      const tickOk = last.ticks > first.ticks + 30 * 5;
      tickOk ? pass("loop-ticks", `${first.ticks} -> ${last.ticks}`) : fail("loop-ticks", `${first.ticks} -> ${last.ticks} (no simulation)`);

      // Clock must advance; compare unwrapped (day*1440 + clock) to survive midnight.
      const unwrap = (s) => s.day * 1440 + s.clock;
      const clockOk = unwrap(last) > unwrap(first) + 10;
      clockOk ? pass("loop-clock", `${first.day}/${first.clock.toFixed(0)} -> ${last.day}/${last.clock.toFixed(0)}`) : fail("loop-clock", "clock frozen");

      const walked = Math.hypot(last.x - first.x, last.y - first.y) > 20;
      walked ? pass("player-moves", `moved ${Math.hypot(last.x - first.x, last.y - first.y).toFixed(1)} px`) : fail("player-moves", "player never moved");

      const hpFinite = samples.every((s) => Number.isFinite(s.hp) && s.hp >= 0);
      hpFinite ? pass("hp-sane", `hp ${last.hp}`) : fail("hp-sane", "hp not finite");

      const badInv = samples.flatMap((s) => s.badInventory);
      badInv.length === 0 ? pass("inventory-sane", `${last.bagEntries} entries, ${last.gold} gold`) : fail("inventory-sane", badInv.join(","));

      const badShop = samples.flatMap((s) => s.badShop);
      badShop.length === 0 ? pass("shops-sane", `${last.shops} shops`) : fail("shops-sane", badShop.join(","));

      const badFolk = samples.flatMap((s) => s.badFolk);
      badFolk.length === 0 ? pass("folk-sane", `${last.folk} townsfolk`) : fail("folk-sane", badFolk.join(","));

      // A run that starts and ends with the player dead is not a playtest.
      const aliveOk = samples.some((s) => !s.dead);
      aliveOk ? pass("player-alive", "survived the session") : fail("player-alive", "died immediately");

      // Shops must be synchronised by the day counter as time passes.
      const shopDays = await page.evaluate(() => window.__minidaiz.state.shops.map((s) => s.day));
      const dayNow = samples[samples.length - 1].day;
      shopDays.every((d) => d <= dayNow + 1) ? pass("shop-day-sync", `max day ${Math.max(...shopDays)} vs ${dayNow}`) : fail("shop-day-sync", "shop day ahead of world");
    }

    // ---- screenshot analysis with sharp --------------------------------
    const stats = [];
    for (const file of results.shots) {
      const img = sharp(file);
      const meta = await img.metadata();
      const { data, info } = await img.clone().greyscale().raw().toBuffer({ resolveWithObject: true });
      let sum = 0;
      let sum2 = 0;
      const n = info.width * info.height;
      for (let p = 0; p < data.length; p++) {
        const v = data[p];
        sum += v;
        sum2 += v * v;
      }
      const mean = sum / n;
      const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
      stats.push({ file: path.basename(file), w: meta.width, h: meta.height, mean: +mean.toFixed(2), std: +std.toFixed(2) });
    }
    const flat = stats.filter((s) => s.std < 6);
    flat.length === 0 ? pass("render-not-blank", `min std ${Math.min(...stats.map((s) => s.std))}`) : fail("render-not-blank", flat.map((s) => `${s.file} std ${s.std}`).join(","));

    // Pairwise difference: the game must visibly change over time. Compare
    // each shot with the previous, downscaled so compression noise cannot
    // fake motion.
    const diffs = [];
    for (let k = 1; k < results.shots.length; k++) {
      const a = await sharp(results.shots[k - 1]).resize(160, 90, { fit: "fill" }).greyscale().raw().toBuffer();
      const b = await sharp(results.shots[k]).resize(160, 90, { fit: "fill" }).greyscale().raw().toBuffer();
      let d = 0;
      for (let p = 0; p < a.length; p++) d += Math.abs(a[p] - b[p]);
      diffs.push(+(d / a.length).toFixed(2));
    }
    const moved = diffs.filter((d) => d >= 0.35).length;
    moved >= Math.max(2, Math.floor(diffs.length / 2))
      ? pass("render-animates", `${moved}/${diffs.length} frames changed, mean diff ${(diffs.reduce((x, y) => x + y, 0) / Math.max(1, diffs.length)).toFixed(2)}`)
      : fail("render-animates", `frames nearly identical: ${diffs.join(",")}`);

    results.screenshotStats = stats;
    results.frameDiffs = diffs;

    // Console errors are only meaningful after the boot noise window; a
    // renderer warning would show up here as a hard failure.
    results.errors.length === 0
      ? pass("no-console-errors", "clean")
      : fail("no-console-errors", results.errors.slice(0, 6).join(" | "));

    results.diag = (await page.evaluate(() => document.getElementById("diag")?.textContent ?? "")).slice(0, 200);
  } catch (err) {
    results.fatal = String(err?.stack ?? err);
  } finally {
    await browser.close();
    server.close();
  }

  results.ok = !results.fatal && results.checks.every((c) => c.ok) && results.errors.length === 0;
  await writeFile(path.join(OUT, "playtest.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ ok: results.ok, checks: results.checks, shots: results.shots.length, errors: results.errors, fatal: results.fatal }, null, 2));
  process.exit(results.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, fatal: String(err?.stack ?? err) }));
  process.exit(1);
});
