/**
 * End-to-end proof of the opening-hours rule on the DEPLOYED build.
 *
 * Runs against the live GitHub Pages URL (?diag=1 exposes window.__minidaiz),
 * because that is the artifact a player actually loads.
 *
 * The rule under test is "no money changes hands outside 09:00-18:00", not
 * "the panel refuses to open". At exactly 18:00 the keeper is still standing on
 * the counter tile (t=0 of the walk home), so the panel legitimately opens and
 * must then show every row disabled and say the shop is closed. The claims:
 *
 *  1. 03:00 — keeper at home: the panel never opens, and no row exists.
 *  2. 10:00 — keeper at the counter: the panel opens with buyable rows.
 *  3. 18:00 — walk-home frame: rows are present but all disabled and labelled
 *     "closed until 09:00"; clicking them must not move gold or inventory.
 *  4. 18:30 — keeper has left the tile: the panel cannot be opened at all.
 */
import { chromium } from "playwright";

const URL = "https://pierreospro.github.io/minidaiz/?diag=1";
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => window.__minidaiz?.state, null, { timeout: 30000 });
await page.keyboard.press("Escape"); // dismiss the help overlay

/** Stand on a general store's counter tile at `clock` minutes past midnight. */
async function standAtCounter(clock) {
  return page.evaluate((c) => {
    const api = window.__minidaiz;
    const s = api.state;
    const shop = s.shops.find((sh) => sh.kind === "general") ?? s.shops[0];
    s.clock = c;
    s.player.x = shop.x + 2;
    s.player.y = shop.y;
    return { shop: shop.name, day: s.day };
  }, clock);
}

const tradeOpen = () => page.evaluate(() => document.getElementById("trade")?.classList.contains("show") ?? false);
const closeTrade = async () => {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
};
const wallet = () => page.evaluate(() => {
  const s = window.__minidaiz.state;
  const gold = ["goldCoin", "goldBar", "goldBrick"].reduce((n, k) => n + (s.inventory[k] ?? 0), 0);
  return { gold, items: Object.keys(s.inventory).length };
});
/** Every "For sale" row with its disabled state and label text. */
const saleRows = () => page.evaluate(() => {
  const list = document.getElementById("tradelist");
  let section = "";
  const rows = [];
  for (const node of list?.children ?? []) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.classList.contains("craft-head")) { section = node.textContent ?? ""; continue; }
    if (section !== "For sale") continue;
    rows.push({
      text: node.textContent ?? "",
      disabled: node instanceof HTMLButtonElement ? node.disabled : true,
    });
  }
  return rows;
});

// ---- 1. 03:00 — the counter is unattended ---------------------------------
await standAtCounter(3 * 60);
await page.waitForTimeout(400);
await page.keyboard.press("e");
await page.waitForTimeout(400);
const night = { panelOpen: await tradeOpen(), rows: (await saleRows()).length };
await closeTrade();

// ---- 2. 10:00 — normal trading --------------------------------------------
await standAtCounter(10 * 60);
await page.waitForTimeout(400);
await page.keyboard.press("e");
await page.waitForTimeout(400);
const morningRows = await saleRows();
const morning = {
  panelOpen: await tradeOpen(),
  rows: morningRows.length,
  enabled: morningRows.filter((r) => !r.disabled).length,
};
await closeTrade();

// ---- 3. 18:00 — shut, but the keeper is still on tile ---------------------
await standAtCounter(18 * 60);
await page.waitForTimeout(400);
await page.keyboard.press("e");
await page.waitForTimeout(400);
const eveningRows = await saleRows();
const before = await wallet();
// Try to buy anyway: click every sale row that the UI left clickable.
await page.evaluate(() => {
  const list = document.getElementById("tradelist");
  let section = "";
  for (const node of list?.children ?? []) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.classList.contains("craft-head")) { section = node.textContent ?? ""; continue; }
    if (section === "For sale" && node instanceof HTMLButtonElement) node.click();
  }
});
await page.waitForTimeout(400);
const after = await wallet();
const evening = {
  panelOpen: await tradeOpen(),
  rows: eveningRows.length,
  enabled: eveningRows.filter((r) => !r.disabled).length,
  labelledClosed: eveningRows.filter((r) => r.text.includes("closed until 09:00")).length,
  goldBefore: before.gold,
  goldAfter: after.gold,
  itemsBefore: before.items,
  itemsAfter: after.items,
};
await closeTrade();

// ---- 4. 18:30 — keeper gone, nothing to interact with ---------------------
await standAtCounter(18 * 60 + 30);
await page.waitForTimeout(400);
await page.keyboard.press("e");
await page.waitForTimeout(400);
const late = { panelOpen: await tradeOpen() };
await closeTrade();

const result = { night, morning, evening, late, errors };
console.log(JSON.stringify(result, null, 2));

const ok =
  night.panelOpen === false && night.rows === 0 &&
  morning.panelOpen === true && morning.enabled > 0 &&
  evening.enabled === 0 && evening.labelledClosed === evening.rows && evening.rows > 0 &&
  evening.goldAfter === evening.goldBefore && evening.itemsAfter === evening.itemsBefore &&
  late.panelOpen === false &&
  errors.length === 0;
console.log(ok ? "VERDICT: PASS" : "VERDICT: FAIL");
await browser.close();
process.exit(ok ? 0 : 1);
