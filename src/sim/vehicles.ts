import { blockedAt, walkableNear, WORLD_PX, type World } from "./world";
import type { GameState } from "./sim";

export interface Vehicle {
  x: number;
  y: number;
  angle: number;
  speed: number;
  fuel: number;
  hp: number;
  armor: number;
}

export function createVehicle(w: World): Vehicle {
  const spot = walkableNear(w, w.spawn.x + 72, w.spawn.y + 16);
  return { x: spot.x, y: spot.y, angle: 0, speed: 0, fuel: 65, hp: 160, armor: 0 };
}

export function nearestVehicle(s: GameState): Vehicle | null {
  const v = s.vehicle;
  if (!v) return null;
  const dx = v.x - s.player.x;
  const dy = v.y - s.player.y;
  return dx * dx + dy * dy < 42 * 42 ? v : null;
}

export function enterVehicle(s: GameState): boolean {
  if (s.driving) return false;
  if (!nearestVehicle(s)) {
    s.notices.push("No vehicle nearby");
    return false;
  }
  s.driving = true;
  s.notices.push("Engine on. WASD to drive, T to exit");
  return true;
}

export function exitVehicle(s: GameState): boolean {
  if (!s.driving || !s.vehicle) return false;
  s.driving = false;
  s.vehicle.speed = 0;
  s.player.x = s.vehicle.x + 24;
  s.player.y = s.vehicle.y + 8;
  s.notices.push("Engine off");
  return true;
}

export function refuel(s: GameState): boolean {
  const v = s.vehicle;
  if (!v) return false;
  const cans = s.inventory.fuel ?? 0;
  if (cans <= 0) {
    s.notices.push("No fuel can");
    return false;
  }
  if (v.fuel >= 100) {
    s.notices.push("Tank is full");
    return false;
  }
  s.inventory.fuel = cans - 1;
  if (s.inventory.fuel <= 0) delete s.inventory.fuel;
  v.fuel = Math.min(100, v.fuel + 35);
  s.notices.push("Refueled +35");
  return true;
}

export const VEHICLE_ARMOR_MAX = 3;
export const VEHICLE_ARMOR_COST = { scrap: 3, wood: 2 } as const;

export function vehicleNear(s: GameState): boolean {
  const v = s.vehicle;
  if (!v) return false;
  const dx = v.x - s.player.x;
  const dy = v.y - s.player.y;
  return dx * dx + dy * dy < 56 * 56;
}

export function upgradeVehicle(s: GameState): boolean {
  const v = s.vehicle;
  if (!v || !vehicleNear(s)) {
    s.notices.push("Stand next to the camper");
    return false;
  }
  if (v.armor >= VEHICLE_ARMOR_MAX) {
    s.notices.push("Camper armour is maxed");
    return false;
  }
  if ((s.inventory.scrap ?? 0) < VEHICLE_ARMOR_COST.scrap || (s.inventory.wood ?? 0) < VEHICLE_ARMOR_COST.wood) {
    s.notices.push(`Need ${VEHICLE_ARMOR_COST.scrap} scrap and ${VEHICLE_ARMOR_COST.wood} wood`);
    return false;
  }
  s.inventory.scrap = (s.inventory.scrap as number) - VEHICLE_ARMOR_COST.scrap;
  if ((s.inventory.scrap as number) <= 0) delete s.inventory.scrap;
  s.inventory.wood = (s.inventory.wood as number) - VEHICLE_ARMOR_COST.wood;
  if ((s.inventory.wood as number) <= 0) delete s.inventory.wood;
  v.armor += 1;
  s.notices.push(`Camper armour ${v.armor}/${VEHICLE_ARMOR_MAX} welded on`);
  return true;
}

function damageVehicle(s: GameState, amount: number): void {
  const v = s.vehicle;
  if (!v) return;
  const reduced = amount * (1 - Math.min(0.6, v.armor * 0.2));
  v.hp = Math.max(0, v.hp - reduced);
  v.speed *= 0.2;
  if (v.hp <= 0) {
    s.driving = false;
    s.player.x = v.x + 26;
    s.player.y = v.y + 10;
    s.notices.push("The truck is wrecked");
  }
}

export function updateVehicle(s: GameState, w: World, dt: number, up: boolean, down: boolean, left: boolean, right: boolean): void {
  const v = s.vehicle;
  if (!v || !s.driving) {
    if (v) v.speed *= Math.max(0, 1 - dt * 4);
    return;
  }
  if (v.hp <= 0) {
    s.driving = false;
    return;
  }
  if (v.fuel <= 0) {
    v.speed *= Math.max(0, 1 - dt * 2);
    s.notices.length = 0;
    return;
  }
  const throttle = up ? 1 : down ? -1 : 0;
  const maxSpeed = 118;
  if (throttle !== 0) {
    v.speed += throttle * 95 * dt;
    v.fuel = Math.max(0, v.fuel - dt * 0.55);
  } else {
    v.speed *= Math.max(0, 1 - dt * 1.1);
  }
  v.speed = Math.max(-46, Math.min(maxSpeed, v.speed));
  const steer = (left ? -1 : 0) + (right ? 1 : 0);
  if (Math.abs(v.speed) > 4) v.angle += steer * dt * 1.9 * Math.min(1, Math.abs(v.speed) / 55) * Math.sign(v.speed);
  const nx = v.x + Math.cos(v.angle) * v.speed * dt;
  const ny = v.y + Math.sin(v.angle) * v.speed * dt;
  let hitWall = false;
  if (!blockedAt(w, nx, v.y)) v.x = nx;
  else hitWall = true;
  if (!blockedAt(w, v.x, ny)) v.y = ny;
  else hitWall = true;
  v.x = Math.min(WORLD_PX - 20, Math.max(20, v.x));
  v.y = Math.min(WORLD_PX - 16, Math.max(16, v.y));
  if (hitWall && Math.abs(v.speed) > 24) {
    damageVehicle(s, Math.abs(v.speed) * 0.18);
    s.player.hurtT = Math.max(s.player.hurtT, 0.25);
    s.notices.push("Crashed");
  }
  s.player.x = v.x;
  s.player.y = v.y;

  for (const z of s.zombies) {
    if (z.dead) continue;
    const dx = z.x - v.x;
    const dy = z.y - v.y;
    const spike = v.armor > 0 && dx * dx + dy * dy < 30 * 30 && z.stagger <= 0;
    if (spike) {
      z.hp -= 5 + v.armor * 4;
      z.stagger = 0.6;
      z.aggro = 9;
      v.speed *= 0.94;
      continue;
    }
    if (dx * dx + dy * dy < 24 * 24 && Math.abs(v.speed) > 26) {
      z.hp -= Math.abs(v.speed) * (0.9 + v.armor * 0.12);
      z.stagger = 0.5;
      z.aggro = 9;
      if (z.hp <= 0) {
        z.dead = true;
        z.corpse = 9;
        s.kills += 1;
        s.notices.push("Hit an infected");
      }
      v.speed *= 0.78;
      v.hp = Math.max(0, v.hp - 1.5);
    }
  }
}
