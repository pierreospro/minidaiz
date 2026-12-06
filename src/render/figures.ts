import type { Ctx, Factory, Sprite } from "./art";

const TAU = Math.PI * 2;
const SCALE = 4;
export const FIG_W = 26;
export const FIG_H = 34;

export type WeaponLook = "none" | "pistol" | "long";
export type FigureKind = "player" | "walker" | "runner" | "bandit";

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

function limb(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, width: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
}

interface Look {
  skin: string;
  hair: string;
  top: string;
  topShade: string;
  pants: string;
  pantsShade: string;
  shoes: string;
  pack: string | null;
  blood: number;
  bandana: string | null;
  gaunt: boolean;
}

const PLAYER: Look = {
  skin: "#d7a276",
  hair: "#3a2a20",
  top: "#b9652f",
  topShade: "#7d3f1a",
  pants: "#3a4653",
  pantsShade: "#242c36",
  shoes: "#2b2622",
  pack: "#63734a",
  blood: 0,
  bandana: null,
  gaunt: false,
};

const WALKER: Look = {
  skin: "#9aab8d",
  hair: "#2f2a22",
  top: "#556052",
  topShade: "#343d34",
  pants: "#41463f",
  pantsShade: "#282c27",
  shoes: "#262420",
  pack: null,
  blood: 0.8,
  bandana: null,
  gaunt: true,
};

const RUNNER: Look = {
  skin: "#b3a18c",
  hair: "#241d18",
  top: "#6a3a30",
  topShade: "#43211a",
  pants: "#33322c",
  pantsShade: "#1e1d19",
  shoes: "#231f1b",
  pack: null,
  blood: 1,
  bandana: null,
  gaunt: true,
};

const BANDIT: Look = {
  skin: "#c79a76",
  hair: "#2a211a",
  top: "#4e5a49",
  topShade: "#30382c",
  pants: "#3b3a30",
  pantsShade: "#23231c",
  shoes: "#241f1a",
  pack: "#5a4a34",
  blood: 0.25,
  bandana: "#a63f36",
  gaunt: false,
};

function lookFor(kind: FigureKind): Look {
  if (kind === "walker") return WALKER;
  if (kind === "runner") return RUNNER;
  if (kind === "bandit") return BANDIT;
  return PLAYER;
}

function drawGun(ctx: Ctx, kind: WeaponLook, dir: number, hx: number, hy: number): void {
  if (kind === "none") return;
  ctx.save();
  ctx.translate(hx, hy);
  if (dir === 0) {
    if (kind === "long") {
      ctx.rotate(-0.16);
      ctx.fillStyle = "#2a2724";
      roundRect(ctx, -8, -1.4, 17, 2.4, 1);
      ctx.fill();
      ctx.fillStyle = "#4a3b2a";
      roundRect(ctx, -1, -0.6, 5, 3.6, 1);
      ctx.fill();
      ctx.fillStyle = "#191716";
      ctx.fillRect(-10, -1.8, 3.5, 1.6);
      ctx.fillStyle = "#6b7276";
      ctx.fillRect(7.4, -1.1, 3.4, 1);
    } else {
      ctx.fillStyle = "#232020";
      roundRect(ctx, -1.6, -2, 6.4, 2.6, 1);
      ctx.fill();
      ctx.fillStyle = "#3d3a35";
      roundRect(ctx, -1.2, -0.2, 2.6, 3.6, 1);
      ctx.fill();
      ctx.fillStyle = "#6b7276";
      ctx.fillRect(4.4, -1.4, 1.6, 1);
    }
  } else if (dir === 2) {
    const long = kind === "long";
    ctx.rotate(long ? -0.04 : 0.06);
    ctx.fillStyle = long ? "#2a2724" : "#232020";
    roundRect(ctx, -2, -1.2, long ? 17 : 8, long ? 2.2 : 2.6, 1);
    ctx.fill();
    ctx.fillStyle = "#4a3b2a";
    roundRect(ctx, 0, 0.4, 3.8, 3.2, 1);
    ctx.fill();
    if (long) {
      ctx.fillStyle = "#191716";
      ctx.fillRect(-3, -1.6, 3, 1.4);
      ctx.fillStyle = "#6b7276";
      ctx.fillRect(14, -0.9, 2.4, 0.9);
    }
  }
  ctx.restore();
}

function drawHumanoid(ctx: Ctx, dir: number, frame: number, look: Look, weapon: WeaponLook): void {
  const walk = [0, 1, 0, -1][frame] ?? 0;
  const bob = frame === 1 || frame === 3 ? 0.7 : 0;
  const cx = 13;
  const hipY = 21.4;
  const shoulderY = 12.6 - bob * 0.5;
  const headCY = 7.2 - bob * 0.6;
  const headR = 4.15;
  const swing = look.gaunt ? 1.35 : 1;
  const step = walk * swing;

  ctx.lineJoin = "round";

  const backShade = darken(look.topShade, 0.16);
  const legShade = darken(look.pantsShade, 0.1);

  const legX = dir === 2 ? 0 : 1;
  const legY = dir === 2 ? 1 : 0;

  const footL: [number, number] = [cx - 2.5 - step * 1.7 * legX, 30.3 - step * 1.9 * legY];
  const footR: [number, number] = [cx + 2.5 + step * 1.7 * legX, 30.3 + step * 1.9 * legY];
  const hipL: [number, number] = [cx - 2.5, hipY];
  const hipR: [number, number] = [cx + 2.5, hipY];

  const kneeL: [number, number] = [(hipL[0] + footL[0]) / 2 - (dir === 2 ? step * 1.4 : 1.1), (hipL[1] + footL[1]) / 2];
  const kneeR: [number, number] = [(hipR[0] + footR[0]) / 2 + (dir === 2 ? step * 1.4 : 1.1), (hipR[1] + footR[1]) / 2];

  limb(ctx, hipL[0], hipL[1], footL[0], footL[1], kneeL[0], kneeL[1], 3.5, legShade);
  limb(ctx, hipR[0], hipR[1], footR[0], footR[1], kneeR[0], kneeR[1], 3.7, look.pants);

  ctx.fillStyle = look.shoes;
  ctx.beginPath();
  ctx.ellipse(footL[0], footL[1] + 0.9, 1.85, 1.15, dir === 2 ? 0.2 : 0, 0, TAU);
  ctx.ellipse(footR[0], footR[1] + 0.9, 1.85, 1.15, dir === 2 ? -0.2 : 0, 0, TAU);
  ctx.fill();

  const armSwing = look.gaunt ? 0.4 : step * 0.9;

  if (look.pack && (dir === 1 || dir === 2)) {
    ctx.fillStyle = lighten(look.pack, 0.06);
    roundRect(ctx, cx - 5.6, shoulderY - 0.5, 11.2, 9.6, 2.6);
    ctx.fill();
    ctx.fillStyle = darken(look.pack, 0.2);
    roundRect(ctx, cx - 4.4, shoulderY + 3.6, 8.8, 2.2, 1);
    ctx.fill();
    ctx.fillStyle = rgba("#ffffff", 0.08);
    roundRect(ctx, cx - 4.6, shoulderY + 0.4, 9.2, 1.4, 0.7);
    ctx.fill();
  }

  const armY = shoulderY + 1.4;
  const handL: [number, number] = [cx - 6.2 - (dir === 2 ? armSwing * 1.6 : 0), armY + 7.4 + (dir === 2 ? 0 : armSwing * 1.5)];
  const handR: [number, number] = [cx + 6.2 + (dir === 2 ? armSwing * 1.6 : 0), armY + 7.4 - (dir === 2 ? 0 : armSwing * 1.5)];
  const elbowL: [number, number] = [(cx - 5.4 + handL[0]) / 2 - 1.5, (armY + handL[1]) / 2];
  const elbowR: [number, number] = [(cx + 5.4 + handR[0]) / 2 + 1.5, (armY + handR[1]) / 2];

  if (look.gaunt) {
    const reach = dir === 1 ? 2.4 : 5.2;
    handL[0] = cx - 4.4;
    handL[1] = armY + reach + (dir === 0 ? 1 : 0);
    handR[0] = cx + 4.4;
    handR[1] = armY + reach - 0.6 + (dir === 0 ? 1 : 0);
    elbowL[0] = cx - 6.4;
    elbowL[1] = armY + 2.4;
    elbowR[0] = cx + 6.4;
    elbowR[1] = armY + 2.4;
  }

  limb(ctx, cx - 4.9, armY, handL[0], handL[1], elbowL[0], elbowL[1], 3.1, backShade);
  ctx.fillStyle = darken(look.skin, 0.16);
  ctx.beginPath();
  ctx.arc(handL[0], handL[1], 1.25, 0, TAU);
  ctx.fill();

  const torso = ctx.createLinearGradient(cx - 5, shoulderY, cx + 4, hipY);
  torso.addColorStop(0, lighten(look.top, 0.16));
  torso.addColorStop(0.52, look.top);
  torso.addColorStop(1, look.topShade);
  ctx.fillStyle = torso;
  ctx.beginPath();
  ctx.moveTo(cx - 5.2, shoulderY);
  ctx.quadraticCurveTo(cx - 6.1, shoulderY + 3.6, cx - 4.1, hipY + 0.4);
  ctx.lineTo(cx + 4.1, hipY + 0.4);
  ctx.quadraticCurveTo(cx + 6.1, shoulderY + 3.6, cx + 5.2, shoulderY);
  ctx.quadraticCurveTo(cx, shoulderY - 2.1, cx - 5.2, shoulderY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = rgba("#ffffff", 0.09);
  ctx.beginPath();
  ctx.ellipse(cx - 2.2, shoulderY + 2.2, 2.6, 4.2, -0.28, 0, TAU);
  ctx.fill();

  if (!look.gaunt) {
    ctx.strokeStyle = rgba(darken(look.topShade, 0.22), 0.42);
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(cx + 0.4, shoulderY + 1.2);
    ctx.quadraticCurveTo(cx + 1.2, shoulderY + 4.5, cx + 0.6, hipY - 0.4);
    ctx.stroke();
  } else {
    ctx.strokeStyle = rgba(darken(look.topShade, 0.35), 0.7);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - 3.4, shoulderY + 5.4);
    ctx.lineTo(cx - 1.6, shoulderY + 6.6);
    ctx.lineTo(cx + 0.4, shoulderY + 5.8);
    ctx.lineTo(cx + 2.8, shoulderY + 7.2);
    ctx.stroke();
    ctx.fillStyle = rgba("#6d1f1a", 0.5 + look.blood * 0.35);
    ctx.beginPath();
    ctx.ellipse(cx + 1.2, shoulderY + 4.8, 2.4, 1.7, 0.5, 0, TAU);
    ctx.ellipse(cx - 1.8, shoulderY + 7.8, 1.6, 1.2, -0.4, 0, TAU);
    ctx.fill();
  }

  if (look.pack && (dir === 0 || dir === 2)) {
    ctx.strokeStyle = look.pack;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 3.4, shoulderY + 0.4);
    ctx.lineTo(cx - 2.6, hipY - 1.6);
    ctx.moveTo(cx + 3.4, shoulderY + 0.4);
    ctx.lineTo(cx + 2.6, hipY - 1.6);
    ctx.stroke();
  }

  ctx.fillStyle = darken(look.pants, 0.28);
  roundRect(ctx, cx - 4.2, hipY - 0.4, 8.4, 1.9, 0.8);
  ctx.fill();
  ctx.fillStyle = "#c9b075";
  roundRect(ctx, cx - 0.7, hipY - 0.2, 1.5, 1.5, 0.4);
  ctx.fill();

  ctx.fillStyle = lighten(look.skin, 0.04);
  ctx.beginPath();
  ctx.arc(handR[0], handR[1], 1.35, 0, TAU);
  ctx.fill();
  limb(ctx, cx + 4.9, armY, handR[0], handR[1], elbowR[0], elbowR[1], 3.1, lighten(look.topShade, 0.02));

  if (dir !== 1) drawGun(ctx, weapon, dir, handR[0], handR[1] + 0.2);

  ctx.fillStyle = darken(look.skin, 0.12);
  roundRect(ctx, cx - 1.5, shoulderY - 2.9, 3, 3.1, 1);
  ctx.fill();

  const head = ctx.createRadialGradient(cx - 1.1, headCY - 1.5, 0.6, cx, headCY, headR + 1);
  head.addColorStop(0, lighten(look.skin, 0.18));
  head.addColorStop(0.62, look.skin);
  head.addColorStop(1, darken(look.skin, 0.18));
  ctx.fillStyle = head;
  ctx.beginPath();
  if (dir === 2) ctx.ellipse(cx + 0.3, headCY, headR * 0.92, headR, 0, 0, TAU);
  else ctx.arc(cx, headCY, headR, 0, TAU);
  ctx.fill();

  if (dir === 2) {
    ctx.fillStyle = look.skin;
    ctx.beginPath();
    ctx.moveTo(cx + 3.7, headCY - 0.4);
    ctx.lineTo(cx + 5.1, headCY + 0.6);
    ctx.lineTo(cx + 3.5, headCY + 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = darken(look.skin, 0.22);
    ctx.beginPath();
    ctx.ellipse(cx + 4.6, headCY + 1.6, 1.1, 0.55, 0.3, 0, TAU);
    ctx.fill();
  }

  ctx.fillStyle = look.hair;
  if (dir === 1) {
    ctx.beginPath();
    ctx.arc(cx, headCY - 0.3, headR * 1.03, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(lighten(look.hair, 0.3), 0.4);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(cx + 0.4, headCY - 0.2, headR * 0.55, -0.6, 1.4);
    ctx.stroke();
  } else if (dir === 2) {
    ctx.beginPath();
    ctx.arc(cx - 0.8, headCY - 0.4, headR * 0.96, Math.PI * 0.55, Math.PI * 1.95);
    ctx.lineTo(cx - 3.9, headCY + 2.6);
    ctx.quadraticCurveTo(cx - 1.2, headCY + 1.2, cx + 0.2, headCY - 1.4);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, headCY - 0.7, headR * 1.02, Math.PI * 0.98, Math.PI * 2.02);
    ctx.fill();
    ctx.fillRect(cx - 4.2, headCY - 1.1, 1.4, 3.6);
    ctx.fillRect(cx + 2.8, headCY - 1.1, 1.4, 3.6);
  }

  if (look.gaunt) {
    ctx.fillStyle = rgba("#1d1712", 0.85);
    ctx.beginPath();
    ctx.ellipse(cx - 1.5, headCY + 1.4, 0.75, 0.55, 0.2, 0, TAU);
    ctx.ellipse(cx + 1.5, headCY + 1.4, 0.75, 0.55, -0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba("#5d1713", 0.8);
    ctx.beginPath();
    ctx.ellipse(cx + 0.4, headCY + 2.8, 1.5, 0.75, 0.15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba("#8a2a22", 0.6);
    ctx.beginPath();
    ctx.arc(cx + 2.4, headCY + 2.1, 0.55, 0, TAU);
    ctx.arc(cx - 2.9, headCY + 0.6, 0.45, 0, TAU);
    ctx.fill();
  } else if (dir === 0) {
    ctx.fillStyle = "#241d18";
    ctx.beginPath();
    ctx.ellipse(cx - 1.55, headCY + 1.1, 0.62, 0.8, 0, 0, TAU);
    ctx.ellipse(cx + 1.55, headCY + 1.1, 0.62, 0.8, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(lighten(look.skin, 0.28), 0.5);
    ctx.beginPath();
    ctx.ellipse(cx - 1.55, headCY + 0.85, 0.24, 0.2, 0, 0, TAU);
    ctx.ellipse(cx + 1.55, headCY + 0.85, 0.24, 0.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = darken(look.skin, 0.28);
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(cx - 0.7, headCY + 2.55);
    ctx.quadraticCurveTo(cx, headCY + 2.9, cx + 0.7, headCY + 2.5);
    ctx.stroke();
  } else if (dir === 2) {
    ctx.fillStyle = "#241d18";
    ctx.beginPath();
    ctx.ellipse(cx + 2.3, headCY + 1.1, 0.65, 0.8, 0, 0, TAU);
    ctx.fill();
  }

  if (look.bandana) {
    ctx.fillStyle = look.bandana;
    ctx.beginPath();
    ctx.moveTo(cx - 4, headCY + 1.6);
    ctx.quadraticCurveTo(cx, headCY + 3.4, cx + 4, headCY + 1.4);
    ctx.lineTo(cx + 4.1, headCY + 3.1);
    ctx.quadraticCurveTo(cx, headCY + 5.2, cx - 4.1, headCY + 3.1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgba("#ffffff", 0.14);
    ctx.fillRect(cx - 3.2, headCY + 2.2, 6.4, 0.5);
  }

  if (look.blood > 0.4 && !look.gaunt) {
    ctx.fillStyle = rgba("#7d221c", 0.45 * look.blood);
    ctx.beginPath();
    ctx.ellipse(cx - 2, hipY - 2, 1.4, 1, 0.4, 0, TAU);
    ctx.fill();
  }

  ctx.strokeStyle = rgba("#fff3d8", 0.12);
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(cx, headCY, headR + 0.35, Math.PI * 1.05, Math.PI * 1.55);
  ctx.stroke();
}

function figureCanvas(f: Factory, kind: FigureKind, weapon: WeaponLook, dir: number, frame: number, mirror: boolean): Sprite {
  const SUPER = 2;
  const w = FIG_W * SUPER;
  const h = FIG_H * SUPER;
  const { canvas, ctx } = f(w, h);
  ctx.save();
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.scale(SUPER, SUPER);
  drawHumanoid(ctx, dir, frame, lookFor(kind), weapon);
  ctx.restore();
  // drawn at the supersampled resolution: figures are 2x the authoring size,
  // which is what a 32 px world needs and keeps the art crisp.
  return { canvas, w: FIG_W * 2, h: FIG_H * 2 };
}

export function figureSprite(f: Factory, kind: FigureKind, weapon: WeaponLook, dir: number, frame: number): Sprite {
  return figureCanvas(f, kind, weapon, dir, frame, false);
}

function build(f: Factory, kind: FigureKind, weapon: WeaponLook): Sprite[][] {
  const dirs: Sprite[][] = [];
  for (let dir = 0; dir < 4; dir++) {
    const frames: Sprite[] = [];
    for (let fr = 0; fr < 4; fr++) {
      frames.push(figureCanvas(f, kind, weapon, dir, fr, dir === 3));
    }
    dirs.push(frames);
  }
  return dirs;
}

export function buildPlayerFigures(f: Factory): Record<WeaponLook, Sprite[][]> {
  return {
    none: build(f, "player", "none"),
    pistol: build(f, "player", "pistol"),
    long: build(f, "player", "long"),
  };
}

export function buildZombieFigures(f: Factory, kind: "walker" | "runner" | "bandit"): Sprite[][] {
  return build(f, kind, "none");
}
