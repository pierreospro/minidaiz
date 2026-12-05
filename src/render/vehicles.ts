/**
 * Drivable vehicle artwork.
 *
 * Local space matches the hand-drawn sprites in renderer.ts: +x is the nose of
 * the car, the body is centred 6 px above the ground anchor, and the palette is
 * lifted from drawCamper / drawPickup / drawHatch (weathered paint, teal glass,
 * grimy dark rubber).
 */

type Ctx = CanvasRenderingContext2D;

const OUTLINE = "rgba(22,24,19,0.5)";

function groundShadow(ctx: Ctx, x: number, y: number, rx: number): void {
  ctx.save();
  ctx.translate(x + rx * 0.12, y);
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx * 1.4);
  g.addColorStop(0, "rgba(10,14,10,0.44)");
  g.addColorStop(0.55, "rgba(10,14,10,0.25)");
  g.addColorStop(1, "rgba(10,14,10,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx * 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function panel(
  ctx: Ctx,
  px: number,
  py: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
  stroke?: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(px, py, w, h, r);
  ctx.fill();
  if (stroke !== undefined) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function line(ctx: Ctx, color: string, width: number, segs: readonly (readonly [number, number, number, number])[]): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
}

/** Tyre seen from above: dark rubber, faint tread band, hub line. */
function wheel(ctx: Ctx, wx: number, wy: number, w: number, h: number): void {
  ctx.fillStyle = "#171a17";
  ctx.beginPath();
  ctx.roundRect(wx - w / 2, wy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = "rgba(124,130,120,0.28)";
  ctx.fillRect(wx - w * 0.24, wy - h / 2 + 0.8, w * 0.48, h - 1.6);
  ctx.fillStyle = "rgba(56,58,54,0.9)";
  ctx.fillRect(wx - 0.8, wy - h / 2 + 1.2, 1.6, h - 2.4);
  ctx.strokeStyle = "rgba(150,158,142,0.32)";
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.roundRect(wx - w / 2, wy - h / 2, w, h, h / 2);
  ctx.stroke();
}

function glassPanel(ctx: Ctx, gx: number, gy: number, w: number, h: number, r: number, tint: string): void {
  const g = ctx.createLinearGradient(gx, gy, gx + w * 0.35, gy + h);
  g.addColorStop(0, "#6b8d92");
  g.addColorStop(0.4, tint);
  g.addColorStop(1, "#1b282a");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(gx, gy, w, h, r);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(gx, gy, w, h, r);
  ctx.clip();
  ctx.fillStyle = "rgba(214,238,238,0.26)";
  ctx.beginPath();
  ctx.moveTo(gx - 1, gy + h * 0.85);
  ctx.lineTo(gx + w * 0.52, gy - 2);
  ctx.lineTo(gx + w * 0.76, gy - 2);
  ctx.lineTo(gx + w * 0.18, gy + h + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(gx + w * 0.12, gy + 1, w * 0.55, 1);
  ctx.restore();
  ctx.strokeStyle = "rgba(14,18,17,0.55)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(gx, gy, w, h, r);
  ctx.stroke();
}

function lamp(ctx: Ctx, lx: number, ly: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(lx, ly, w, h, 1);
  ctx.fill();
}

/** Dust, rust and scratches; a scorched dent once hp drops below 60. */
function weather(
  ctx: Ctx,
  hp: number,
  spots: readonly (readonly [number, number, number])[],
  dent: readonly [number, number, number],
): void {
  for (const [sx, sy, sr] of spots) {
    ctx.fillStyle = "rgba(96,78,50,0.26)";
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr, sr * 0.6, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(128,72,40,0.18)";
    ctx.beginPath();
    ctx.ellipse(sx + sr * 0.3, sy + sr * 0.15, sr * 0.45, sr * 0.28, 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (hp < 60) {
    const [dx, dy, dr] = dent;
    ctx.fillStyle = "rgba(24,20,16,0.5)";
    ctx.beginPath();
    ctx.ellipse(dx, dy, dr, dr * 0.55, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(206,202,184,0.5)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(dx - dr * 0.6, dy - dr * 0.2);
    ctx.lineTo(dx + dr * 0.5, dy + dr * 0.25);
    ctx.stroke();
  }
}

/** Bolted scrap plates down the visible flank. */
function plates(ctx: Ctx, armor: number, x0: number, y: number, step: number, w: number, h: number): void {
  for (let i = 0; i < armor; i++) {
    const px = x0 + i * step;
    ctx.fillStyle = "#565c60";
    ctx.strokeStyle = "#2f3437";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(px, y, w, h, 1.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8b9295";
    ctx.fillRect(px + 1.2, y + 0.9, 1, 1);
    ctx.fillRect(px + w - 2.2, y + h - 1.9, 1, 1);
  }
}

function headlightsOn(ctx: Ctx, x: number, y: number): void {
  const g = ctx.createLinearGradient(x, 0, x + 24, 0);
  g.addColorStop(0, "rgba(255,238,186,0.45)");
  g.addColorStop(0.5, "rgba(255,230,160,0.16)");
  g.addColorStop(1, "rgba(255,224,150,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x, y - 6.5);
  ctx.lineTo(x + 24, y - 12);
  ctx.lineTo(x + 24, y + 12);
  ctx.lineTo(x, y + 6.5);
  ctx.closePath();
  ctx.fill();
}

function dust(ctx: Ctx, motion: number, rearX: number, halfW: number): void {
  if (motion <= 0.12) return;
  for (let i = 0; i < 3; i++) {
    const d = i + 1;
    ctx.fillStyle = `rgba(152,138,104,${(0.18 * motion * (1 - i * 0.25)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(rearX - d * (5 + motion * 7), halfW * (i % 2 === 0 ? 0.6 : -0.6), 2.6 + d * 1.5, 1.8 + d, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

const CAMPER_WEAR: readonly (readonly [number, number, number])[] = [
  [-15.4, 7.8, 3.2],
  [6.8, -8.6, 2.6],
  [16.4, 8.2, 2.2],
  [-6.2, -9.2, 1.8],
  [1.8, 8.6, 2.4],
];

const PICKUP_WEAR: readonly (readonly [number, number, number])[] = [
  [-16.4, 8.3, 3.4],
  [7.6, -8.8, 2.4],
  [18.2, 7.8, 2],
  [-9.2, -8.9, 1.6],
  [14.2, -9, 1.4],
];

const HATCH_WEAR: readonly (readonly [number, number, number])[] = [
  [-13.6, 7.6, 2.8],
  [10.2, -8, 2.2],
  [16, 6.6, 2],
  [-6, -8.4, 1.6],
];

function drawCamper(ctx: Ctx, speed: number, hp: number, armor: number, x: number, y: number, driving: boolean, angle: number): void {
  groundShadow(ctx, x, y - 1, 17.5);
  ctx.save();
  ctx.translate(x, y - 6);
  ctx.rotate(angle);

  wheel(ctx, -13.6, -11.4, 8.6, 4.2);
  wheel(ctx, 14.6, -11.4, 8.6, 4.2);
  wheel(ctx, -13.6, 11.0, 8.6, 4.2);
  wheel(ctx, 14.6, 11.0, 8.6, 4.2);

  const body = ctx.createLinearGradient(0, -10, 0, 10);
  body.addColorStop(0, "#e2dbc3");
  body.addColorStop(0.42, "#cec5a7");
  body.addColorStop(0.72, "#b2a889");
  body.addColorStop(1, "#8e856b");
  panel(ctx, -21, -10, 42, 19, 5, body, OUTLINE);

  // shaded near flank, sliding door with seam and handle
  panel(ctx, -19.4, 6.0, 38.6, 3, 1.4, "rgba(64,58,42,0.32)");
  panel(ctx, -8.2, 4.6, 12.4, 4.5, 1.2, "rgba(228,220,196,0.55)", "rgba(48,44,32,0.6)");
  ctx.fillStyle = "rgba(54,50,38,0.5)";
  ctx.fillRect(-9.2, 4.1, 14.4, 0.8);
  ctx.fillRect(4.2, 4.6, 1, 4.5);
  ctx.fillStyle = "rgba(40,38,28,0.75)";
  ctx.fillRect(-2.2, 6.2, 3.2, 1.3);
  ctx.fillStyle = "rgba(52,48,36,0.4)";
  ctx.fillRect(9.6, -9.8, 1, 17.6);

  // roof panel, luggage rack, vent hatch
  panel(ctx, -18.2, -7.6, 26.6, 13.2, 3, "rgba(96,90,70,0.26)");
  line(ctx, "#4c4e45", 1.6, [
    [-16.4, -6.4, 7.4, -6.4],
    [-16.4, 4.6, 7.4, 4.6],
  ]);
  line(ctx, "#4c4e45", 1, [
    [-12.4, -6.4, -12.4, 4.6],
    [-5.4, -6.4, -5.4, 4.6],
    [1.6, -6.4, 1.6, 4.6],
    [6.4, -6.4, 6.4, 4.6],
  ]);
  panel(ctx, -9.6, -0.9, 5.6, 3.4, 1, "#c3bba1");
  ctx.fillStyle = "rgba(70,68,54,0.5)";
  ctx.fillRect(-8.6, 0.1, 3.8, 0.8);

  glassPanel(ctx, 12.2, -7.2, 7.8, 14.4, 2.2, "#34494d");
  glassPanel(ctx, -19.9, -4.4, 4.6, 8.8, 1.6, "#2d4044");

  ctx.fillStyle = "#5b5f5c";
  ctx.fillRect(20.4, -8.6, 1.5, 17.2);
  ctx.fillRect(-21.9, -8.6, 1.5, 17.2);
  lamp(ctx, 18.4, -9.1, 2.8, 2.6, "#f2ecc8");
  lamp(ctx, 18.4, 6.5, 2.8, 2.6, "#f2ecc8");
  lamp(ctx, -21.2, -9.1, 2.4, 2.6, "#b8402c");
  lamp(ctx, -21.2, 6.5, 2.4, 2.6, "#b8402c");

  weather(ctx, hp, CAMPER_WEAR, [-12.5, -6.2, 4.6]);
  plates(ctx, armor, -17, 6.2, 11.5, 9.6, 4.4);

  if (driving) {
    headlightsOn(ctx, 22, 0);
    panel(ctx, -22.6, -9.4, 1.6, 18.8, 1, "rgba(255,96,64,0.4)");
  }
  dust(ctx, Math.min(1, Math.abs(speed) / 90), -21, 10);
  ctx.restore();
}

function drawPickup(ctx: Ctx, speed: number, hp: number, armor: number, x: number, y: number, driving: boolean, angle: number): void {
  groundShadow(ctx, x, y - 1, 18.5);
  ctx.save();
  ctx.translate(x, y - 6);
  ctx.rotate(angle);

  wheel(ctx, -14.6, -11.6, 8.6, 4.2);
  wheel(ctx, 14.2, -11.6, 8.6, 4.2);
  wheel(ctx, -14.6, 11.2, 8.6, 4.2);
  wheel(ctx, 14.2, 11.2, 8.6, 4.2);

  const body = ctx.createLinearGradient(0, -10, 0, 10);
  body.addColorStop(0, "#a56345");
  body.addColorStop(0.4, "#8d4c31");
  body.addColorStop(0.74, "#6f3a24");
  body.addColorStop(1, "#542c1b");
  panel(ctx, -23, -10, 46, 19, 4, body, OUTLINE);

  // open cargo bed: raised rim, planked floor, ribbed rear gate
  panel(ctx, -22.2, -8.6, 20.6, 17.2, 2, "#c08462");
  panel(ctx, -21, -7, 18.2, 14, 1.4, "#3b2b1d");
  line(ctx, "rgba(196,142,104,0.55)", 1, [
    [-19.4, -6.6, -19.4, 6.6],
    [-15, -6.6, -15, 6.6],
    [-10.6, -6.6, -10.6, 6.6],
    [-6.2, -6.6, -6.2, 6.6],
  ]);
  panel(ctx, -22.2, -8.6, 20.6, 2.2, 1, "rgba(158,102,68,0.55)");
  panel(ctx, -22.2, 6.6, 20.6, 2.2, 1, "rgba(150,96,64,0.5)");
  panel(ctx, -22.1, -8.4, 1.2, 16.8, 0.6, "rgba(40,24,14,0.5)");

  // cab: roof, side glass, windscreen, shut line
  const cab = ctx.createLinearGradient(0, -9.6, 0, 9.6);
  cab.addColorStop(0, "#b06b4b");
  cab.addColorStop(0.5, "#94522f");
  cab.addColorStop(1, "#673621");
  panel(ctx, -1.4, -9.6, 23.4, 19.2, 3.2, cab, OUTLINE);
  panel(ctx, -0.4, -8.5, 11.4, 17, 2.8, "rgba(38,44,44,0.5)");
  glassPanel(ctx, 9.6, -6.8, 8.4, 13.6, 2.2, "#33474b");
  glassPanel(ctx, 1.4, 4.9, 7.2, 3.6, 1.4, "#2b3c40");
  glassPanel(ctx, 1.4, -8.5, 7.2, 3.6, 1.4, "#2b3c40");
  ctx.fillStyle = "rgba(46,30,20,0.6)";
  ctx.fillRect(8.8, -9.4, 1, 18.8);
  ctx.fillStyle = "rgba(52,34,22,0.4)";
  ctx.fillRect(19.4, -8.6, 1, 17.2);

  ctx.fillStyle = "#565a57";
  ctx.fillRect(22.1, -8.6, 1.4, 17.2);
  ctx.fillRect(-23.4, -8.6, 1.4, 17.2);
  lamp(ctx, 20.2, -9, 2.6, 2.6, "#f6edc6");
  lamp(ctx, 20.2, 6.4, 2.6, 2.6, "#f6edc6");
  lamp(ctx, -23.4, -8.8, 2.2, 2.6, "#bb3f2a");
  lamp(ctx, -23.4, 6.2, 2.2, 2.6, "#bb3f2a");

  weather(ctx, hp, PICKUP_WEAR, [-3.2, 7.4, 4.2]);
  plates(ctx, armor, -18.4, 6.3, 12.2, 10, 4.4);

  if (driving) {
    headlightsOn(ctx, 23.4, 0);
    panel(ctx, -24.2, -9.2, 1.6, 18.4, 1, "rgba(255,96,64,0.4)");
  }
  dust(ctx, Math.min(1, Math.abs(speed) / 90), -23, 10);
  ctx.restore();
}

function drawHatch(ctx: Ctx, speed: number, hp: number, armor: number, x: number, y: number, driving: boolean, angle: number): void {
  groundShadow(ctx, x, y - 1, 15);
  ctx.save();
  ctx.translate(x, y - 5);
  ctx.rotate(angle);

  wheel(ctx, -11.4, -10.1, 7.4, 3.9);
  wheel(ctx, 11.4, -10.1, 7.4, 3.9);
  wheel(ctx, -11.4, 9.9, 7.4, 3.9);
  wheel(ctx, 11.4, 9.9, 7.4, 3.9);

  const body = ctx.createLinearGradient(-6, -9.4, 8, 9.4);
  body.addColorStop(0, "#d2dcdd");
  body.addColorStop(0.38, "#b0bfc3");
  body.addColorStop(0.72, "#93a2a7");
  body.addColorStop(1, "#75838a");
  panel(ctx, -18, -9.2, 36, 18.4, 7.6, body, OUTLINE);

  // bonnet / boot shut lines and bonnet highlight
  ctx.fillStyle = "rgba(70,84,88,0.4)";
  ctx.fillRect(7.4, -8.6, 1.1, 17.2);
  ctx.fillRect(-14.2, -8.6, 1.1, 17.2);
  ctx.fillStyle = "rgba(226,236,236,0.22)";
  ctx.fillRect(8.5, -8.6, 6.4, 2.6);

  // greenhouse: screen, rear glass, side glass, roof insert
  panel(ctx, -10.4, -8.2, 19.4, 16.4, 4.4, "rgba(38,44,44,0.5)");
  glassPanel(ctx, 2.8, -6.8, 5.6, 13.6, 2, "#30454a");
  glassPanel(ctx, -10, -6.4, 4.6, 12.8, 1.8, "#2b3d41");
  glassPanel(ctx, -4.4, -7.8, 6.4, 3.4, 1.3, "#2c3f43");
  glassPanel(ctx, -4.4, 4.4, 6.4, 3.4, 1.3, "#2c3f43");
  panel(ctx, -4, -4.4, 5.6, 8.8, 2, "rgba(206,218,218,0.3)");
  ctx.fillStyle = "rgba(48,60,62,0.5)";
  ctx.fillRect(-0.4, -8, 1, 16);

  // door handles and mirrors
  ctx.fillStyle = "rgba(52,62,64,0.7)";
  ctx.fillRect(-3.4, 5.4, 2.6, 1.2);
  ctx.fillRect(-3.4, -6.6, 2.6, 1.2);
  panel(ctx, 5.4, -10.4, 2, 1.5, 0.7, "#6f7d81");
  panel(ctx, 5.4, 8.9, 2, 1.5, 0.7, "#6f7d81");

  ctx.fillStyle = "#5d686c";
  ctx.fillRect(17.1, -7.6, 1.4, 15.2);
  ctx.fillRect(-18.5, -7.6, 1.4, 15.2);
  lamp(ctx, 15.4, -7.8, 2.6, 2.4, "#f4eecb");
  lamp(ctx, 15.4, 5.4, 2.6, 2.4, "#f4eecb");
  lamp(ctx, -17.9, -7.6, 2.2, 2.4, "#b8402c");
  lamp(ctx, -17.9, 5.2, 2.2, 2.4, "#b8402c");

  weather(ctx, hp, HATCH_WEAR, [-2.6, -5.4, 4]);
  plates(ctx, armor, -13.6, 6.3, 9.6, 7.8, 4);

  if (driving) {
    headlightsOn(ctx, 19, 0);
    panel(ctx, -19.2, -8.2, 1.5, 16.4, 1, "rgba(255,96,64,0.4)");
  }
  dust(ctx, Math.min(1, Math.abs(speed) / 90), -18, 9);
  ctx.restore();
}

/**
 * Draws a drivable vehicle anchored at (x, y) on the ground.
 * Local +x is the nose; the sprite is rotated by `angle` radians.
 */
export function drawVehicleArt(
  ctx: CanvasRenderingContext2D,
  kind: "camper" | "pickup" | "hatch",
  angle: number,
  speed: number,
  hp: number,
  armor: number,
  x: number,
  y: number,
  driving: boolean,
): void {
  if (kind === "camper") drawCamper(ctx, speed, hp, armor, x, y, driving, angle);
  else if (kind === "pickup") drawPickup(ctx, speed, hp, armor, x, y, driving, angle);
  else drawHatch(ctx, speed, hp, armor, x, y, driving, angle);
}
