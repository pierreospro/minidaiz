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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let diag = "";
for (let i = 0; i < 40; i++) {
  await wait(150);
  diag = window.document.getElementById("diag")?.textContent ?? "";
  if (diag.startsWith("running") || diag.startsWith("error")) break;
}

const canvas = window.document.getElementById("game");
if (!canvas) { console.log(JSON.stringify({ ok: false, reason: "no canvas", errors })); process.exit(1); }
const ctx = canvas.getContext("2d");
const w = canvas.width, h = canvas.height;
const px = ctx.getImageData(0, 0, w, h).data;

let soft = 0, hard = 0, edges = 0;
let colors = new Set();
for (let y = 0; y < h; y += 2) {
  for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4;
    colors.add(((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3));
    if (x + 1 < w) {
      const j = i + 4;
      const d = Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1]) + Math.abs(px[i + 2] - px[j + 2]);
      if (d > 6) { edges++; if (d < 40) soft++; else hard++; }
    }
  }
}

const out = {
  ok: diag.startsWith("running"),
  diag,
  canvas: `${w}x${h}`,
  errors: errors.slice(0, 5),
  paletteBuckets5bit: colors.size,
  edgePixels: edges,
  softEdgeRatio: edges ? +(soft / edges).toFixed(3) : null,
  dpr: window.devicePixelRatio,
  localStorage: (() => { try { return window.localStorage.length; } catch { return "blocked"; } })(),
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
