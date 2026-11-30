import { blockedAt, WORLD_PX, type World } from "./world";

export const SIM_HZ = 30;
export const SIM_DT = 1 / SIM_HZ;

export type Dir = 0 | 1 | 2 | 3;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
}

export interface Player {
  x: number;
  y: number;
  dir: Dir;
  anim: number;
  moving: boolean;
  speed: number;
}

export interface GameState {
  seed: number;
  ticks: number;
  clock: number;
  day: number;
  player: Player;
}

export const emptyInput = (): InputState => ({
  up: false,
  down: false,
  left: false,
  right: false,
  sprint: false,
});

export function createState(world: World): GameState {
  return {
    seed: world.seed,
    ticks: 0,
    clock: 8 * 60,
    day: 1,
    player: {
      x: world.spawn.x,
      y: world.spawn.y,
      dir: 0,
      anim: 0,
      moving: false,
      speed: 0,
    },
  };
}

const WALK = 50;
const SPRINT = 82;

export function step(s: GameState, w: World, inp: InputState): void {
  s.ticks += 1;

  s.clock += 1;
  if (s.clock >= 24 * 60) {
    s.clock -= 24 * 60;
    s.day += 1;
  }

  let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  let dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
  const moving = dx !== 0 || dy !== 0;

  if (moving) {
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    if (Math.abs(dx) >= Math.abs(dy)) s.player.dir = dx > 0 ? 2 : 3;
    else s.player.dir = dy > 0 ? 0 : 1;
  }

  const speed = inp.sprint ? SPRINT : WALK;
  s.player.moving = moving;
  s.player.speed = moving ? speed : 0;
  s.player.anim += moving ? SIM_DT * (inp.sprint ? 12 : 8) : SIM_DT * 2.4;

  if (moving) {
    const nx = s.player.x + dx * speed * SIM_DT;
    const ny = s.player.y + dy * speed * SIM_DT;
    if (!blockedAt(w, nx, s.player.y)) s.player.x = nx;
    if (!blockedAt(w, s.player.x, ny)) s.player.y = ny;
  }

  s.player.x = Math.min(WORLD_PX - 8, Math.max(8, s.player.x));
  s.player.y = Math.min(WORLD_PX - 2, Math.max(8, s.player.y));
}

export function clockString(clock: number): string {
  const total = Math.floor(clock) % (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function nightAmount(clock: number): number {
  const h = clock / 60;
  return (1 - Math.cos(((h - 13) / 24) * Math.PI * 2)) / 2;
}
