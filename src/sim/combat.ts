import { hash2 } from "../engine/rng";
import { blockedAt, inTown, townOf, U, WORLD_PX, type World } from "./world";
import type { LootStack } from "./loot";
import { addInfection, addWound, applyDamage, armWoundPenalty, bandage as patchWounds, spendStamina } from "./survival";
import {
  WEAPONS,
  activeWeapon,
  magCapacity,
  startReload,
  weaponDamage,
  weaponNoise,
  weaponRange,
  weaponSpread,
} from "./weapons";
import { armorOf, meleeBonusOf } from "./equipment";
import { armorBonus, gainXp, gunMul, levelForXp, meleeMul } from "./progression";
import { gainProficiency, profDamageMul, profLevel, profSpreadMul } from "./proficiency";
import { solidAt, type Dir, type GameState } from "./sim";

export const PLAYER_MAX_HP = 100;
export const MELEE_RANGE = 34 * 2;
export const MELEE_DAMAGE = 38;
export const MELEE_COOLDOWN = 0.42;
export const CORPSE_LIFE = 75;
export const ZOMBIE_MAX = 26;
export const DAY_TARGET = 8;
export const NIGHT_TARGET = 15;

export type ZombieKind = "walker" | "runner" | "bandit";
export type ZombieState = "wander" | "chase" | "wind" | "flee";

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  dir: Dir;
  hp: number;
  maxHp: number;
  anim: number;
  state: ZombieState;
  wx: number;
  wy: number;
  timer: number;
  attackCd: number;
  flash: number;
  stagger: number;
  aggro: number;
  dead: boolean;
  corpse: number;
  loot: LootStack[];
  seed: number;
}

export type ParticleKind = "blood" | "dust" | "flash" | "spark";

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  kind: ParticleKind;
}

interface KindDef {
  hp: number;
  speed: number;
  chase: number;
  damage: number;
  detect: number;
}

const KINDS: Record<ZombieKind, KindDef> = {
  walker: { hp: 66, speed: 23, chase: 43, damage: 9, detect: 176 },
  runner: { hp: 50, speed: 30, chase: 66, damage: 13, detect: 214 },
  bandit: { hp: 58, speed: 34, chase: 58, damage: 10, detect: 250 },
};

export const ZOMBIE_NAME: Record<ZombieKind, string> = {
  walker: "Infected",
  runner: "Runner",
  bandit: "Bandit",
};

const TAU = Math.PI * 2;

function nightNow(clock: number): number {
  const h = clock / 60;
  return (1 - Math.cos(((h - 13) / 24) * Math.PI * 2)) / 2;
}

const facing = (dir: Dir): [number, number] => {
  switch (dir) {
    case 0:
      return [0, 1];
    case 1:
      return [0, -1];
    case 2:
      return [1, 0];
    default:
      return [-1, 0];
  }
};

function clampWorld(x: number, y: number): [number, number] {
  return [
    Math.min(WORLD_PX - 8, Math.max(8, x)),
    Math.min(WORLD_PX - 2, Math.max(8, y)),
  ];
}

export function spawnZombie(s: GameState, w: World, x: number, y: number, kind: ZombieKind): Zombie {
  const [sx, sy] = clampWorld(x, y);
  const def = KINDS[kind];
  const z: Zombie = {
    id: s.nextZombieId++,
    kind,
    x: sx,
    y: sy,
    dir: 0,
    hp: def.hp,
    maxHp: def.hp,
    anim: hash2(sx, sy, s.seed) * 10,
    state: "wander",
    wx: sx,
    wy: sy,
    timer: 0,
    attackCd: 0.4,
    flash: 0,
    stagger: 0,
    aggro: 0,
    dead: false,
    corpse: 0,
    loot: [],
    seed: Math.floor(hash2(sx, sy, s.seed ^ 0x51f15e) * 0xffffff),
  };
  s.zombies.push(z);
  return z;
}

export function aliveZombies(s: GameState): number {
  let n = 0;
  for (const z of s.zombies) if (!z.dead) n++;
  return n;
}

function addParticles(
  s: GameState,
  x: number,
  y: number,
  count: number,
  kind: ParticleKind,
  seed: number,
): void {
  for (let i = 0; i < count; i++) {
    const a = hash2(seed, i * 17 + 3, s.ticks) * TAU;
    const sp = (18 + hash2(seed + i, s.ticks, 91) * 46) * U;
    const life = 0.28 + hash2(i, seed, s.ticks + 5) * 0.42;
    if (s.particles.length >= 180) s.particles.shift();
    s.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.65 - (kind === "blood" ? 12 : 4),
      life,
      max: life,
      size: kind === "blood" ? 0.9 + hash2(i, s.ticks, seed) * 1.1 : 0.7,
      kind,
    });
  }
}

function updateParticles(s: GameState, dt: number): void {
  for (const p of s.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.kind === "blood" ? 60 : 22) * dt;
    p.vx *= 1 - dt * 2.4;
  }
  if (s.particles.some((p) => p.life <= 0)) {
    s.particles = s.particles.filter((p) => p.life > 0);
  }
}

function moveBody(
  w: World,
  body: { x: number; y: number },
  dx: number,
  dy: number,
  speed: number,
  dt: number,
): boolean {
  const len = Math.hypot(dx, dy);
  if (len < 0.0001) return false;
  const ux = dx / len;
  const uy = dy / len;
  const step = speed * dt;

  const candidates: Array<[number, number]> = [
    [ux, uy],
    [ux, 0],
    [0, uy],
    [ux * 0.7071 - uy * 0.7071, uy * 0.7071 + ux * 0.7071],
    [ux * 0.7071 + uy * 0.7071, uy * 0.7071 - ux * 0.7071],
    [-uy, ux],
    [uy, -ux],
    [-ux, -uy],
  ];
  for (const [cx, cy] of candidates) {
    const nx = body.x + cx * step;
    const ny = body.y + cy * step;
    if (blockedAt(w, nx, ny)) continue;
    body.x = nx;
    body.y = ny;
    const [wx, wy] = clampWorld(body.x, body.y);
    body.x = wx;
    body.y = wy;
    return true;
  }
  return false;
}

function dropOnKill(s: GameState, z: Zombie): LootStack[] {
  const stacks: LootStack[] = [];
  if (z.kind === "bandit") {
    if (hash2(z.seed, 3, s.seed) < 0.55) {
      stacks.push({ id: "pistolAmmo", n: 3 + Math.floor(hash2(z.seed, 4, s.seed) * 4) });
    } else {
      stacks.push({ id: "bandage", n: 1 });
    }
    if (hash2(z.seed, 5, s.seed) < 0.45) stacks.push({ id: "scrap", n: 1 });
    return stacks;
  }
  const roll = hash2(z.seed, s.kills, s.seed);
  if (roll > 0.62) return stacks;
  const pick = hash2(z.seed, s.ticks, s.seed ^ 0xabc);
  if (pick < 0.34) stacks.push({ id: "cloth", n: 1 + Math.floor(hash2(z.seed, 7, s.seed) * 2) });
  else if (pick < 0.64) stacks.push({ id: "bandage", n: 1 });
  else if (pick < 0.84) stacks.push({ id: "scrap", n: 1 });
  else stacks.push({ id: "energyBar", n: 1 });
  return stacks;
}

function applyHit(
  s: GameState,
  w: World,
  z: Zombie,
  damage: number,
  fx: number,
  fy: number,
  push: number,
  blood: number,
): void {
  z.hp -= damage;
  z.flash = 0.16;
  z.stagger = 0.16;
  z.aggro = 8;
  addParticles(s, z.x, z.y - 8, blood, "blood", z.seed ^ s.ticks);
  const nx = z.x + fx * push;
  const ny = z.y + fy * push;
  if (!blockedAt(w, nx, z.y) && !solidAt(s, nx, z.y)) z.x = nx;
  if (!blockedAt(w, z.x, ny) && !solidAt(s, z.x, ny)) z.y = ny;
  z.x = Math.min(WORLD_PX - 8, Math.max(8, z.x));
  z.y = Math.min(WORLD_PX - 2, Math.max(8, z.y));

  if (z.hp <= 0) {
    z.dead = true;
    z.corpse = CORPSE_LIFE;
    s.kills += 1;
    if (z.kind === "bandit") {
      s.reputation += 1;
      if (s.reputation === 4) s.notices.push("The settlers have started to trust you");
    }
    gainXp(s, z.kind === "bandit" ? 30 : z.kind === "runner" ? 18 : 12);
    z.loot = dropOnKill(s, z);
    s.notices.push(`Downed ${ZOMBIE_NAME[z.kind].toLowerCase()}${z.loot.length > 0 ? " - loot the body" : ""}`);
    addParticles(s, z.x, z.y - 6, 12, "blood", z.seed ^ 0x77);
  }
}

function hitZombie(s: GameState, w: World, z: Zombie, dir: Dir, damage: number): void {
  const [fx, fy] = facing(dir);
  applyHit(s, w, z, damage, fx, fy, 13, 6);
}

function playerMelee(s: GameState, w: World): void {
  const p = s.player;
  if (s.dead || p.attackCd > 0) return;
  if (!spendStamina(s, 6)) return;
  p.attackCd = MELEE_COOLDOWN;
  p.attackT = 0.2;
  const [fx, fy] = facing(p.dir);

  let hit = 0;
  for (const z of s.zombies) {
    if (z.dead) continue;
    const dx = z.x - p.x;
    const dy = z.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > MELEE_RANGE) continue;
    if (d > 0.01) {
      const dot = (dx / d) * fx + (dy / d) * fy;
      if (dot < 0.45) continue;
    }
    hit++;
    hitZombie(s, w, z, p.dir, (MELEE_DAMAGE + meleeBonusOf(s.equipment)) * meleeMul(levelForXp(s.xp)));
  }

  addParticles(s, p.x + fx * 20, p.y - 9 + fy * 12, hit > 0 ? 2 : 5, hit > 0 ? "blood" : "dust", s.ticks);
}

function aimAngle(s: GameState): number {
  const p = s.player;
  if (s.aimActive) {
    const dx = s.aimX - p.x;
    const dy = s.aimY - (p.y - 10);
    if (dx * dx + dy * dy > 36) return Math.atan2(dy, dx);
  }
  const [fx, fy] = facing(p.dir);
  return Math.atan2(fy, fx);
}

function wakeZombies(s: GameState, x: number, y: number, radius: number): void {
  const r2 = radius * radius;
  for (const z of s.zombies) {
    if (z.dead) continue;
    const dx = z.x - x;
    const dy = z.y - y;
    if (dx * dx + dy * dy <= r2) {
      z.aggro = 9;
      z.state = "chase";
      z.timer = 0.6;
    }
  }
}

function gunshot(s: GameState, w: World): boolean {
  const p = s.player;
  const weapon = activeWeapon(s);
  if (!weapon || s.dead || p.attackCd > 0 || s.reloadT > 0) return false;
  const def = WEAPONS[weapon.id];
  if (weapon.mag <= 0) {
    startReload(s);
    return false;
  }
  const angle = aimAngle(s);
  const prof = profLevel(s, weapon.id);
  const spread = weaponSpread(weapon, p.moving ? 1.7 : 1) * (1 + armWoundPenalty(s) * 1.5) * profSpreadMul(prof);
  const range = weaponRange(weapon);
  const dmg = weaponDamage(weapon) * gunMul(levelForXp(s.xp)) * profDamageMul(prof);
  const soft: Array<[number, number]> = [];
  for (const prop of w.soft) soft.push([prop.x, prop.y]);
  const softBlocked = (sx: number, sy: number): boolean => {
    for (const [fx, fy] of soft) {
      const dx = fx - sx;
      const dy = fy - sy;
      if (dx * dx + dy * dy < 144 * U * U) return true;
    }
    return false;
  };
  const ox = p.x + Math.cos(angle) * 11;
  const oy = p.y - 10 + Math.sin(angle) * 8;
  p.dir = Math.abs(Math.cos(angle)) > Math.abs(Math.sin(angle)) ? (Math.cos(angle) > 0 ? 2 : 3) : Math.sin(angle) > 0 ? 0 : 1;
  p.attackCd = def.cooldown;
  p.attackT = 0.12;
  weapon.mag -= 1;
  weapon.condition = Math.max(0, weapon.condition - 0.45);

  for (let pellet = 0; pellet < def.pellets; pellet++) {
    const jitter = (hash2(s.ticks, pellet * 31 + 7, s.seed) - 0.5) * spread;
    const a = angle + jitter;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    let endX = ox + ca * range;
    let endY = oy + sa * range;
    let hit: Zombie | null = null;
    let hitDist = range;
    for (let d = 10; d <= range; d += 6) {
      const sx = ox + ca * d;
      const sy = oy + sa * d;
      if (blockedAt(w, sx, sy) && !softBlocked(sx, sy)) {
        endX = sx;
        endY = sy;
        break;
      }
      for (const z of s.zombies) {
        if (z.dead) continue;
        const dx = z.x - sx;
        const dy = z.y - 9 * U - sy;
        if (dx * dx + dy * dy <= 81 * U * U) {
          hit = z;
          hitDist = d;
          break;
        }
      }
      if (hit) {
        endX = ox + ca * d;
        endY = oy + sa * d;
        break;
      }
    }
    if (hit) {
      const falloff = 1 - 0.35 * (hitDist / range);
      applyHit(s, w, hit, dmg * falloff * (def.pellets > 1 ? 0.9 : 1), ca, sa, def.kick * 2.2, def.pellets > 1 ? 3 : 7);
      gainProficiency(s, weapon.id, hit.dead ? 9 : 1);
    }
    s.tracers.push({ x0: ox, y0: oy, x1: endX, y1: endY, life: 0.07, max: 0.07 });
  }

  addParticles(s, ox, oy, 2, "flash", s.ticks ^ 0x5a);
  addParticles(s, p.x + Math.cos(angle) * 9, p.y - 12, 2, "spark", s.ticks ^ 0x33);
  s.bloodDrops += 0;
  wakeZombies(s, p.x, p.y, weaponNoise(weapon));
  return true;
}

export function damagePlayer(
  s: GameState,
  amount: number,
  fromX: number,
  fromY: number,
  bite = false,
): boolean {
  const p = s.player;
  if (s.dead || p.iframe > 0) return false;
  // infected cannot reach anyone standing on an upper floor
  if ((p.pz ?? 0) > 0) return false;
  const armor = Math.min(0.7, armorOf(s.equipment) + armorBonus(levelForXp(s.xp)));
  const reduced = amount * (1 - armor);
  applyDamage(s, reduced, bite ? "Killed by the infected" : "Wounds");
  p.iframe = 0.42;
  p.hurtT = 0.55;
  addParticles(s, (p.x + fromX) / 2, (p.y + fromY) / 2 - 8, 5, "blood", s.ticks ^ 0x2b);
  if (bite && !s.dead) {
    const roll = hash2(s.ticks, Math.imul(fromX | 0, 7) ^ (fromY | 0), s.seed);
    if (roll < 0.34) {
      const pick = hash2(s.ticks, Math.imul(fromY | 0, 5), s.seed ^ 0x51);
      const zone = pick < 0.1 ? 0 : pick < 0.44 ? 1 : pick < 0.62 ? 2 : pick < 0.78 ? 3 : pick < 0.89 ? 4 : 5;
      addWound(s, zone, roll < 0.09 ? 2 : 1);
    }
    addInfection(s, 4 + hash2(s.ticks, Math.imul(fromX | 0, 3), s.seed ^ 0x99) * 7);
  }
  return true;
}

export function useBandage(s: GameState): boolean {
  return patchWounds(s);
}

function trySpawn(s: GameState, w: World): void {
  const p = s.player;
  const night = nightNow(s.clock);
  const target = night > 0.5 ? NIGHT_TARGET : DAY_TARGET;
  if (aliveZombies(s) >= target || s.zombies.length >= ZOMBIE_MAX) return;

  for (let attempt = 0; attempt < 14; attempt++) {
    const a = hash2(s.ticks, attempt * 31 + 1, s.seed) * TAU;
    const dist = (260 + hash2(attempt * 7 + 5, s.ticks, s.seed ^ 0x9e37) * 160) * U;
    const x = p.x + Math.cos(a) * dist;
    const y = p.y + Math.sin(a) * dist;
    if (x < 40 || y < 40 || x > WORLD_PX - 40 || y > WORLD_PX - 40) continue;
    if (blockedAt(w, x, y)) continue;
    if (inTown(w, x, y, 90 * U)) continue;
    const hx = x - w.spawn.x;
    const hy = y - w.spawn.y;
    if (hx * hx + hy * hy < 340 * 340 * U * U) continue;
    let crowded = false;
    for (const z of s.zombies) {
      if (z.dead) continue;
      const zdx = z.x - x;
      const zdy = z.y - y;
      if (zdx * zdx + zdy * zdy < 46 * 46 * U * U) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;
    const runnerChance = night > 0.5 ? 0.4 : 0.12;
    const kind: ZombieKind = hash2(s.ticks, attempt + 17, s.seed ^ 0x44) < runnerChance ? "runner" : "walker";
    spawnZombie(s, w, x, y, kind);
    return;
  }
}

function updateZombie(s: GameState, w: World, z: Zombie, dt: number): void {
  z.flash = Math.max(0, z.flash - dt);
  z.stagger = Math.max(0, z.stagger - dt);
  z.attackCd = Math.max(0, z.attackCd - dt);

  if (z.dead) {
    z.corpse -= dt;
    return;
  }

  const p = s.player;
  const def = KINDS[z.kind];
  const town = townOf(w, z.x, z.y);
  if (town) {
    // Safe zone: infected that wander in are pushed straight back out.
    const ax = z.x - town.x;
    const ay = z.y - town.y;
    const alen = Math.hypot(ax, ay) || 1;
    z.aggro = 0;
    z.state = "wander";
    z.anim += dt * 3.4;
    moveBody(w, z, ax / alen, ay / alen, def.speed * 1.35, dt);
    return;
  }
  const dx = p.x - z.x;
  const dy = p.y - z.y;
  const dist = Math.hypot(dx, dy);
  const night = nightNow(s.clock);
  const hx = p.x - w.spawn.x;
  const hy = p.y - w.spawn.y;
  const atCamp = hx * hx + hy * hy < 240 * 240;
  const detect = def.detect * (0.62 + night * 0.62) * (p.speed > 60 ? 1.35 : 1) * (atCamp ? 0.5 : 1);

  if (s.dead) {
    z.aggro = 0;
  } else if (dist < detect) {
    z.aggro = 3.5;
  } else {
    z.aggro = Math.max(0, z.aggro - dt);
  }

  if (z.aggro > 0 && !s.dead) {
    if (z.kind === "bandit" && z.hp < z.maxHp * 0.3) {
      if (z.state !== "flee") s.notices.push("A bandit is breaking off");
      z.state = "flee";
      z.anim += dt * 9;
      const ok = moveBody(w, z, -dx, -dy, def.chase * 1.06, dt);
      if (ok) {
        if (Math.abs(dx) >= Math.abs(dy)) z.dir = dx >= 0 ? 3 : 2;
        else z.dir = dy >= 0 ? 1 : 0;
      }
      return;
    }
    if (z.state === "wind") {
      z.timer -= dt;
      z.anim += dt * 4;
      if (z.timer <= 0) {
        if (dist < 26) damagePlayer(s, def.damage, z.x, z.y, true);
        z.state = "chase";
        z.attackCd = 1.05;
      }
      return;
    }
    z.state = "chase";
    z.anim += dt * 8;
    if (dist > 15) {
      const sp = z.stagger > 0 ? def.chase * 0.25 : def.chase;
      const ok = moveBody(w, z, dx, dy, sp, dt);
      if (ok) {
        if (Math.abs(dx) >= Math.abs(dy)) z.dir = dx >= 0 ? 2 : 3;
        else z.dir = dy >= 0 ? 0 : 1;
      }
    } else if (z.attackCd <= 0) {
      z.state = "wind";
      z.timer = 0.34;
      if (Math.abs(dx) >= Math.abs(dy)) z.dir = dx >= 0 ? 2 : 3;
      else z.dir = dy >= 0 ? 0 : 1;
    }
  } else {
    z.state = "wander";
    z.timer -= dt;
    if (z.timer <= 0) {
      const r = hash2(z.seed, s.ticks, s.seed ^ 0x1234);
      const r2 = hash2(z.seed + 9, s.ticks, s.seed ^ 0x5678);
      const lure = r2 < 0.35 && Math.hypot(p.x - z.x, p.y - z.y) < 460;
      const a = lure ? Math.atan2(p.y - z.y, p.x - z.x) + (r - 0.5) * 1.4 : r * TAU;
      const reach = lure ? 60 + r2 * 110 : 34 + r2 * 58;
      z.wx = z.x + Math.cos(a) * reach;
      z.wy = z.y + Math.sin(a) * reach;
      z.timer = r2 < 0.32 ? 1.4 + r * 1.6 : 2.6 + r * 3.6;
    }
    if (z.timer > 1.8) {
      z.anim += dt * 3.2;
      const ok = moveBody(w, z, z.wx - z.x, z.wy - z.y, def.speed, dt);
      if (ok) {
        const wdx = z.wx - z.x;
        const wdy = z.wy - z.y;
        if (Math.abs(wdx) >= Math.abs(wdy)) z.dir = wdx >= 0 ? 2 : 3;
        else z.dir = wdy >= 0 ? 0 : 1;
      }
    }
  }
}

function separate(s: GameState, w: World): void {
  const list = s.zombies;
  for (let i = 0; i < list.length; i++) {
    const a = list[i] as Zombie;
    if (a.dead) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j] as Zombie;
      if (b.dead) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 13 * 13 || d2 < 0.0001) continue;
      const d = Math.sqrt(d2);
      const push = (13 - d) * 0.5;
      const ux = dx / d;
      const uy = dy / d;
      if (!blockedAt(w, a.x - ux * push, a.y - uy * push)) {
        a.x -= ux * push;
        a.y -= uy * push;
      }
      if (!blockedAt(w, b.x + ux * push, b.y + uy * push)) {
        b.x += ux * push;
        b.y += uy * push;
      }
    }
  }
}

export function updateCombat(s: GameState, w: World, dt: number, attack: boolean, melee = false): void {
  const p = s.player;
  p.attackCd = Math.max(0, p.attackCd - dt);
  p.attackT = Math.max(0, p.attackT - dt);
  p.hurtT = Math.max(0, p.hurtT - dt);
  p.iframe = Math.max(0, p.iframe - dt);

  updateParticles(s, dt);

  if (s.dead) return;

  if (melee) playerMelee(s, w);
  else if (attack) {
    if (activeWeapon(s)) gunshot(s, w);
    else playerMelee(s, w);
  }

  for (const t of s.tracers) t.life -= dt;
  if (s.tracers.length && s.tracers[0]!.life <= 0) s.tracers = s.tracers.filter((t) => t.life > 0);

  s.spawnTimer -= dt;
  if (s.spawnTimer <= 0) {
    trySpawn(s, w);
    s.spawnTimer = nightNow(s.clock) > 0.5 ? 1.15 : 2.3;
  }

  for (const z of s.zombies) updateZombie(s, w, z, dt);
  separate(s, w);

  const keep: Zombie[] = [];
  for (const z of s.zombies) {
    if (z.dead && z.corpse <= 0) continue;
    if (!z.dead && z.aggro <= 0) {
      const ddx = z.x - p.x;
      const ddy = z.y - p.y;
      if (ddx * ddx + ddy * ddy > 1150 * 1150) continue;
    }
    z.x = Math.min(WORLD_PX - 8, Math.max(8, z.x));
    z.y = Math.min(WORLD_PX - 2, Math.max(8, z.y));
    keep.push(z);
  }
  if (keep.length !== s.zombies.length) s.zombies = keep;
}

export function zombieNear(s: GameState): Zombie | null {
  let best: Zombie | null = null;
  let bestD = Infinity;
  for (const z of s.zombies) {
    if (z.dead) continue;
    const dx = z.x - s.player.x;
    const dy = z.y - s.player.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = z;
    }
  }
  return best;
}

