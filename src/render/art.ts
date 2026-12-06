import { mulberry32 } from "../engine/rng";
import { buildPlayerFigures, buildZombieFigures, type WeaponLook } from "./figures";
import { ITEMS, type ItemKind } from "../sim/loot";

export const RENDER_SCALE = 2;

export type Ctx = CanvasRenderingContext2D;
export interface Pair {
  canvas: HTMLCanvasElement;
  ctx: Ctx;
}
export type Factory = (w: number, h: number) => Pair;

export interface Sprite {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const TAU = Math.PI * 2;

const P = {
  grass: "#566b3f",
  grassDark: "#3d5133",
  dirt: "#8a7357",
  sand: "#b9a276",
  water: "#3b6673",
  deep: "#24434f",
  rock: "#6c6f76",
  road: "#4a4842",
  leafDark: "#1f3a1c",
  leaf: "#315a2b",
  leafLight: "#6f8a52",
  trunk: "#4a3420",
  trunkLight: "#6a4c2d",
  wood: "#7a5c38",
  woodDark: "#533d26",
  cloth: "#8d7c5d",
  clothDark: "#67573f",
  skin: "#d9a878",
  skinDark: "#b9855a",
  hair: "#3a2a20",
  jacket: "#c06a2f",
  jacketDark: "#8f4a1c",
  pants: "#33404c",
  pack: "#5a6a42",
  steel: "#8a9096",
  pine: "#2f5738",
  pineDark: "#203c27",
  pineLight: "#4a7a4c",
  bark: "#5a4330",
  barkDark: "#3c2c1e",
  rust: "#8a5330",
  rustDark: "#5e3820",
  hay: "#b79a52",
  hayDark: "#8a7038",
  stone: "#77797f",
  stoneDark: "#4c4e54",
  metal: "#6d7478",
  metalDark: "#41474b",
  scree: "#767a80",
  woodFloor: "#7c5f3f",
  concreteFloor: "#77756f",
  wallTile: "#5a5650",
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex: string, a: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  return `rgb(${clampByte(ar + (br - ar) * t)},${clampByte(ag + (bg - ag) * t)},${clampByte(ab + (bb - ab) * t)})`;
}

function lighten(c: string, t: number): string {
  return mix(c, "#ffffff", t);
}

function darken(c: string, t: number): string {
  return mix(c, "#000000", t);
}

function linear(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

function radial(ctx: Ctx, x: number, y: number, r0: number, r1: number, stops: Array<[number, string]>): CanvasGradient {
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

/** Art is authored in 16 px units; the world grid is 32 px, so every sprite
 *  is rasterised at twice the authoring size. Detail is added in 32 px space
 *  by the makers that care (ground, walls), the rest scales coherently. */
export const ART = 2;

function sprite(f: Factory, w: number, h: number, draw: (ctx: Ctx) => void): Sprite {
  const { canvas, ctx } = f(w * ART, h * ART);
  ctx.save();
  ctx.scale(ART, ART);
  draw(ctx);
  ctx.restore();
  return { canvas, w: w * ART, h: h * ART };
}

function blobPath(ctx: Ctx, cx: number, cy: number, r: number, seed: number, squash = 0.88, rough = 0.14): void {
  const points = 30;
  ctx.beginPath();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * TAU;
    const wobble = 1 + rough * Math.sin(a * 3 + seed) + rough * 0.45 * Math.sin(a * 7 + seed * 1.7);
    const rr = r * wobble;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr * squash;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function makeGround(f: Factory, type: string, seed: number): Sprite[] {
  const out: Sprite[] = [];
  for (let v = 0; v < 4; v++) {
    const s = seed * 977 + v * 131;
    const { canvas, ctx } = f(32, 32);
    ctx.save();
    ctx.scale(2, 2);
    drawGround(ctx, type, s);
    ctx.restore();
    groundDetail(ctx, type, s);
    out.push({ canvas, w: 32, h: 32 });
  }
  return out;
}

/** Second pass at full 32 px resolution: blades, grit, cracks, kerb wear. */
function groundDetail(ctx: Ctx, type: string, seed: number): void {
  const rnd = mulberry32(seed + 7717);
  const spot = (x: number, y: number, rx: number, ry: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rnd() * 3, 0, TAU);
    ctx.fill();
  };
  switch (type) {
    case "grass":
    case "grassDark": {
      const dark = type === "grass" ? "rgba(26,44,24,0.34)" : "rgba(18,32,18,0.4)";
      const lite = type === "grass" ? "rgba(126,163,84,0.34)" : "rgba(96,132,70,0.3)";
      for (let i = 0; i < 46; i++) {
        const x = rnd() * 32;
        const y = rnd() * 32;
        const h = 1.6 + rnd() * 3.4;
        ctx.strokeStyle = rnd() < 0.45 ? lite : dark;
        ctx.lineWidth = rnd() < 0.25 ? 1.1 : 0.65;
        ctx.beginPath();
        ctx.moveTo(x, y + h);
        ctx.quadraticCurveTo(x + (rnd() - 0.5) * 1.6, y + h * 0.5, x + (rnd() - 0.5) * 2.4, y);
        ctx.stroke();
      }
      for (let i = 0; i < 5; i++) spot(rnd() * 32, rnd() * 32, 0.7 + rnd(), 0.5 + rnd() * 0.6, "rgba(58,48,34,0.28)");
      if (rnd() < 0.4) {
        // a bit of litter so fields are not carpets
        const lx = 4 + rnd() * 24;
        const ly = 4 + rnd() * 24;
        ctx.fillStyle = "rgba(168,150,110,0.5)";
        ctx.fillRect(lx, ly, 1.6 + rnd() * 2, 0.9);
      }
      break;
    }
    case "dirt": {
      for (let i = 0; i < 26; i++) spot(rnd() * 32, rnd() * 32, 0.5 + rnd() * 1.6, 0.4 + rnd(), rnd() < 0.5 ? "rgba(150,124,92,0.4)" : "rgba(78,60,42,0.42)");
      for (let i = 0; i < 5; i++) {
        ctx.strokeStyle = "rgba(58,44,30,0.3)";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        const x = rnd() * 32;
        const y = rnd() * 32;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 2 + rnd() * 4, y + (rnd() - 0.5) * 2);
        ctx.stroke();
      }
      break;
    }
    case "road": {
      for (let i = 0; i < 30; i++) spot(rnd() * 32, rnd() * 32, 0.5 + rnd() * 1.4, 0.4 + rnd(), rnd() < 0.5 ? "rgba(118,118,110,0.4)" : "rgba(48,48,45,0.45)");
      ctx.strokeStyle = "rgba(28,28,26,0.4)";
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        let x = rnd() * 32;
        let y = rnd() * 32;
        ctx.moveTo(x, y);
        for (let k = 0; k < 3; k++) {
          x += (rnd() - 0.5) * 7;
          y += (rnd() - 0.5) * 7;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // tar patch
      if (rnd() < 0.35) spot(6 + rnd() * 20, 6 + rnd() * 20, 2.5 + rnd() * 2.5, 1.6 + rnd(), "rgba(38,38,36,0.5)");
      break;
    }
    case "sand": {
      for (let i = 0; i < 34; i++) spot(rnd() * 32, rnd() * 32, 0.4 + rnd() * 1.2, 0.3 + rnd() * 0.8, rnd() < 0.5 ? "rgba(216,198,156,0.42)" : "rgba(150,131,94,0.4)");
      break;
    }
    case "water":
    case "deep": {
      for (let i = 0; i < 4; i++) {
        const y = 4 + i * 7 + rnd() * 2;
        ctx.strokeStyle = type === "water" ? "rgba(178,216,226,0.22)" : "rgba(120,164,178,0.18)";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(2 + rnd() * 6, y);
        ctx.quadraticCurveTo(16, y - 1.6, 30 - rnd() * 6, y);
        ctx.stroke();
      }
      break;
    }
    case "rock":
    case "scree": {
      for (let i = 0; i < 18; i++) {
        const x = rnd() * 30;
        const y = rnd() * 30;
        ctx.fillStyle = rnd() < 0.5 ? "rgba(140,144,152,0.5)" : "rgba(58,60,66,0.5)";
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 1.6 + rnd() * 3, y + 0.4);
        ctx.lineTo(x + 1.2 + rnd() * 2.4, y + 2 + rnd());
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "woodFloor": {
      ctx.strokeStyle = "rgba(46,32,18,0.35)";
      ctx.lineWidth = 0.9;
      for (let i = 1; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(0, i * 4 + 0.5);
        ctx.lineTo(32, i * 4 + 0.5);
        ctx.stroke();
      }
      for (let i = 0; i < 10; i++) {
        ctx.strokeStyle = "rgba(96,68,40,0.28)";
        ctx.lineWidth = 0.6;
        const y = rnd() * 32;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(32, y + (rnd() - 0.5) * 2);
        ctx.stroke();
      }
      break;
    }
    case "concreteFloor":
    case "wallTile": {
      for (let i = 0; i < 12; i++) spot(rnd() * 32, rnd() * 32, 0.6 + rnd() * 1.8, 0.5 + rnd(), rnd() < 0.5 ? "rgba(150,148,140,0.32)" : "rgba(88,86,80,0.34)");
      break;
    }
  }
}

function drawGround(ctx: Ctx, type: string, seed: number): void {
  const rnd = mulberry32(seed);
  switch (type) {
    case "grass": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.grass, 0.07)],
        [1, darken(P.grass, 0.05)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = radial(ctx, 6, 5, 1, 9, [
        [0, rgba(P.leafLight, 0.08)],
        [1, rgba(P.leafLight, 0)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 12; i++) {
        const x = rnd() * 16;
        const y = 2 + rnd() * 13;
        ctx.strokeStyle = rnd() < 0.5 ? rgba(P.leafLight, 0.22) : rgba(P.leafDark, 0.24);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y + 2);
        ctx.quadraticCurveTo(x + 0.8, y + 0.9, x + 1.3, y);
        ctx.stroke();
      }
      break;
    }
    case "grassDark": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.grassDark, 0.06)],
        [1, darken(P.grassDark, 0.06)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 10; i++) {
        const x = rnd() * 16;
        const y = 2 + rnd() * 13;
        ctx.strokeStyle = rnd() < 0.5 ? rgba(P.leaf, 0.25) : rgba(P.leafDark, 0.3);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, y + 2);
        ctx.quadraticCurveTo(x + 0.7, y + 0.9, x + 1.1, y);
        ctx.stroke();
      }
      break;
    }
    case "dirt": {
      ctx.fillStyle = linear(ctx, 0, 0, 16, 16, [
        [0, lighten(P.dirt, 0.06)],
        [1, darken(P.dirt, 0.06)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 7; i++) {
        const x = rnd() * 16;
        const y = rnd() * 16;
        const r = 0.6 + rnd() * 1.4;
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#8a745a" : "#5f4c37", 0.35);
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.7, 0, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "sand": {
      ctx.fillStyle = linear(ctx, 0, 0, 16, 16, [
        [0, lighten(P.sand, 0.07)],
        [1, darken(P.sand, 0.06)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 9; i++) {
        const x = rnd() * 16;
        const y = rnd() * 16;
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#c9b78e" : "#96845f", 0.3);
        ctx.beginPath();
        ctx.ellipse(x, y, 0.6 + rnd(), 0.5 + rnd() * 0.6, 0, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "water": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.water, 0.08)],
        [1, darken(P.water, 0.08)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 3; i++) {
        const y = 3 + i * 4 + rnd() * 2;
        ctx.strokeStyle = rgba("#a8d0da", 0.16);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(1 + rnd() * 3, y);
        ctx.quadraticCurveTo(5, y - 1, 8, y);
        ctx.quadraticCurveTo(11, y + 1, 15 - rnd() * 2, y);
        ctx.stroke();
      }
      break;
    }
    case "deep": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.deep, 0.05)],
        [1, darken(P.deep, 0.08)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 2; i++) {
        const y = 4 + i * 7 + rnd() * 2;
        ctx.strokeStyle = rgba("#6e9aa8", 0.12);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(2, y);
        ctx.quadraticCurveTo(8, y - 1, 14, y);
        ctx.stroke();
      }
      break;
    }
    case "rock": {
      ctx.fillStyle = linear(ctx, 0, 0, 16, 16, [
        [0, lighten(P.rock, 0.07)],
        [1, darken(P.rock, 0.09)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 4; i++) {
        const x = rnd() * 13;
        const y = rnd() * 13;
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#7c7f88" : "#4b4d54", 0.5);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 2 + rnd() * 3, y + 0.5);
        ctx.lineTo(x + 1.5 + rnd() * 2, y + 2.5);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "road": {
      ctx.fillStyle = linear(ctx, 0, 0, 16, 16, [
        [0, lighten(P.road, 0.06)],
        [1, darken(P.road, 0.07)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#5a5a55" : "#3c3c39", 0.4);
        ctx.beginPath();
        ctx.ellipse(rnd() * 16, rnd() * 16, 0.5 + rnd() * 0.8, 0.4 + rnd() * 0.5, 0, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "scree": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.scree, 0.07)],
        [1, darken(P.scree, 0.1)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 10; i++) {
        const x = rnd() * 15;
        const y = rnd() * 15;
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#9a9ca2" : "#56585e", 0.4);
        ctx.beginPath();
        ctx.ellipse(x, y, 0.5 + rnd() * 1.2, 0.4 + rnd() * 0.9, rnd() * 3, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case "woodFloor": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.woodFloor, 0.05)],
        [1, darken(P.woodFloor, 0.08)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      ctx.strokeStyle = rgba("#3f2d1a", 0.4);
      ctx.lineWidth = 0.8;
      for (let i = 1; i < 4; i++) {
        const y = i * 4;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(16, y + 0.5);
        ctx.stroke();
      }
      for (let i = 0; i < 3; i++) {
        const x = (i * 7 + 3) % 16;
        const y = Math.floor(rnd() * 4) * 4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 4);
        ctx.stroke();
      }
      break;
    }
    case "concreteFloor": {
      ctx.fillStyle = linear(ctx, 0, 0, 16, 16, [
        [0, lighten(P.concreteFloor, 0.07)],
        [1, darken(P.concreteFloor, 0.08)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = rgba(rnd() < 0.5 ? "#8d8b84" : "#5c5a55", 0.35);
        ctx.beginPath();
        ctx.ellipse(rnd() * 16, rnd() * 16, 0.4 + rnd() * 0.9, 0.4 + rnd() * 0.7, 0, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = rgba("#4a4843", 0.3);
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(0, 15.5);
      ctx.lineTo(16, 15.5);
      ctx.stroke();
      break;
    }
    case "wallTile": {
      ctx.fillStyle = linear(ctx, 0, 0, 0, 16, [
        [0, lighten(P.wallTile, 0.12)],
        [1, darken(P.wallTile, 0.18)],
      ]);
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = rgba("#2c2a27", 0.45);
      for (let row = 0; row < 4; row++) {
        const y = row * 4;
        const off = row % 2 === 0 ? 0 : 4;
        for (let x = -8; x < 16; x += 8) {
          ctx.fillRect(x + off, y + 3.4, 7, 0.8);
        }
      }
      ctx.fillStyle = rgba("#a09a90", 0.16);
      ctx.fillRect(0, 0, 16, 1);
      break;
    }
  }
}

/** Street furniture: the things that make a town read as lived-in. */
function makeBench(f: Factory, v: number): Sprite {
  const rnd = mulberry32(3300 + v * 19);
  return sprite(f, 26, 17, (ctx) => {
    ctx.fillStyle = "#2f3335";
    for (const x of [4, 20]) {
      ctx.fillRect(x, 8, 2.2, 9);
      ctx.fillRect(x - 1.4, 14.5, 5, 1.6);
    }
    for (let i = 0; i < 3; i++) {
      const y = 7.2 + i * 2.4;
      ctx.fillStyle = i % 2 ? "#6b4a2c" : "#7d5833";
      ctx.beginPath();
      ctx.roundRect(2.5, y, 21, 2.1, 0.7);
      ctx.fill();
      ctx.fillStyle = "rgba(20,14,9,0.3)";
      ctx.fillRect(2.5, y + 1.9, 21, 0.6);
    }
    ctx.fillStyle = "#5f4026";
    ctx.beginPath();
    ctx.roundRect(2.4, 1.2, 21, 1.9, 0.6);
    ctx.roundRect(2.6, 3.7, 21, 1.9, 0.6);
    ctx.fill();
    ctx.fillStyle = "#33383a";
    ctx.fillRect(3.2, 1, 1.6, 7);
    ctx.fillRect(21, 1, 1.6, 7);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = "rgba(140,148,120,0.18)";
      ctx.fillRect(4 + rnd() * 18, 1.5 + rnd() * 8, 1.6, 0.8);
    }
  });
}

function makeBin(f: Factory, v: number): Sprite {
  return sprite(f, 14, 20, (ctx) => {
    ctx.fillStyle = "#3d4642";
    ctx.beginPath();
    ctx.roundRect(2.5, 4, 9, 15, 1.6);
    ctx.fill();
    ctx.fillStyle = "#4d5753";
    ctx.beginPath();
    ctx.roundRect(2.5, 4, 4.2, 15, 1.4);
    ctx.fill();
    ctx.fillStyle = "#2a312e";
    for (const y of [7.5, 11.5, 15.5]) ctx.fillRect(2.4, y, 9.2, 0.9);
    ctx.fillStyle = "#586360";
    ctx.beginPath();
    ctx.ellipse(7, 4, 4.9, 1.7, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#20261f";
    ctx.beginPath();
    ctx.ellipse(7, 3.6, 3.2, 1.1, 0, 0, TAU);
    ctx.fill();
    if (v % 2 === 0) {
      ctx.fillStyle = "rgba(196,186,158,0.7)";
      ctx.fillRect(5, 2.2, 2, 1.6);
      ctx.fillRect(8.4, 2.6, 1.6, 1.2);
    }
  });
}

function makeLamp(f: Factory): Sprite {
  return sprite(f, 12, 46, (ctx) => {
    ctx.fillStyle = "#26292b";
    ctx.beginPath();
    ctx.roundRect(5.1, 10, 1.9, 35, 0.8);
    ctx.fill();
    ctx.fillStyle = "#31353a";
    ctx.beginPath();
    ctx.roundRect(4, 42.4, 4.4, 3.2, 1);
    ctx.fill();
    ctx.fillStyle = "#2b2f32";
    ctx.beginPath();
    ctx.moveTo(4.2, 6.4);
    ctx.lineTo(7.9, 6.4);
    ctx.lineTo(9.2, 9.4);
    ctx.lineTo(3, 9.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f0d79a";
    ctx.beginPath();
    ctx.roundRect(4.2, 7.6, 3.7, 2.2, 0.7);
    ctx.fill();
    ctx.fillStyle = "rgba(255,229,168,0.35)";
    ctx.beginPath();
    ctx.ellipse(6, 8.6, 2.6, 1.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#2b2f32";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(6, 9.6);
    ctx.lineTo(6, 10.6);
    ctx.stroke();
  });
}

function makeCrateStack(f: Factory, v: number): Sprite {
  const rnd = mulberry32(4400 + v * 23);
  return sprite(f, 20, 22, (ctx) => {
    const box = (x: number, y: number, w: number, h: number, tone: string): void => {
      ctx.fillStyle = tone;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 0.8);
      ctx.fill();
      ctx.fillStyle = "rgba(28,20,12,0.35)";
      ctx.fillRect(x, y + h - 1.4, w, 1.4);
      ctx.fillRect(x + w - 1.4, y, 1.4, h);
      ctx.fillStyle = "rgba(228,208,168,0.18)";
      ctx.fillRect(x + 0.8, y + 0.6, w - 1.6, 0.9);
    };
    box(2, 10, 9, 9, "#8a6a44");
    box(10.4, 12, 7.6, 7, "#7a5c38");
    if (v % 2 === 0) box(4.6, 2.4, 8.6, 8.4, "#93714a");
    else box(9.6, 4, 7, 7, "#84643c");
    ctx.strokeStyle = "rgba(46,32,18,0.5)";
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(2, 14.4);
    ctx.lineTo(18, 14.4);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = "rgba(60,50,36,0.5)";
      ctx.fillRect(3 + rnd() * 13, 11 + rnd() * 8, 0.8, 0.8);
    }
  });
}

function makeSign(f: Factory): Sprite {
  return sprite(f, 16, 28, (ctx) => {
    ctx.fillStyle = "#4a3826";
    ctx.fillRect(7, 8, 2, 20);
    ctx.fillStyle = "#6b5133";
    ctx.beginPath();
    ctx.roundRect(1.6, 1.6, 12.8, 8, 1);
    ctx.fill();
    ctx.fillStyle = "#efe6cf";
    ctx.beginPath();
    ctx.roundRect(2.6, 2.6, 10.8, 6, 0.7);
    ctx.fill();
    ctx.fillStyle = "#4a3a26";
    for (let i = 0; i < 3; i++) ctx.fillRect(3.6, 3.8 + i * 1.6, 6.4 - i * 1.2, 0.8);
    ctx.fillStyle = "rgba(30,24,16,0.3)";
    ctx.fillRect(1.6, 8.4, 12.8, 1);
  });
}

function makeHydrant(f: Factory): Sprite {
  return sprite(f, 9, 14, (ctx) => {
    ctx.fillStyle = "#8f3a2c";
    ctx.beginPath();
    ctx.roundRect(2.4, 3.4, 4.2, 9.4, 1.6);
    ctx.fill();
    ctx.fillStyle = "#a8452f";
    ctx.beginPath();
    ctx.arc(4.5, 3.6, 2.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#7a3023";
    ctx.fillRect(0.8, 6.4, 7.4, 1.5);
    ctx.fillStyle = "#c9b06a";
    ctx.fillRect(3.9, 2.2, 1.2, 1.2);
    ctx.fillStyle = "rgba(24,18,14,0.35)";
    ctx.fillRect(2.4, 12.4, 4.2, 1);
  });
}

function makeEdge(f: Factory, type: string, side: number): Sprite {
  const color = P[type as keyof typeof P] ?? P.grass;
  return sprite(f, 16, 16, (ctx) => {
    let g: CanvasGradient;
    if (side === 0) g = linear(ctx, 0, 0, 6, 0, [[0, rgba(color, 0.72)], [1, rgba(color, 0)]]);
    else if (side === 1) g = linear(ctx, 16, 0, 10, 0, [[0, rgba(color, 0.72)], [1, rgba(color, 0)]]);
    else if (side === 2) g = linear(ctx, 0, 0, 0, 6, [[0, rgba(color, 0.72)], [1, rgba(color, 0)]]);
    else g = linear(ctx, 0, 16, 0, 10, [[0, rgba(color, 0.72)], [1, rgba(color, 0)]]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 16);
  });
}

function makeTrees(f: Factory, variant: number): Sprite {
  const rnd = mulberry32(4001 + variant * 71);
  return sprite(f, 36, 44, (ctx) => {
    const cx = 18;
    const trunkTop = 25;

    ctx.fillStyle = linear(ctx, 15, 0, 21, 0, [
      [0, P.trunk],
      [0.45, P.trunkLight],
      [1, P.trunk],
    ]);
    ctx.beginPath();
    ctx.moveTo(cx - 2.2, 42);
    ctx.quadraticCurveTo(cx - 1.6, 33, cx - 2.6, trunkTop);
    ctx.lineTo(cx + 2.6, trunkTop);
    ctx.quadraticCurveTo(cx + 1.6, 33, cx + 2.2, 42);
    ctx.closePath();
    ctx.fill();

    blobPath(ctx, cx + 1, 19, 15.5, 1.3 + variant, 0.86, 0.12);
    ctx.fillStyle = radial(ctx, cx - 3, 14, 2, 19, [
      [0, lighten(P.leaf, 0.1)],
      [0.55, P.leaf],
      [1, P.leafDark],
    ]);
    ctx.fill();

    const puffs: Array<[number, number, number, number]> = [
      [cx - 7, 14, 7.5, 0.5],
      [cx + 6, 13, 7, 0.45],
      [cx - 3, 23, 8, 0.35],
      [cx + 8, 22, 6.5, 0.3],
    ];
    for (const [x, y, r, a] of puffs) {
      ctx.fillStyle = radial(ctx, x, y, 1, r, [
        [0, rgba(P.leafLight, a)],
        [1, rgba(P.leafLight, 0)],
      ]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }

    ctx.strokeStyle = rgba(lighten(P.leafLight, 0.15), 0.28);
    ctx.lineWidth = 0.9;
    blobPath(ctx, cx + 1, 19, 15.5, 1.3 + variant, 0.86, 0.12);
    ctx.stroke();

    for (let i = 0; i < 14; i++) {
      const a = rnd() * TAU;
      const rr = Math.sqrt(rnd()) * 12;
      const x = cx + Math.cos(a) * rr;
      const y = 19 + Math.sin(a) * rr * 0.8;
      ctx.fillStyle = rnd() < 0.55 ? rgba(P.leafLight, 0.28) : rgba(P.leafDark, 0.35);
      ctx.beginPath();
      ctx.arc(x, y, 0.6 + rnd() * 0.7, 0, TAU);
      ctx.fill();
    }
  });
}

function makeRock(f: Factory, variant: number): Sprite {
  const rnd = mulberry32(9100 + variant * 37);
  return sprite(f, 22, 18, (ctx) => {
    blobPath(ctx, 11, 10, 8.5, 2.1 + variant, 0.62, 0.16);
    ctx.fillStyle = linear(ctx, 4, 2, 18, 16, [
      [0, "#7d7f88"],
      [0.5, P.rock],
      [1, "#46484f"],
    ]);
    ctx.fill();
    ctx.strokeStyle = "rgba(30,31,35,0.45)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = rgba("#9a9ca4", 0.45);
    ctx.beginPath();
    ctx.ellipse(9, 6.5, 3.4, 1.7, -0.35, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      const x = 5 + rnd() * 12;
      const y = 8 + rnd() * 6;
      ctx.fillStyle = rgba("#3b3d44", 0.35);
      ctx.beginPath();
      ctx.arc(x, y, 0.6 + rnd() * 0.5, 0, TAU);
      ctx.fill();
    }
  });
}

function makeBush(f: Factory, variant: number): Sprite {
  const rnd = mulberry32(7200 + variant * 53);
  return sprite(f, 24, 18, (ctx) => {
    blobPath(ctx, 12, 10, 9.5, 3.4 + variant, 0.66, 0.2);
    ctx.fillStyle = radial(ctx, 9, 7, 1, 11, [
      [0, lighten(P.leaf, 0.14)],
      [0.6, P.leaf],
      [1, P.leafDark],
    ]);
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      const x = 6 + rnd() * 12;
      const y = 6 + rnd() * 7;
      ctx.fillStyle = rgba(P.leafLight, 0.22 + rnd() * 0.16);
      ctx.beginPath();
      ctx.arc(x, y, 1 + rnd() * 1.6, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = rgba(P.leafDark, 0.4);
    ctx.lineWidth = 0.7;
    blobPath(ctx, 12, 10, 9.5, 3.4 + variant, 0.66, 0.2);
    ctx.stroke();
  });
}

function makeTent(f: Factory): Sprite {
  return sprite(f, 32, 26, (ctx) => {
    ctx.fillStyle = "rgba(10,14,10,0.18)";
    ctx.beginPath();
    ctx.ellipse(16, 23.5, 13, 2.4, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 4, 4, 28, 22, [
      [0, lighten(P.cloth, 0.1)],
      [0.55, P.cloth],
      [1, P.clothDark],
    ]);
    ctx.beginPath();
    ctx.moveTo(16, 3.5);
    ctx.lineTo(29, 22);
    ctx.lineTo(3, 22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(40,34,22,0.55)";
    ctx.beginPath();
    ctx.moveTo(16, 6.5);
    ctx.lineTo(21.5, 22);
    ctx.lineTo(10.5, 22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(30,26,18,0.75)";
    ctx.beginPath();
    ctx.moveTo(16, 8);
    ctx.lineTo(19.5, 22);
    ctx.lineTo(12.5, 22);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgba(lighten(P.cloth, 0.25), 0.6);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(16, 3.5);
    ctx.lineTo(29, 22);
    ctx.stroke();

    ctx.strokeStyle = "rgba(60,48,30,0.7)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, 3.5);
    ctx.lineTo(16, 1.5);
    ctx.stroke();
    ctx.fillStyle = rgba("#a08a62", 0.8);
    ctx.beginPath();
    ctx.arc(16, 1.4, 1, 0, TAU);
    ctx.fill();
  });
}

function makeCrate(f: Factory, variant: number): Sprite {
  return sprite(f, 18, 18, (ctx) => {
    ctx.fillStyle = "rgba(10,14,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(9, 16, 7, 1.6, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 2, 2, 16, 16, [
      [0, lighten(P.wood, 0.1)],
      [1, P.woodDark],
    ]);
    ctx.beginPath();
    ctx.rect(2, 3, 14, 13);
    ctx.fill();

    ctx.strokeStyle = "rgba(45,33,18,0.55)";
    ctx.lineWidth = 0.8;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(2, 3 + i * 4.3);
      ctx.lineTo(16, 3 + i * 4.3);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(60,44,24,0.7)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(2, 3);
    ctx.lineTo(16, 16);
    ctx.stroke();

    ctx.fillStyle = rgba(P.steel, 0.55);
    ctx.fillRect(2, 3, 2, 2);
    ctx.fillRect(14, 3, 2, 2);
    ctx.fillRect(2, 14, 2, 2);
    ctx.fillRect(14, 14, 2, 2);

    if (variant === 1) {
      ctx.fillStyle = "rgba(30,40,26,0.5)";
      ctx.fillRect(5, 6, 8, 6);
    }
  });
}

function makePine(f: Factory, variant: number): Sprite {
  return sprite(f, 36, 48, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(18, 46, 9, 2.4, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 15, 30, 21, 47, [
      [0, P.bark],
      [1, P.barkDark],
    ]);
    ctx.fillRect(15.5, 30, 5, 16);

    for (let layer = 2; layer >= 0; layer--) {
      const top = 4 + layer * 10;
      const bot = 22 + layer * 10;
      const half = 6 + layer * 4.2 + variant * 0.6;
      ctx.beginPath();
      ctx.moveTo(18, top);
      ctx.quadraticCurveTo(18 - half * 0.5, bot - 6, 18 - half, bot);
      ctx.quadraticCurveTo(18, bot + 3, 18 + half, bot);
      ctx.quadraticCurveTo(18 + half * 0.5, bot - 6, 18, top);
      ctx.closePath();
      ctx.fillStyle = linear(ctx, 18 - half, top, 18 + half, bot, [
        [0, lighten(P.pine, 0.12)],
        [0.55, P.pine],
        [1, P.pineDark],
      ]);
      ctx.fill();
      ctx.strokeStyle = rgba(P.pineLight, 0.28);
      ctx.lineWidth = 0.7;
      for (let i = 0; i < 4; i++) {
        const t = 0.32 + i * 0.16;
        const y = top + (bot - top) * t;
        const w = half * t * 0.95;
        ctx.beginPath();
        ctx.moveTo(18 - w, y);
        ctx.lineTo(18, y - 2.2);
        ctx.lineTo(18 + w, y);
        ctx.stroke();
      }
    }
  });
}

function makeDeadTree(f: Factory, variant: number): Sprite {
  return sprite(f, 30, 42, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(15, 40, 7, 2, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 10, 10, 20, 40, [
      [0, P.bark],
      [1, P.barkDark],
    ]);
    ctx.beginPath();
    ctx.moveTo(12, 41);
    ctx.quadraticCurveTo(13, 26, 13, 12);
    ctx.lineTo(17, 12);
    ctx.quadraticCurveTo(16, 28, 18, 41);
    ctx.closePath();
    ctx.fill();

    const branch = (x0: number, y0: number, x1: number, y1: number, w: number): void => {
      ctx.strokeStyle = w > 1.2 ? P.bark : P.barkDark;
      ctx.lineWidth = w;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2 + 1.5, (y0 + y1) / 2 - 2, x1, y1);
      ctx.stroke();
    };
    branch(15, 21, 5, 12, 1.8);
    branch(16, 17, 25 - variant, 8, 1.6);
    branch(14, 27, 7, 21, 1.4);
    branch(5, 12, 2, 6, 0.9);
    branch(24, 9, 27, 3, 0.8);
    branch(7, 21, 4, 16, 0.8);
  });
}

function makeLog(f: Factory, variant: number): Sprite {
  return sprite(f, 30, 16, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(15, 13.5, 12, 2.2, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 0, 4, 0, 13, [
      [0, lighten(P.bark, 0.1)],
      [1, P.barkDark],
    ]);
    roundRect(ctx, 2, 4, 26, 9, 4.5);
    ctx.fill();

    ctx.fillStyle = rgba(P.barkDark, 0.55);
    ctx.beginPath();
    ctx.ellipse(27, 8.5, 2.2, 4.5, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba("#c9b78e", 0.55);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.ellipse(27, 8.5, 1.1, 2.6, 0, 0, TAU);
    ctx.stroke();

    ctx.fillStyle = rgba(P.leaf, 0.5 + variant * 0.12);
    ctx.beginPath();
    ctx.ellipse(9, 6, 3.4, 1.5, -0.2, 0, TAU);
    ctx.fill();
  });
}

function makeReed(f: Factory, variant: number): Sprite {
  const rnd = mulberry32(6600 + variant * 41);
  return sprite(f, 18, 20, (ctx) => {
    for (let i = 0; i < 5; i++) {
      const x0 = 6 + rnd() * 6;
      const tipX = 2 + rnd() * 14;
      const tipY = 2 + rnd() * 5;
      ctx.strokeStyle = i % 2 === 0 ? rgba(P.leaf, 0.85) : rgba(P.hay, 0.8);
      ctx.lineWidth = 0.8 + rnd() * 0.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x0, 19);
      ctx.quadraticCurveTo((x0 + tipX) / 2 + 1, 10, tipX, tipY);
      ctx.stroke();
    }
    ctx.fillStyle = rgba("#6a4a2a", 0.85);
    ctx.beginPath();
    ctx.ellipse(12, 6, 1.1, 2.6, 0.2, 0, TAU);
    ctx.fill();
  });
}

function makeFlower(f: Factory, variant: number): Sprite {
  const colors = ["#e7dfc9", "#e3c35a", "#b183c4"];
  const c = colors[variant % colors.length] as string;
  return sprite(f, 14, 12, (ctx) => {
    ctx.strokeStyle = rgba(P.leaf, 0.8);
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(7, 11);
    ctx.quadraticCurveTo(6, 7, 7, 4);
    ctx.stroke();
    ctx.fillStyle = c;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      ctx.beginPath();
      ctx.arc(7 + Math.cos(a) * 1.5, 4 + Math.sin(a) * 1.5, 1, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = rgba("#d9a13c", 0.95);
    ctx.beginPath();
    ctx.arc(7, 4, 0.9, 0, TAU);
    ctx.fill();
  });
}

function makeHayBale(f: Factory, variant: number): Sprite {
  return sprite(f, 26, 18, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(13, 15.5, 10, 2, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 2, 4, 2, 15, [
      [0, lighten(P.hay, 0.12)],
      [1, P.hayDark],
    ]);
    roundRect(ctx, 2, 4, 22, 11, 3.5);
    ctx.fill();

    ctx.strokeStyle = rgba(P.hayDark, 0.7);
    ctx.lineWidth = 1;
    for (const bx of [7, 13, 19]) {
      ctx.beginPath();
      ctx.moveTo(bx, 4.5);
      ctx.lineTo(bx, 14.5);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba("#d9c084", 0.4);
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 4; i++) {
      const y = 6 + i * 2;
      ctx.beginPath();
      ctx.moveTo(3, y);
      ctx.lineTo(23, y + (variant ? 0.4 : -0.4));
      ctx.stroke();
    }
  });
}

function makeFence(f: Factory, variant: number): Sprite {
  return sprite(f, 22, 20, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.14)";
    ctx.beginPath();
    ctx.ellipse(11, 18, 9, 1.6, 0, 0, TAU);
    ctx.fill();

    const wood = linear(ctx, 0, 0, 0, 20, [
      [0, lighten(P.wood, 0.08)],
      [1, P.woodDark],
    ]);
    ctx.fillStyle = wood;
    ctx.fillRect(3, 3, 2.8, 15);
    ctx.fillRect(16, 5, 2.8, 13);
    ctx.fillStyle = linear(ctx, 0, 8, 0, 12, [
      [0, lighten(P.wood, 0.02)],
      [1, P.woodDark],
    ]);
    ctx.fillRect(1, 7 + variant * 1.5, 20, 2.4);
    ctx.fillRect(1, 12 + variant * 1.5, 20, 2.2);
    ctx.fillStyle = rgba(P.steel, 0.5);
    ctx.fillRect(4, 8, 0.9, 0.9);
    ctx.fillRect(17, 13, 0.9, 0.9);
  });
}

function makeWall(f: Factory, variant: number): Sprite {
  const rnd = mulberry32(8800 + variant * 29);
  return sprite(f, 28, 22, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(14, 20, 12, 2, 0, 0, TAU);
    ctx.fill();

    for (let row = 0; row < 2; row++) {
      const y = 6 + row * 7;
      const off = row === 0 ? 2 : 0;
      for (let i = 0; i < 2; i++) {
        const w = 9 + rnd() * 3;
        const x = 2 + off + i * 12;
        const drop = row === 0 && i === 1 ? rnd() * 3 : 0;
        ctx.fillStyle = linear(ctx, x, y, x, y + 8, [
          [0, lighten(P.stone, 0.1)],
          [1, P.stoneDark],
        ]);
        roundRect(ctx, x, y + drop, w, 7 - drop, 1.6);
        ctx.fill();
        ctx.strokeStyle = rgba("#2c2e33", 0.5);
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }
    ctx.fillStyle = rgba(P.leaf, 0.45);
    ctx.beginPath();
    ctx.ellipse(6, 18.5, 3, 1.2, 0.1, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(19, 19, 2.2, 1, -0.1, 0, TAU);
    ctx.fill();
  });
}

function makeWell(f: Factory): Sprite {
  return sprite(f, 28, 26, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.18)";
    ctx.beginPath();
    ctx.ellipse(14, 23, 11, 2.4, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 3, 12, 25, 22, [
      [0, lighten(P.stone, 0.12)],
      [1, P.stoneDark],
    ]);
    ctx.beginPath();
    ctx.ellipse(14, 17, 10, 6, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#161d1c";
    ctx.beginPath();
    ctx.ellipse(14, 16.5, 6.2, 3.4, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(lighten(P.stone, 0.25), 0.6);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(14, 17, 10, 6, 0, 0, TAU);
    ctx.stroke();

    ctx.fillStyle = linear(ctx, 0, 5, 0, 18, [
      [0, P.wood],
      [1, P.woodDark],
    ]);
    ctx.fillRect(4, 5, 2.4, 12);
    ctx.fillRect(21.6, 5, 2.4, 12);
    ctx.fillRect(4, 6, 20, 2.2);
    ctx.strokeStyle = rgba(P.woodDark, 0.8);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(14, 8);
    ctx.lineTo(14, 13);
    ctx.stroke();
    ctx.fillStyle = rgba(P.steel, 0.6);
    ctx.beginPath();
    ctx.arc(14, 13.5, 1.2, 0, TAU);
    ctx.fill();
  });
}

function makeBarrel(f: Factory, variant: number): Sprite {
  return sprite(f, 18, 22, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(9, 20, 6, 1.6, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 4, 4, 14, 19, [
      [0, lighten(P.rust, 0.15)],
      [0.55, P.rust],
      [1, P.rustDark],
    ]);
    roundRect(ctx, 4, 5, 10, 15, 2.4);
    ctx.fill();

    ctx.fillStyle = rgba(P.rustDark, 0.85);
    ctx.beginPath();
    ctx.ellipse(9, 5.5, 5, 1.7, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(P.metal, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(4, 9);
    ctx.lineTo(14, 9);
    ctx.moveTo(4, 16);
    ctx.lineTo(14, 16);
    ctx.stroke();
    ctx.fillStyle = rgba(lighten(P.rust, 0.35), 0.4);
    ctx.fillRect(5.5, 7, 1.2, 9);
    if (variant === 1) {
      ctx.fillStyle = "rgba(30,40,26,0.5)";
      ctx.beginPath();
      ctx.ellipse(9, 8, 2.5, 1.4, 0, 0, TAU);
      ctx.fill();
    }
  });
}

function makeCar(f: Factory, variant: number): Sprite {
  const body = variant === 0 ? "#7c4a38" : "#3f5560";
  return sprite(f, 48, 28, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.2)";
    ctx.beginPath();
    ctx.ellipse(24, 25, 19, 3, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 0, 12, 0, 25, [
      [0, lighten(body, 0.12)],
      [1, darken(body, 0.3)],
    ]);
    roundRect(ctx, 3, 12, 42, 11, 3.5);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 0, 4, 0, 14, [
      [0, lighten(body, 0.05)],
      [1, darken(body, 0.18)],
    ]);
    ctx.beginPath();
    ctx.moveTo(14, 13);
    ctx.lineTo(18, 5);
    ctx.lineTo(31, 5);
    ctx.lineTo(36, 13);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = linear(ctx, 18, 5, 31, 12, [
      [0, "rgba(150,180,190,0.75)"],
      [1, "rgba(40,60,66,0.9)"],
    ]);
    ctx.beginPath();
    ctx.moveTo(19, 12);
    ctx.lineTo(22, 6.5);
    ctx.lineTo(24.5, 6.5);
    ctx.lineTo(24.5, 12);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(26, 12);
    ctx.lineTo(26, 6.5);
    ctx.lineTo(30, 6.5);
    ctx.lineTo(33, 12);
    ctx.closePath();
    ctx.fill();
    if (variant === 1) {
      ctx.fillStyle = "rgba(20,28,30,0.85)";
      ctx.beginPath();
      ctx.moveTo(26, 12);
      ctx.lineTo(26, 6.5);
      ctx.lineTo(30, 6.5);
      ctx.lineTo(33, 12);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = rgba(P.rustDark, 0.5);
    ctx.beginPath();
    ctx.ellipse(10, 18, 4, 2, 0.2, 0, TAU);
    ctx.fill();

    for (const wx of [12, 36]) {
      ctx.fillStyle = "#1b1e20";
      ctx.beginPath();
      ctx.arc(wx, 23, 4.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#585c5e";
      ctx.beginPath();
      ctx.arc(wx, 23, 1.7, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(230,220,180,0.5)";
    ctx.beginPath();
    ctx.ellipse(43, 15, 1.5, 1.1, 0, 0, TAU);
    ctx.fill();
  });
}

function makeBackpack(f: Factory, variant: number): Sprite {
  return sprite(f, 20, 20, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.16)";
    ctx.beginPath();
    ctx.ellipse(10, 18, 6.5, 1.5, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 4, 4, 14, 17, [
      [0, lighten(P.pack, 0.1)],
      [1, darken(P.pack, 0.22)],
    ]);
    roundRect(ctx, 4, 5, 12, 13, 3.5);
    ctx.fill();

    ctx.fillStyle = darken(P.pack, 0.12);
    roundRect(ctx, 5, 5, 10, 5, 2.4);
    ctx.fill();
    ctx.fillStyle = rgba(lighten(P.pack, 0.2), 0.5);
    ctx.fillRect(7, 12, 6, 1.4);
    ctx.fillStyle = rgba(P.steel, 0.7);
    ctx.fillRect(9, 9.5, 2, 1.6);
    if (variant === 1) {
      ctx.fillStyle = rgba(P.cloth, 0.7);
      ctx.fillRect(5, 14, 10, 2);
    }
  });
}

function makeLocker(f: Factory): Sprite {
  return sprite(f, 20, 26, (ctx) => {
    ctx.fillStyle = "rgba(8,12,10,0.18)";
    ctx.beginPath();
    ctx.ellipse(10, 24, 7, 1.6, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = linear(ctx, 3, 2, 17, 24, [
      [0, lighten(P.metal, 0.12)],
      [1, P.metalDark],
    ]);
    roundRect(ctx, 3, 2, 14, 22, 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(20,24,26,0.6)";
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(10, 3);
    ctx.lineTo(10, 23);
    ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(4.5, 6 + i * 1.6);
      ctx.lineTo(8.5, 6 + i * 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = rgba("#c9c3a8", 0.8);
    ctx.fillRect(12, 12, 1.6, 3);
    ctx.fillStyle = rgba(P.rust, 0.4);
    ctx.beginPath();
    ctx.ellipse(15, 20, 1.6, 2.4, 0.3, 0, TAU);
    ctx.fill();
  });
}

function drawPlayer(ctx: Ctx, dir: number, frame: number): void {
  const step = [0, 1, 0, -1][frame] ?? 0;
  const bob = frame === 1 || frame === 3 ? 0.8 : 0;
  const top = 3 - bob;
  const cx = 8;

  ctx.fillStyle = "rgba(8,12,10,0.22)";
  ctx.beginPath();
  ctx.ellipse(cx, 21, 5, 1.5, 0, 0, TAU);
  ctx.fill();

  const legY = top + 14;
  ctx.fillStyle = linear(ctx, 5, legY, 11, legY + 6, [
    [0, lighten(P.pants, 0.1)],
    [1, darken(P.pants, 0.15)],
  ]);
  ctx.beginPath();
  ctx.rect(5, legY, 2.6, 5 + step);
  ctx.rect(9, legY, 2.6, 5 - step);
  ctx.fill();

  ctx.fillStyle = darken(P.pants, 0.45);
  ctx.fillRect(5, legY + 5 + step, 2.6, 1.4);
  ctx.fillRect(9, legY + 5 - step, 2.6, 1.4);

  if (dir === 1) {
    ctx.fillStyle = linear(ctx, 4, top + 7, 12, top + 15, [
      [0, lighten(P.pack, 0.12)],
      [1, darken(P.pack, 0.16)],
    ]);
    ctx.beginPath();
    ctx.rect(4, top + 7, 8, 7.5);
    ctx.fill();
    ctx.fillStyle = rgba(lighten(P.pack, 0.2), 0.6);
    ctx.fillRect(6, top + 9, 4, 3);
  } else {
    ctx.fillStyle = linear(ctx, 4, top + 7, 12, top + 15, [
      [0, lighten(P.jacket, 0.12)],
      [0.55, P.jacket],
      [1, P.jacketDark],
    ]);
    ctx.beginPath();
    ctx.rect(4, top + 7, 8, 7.5);
    ctx.fill();

    if (dir === 0) {
      ctx.fillStyle = rgba(P.jacketDark, 0.7);
      ctx.fillRect(7, top + 9, 2, 5);
      ctx.fillStyle = rgba(P.pack, 0.85);
      ctx.fillRect(4.6, top + 8, 2, 4);
    } else {
      ctx.fillStyle = rgba(P.pack, 0.9);
      ctx.beginPath();
      ctx.rect(5, top + 7.6, 5, 5.4);
      ctx.fill();
      ctx.fillStyle = rgba(lighten(P.pack, 0.2), 0.6);
      ctx.fillRect(5, top + 7.6, 5, 1);
    }
  }

  ctx.fillStyle = P.jacketDark;
  ctx.fillRect(3.4, top + 8, 1.4, 4.5);
  ctx.fillRect(11.2, top + 8, 1.4, 4.5);
  ctx.fillStyle = P.skin;
  ctx.beginPath();
  ctx.arc(4, top + 13, 0.9, 0, TAU);
  ctx.arc(12, top + 13, 0.9, 0, TAU);
  ctx.fill();

  ctx.fillStyle = linear(ctx, 6, top + 3, 10, top + 8, [
    [0, lighten(P.skin, 0.08)],
    [1, darken(P.skin, 0.1)],
  ]);
  ctx.beginPath();
  ctx.arc(cx, top + 5, 3.4, 0, TAU);
  ctx.fill();

  ctx.fillStyle = P.hair;
  if (dir === 1) {
    ctx.beginPath();
    ctx.arc(cx, top + 4.6, 3.5, 0, TAU);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, top + 4.2, 3.5, Math.PI * 0.98, Math.PI * 2.02);
    ctx.fill();
    ctx.fillRect(cx - 3.5, top + 3.6, 1, 3.2);
    ctx.fillRect(cx + 2.5, top + 3.6, 1, 3.2);
  }

  if (dir === 0) {
    ctx.fillStyle = "#2a2018";
    ctx.beginPath();
    ctx.arc(cx - 1.3, top + 6, 0.45, 0, TAU);
    ctx.arc(cx + 1.3, top + 6, 0.45, 0, TAU);
    ctx.fill();
  } else if (dir === 2) {
    ctx.fillStyle = "#2a2018";
    ctx.beginPath();
    ctx.arc(cx + 1.2, top + 6, 0.45, 0, TAU);
    ctx.fill();
  } else if (dir === 3) {
    ctx.fillStyle = "#2a2018";
    ctx.beginPath();
    ctx.arc(cx - 1.2, top + 6, 0.45, 0, TAU);
    ctx.fill();
  }
}

function buildPlayer(f: Factory): Sprite[][] {
  const dirs: Sprite[][] = [];
  for (let dir = 0; dir < 4; dir++) {
    const frames: Sprite[] = [];
    for (let fr = 0; fr < 4; fr++) {
      frames.push(sprite(f, 16, 22, (ctx) => drawPlayer(ctx, dir, fr)));
    }
    if (dir === 3) {
      const mirrored: Sprite[] = [];
      for (let fr = 0; fr < 4; fr++) {
        const src = frames[fr] as Sprite;
        mirrored.push(
          sprite(f, 16, 22, (ctx) => {
            ctx.save();
            ctx.translate(16, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(src.canvas, 0, 0, 16, 22);
            ctx.restore();
          }),
        );
      }
      dirs.push(mirrored);
    } else {
      dirs.push(frames);
    }
  }
  return dirs;
}


function drawZombie(ctx: Ctx, dir: number, frame: number, runner: boolean): void {
  const step = [0, 1, 0, -1][frame] ?? 0;
  const bob = frame === 1 || frame === 3 ? 0.7 : 0;
  const top = 4 - bob;
  const cx = 8;
  const skin = runner ? "#a89480" : "#9fb18b";
  const skinDark = runner ? "#7d6a58" : "#75876a";
  const cloth = runner ? "#6c3a31" : "#4c5748";
  const clothDark = runner ? "#4a2621" : "#343d33";
  const blood = runner ? "#8e2a22" : "#712420";

  ctx.fillStyle = "rgba(8,12,10,0.24)";
  ctx.beginPath();
  ctx.ellipse(cx, 21, 5, 1.5, 0, 0, TAU);
  ctx.fill();

  const legY = top + 14;
  ctx.fillStyle = linear(ctx, 5, legY, 11, legY + 6, [
    [0, lighten(clothDark, 0.08)],
    [1, darken(clothDark, 0.25)],
  ]);
  ctx.beginPath();
  ctx.rect(5, legY, 2.5, 5 + step);
  ctx.rect(9, legY, 2.5, 5 - step);
  ctx.fill();
  ctx.fillStyle = skinDark;
  ctx.fillRect(5, legY + 4.8 + step, 2.5, 1.6);
  ctx.fillRect(9, legY + 4.8 - step, 2.5, 1.6);

  if (dir === 1) {
    ctx.fillStyle = linear(ctx, 4, top + 6, 12, top + 15, [
      [0, lighten(cloth, 0.1)],
      [1, darken(cloth, 0.3)],
    ]);
    ctx.beginPath();
    ctx.rect(4, top + 6.5, 8, 8);
    ctx.fill();
    ctx.fillStyle = rgba(blood, 0.75);
    ctx.beginPath();
    ctx.ellipse(7.5, top + 11, 2.6, 1.7, 0.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(skin, 0.5);
    ctx.fillRect(5, top + 12, 4, 1.2);
  } else {
    ctx.fillStyle = linear(ctx, 3.6, top + 6, 12, top + 15, [
      [0, lighten(cloth, 0.14)],
      [0.5, cloth],
      [1, clothDark],
    ]);
    ctx.beginPath();
    ctx.rect(3.8, top + 6.5, 8.4, 8);
    ctx.fill();

    ctx.fillStyle = rgba(blood, 0.82);
    ctx.beginPath();
    ctx.ellipse(6.2, top + 10.4, 1.8, 1.3, 0.5, 0, TAU);
    ctx.ellipse(9.9, top + 8.7, 1.1, 0.9, -0.4, 0, TAU);
    ctx.fill();

    ctx.fillStyle = rgba(skin, 0.75);
    ctx.beginPath();
    ctx.moveTo(8.2, top + 13.4);
    ctx.lineTo(11.6, top + 12.2);
    ctx.lineTo(11.8, top + 14.4);
    ctx.lineTo(8.6, top + 14.6);
    ctx.closePath();
    ctx.fill();

    const hanging = runner ? 1.4 : 0.6;
    ctx.fillStyle = linear(ctx, 3, top + 7, 5, top + 15, [
      [0, lighten(cloth, 0.05)],
      [1, darken(cloth, 0.2)],
    ]);
    ctx.beginPath();
    ctx.rect(2.8, top + 7.2, 2, 7 + hanging - step * 0.6);
    ctx.fill();
    ctx.beginPath();
    ctx.rect(13.2, top + 7.2, 2, 7 + hanging + step * 0.6);
    ctx.fill();
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(3.8, top + 14.6 + hanging - step * 0.6, 1.05, 0, TAU);
    ctx.arc(14.2, top + 14.6 + hanging + step * 0.6, 1.05, 0, TAU);
    ctx.fill();

    if (dir === 2 || dir === 3) {
      const side = dir === 2 ? 1 : -1;
      ctx.fillStyle = linear(ctx, cx + side * 3, top + 8, cx + side * 10, top + 10, [
        [0, cloth],
        [1, clothDark],
      ]);
      ctx.beginPath();
      ctx.rect(side > 0 ? 11.4 : 2.2, top + 8.6, 4.4, 1.9);
      ctx.fill();
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(cx + side * 8.2, top + 9.5, 1.15, 0, TAU);
      ctx.fill();
    }
  }

  ctx.fillStyle = skinDark;
  ctx.beginPath();
  ctx.arc(cx - 1.4, top + 4.4, 3.7, 0, TAU);
  ctx.fill();
  ctx.fillStyle = linear(ctx, 5, top + 1, 11, top + 8, [
    [0, lighten(skin, 0.12)],
    [1, darken(skin, 0.12)],
  ]);
  ctx.beginPath();
  ctx.ellipse(cx + 0.4, top + 4.4, 3.5, 3.3, 0.12, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = "rgba(30,36,28,0.55)";
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - 1.2, top + 1.6);
  ctx.lineTo(cx - 0.2, top + 3.1);
  ctx.moveTo(cx + 1.9, top + 1.8);
  ctx.lineTo(cx + 0.8, top + 3);
  ctx.stroke();

  ctx.fillStyle = "#2a1a16";
  if (dir === 0) {
    ctx.beginPath();
    ctx.arc(cx - 0.8, top + 4.9, 0.5, 0, TAU);
    ctx.arc(cx + 1.7, top + 4.9, 0.5, 0, TAU);
    ctx.fill();
    ctx.fillRect(cx - 0.4, top + 6.4, 2.2, 0.7);
    ctx.fillStyle = "#d8d2bd";
    ctx.fillRect(cx + 0.1, top + 6.4, 0.5, 0.6);
  } else if (dir === 2) {
    ctx.beginPath();
    ctx.arc(cx + 2.1, top + 4.9, 0.5, 0, TAU);
    ctx.fill();
    ctx.fillRect(cx + 1.2, top + 6.4, 1.4, 0.7);
  } else if (dir === 3) {
    ctx.beginPath();
    ctx.arc(cx - 1.4, top + 4.9, 0.5, 0, TAU);
    ctx.fill();
    ctx.fillRect(cx - 2.2, top + 6.4, 1.4, 0.7);
  }

  if (runner) {
    ctx.fillStyle = rgba(blood, 0.7);
    ctx.beginPath();
    ctx.ellipse(cx + 2.6, top + 2.2, 1.5, 0.9, 0.5, 0, TAU);
    ctx.fill();
  }
}

function buildZombie(f: Factory, runner: boolean): Sprite[][] {
  const dirs: Sprite[][] = [];
  for (let dir = 0; dir < 4; dir++) {
    const frames: Sprite[] = [];
    for (let fr = 0; fr < 4; fr++) {
      frames.push(sprite(f, 18, 23, (ctx) => drawZombie(ctx, dir, fr, runner)));
    }
    if (dir === 3) {
      const mirrored: Sprite[] = [];
      for (let fr = 0; fr < 4; fr++) {
        const src = frames[fr] as Sprite;
        mirrored.push(
          sprite(f, 18, 23, (ctx) => {
            ctx.save();
            ctx.translate(18, 0);
            ctx.scale(-1, 1);
            ctx.drawImage(src.canvas, 0, 0, 18, 23);
            ctx.restore();
          }),
        );
      }
      dirs.push(mirrored);
    } else {
      dirs.push(frames);
    }
  }
  return dirs;
}

function makeCorpse(f: Factory): Sprite {
  return sprite(f, 30, 16, (ctx) => {
    ctx.fillStyle = "rgba(74,18,16,0.5)";
    ctx.beginPath();
    ctx.ellipse(15, 12, 12, 3.4, 0.08, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(58,16,14,0.55)";
    ctx.beginPath();
    ctx.ellipse(18, 12.4, 7, 2.2, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(15, 9);
    ctx.rotate(-0.08);
    ctx.fillStyle = "#3b4239";
    ctx.beginPath();
    ctx.ellipse(0, 1.5, 7.5, 3.2, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#4b5544";
    ctx.beginPath();
    ctx.ellipse(-0.5, 0.6, 5.6, 2.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(120,35,30,0.7)";
    ctx.beginPath();
    ctx.ellipse(1.2, 1.2, 2.6, 1.2, 0.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#8f9c7c";
    ctx.beginPath();
    ctx.arc(7.2, 0.2, 2.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#77855f";
    ctx.beginPath();
    ctx.arc(7.8, -0.3, 2.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#31382c";
    ctx.fillRect(7.4, 0.4, 1.6, 0.6);
    ctx.fillStyle = "#8f9c7c";
    ctx.beginPath();
    ctx.ellipse(-6.4, 2.6, 2.2, 1.1, 0.5, 0, TAU);
    ctx.ellipse(-4.6, 3.4, 2.4, 1, 0.9, 0, TAU);
    ctx.fill();
    ctx.restore();
  });
}

function makeShadow(f: Factory): Sprite {
  return sprite(f, 48, 24, (ctx) => {
    ctx.save();
    ctx.translate(24, 12);
    ctx.scale(1, 0.42);
    ctx.fillStyle = radial(ctx, 0, 0, 1, 22, [
      [0, "rgba(8,12,10,0.42)"],
      [0.55, "rgba(8,12,10,0.26)"],
      [1, "rgba(8,12,10,0)"],
    ]);
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, TAU);
    ctx.fill();
    ctx.restore();
  });
}

function makeItemIcon(f: Factory, id: string, kind: ItemKind): Sprite {
  return sprite(f, 22, 22, (ctx) => {
    ctx.translate(11, 11);
    const steel = "#9aa0a4";
    const dark = "#3d4347";
    const wood = "#8a6440";
    const red = "#b64f45";
    const blue = "#5f9fb8";
    const green = "#7fae62";

    switch (id) {
      case "pistol":
      case "smg":
      case "rifle":
      case "carbine":
      case "shotgun": {
        ctx.fillStyle = dark;
        ctx.fillRect(-9, -2, 17, 4);
        ctx.fillStyle = steel;
        ctx.fillRect(-7, -3, id === "pistol" ? 9 : 15, 3);
        ctx.fillStyle = "#6b4d31";
        ctx.save();
        ctx.translate(id === "pistol" ? -1 : 2, 2);
        ctx.rotate(0.22);
        ctx.fillRect(-2, 0, 4, 7);
        ctx.restore();
        if (id === "rifle") {
          ctx.fillStyle = "#5c432b";
          ctx.fillRect(-9, 0, 4, 3);
        }
        break;
      }
      case "waterBottle":
      case "soda": {
        ctx.fillStyle = blue;
        ctx.fillRect(-5, -7, 10, 15);
        ctx.fillStyle = "#83bdd0";
        ctx.fillRect(-4, -4, 3, 10);
        ctx.fillStyle = "#d7e6e8";
        ctx.fillRect(-3, -10, 6, 3);
        if (id === "soda") {
          ctx.fillStyle = red;
          ctx.fillRect(-5, -2, 10, 4);
        }
        break;
      }
      case "berries": {
        ctx.fillStyle = "#5c7e3e";
        ctx.beginPath();
        ctx.ellipse(1, -7, 5, 2.5, -0.35, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#b6404b";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(-5 + i * 5, 2 + (i % 2) * 2, 3.2, 0, TAU);
          ctx.fill();
        }
        break;
      }
      case "rawMeat":
      case "cookedMeat":
      case "driedMeat": {
        ctx.fillStyle = id === "rawMeat" ? "#b8695f" : "#8b5a35";
        ctx.beginPath();
        ctx.ellipse(0, 0, 7, 5, 0.25, 0, TAU);
        ctx.fill();
        ctx.fillStyle = id === "rawMeat" ? "#d59a8b" : "#b98554";
        ctx.beginPath();
        ctx.ellipse(-1, -1, 3, 2, 0.25, 0, TAU);
        ctx.fill();
        if (id !== "rawMeat") {
          ctx.strokeStyle = "#5e3b22";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(-5, 2);
          ctx.lineTo(4, -2);
          ctx.stroke();
        }
        break;
      }
      case "cannedBeans":
      case "energyBar": {
        if (id === "cannedBeans") {
          ctx.fillStyle = steel;
          ctx.fillRect(-6, -7, 12, 14);
          ctx.fillStyle = red;
          ctx.fillRect(-6, -2, 12, 5);
          ctx.fillStyle = "#e5d7b8";
          ctx.fillRect(-5, -5, 2, 9);
        } else {
          ctx.fillStyle = "#c9a24f";
          ctx.fillRect(-7, -5, 14, 10);
          ctx.fillStyle = "#6b4d31";
          ctx.fillRect(-7, -1, 14, 2);
        }
        break;
      }
      case "bandage":
      case "painkillers":
      case "antibiotics": {
        ctx.fillStyle = "#ddd4c0";
        ctx.fillRect(-7, -6, 14, 12);
        ctx.fillStyle = id === "bandage" ? red : green;
        if (id === "bandage") {
          ctx.fillRect(-1, -4, 2, 8);
          ctx.fillRect(-4, -1, 8, 2);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, 4, 0, TAU);
          ctx.fill();
          ctx.fillStyle = "#f2ecdd";
          ctx.fillRect(-1, -3, 2, 6);
        }
        break;
      }
      case "pistolAmmo":
      case "rifleAmmo":
      case "shells": {
        ctx.fillStyle = "#b0a26a";
        for (let i = 0; i < 3; i++) {
          const x = -6 + i * 5;
          ctx.fillRect(x, -2, 3, 7);
          ctx.beginPath();
          ctx.arc(x + 1.5, -3, 1.8, 0, TAU);
          ctx.fill();
        }
        break;
      }
      case "knife": {
        ctx.fillStyle = "#c7cdd0";
        ctx.beginPath();
        ctx.moveTo(-8, 4);
        ctx.lineTo(3, -7);
        ctx.lineTo(6, -4);
        ctx.lineTo(-5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#6b4d31";
        ctx.fillRect(-8, 3, 5, 5);
        break;
      }
      case "flashlight": {
        ctx.fillStyle = steel;
        ctx.fillRect(-8, -4, 13, 8);
        ctx.fillStyle = "#d9d19b";
        ctx.fillRect(5, -5, 4, 10);
        ctx.fillStyle = "#f5e7a8";
        ctx.beginPath();
        ctx.arc(10, 0, 3, 0, TAU);
        ctx.fill();
        break;
      }
      case "lighter": {
        ctx.fillStyle = "#5a6064";
        ctx.fillRect(-4, -3, 8, 10);
        ctx.fillStyle = "#c9a24f";
        ctx.fillRect(-2, -5, 4, 3);
        ctx.fillStyle = "#e08a3c";
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.quadraticCurveTo(4, -5, 0, -3);
        ctx.quadraticCurveTo(-4, -5, 0, -10);
        ctx.fill();
        break;
      }
      case "scope":
      case "suppressor":
      case "extMag": {
        ctx.fillStyle = dark;
        if (id === "extMag") {
          ctx.beginPath();
          ctx.roundRect(-4, -7, 9, 15, 3);
          ctx.fill();
          ctx.fillStyle = steel;
          ctx.fillRect(-3, -5, 2, 9);
        } else {
          ctx.fillRect(-9, -3, 18, 6);
          ctx.fillStyle = steel;
          ctx.fillRect(-7, -2, 14, 2);
          if (id === "scope") {
            ctx.fillStyle = "#9ed0dd";
            ctx.beginPath();
            ctx.arc(7, 0, 4, 0, TAU);
            ctx.fill();
          } else {
            ctx.fillStyle = "#6b7175";
            for (let i = -5; i <= 5; i += 4) ctx.fillRect(i, -4, 1, 8);
          }
        }
        break;
      }
      case "scrap": {
        ctx.strokeStyle = "#aeb3b3";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const r = i % 2 === 0 ? 8 : 5;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = "#6e7476";
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, TAU);
        ctx.fill();
        break;
      }
      case "cloth": {
        ctx.fillStyle = "#8d7c5d";
        ctx.fillRect(-7, -5, 14, 10);
        ctx.fillStyle = "#a89876";
        ctx.fillRect(-5, -3, 10, 4);
        ctx.fillStyle = "#67573f";
        ctx.fillRect(-1, -5, 2, 10);
        break;
      }
      case "wood": {
        ctx.fillStyle = wood;
        ctx.save();
        ctx.rotate(-0.35);
        ctx.fillRect(-8, -2, 16, 5);
        ctx.fillStyle = "#5e4428";
        ctx.beginPath();
        ctx.ellipse(8, 0.5, 2, 2.5, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
        break;
      }
      case "fuel": {
        ctx.fillStyle = red;
        ctx.fillRect(-6, -6, 12, 14);
        ctx.fillStyle = "#d9d4c3";
        ctx.fillRect(-3, -8, 5, 3);
        ctx.fillStyle = "#7e342f";
        ctx.fillRect(-1, -3, 2, 6);
        break;
      }
      case "radio": {
        ctx.fillStyle = "#4c5558";
        ctx.fillRect(-7, -4, 14, 11);
        ctx.fillStyle = "#27302b";
        ctx.fillRect(-5, -2, 6, 6);
        ctx.fillStyle = "#c9a24f";
        ctx.beginPath();
        ctx.arc(5, 1, 2, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = steel;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(5, -4);
        ctx.lineTo(8, -9);
        ctx.stroke();
        break;
      }
      case "keycard": {
        ctx.fillStyle = "#c9b775";
        ctx.fillRect(-7, -5, 14, 10);
        ctx.fillStyle = "#6a5c36";
        ctx.fillRect(-7, -2, 14, 3);
        ctx.fillStyle = "#f0e6be";
        ctx.fillRect(-4, 2, 4, 2);
        break;
      }
      default: {
        if (kind === "weapon") {
          ctx.fillStyle = dark;
          ctx.fillRect(-8, -2, 16, 4);
          ctx.fillStyle = steel;
          ctx.fillRect(-6, -3, 12, 2);
        } else if (kind === "water") {
          ctx.fillStyle = blue;
          ctx.fillRect(-4, -6, 8, 13);
        } else if (kind === "food") {
          ctx.fillStyle = "#c9a24f";
          ctx.fillRect(-6, -5, 12, 10);
        } else if (kind === "med") {
          ctx.fillStyle = "#ddd4c0";
          ctx.fillRect(-6, -6, 12, 12);
          ctx.fillStyle = red;
          ctx.fillRect(-1, -4, 2, 8);
          ctx.fillRect(-4, -1, 8, 2);
        } else if (kind === "ammo") {
          ctx.fillStyle = "#b0a26a";
          for (let i = 0; i < 3; i++) ctx.fillRect(-5 + i * 4, -2, 3, 7);
        } else if (kind === "rare") {
          ctx.fillStyle = "#c8a6d8";
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.lineTo(7, 0);
          ctx.lineTo(0, 8);
          ctx.lineTo(-7, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = "#9c8b71";
          ctx.fillRect(-7, -5, 14, 10);
        }
      }
    }
  });
}

export interface Art {
  ground: Sprite[][];
  trees: Sprite[];
  pines: Sprite[];
  rocks: Sprite[];
  bushes: Sprite[];
  deadTrees: Sprite[];
  logs: Sprite[];
  reeds: Sprite[];
  flowers: Sprite[];
  hayBales: Sprite[];
  fences: Sprite[];
  walls: Sprite[];
  wells: Sprite[];
  benches: Sprite[];
  bins: Sprite[];
  lamps: Sprite[];
  crateStacks: Sprite[];
  signs: Sprite[];
  hydrants: Sprite[];
  tent: Sprite;
  crates: Sprite[];
  barrels: Sprite[];
  cars: Sprite[];
  backpacks: Sprite[];
  lockers: Sprite[];
  player: Sprite[][];
  playerArmed: Record<WeaponLook, Sprite[][]>;
  zombie: Sprite[][];
  runner: Sprite[][];
  bandit: Sprite[][];
  decals: Sprite[];
  corpse: Sprite;
  shadow: Sprite;
  edge: Sprite[][];
  itemIcons: Record<string, Sprite>;
  itemIconsByKind: Record<ItemKind, Sprite>;
}

const TYPES = [
  "grass",
  "grassDark",
  "dirt",
  "sand",
  "water",
  "deep",
  "rock",
  "road",
  "scree",
  "woodFloor",
  "concreteFloor",
  "wallTile",
];


function makeDecals(f: Factory): Sprite[] {
  const out: Sprite[] = [];
  for (let v = 0; v < 12; v++) {
    out.push(
      sprite(f, 16, 16, (ctx) => {
        const rnd = mulberry32(9001 + v * 271);
        const kind = v % 6;
        if (kind === 0) {
          for (let i = 0; i < 5; i++) {
            const x = 3 + rnd() * 10;
            const y = 5 + rnd() * 8;
            ctx.strokeStyle = rnd() < 0.5 ? "rgba(58,80,44,0.38)" : "rgba(96,124,68,0.32)";
            ctx.lineWidth = 0.7;
            ctx.beginPath();
            ctx.moveTo(x, y + 2.4);
            ctx.quadraticCurveTo(x + 0.9, y + 0.8, x + 1.5, y);
            ctx.stroke();
          }
        } else if (kind === 1) {
          for (let i = 0; i < 4; i++) {
            const x = 4 + rnd() * 9;
            const y = 5 + rnd() * 8;
            ctx.fillStyle = rnd() < 0.5 ? "rgba(96,92,84,0.42)" : "rgba(140,136,124,0.34)";
            ctx.beginPath();
            ctx.ellipse(x, y, 0.9 + rnd() * 0.8, 0.6 + rnd() * 0.5, rnd() * 3, 0, TAU);
            ctx.fill();
          }
        } else if (kind === 2) {
          for (let i = 0; i < 3; i++) {
            const x = 3 + rnd() * 10;
            const y = 4 + rnd() * 9;
            ctx.fillStyle = rnd() < 0.4 ? "rgba(150,108,54,0.4)" : "rgba(110,78,40,0.36)";
            ctx.beginPath();
            ctx.ellipse(x, y, 1.5, 0.9, rnd() * 3, 0, TAU);
            ctx.fill();
          }
        } else if (kind === 3) {
          ctx.strokeStyle = "rgba(38,34,28,0.3)";
          ctx.lineWidth = 0.65;
          let x = 4 + rnd() * 4;
          let y = 6 + rnd() * 3;
          ctx.beginPath();
          ctx.moveTo(x, y);
          for (let i = 0; i < 4; i++) {
            x += 1.4 + rnd() * 1.6;
            y += (rnd() - 0.5) * 2.6;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        } else if (kind === 4) {
          ctx.strokeStyle = "rgba(74,58,38,0.4)";
          ctx.lineWidth = 0.8;
          const x = 4 + rnd() * 8;
          const y = 6 + rnd() * 7;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + 2, y - 1.2, x + 4.2, y + 0.3);
          ctx.stroke();
          ctx.strokeStyle = "rgba(74,58,38,0.28)";
          ctx.beginPath();
          ctx.moveTo(x + 2.2, y - 0.2);
          ctx.lineTo(x + 3, y + 1.4);
          ctx.stroke();
        } else {
          ctx.fillStyle = "rgba(24,26,22,0.22)";
          ctx.beginPath();
          ctx.ellipse(8, 9, 3.6, 2.6, 0.6, 0, TAU);
          ctx.fill();
          ctx.fillStyle = "rgba(32,34,30,0.2)";
          ctx.beginPath();
          ctx.ellipse(9.6, 8.2, 2.2, 1.7, 0.6, 0, TAU);
          ctx.fill();
        }
      }),
    );
  }
  return out;
}

export function buildArt(f: Factory): Art {
  const edge: Sprite[][] = TYPES.map((t) => [0, 1, 2, 3].map((side) => makeEdge(f, t, side)));
  const playerArmed = buildPlayerFigures(f);
  return {
    ground: [
      makeGround(f, "grass", 1),
      makeGround(f, "grassDark", 2),
      makeGround(f, "dirt", 3),
      makeGround(f, "sand", 4),
      makeGround(f, "water", 5),
      makeGround(f, "deep", 6),
      makeGround(f, "rock", 7),
      makeGround(f, "road", 8),
      makeGround(f, "scree", 9),
      makeGround(f, "woodFloor", 10),
      makeGround(f, "concreteFloor", 11),
      makeGround(f, "wallTile", 12),
    ],
    trees: [makeTrees(f, 0), makeTrees(f, 1), makeTrees(f, 2)],
    pines: [makePine(f, 0), makePine(f, 1), makePine(f, 2)],
    rocks: [makeRock(f, 0), makeRock(f, 1)],
    bushes: [makeBush(f, 0), makeBush(f, 1)],
    deadTrees: [makeDeadTree(f, 0), makeDeadTree(f, 1)],
    logs: [makeLog(f, 0), makeLog(f, 1)],
    reeds: [makeReed(f, 0), makeReed(f, 1), makeReed(f, 2)],
    flowers: [makeFlower(f, 0), makeFlower(f, 1), makeFlower(f, 2)],
    hayBales: [makeHayBale(f, 0), makeHayBale(f, 1)],
    fences: [makeFence(f, 0), makeFence(f, 1)],
    walls: [makeWall(f, 0), makeWall(f, 1)],
    wells: [makeWell(f)],
    benches: [makeBench(f, 0), makeBench(f, 1)],
    bins: [makeBin(f, 0), makeBin(f, 1)],
    lamps: [makeLamp(f)],
    crateStacks: [makeCrateStack(f, 0), makeCrateStack(f, 1)],
    signs: [makeSign(f)],
    hydrants: [makeHydrant(f)],
    tent: makeTent(f),
    crates: [makeCrate(f, 0), makeCrate(f, 1)],
    barrels: [makeBarrel(f, 0), makeBarrel(f, 1)],
    cars: [makeCar(f, 0), makeCar(f, 1)],
    backpacks: [makeBackpack(f, 0), makeBackpack(f, 1)],
    lockers: [makeLocker(f)],
    player: playerArmed.none,
    playerArmed,
    zombie: buildZombieFigures(f, "walker"),
    runner: buildZombieFigures(f, "runner"),
    bandit: buildZombieFigures(f, "bandit"),
    decals: makeDecals(f),
    corpse: makeCorpse(f),
    shadow: makeShadow(f),
    edge,
    itemIcons: Object.fromEntries(Object.values(ITEMS).map((item) => [item.id, makeItemIcon(f, item.id, item.kind)])),
    itemIconsByKind: {
      food: makeItemIcon(f, "cannedBeans", "food"),
      water: makeItemIcon(f, "waterBottle", "water"),
      med: makeItemIcon(f, "bandage", "med"),
      ammo: makeItemIcon(f, "pistolAmmo", "ammo"),
      tool: makeItemIcon(f, "knife", "tool"),
      material: makeItemIcon(f, "scrap", "material"),
      rare: makeItemIcon(f, "radio", "rare"),
      weapon: makeItemIcon(f, "pistol", "weapon"),
    },
  };
}

export { P as PALETTE };
