import { blockedAt, walkableNear, WORLD_PX, type World } from "./world";
import type { GameState } from "./sim";

export type VehicleKind = "camper" | "pickup" | "hatch";

export interface VehicleSpec {
  name: string;
  maxSpeed: number;
  accel: number;
  fuel: number;
  hp: number;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  camper: { name: "Camper", maxSpeed: 112, accel: 88, fuel: 70, hp: 170 },
  pickup: { name: "Pickup", maxSpeed: 126, accel: 104, fuel: 60, hp: 150 },
  hatch: { name: "Hatchback", maxSpeed: 134, accel: 120, fuel: 46, hp: 118 },
};

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  y: number;
  angle: number;
  speed: number;
  fuel: number;
  hp: number;
  armor: number;
  /** Set the first time the tank runs dry, so the warning shows once. */
  ranDry?: boolean;
}

/** Three motors parked around the spawn town, one of each body. */
export function createVehicles(w: World): Vehicle[] {
  const spots: Array<[VehicleKind, number, number, number]> = [
    ["camper", 74, 18, 0.1],
    ["pickup", -66, 44, Math.PI * 0.55],
    ["hatch", 116, -58, Math.PI * 1.15],
  ];
  return spots.map(([kind, dx, dy, angle], i) => {
    const spot = walkableNear(w, w.spawn.x + dx, w.spawn.y + dy);
    const spec = VEHICLE_SPECS[kind];
    return { id: i + 1, kind, x: spot.x, y: spot.y, angle, speed: 0, fuel: spec.fuel, hp: spec.hp, armor: 0 };
  });
}

export function createVehicle(w: World): Vehicle {
  return createVehicles(w)[0]!;
}

export function vehicleName(v: Vehicle | null | undefined): string {
  return v ? VEHICLE_SPECS[v.kind].name : "vehicle";
}

export function nearestVehicle(s: GameState): Vehicle | null {
  let best: Vehicle | null = null;
  let bestD = 42 * 42 * 4;
  for (const v of s.vehicles) {
    const d = (v.x - s.player.x) ** 2 + (v.y - s.player.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

export function enterVehicle(s: GameState, target?: Vehicle | null): boolean {
  if (s.driving) return false;
  const v = target ?? nearestVehicle(s);
  if (!v) {
    s.notices.push("No vehicle nearby");
    return false;
  }
  s.vehicle = v;
  s.driving = true;
  s.notices.push(`${vehicleName(v)}: engine on. T to get out`);
  return true;
}

export function exitVehicle(s: GameState): boolean {
  const v = s.vehicle;
  if (!s.driving || !v) return false;
  s.driving = false;
  v.speed = 0;
  s.player.x = v.x + 24;
  s.player.y = v.y + 8;
  s.vehicle = null;
  s.notices.push("Engine off");
  return true;
}

export function refuel(s: GameState): boolean {
  const v = s.vehicle ?? nearestVehicle(s);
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
  // A topped-up tank can run dry again later, and should warn again.
  v.ranDry = false;
  s.notices.push("Refueled +35");
  return true;
}

export const VEHICLE_ARMOR_MAX = 3;
export const VEHICLE_ARMOR_COST = { scrap: 3, wood: 2 } as const;

export function vehicleNear(s: GameState): boolean {
  const v = s.vehicle ?? nearestVehicle(s);
  if (!v) return false;
  const dx = v.x - s.player.x;
  const dy = v.y - s.player.y;
  return dx * dx + dy * dy < 56 * 56;
}

export function upgradeVehicle(s: GameState): boolean {
  const v = s.vehicle ?? nearestVehicle(s);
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
    // A wreck ends the drive on the spot: the player is thrown clear and the
    // state must not keep pointing at a car it is no longer driving
    // (`driving: false` with a non-null `s.vehicle` made the HUD, refuel and
    // the save disagree about which car was live).
    s.driving = false;
    s.player.x = v.x + 26;
    s.player.y = v.y + 10;
    s.vehicle = null;
    s.notices.push("The truck is wrecked");
  }
}

export function updateVehicle(s: GameState, w: World, dt: number, up: boolean, down: boolean, left: boolean, right: boolean): void {
  const v = s.vehicle;
  if (!v || !s.driving) {
    for (const parked of s.vehicles) if (parked.speed) parked.speed *= Math.max(0, 1 - dt * 4);
    return;
  }
  if (v.hp <= 0) {
    s.driving = false;
    s.vehicle = null;
    return;
  }
  if (v.fuel <= 0) {
    // An empty tank used to run `s.notices.length = 0` on every tick: it wiped
    // every pending message (loot, levels, damage) and never said why the car
    // had stopped. Coast to a halt, say it once, keep the queue intact.
    v.speed *= Math.max(0, 1 - dt * 2);
    if (!v.ranDry) {
      v.ranDry = true;
      s.notices.push("Out of fuel — the engine dies");
    }
    s.player.x = v.x;
    s.player.y = v.y;
    return;
  }
  const spec = VEHICLE_SPECS[v.kind];
  const throttle = up ? 1 : down ? -1 : 0;
  const maxSpeed = spec.maxSpeed;
  if (throttle !== 0) {
    v.speed += throttle * spec.accel * dt;
    v.fuel = Math.max(0, v.fuel - dt * 0.55);
    // Warn at the moment the needle hits zero, not every tick afterwards.
    if (v.fuel <= 0 && !v.ranDry) {
      v.ranDry = true;
      s.notices.push("Out of fuel — the engine dies");
    }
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
    // A wreck ends the tick: without this the `s.player.x = v.x` below would
    // pull the thrown-clear player back into the wreck in the same frame.
    if (v.hp <= 0) return;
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
