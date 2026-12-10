import type { GameState } from "./sim";
import { U } from "./world";

export type WeaponId = "pistol" | "smg" | "rifle" | "carbine" | "shotgun";
export type AttachmentId = "scope" | "suppressor" | "extMag";

export interface WeaponDef {
  id: WeaponId;
  name: string;
  ammo: string;
  damage: number;
  pellets: number;
  spread: number;
  range: number;
  cooldown: number;
  mag: number;
  reload: number;
  noise: number;
  kick: number;
}

export interface WeaponInstance {
  id: WeaponId;
  mag: number;
  condition: number;
  attachments: AttachmentId[];
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: "pistol",
    name: "Makarov",
    ammo: "pistolAmmo",
    damage: 26,
    pellets: 1,
    spread: 0.1,
    range: 260 * U,
    cooldown: 0.26,
    mag: 8,
    reload: 1.3,
    noise: 520,
    kick: 1.6,
  },
  smg: {
    id: "smg",
    name: "MP5",
    ammo: "pistolAmmo",
    damage: 17,
    pellets: 1,
    spread: 0.12,
    range: 215 * U,
    cooldown: 0.11,
    mag: 25,
    reload: 1.7,
    noise: 470,
    kick: 1.1,
  },
  rifle: {
    id: "rifle",
    name: "Hunting Rifle",
    ammo: "rifleAmmo",
    damage: 62,
    pellets: 1,
    spread: 0.035,
    range: 520 * U,
    cooldown: 0.95,
    mag: 5,
    reload: 2,
    noise: 780,
    kick: 3.4,
  },
  carbine: {
    id: "carbine",
    name: "SKS Carbine",
    ammo: "rifleAmmo",
    damage: 44,
    pellets: 1,
    spread: 0.055,
    range: 420 * U,
    cooldown: 0.32,
    mag: 10,
    reload: 1.9,
    noise: 700,
    kick: 2.2,
  },
  shotgun: {
    id: "shotgun",
    name: "Pump Shotgun",
    ammo: "shells",
    damage: 13,
    pellets: 6,
    spread: 0.17,
    range: 185 * U,
    cooldown: 1,
    mag: 6,
    reload: 2.2,
    noise: 720,
    kick: 4.2,
  },
};

export const WEAPON_ITEM: Record<string, WeaponId> = {
  pistol: "pistol",
  smg: "smg",
  rifle: "rifle",
  carbine: "carbine",
  shotgun: "shotgun",
};

export const ATTACHMENT_NAME: Record<AttachmentId, string> = {
  scope: "Scope",
  suppressor: "Suppressor",
  extMag: "Extended Mag",
};

export function isWeaponItem(id: string): boolean {
  return id in WEAPON_ITEM;
}

export function isAttachmentItem(id: string): id is AttachmentId {
  return id === "scope" || id === "suppressor" || id === "extMag";
}

export function createWeapon(id: WeaponId): WeaponInstance {
  return { id, mag: WEAPONS[id].mag, condition: 100, attachments: [] };
}

export function magCapacity(w: WeaponInstance): number {
  const def = WEAPONS[w.id];
  return w.attachments.includes("extMag") ? Math.round(def.mag * 1.6) : def.mag;
}

export function weaponSpread(w: WeaponInstance, standing: number): number {
  const def = WEAPONS[w.id];
  const wear = 1 + (100 - w.condition) * 0.008;
  const scope = w.attachments.includes("scope") ? 0.72 : 1;
  return def.spread * wear * scope * standing;
}

export function weaponRange(w: WeaponInstance): number {
  return WEAPONS[w.id].range + (w.attachments.includes("scope") ? 60 : 0);
}

export function weaponNoise(w: WeaponInstance): number {
  return WEAPONS[w.id].noise * (w.attachments.includes("suppressor") ? 0.35 : 1);
}

export function weaponDamage(w: WeaponInstance): number {
  return WEAPONS[w.id].damage * (0.72 + (w.condition / 100) * 0.28);
}

export function activeWeapon(s: GameState): WeaponInstance | null {
  return s.weapons[s.slot] ?? null;
}

export function carryWeapon(s: GameState, w: WeaponInstance, quiet = false): boolean {
  for (let i = 0; i < s.weapons.length; i++) {
    if (!s.weapons[i]) {
      s.weapons[i] = w;
      if (s.slot < 0 || !s.weapons[s.slot]) s.slot = i;
      // A purchase or a craft is not a pickup; callers that already explain
      // themselves pass quiet = true to avoid a second, wrong message.
      if (!quiet) s.notices.push(`Picked up ${WEAPONS[w.id].name}`);
      return true;
    }
  }
  return false;
}

export function switchWeapon(s: GameState, slot: number): boolean {
  if (slot < 0 || slot >= s.weapons.length) return false;
  if (!s.weapons[slot]) return false;
  if (s.reloadT > 0) {
    s.reloadT = 0;
    s.notices.push("Reload interrupted");
  }
  s.slot = slot;
  return true;
}

export function bestAttachmentTarget(s: GameState, id: AttachmentId): WeaponInstance | null {
  for (const w of s.weapons) {
    if (!w) continue;
    if (w.attachments.includes(id)) continue;
    if (id === "extMag" && Math.round(WEAPONS[w.id].mag * 1.6) <= w.mag) continue;
    return w;
  }
  return null;
}

export function attachItem(s: GameState, id: AttachmentId, target: WeaponInstance): void {
  target.attachments.push(id);
  s.notices.push(`${ATTACHMENT_NAME[id]} attached to ${WEAPONS[target.id].name}`);
  if (id === "extMag") target.mag = magCapacity(target);
}

export function startReload(s: GameState): boolean {
  const w = activeWeapon(s);
  if (!w || s.reloadT > 0) return false;
  const cap = magCapacity(w);
  if (w.mag >= cap) return false;
  const def = WEAPONS[w.id];
  const spare = s.inventory[def.ammo] ?? 0;
  if (spare <= 0) {
    s.notices.push(`No ${def.ammo === "pistolAmmo" ? "9mm" : def.ammo === "rifleAmmo" ? "rifle" : "shotgun"} ammo`);
    return false;
  }
  s.reloadT = def.reload;
  s.reloadSlot = s.slot;
  s.notices.push(`Reloading ${def.name}`);
  return true;
}

export function updateWeapons(s: GameState, dt: number): void {
  if (s.reloadT <= 0) return;
  s.reloadT = Math.max(0, s.reloadT - dt);
  if (s.reloadT > 0) return;
  const w = s.weapons[s.reloadSlot];
  if (!w) return;
  const def = WEAPONS[w.id];
  const cap = magCapacity(w);
  const need = cap - w.mag;
  const spare = s.inventory[def.ammo] ?? 0;
  const take = Math.min(need, spare);
  if (take <= 0) return;
  w.mag += take;
  if (spare - take <= 0) delete s.inventory[def.ammo];
  else s.inventory[def.ammo] = spare - take;
  s.notices.push(`Loaded ${take}`);
}

export function ammoFor(s: GameState, w: WeaponInstance): number {
  return s.inventory[WEAPONS[w.id].ammo] ?? 0;
}

export function repairWeapon(s: GameState, index: number, amount = 40): boolean {
  const w = s.weapons[index];
  if (!w) return false;
  if (w.condition >= 99.5) {
    s.notices.push("Already in good shape");
    return false;
  }
  if ((s.inventory.ductTape ?? 0) <= 0) {
    s.notices.push("Need duct tape to repair");
    return false;
  }
  const have = s.inventory.ductTape ?? 0;
  if (have <= 1) delete s.inventory.ductTape;
  else s.inventory.ductTape = have - 1;
  w.condition = Math.min(100, w.condition + amount);
  s.notices.push(`Repaired ${WEAPONS[w.id].name} to ${Math.round(w.condition)}%`);
  return true;
}
