import { mulberry32 } from "../engine/rng";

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
  grass: "#4b6d40",
  grassDark: "#3a5734",
  dirt: "#796349",
  sand: "#b3a079",
  water: "#2f5a6d",
  deep: "#1f3d4a",
  rock: "#63656d",
  road: "#4b4b47",
  leafDark: "#22391d",
  leaf: "#33552a",
  leafLight: "#507e3c",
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

function sprite(f: Factory, w: number, h: number, draw: (ctx: Ctx) => void): Sprite {
  const { canvas, ctx } = f(w, h);
  draw(ctx);
  return { canvas, w, h };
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

function makeGround(f: Factory, type: string, seed: number): Sprite[] {
  const out: Sprite[] = [];
  for (let v = 0; v < 4; v++) {
    out.push(
      sprite(f, 16, 16, (ctx) => {
        drawGround(ctx, type, seed * 977 + v * 131);
      }),
    );
  }
  return out;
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
  }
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

export interface Art {
  ground: Sprite[][];
  trees: Sprite[];
  rocks: Sprite[];
  bushes: Sprite[];
  tent: Sprite;
  crates: Sprite[];
  player: Sprite[][];
  shadow: Sprite;
  edge: Sprite[][];
}

const TYPES = ["grass", "grassDark", "dirt", "sand", "water", "deep", "rock", "road"];

export function buildArt(f: Factory): Art {
  const edge: Sprite[][] = TYPES.map((t) => [0, 1, 2, 3].map((side) => makeEdge(f, t, side)));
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
    ],
    trees: [makeTrees(f, 0), makeTrees(f, 1), makeTrees(f, 2)],
    rocks: [makeRock(f, 0), makeRock(f, 1)],
    bushes: [makeBush(f, 0), makeBush(f, 1)],
    tent: makeTent(f),
    crates: [makeCrate(f, 0), makeCrate(f, 1)],
    player: buildPlayer(f),
    shadow: makeShadow(f),
    edge,
  };
}

export { P as PALETTE };
