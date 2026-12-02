import { blockedAt, walkableNear, type World } from "./world";
import type { Dir, GameState } from "./sim";
import { hash2 } from "../engine/rng";

export interface Villager {
  id: number;
  name: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  jobX: number;
  jobY: number;
  dir: Dir;
  anim: number;
  timer: number;
  recruited: boolean;
  hp: number;
  cool: number;
  line: number;
}

const NAMES = [
  "Mara", "Emil", "Rosa", "Kade", "Nadia", "Tomas", "Ines", "Borys", "Sena", "Otto",
  "Lena", "Yuri", "Petra", "Aron", "Mila", "Dario", "Sofia", "Viktor", "Elsa", "Marko",
  "Anya", "Jules", "Rhea", "Pavel", "Nora", "Ilya", "Sten", "Kira", "Hugo", "Alma",
  "Tessa", "Ronan", "Vera", "Miro", "Dana", "Kasper", "Livia", "Osric", "Neve", "Galen",
];

const LINES = [
  "The infected drift toward noise. Keep your shots short.",
  "Winter is coming. Stock food and wood before it turns.",
  "We lost the clinic to a horde last week. The pharmacy still stands.",
  "If you clear the raiders off the ruin road, we can trade again.",
  "Blood loss kills faster than the bite. Carry a tourniquet.",
  "The camper is the only thing here that still moves. Treat it well.",
];

export function createVillagers(w: World): Villager[] {
  const towns = w.pois.filter((p) => p.kind === "town");
  const out: Villager[] = [];
  let id = 1;
  for (let t = 0; t < towns.length; t++) {
    const town = towns[t]!;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + t * 0.7;
      const r = 46 + i * 9;
      const hx = town.x + Math.cos(a) * r;
      const hy = town.y + Math.sin(a) * r;
      const jx = town.x + Math.cos(a + 2.1) * (r + 18);
      const jy = town.y + Math.sin(a + 2.1) * (r + 18);
      const home = walkableNear(w, hx, hy);
      const job = walkableNear(w, jx, jy);
      const name = NAMES[(t * 6 + i) % NAMES.length] as string;
      out.push({
        id: id++,
        name,
        x: home.x,
        y: home.y,
        homeX: home.x,
        homeY: home.y,
        jobX: job.x,
        jobY: job.y,
        dir: 0,
        anim: i * 0.9,
        timer: 0,
        recruited: false,
        hp: 70,
        cool: 0,
        line: Math.floor(hash2(t, i, w.seed) * LINES.length),
      });
    }
  }
  return out;
}

export function nearestVillager(s: GameState): Villager | null {
  let best: Villager | null = null;
  let bd = 42 * 42;
  for (const v of s.villagers) {
    const dx = v.x - s.player.x;
    const dy = v.y - s.player.y;
    const d = dx * dx + dy * dy;
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return best;
}

export function talkTo(s: GameState, v: Villager): void {
  const line = LINES[v.line % LINES.length] as string;
  v.line += 1;
  s.notices.push(`${v.name}: ${line}`);
}

export const RECRUIT_REP = 4;

export function recruitVillager(s: GameState, v: Villager): boolean {
  if (v.recruited) {
    s.notices.push(`${v.name} is already with you`);
    return false;
  }
  if (s.reputation < RECRUIT_REP) {
    s.notices.push(`${v.name} does not trust you yet. Prove yourself against the raiders.`);
    return false;
  }
  const current = s.villagers.find((x) => x.recruited);
  if (current) {
    current.recruited = false;
    current.x = current.homeX;
    current.y = current.homeY;
    s.notices.push(`${current.name} heads home`);
  }
  v.recruited = true;
  v.hp = 90;
  s.notices.push(`${v.name} joins you. They will shoot infected that come close.`);
  return true;
}

export function reputationLine(s: GameState): string {
  if (s.reputation >= 12) return "Known survivor";
  if (s.reputation >= RECRUIT_REP) return "Trusted";
  if (s.reputation > 0) return "Noticed";
  return "Unknown";
}

function stepToward(v: Villager, w: World, tx: number, ty: number, speed: number, dt: number): void {
  const dx = tx - v.x;
  const dy = ty - v.y;
  const d = Math.hypot(dx, dy);
  if (d < 14) return;
  const nx = v.x + (dx / d) * speed * dt;
  const ny = v.y + (dy / d) * speed * dt;
  if (!blockedAt(w, nx, v.y)) v.x = nx;
  else if (!blockedAt(w, v.x, ny)) v.y = ny;
  else {
    v.x += (hash2(v.id, Math.floor(v.anim), 7) - 0.5) * 22 * dt;
    v.y += (hash2(v.id, Math.floor(v.anim), 11) - 0.5) * 22 * dt;
  }
  if (!blockedAt(w, v.x + Math.sign(dx) * 2, v.y)) {
    if (Math.abs(dx) >= Math.abs(dy)) v.dir = dx >= 0 ? 2 : 3;
    else v.dir = dy >= 0 ? 0 : 1;
  }
  v.anim += dt * 7;
}

export function updateVillagers(s: GameState, w: World, dt: number): void {
  const p = s.player;
  for (const v of s.villagers) {
    v.cool = Math.max(0, v.cool - dt);
    const dx = p.x - v.x;
    const dy = p.y - v.y;
    const far = dx * dx + dy * dy;
    if (far > 1100 * 1100) continue;

    if (v.recruited) {
      if (far > 44 * 44) stepToward(v, w, p.x - 22, p.y + 8, far > 140 * 140 ? 74 : 58, dt);
      else v.anim += dt * 1.6;
      if (v.cool <= 0) {
        let target: GameState["zombies"][number] | null = null;
        let best = 190 * 190;
        for (const z of s.zombies) {
          if (z.dead) continue;
          const zx = z.x - v.x;
          const zy = z.y - v.y;
          const zd = zx * zx + zy * zy;
          if (zd < best) {
            best = zd;
            target = z;
          }
        }
        if (target) {
          v.cool = 1.15;
          v.dir = Math.abs(target.x - v.x) >= Math.abs(target.y - v.y) ? (target.x > v.x ? 2 : 3) : target.y > v.y ? 0 : 1;
          target.hp -= 16;
          target.stagger = 0.22;
          target.aggro = 7;
          s.tracers.push({ x0: v.x, y0: v.y - 12, x1: target.x, y1: target.y - 10, life: 0.06, max: 0.07 });
          if (target.hp <= 0 && !target.dead) {
            target.dead = true;
            target.corpse = 9;
            s.notices.push(`${v.name} dropped an infected`);
          }
        }
      }
      continue;
    }

    v.timer -= dt;
    const day = s.clock >= 7 * 60 && s.clock < 19 * 60;
    const tx = day ? v.jobX : v.homeX;
    const ty = day ? v.jobY : v.homeY;
    const hd = Math.hypot(tx - v.x, ty - v.y);
    if (hd > 16) stepToward(v, w, tx, ty, 17, dt);
    else {
      v.anim += dt * 1.3;
      if (v.timer <= 0) {
        v.timer = 3 + hash2(v.id, s.ticks, 3) * 5;
        v.dir = (Math.floor(hash2(v.id, s.ticks, 5) * 4) % 4) as Dir;
      }
    }
  }
}

export function villagerNear(w: World, x: number, y: number, r: number): boolean {
  for (const town of w.pois) {
    if (town.kind !== "town") continue;
    const dx = town.x - x;
    const dy = town.y - y;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}
