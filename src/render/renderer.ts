import { buildArt, type Art, type Ctx, type Factory, type Sprite } from "./art";
import { hash2 } from "../engine/rng";
import { nightAmount, type GameState } from "../sim/sim";
import { TILE, tileAt, type Prop, type World } from "../sim/world";

export interface Viewport {
  w: number;
  h: number;
}

export interface Camera {
  x: number;
  y: number;
}

const PROP_H: Record<string, number> = {
  tree: 38,
  rock: 14,
  bush: 14,
  tent: 22,
  crate: 14,
  fire: 10,
};

export interface Renderer {
  art: Art;
  view: Viewport;
  render(state: GameState, world: World, cam: Camera, elapsed: number): void;
}

function lowerBound(props: Prop[], y: number): number {
  let lo = 0;
  let hi = props.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((props[mid] as Prop).y < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function blit(ctx: Ctx, s: Sprite, x: number, y: number): void {
  ctx.drawImage(s.canvas, x, y, s.w, s.h);
}

function timeTint(clock: number): string | null {
  const h = clock / 60;
  if (h >= 5 && h < 8.5) {
    const k = (1 - Math.abs(h - 6.6) / 2.1) * 0.13;
    if (k > 0.01) return `rgba(255,164,96,${k.toFixed(3)})`;
  }
  if (h >= 17 && h < 20.5) {
    const k = (1 - Math.abs(h - 18.7) / 1.9) * 0.14;
    if (k > 0.01) return `rgba(255,138,74,${k.toFixed(3)})`;
  }
  return null;
}

export function createRenderer(f: Factory, target: Ctx, view: Viewport): Renderer {
  const { w: VW, h: VH } = view;
  const art = buildArt(f);
  const light = f(VW, VH);
  let vignette: CanvasGradient | null = null;

  function drawShadow(ctx: Ctx, x: number, y: number, rx: number): void {
    const w = rx * 2.5;
    const h = rx * 1.5;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(art.shadow.canvas, x - w / 2, y - h / 2, w, h);
    ctx.globalAlpha = 1;
  }

  function drawFire(ctx: Ctx, x: number, y: number, elapsed: number): void {
    ctx.fillStyle = "rgba(10,14,10,0.3)";
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 7, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3a2a1a";
    ctx.beginPath();
    ctx.ellipse(x, y - 1, 5.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#57402a";
    ctx.beginPath();
    ctx.ellipse(x, y - 2, 3.4, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 3; i++) {
      const ph = elapsed * 8 + i * 2.1;
      const h = 5 + Math.abs(Math.sin(ph)) * 5;
      const ox = Math.sin(ph * 1.7) * 1.4;
      const g = ctx.createRadialGradient(x + ox, y - 3 - h * 0.35, 0.5, x + ox, y - 3 - h * 0.35, h);
      g.addColorStop(0, i === 1 ? "rgba(255,232,150,0.9)" : "rgba(255,186,90,0.85)");
      g.addColorStop(1, "rgba(224,110,40,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x + ox, y - 3 - h * 0.35, 2.4, h, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255,238,176,0.9)";
    ctx.beginPath();
    ctx.ellipse(x, y - 5, 1.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawProp(ctx: Ctx, p: Prop, ox: number, oy: number, elapsed: number): void {
    switch (p.kind) {
      case "tree": {
        const sway = Math.sin(elapsed * 0.9 + p.x * 0.05) > 0.6 ? 1 : 0;
        blit(ctx, art.trees[p.v % art.trees.length] as Sprite, ox - 18 + sway, oy - 41);
        break;
      }
      case "rock":
        blit(ctx, art.rocks[p.v % art.rocks.length] as Sprite, ox - 11, oy - 15);
        break;
      case "bush":
        blit(ctx, art.bushes[p.v % art.bushes.length] as Sprite, ox - 12, oy - 15);
        break;
      case "tent":
        blit(ctx, art.tent, ox - 16, oy - 23);
        break;
      case "crate":
        blit(ctx, art.crates[p.v % art.crates.length] as Sprite, ox - 9, oy - 16);
        break;
      case "fire":
        drawFire(ctx, ox, oy, elapsed);
        break;
    }
  }

  function render(state: GameState, world: World, cam: Camera, elapsed: number): void {
    const ctx = target;
    ctx.imageSmoothingEnabled = true;

    const cx = Math.round(cam.x);
    const cy = Math.round(cam.y);

    const tx0 = Math.max(0, Math.floor(cx / TILE));
    const ty0 = Math.max(0, Math.floor(cy / TILE));
    const tx1 = Math.min(319, Math.floor((cx + VW) / TILE));
    const ty1 = Math.min(319, Math.floor((cy + VH) / TILE));

    ctx.fillStyle = "#22301c";
    ctx.fillRect(0, 0, VW, VH);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = tileAt(world, tx, ty);
        const set = art.ground[t];
        if (!set) continue;
        const v = Math.floor(hash2(tx, ty, world.seed + 11) * set.length);
        const px = tx * TILE - cx;
        const py = ty * TILE - cy;
        blit(ctx, set[Math.min(set.length - 1, v)] as Sprite, px, py);

        const right = tileAt(world, tx + 1, ty);
        const left = tileAt(world, tx - 1, ty);
        const down = tileAt(world, tx, ty + 1);
        const up = tileAt(world, tx, ty - 1);
        if (right !== t) blit(ctx, (art.edge[right] as Sprite[])[1] as Sprite, px, py);
        if (left !== t) blit(ctx, (art.edge[left] as Sprite[])[0] as Sprite, px, py);
        if (down !== t) blit(ctx, (art.edge[down] as Sprite[])[3] as Sprite, px, py);
        if (up !== t) blit(ctx, (art.edge[up] as Sprite[])[2] as Sprite, px, py);
      }
    }

    const props = world.props;
    const start = lowerBound(props, cy - 48);
    const end = lowerBound(props, cy + VH + 24);
    const playerX = Math.round(state.player.x) - cx;
    const playerY = Math.round(state.player.y) - cy;
    let playerDrawn = false;

    const drawPlayer = (): void => {
      playerDrawn = true;
      drawShadow(ctx, playerX, playerY - 1, 6);
      const frameIdx = state.player.moving ? Math.floor(state.player.anim) % 4 : 0;
      const frame = (art.player[state.player.dir] as Sprite[])[frameIdx] as Sprite | undefined;
      if (frame) blit(ctx, frame, playerX - 8, playerY - 21);
    };

    for (let i = start; i < end; i++) {
      const p = props[i] as Prop;
      if (!playerDrawn && p.y > state.player.y) drawPlayer();
      const ox = Math.round(p.x) - cx;
      if (ox < -40 || ox > VW + 40) continue;
      const oy = Math.round(p.y) - cy;
      if (p.kind !== "bush") drawShadow(ctx, ox, oy, p.kind === "tree" ? 10 : p.kind === "tent" ? 12 : 5);
      drawProp(ctx, p, ox, oy, elapsed);
    }
    if (!playerDrawn) drawPlayer();

    const tint = timeTint(state.clock);
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, VW, VH);
    }

    const n = nightAmount(state.clock);
    if (n > 0.02) {
      const lc = light.ctx;
      lc.clearRect(0, 0, VW, VH);
      lc.fillStyle = `rgba(9, 15, 32, ${(0.7 * n).toFixed(3)})`;
      lc.fillRect(0, 0, VW, VH);
      lc.globalCompositeOperation = "destination-out";
      const glow = (gx: number, gy: number, r: number, a: number): void => {
        const g = lc.createRadialGradient(gx, gy, 4, gx, gy, r);
        g.addColorStop(0, `rgba(0,0,0,${a})`);
        g.addColorStop(0.55, `rgba(0,0,0,${a * 0.8})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        lc.fillStyle = g;
        lc.beginPath();
        lc.arc(gx, gy, r, 0, Math.PI * 2);
        lc.fill();
      };
      glow(playerX, playerY - 8, 74 + Math.sin(elapsed * 2.3) * 2, 0.92);
      for (let i = start; i < end; i++) {
        const p = props[i] as Prop;
        if (p.kind !== "fire") continue;
        const ox = Math.round(p.x) - cx;
        const oy = Math.round(p.y) - cy;
        if (ox < -90 || ox > VW + 90) continue;
        glow(ox, oy - 4, 92 + Math.sin(elapsed * 7 + i) * 4, 0.85);
      }
      lc.globalCompositeOperation = "source-over";
      ctx.drawImage(light.canvas, 0, 0, VW, VH);
    }

    if (!vignette) {
      const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.4, VW / 2, VH / 2, VH * 0.98);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.3)");
      vignette = g;
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, VW, VH);
  }

  return { art, view, render };
}

export { PROP_H };
