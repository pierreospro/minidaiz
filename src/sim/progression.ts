import type { GameState } from "./sim";

export interface Perk {
  level: number;
  name: string;
  desc: string;
}

export const PERKS: Perk[] = [
  { level: 2, name: "Field Dressing", desc: "+10 max health" },
  { level: 3, name: "Second Wind", desc: "stamina recovers 35% faster" },
  { level: 4, name: "Pack Mule", desc: "+5 carry capacity" },
  { level: 5, name: "Heavy Hands", desc: "melee hits +18%" },
  { level: 6, name: "Steady Aim", desc: "gun damage +12%" },
  { level: 7, name: "Trapper", desc: "hunger and thirst drain 15% slower" },
  { level: 8, name: "Thick Skin", desc: "gear armor +8%" },
  { level: 9, name: "Veteran", desc: "+15 max health" },
  { level: 10, name: "Survivor", desc: "+5 carry, +8% all damage" },
];

export const MAX_LEVEL = 10;

const THRESHOLDS = [0, 60, 150, 280, 450, 660, 920, 1230, 1600, 2020, 2500];

export function levelForXp(xp: number): number {
  let level = 1;
  for (let i = 1; i < THRESHOLDS.length; i++) {
    if (xp >= (THRESHOLDS[i] as number)) level = i + 1;
    else break;
  }
  return Math.min(MAX_LEVEL, level);
}

export function xpForLevel(level: number): number {
  return THRESHOLDS[Math.max(0, Math.min(THRESHOLDS.length - 1, level - 1))] as number;
}

export function xpForNext(level: number): number {
  if (level >= MAX_LEVEL) return xpForLevel(MAX_LEVEL);
  return xpForLevel(level + 1);
}

export function xpProgress(xp: number): { level: number; into: number; span: number; pct: number } {
  const level = levelForXp(xp);
  const base = xpForLevel(level);
  const next = xpForNext(level);
  const span = Math.max(1, next - base);
  const into = Math.max(0, xp - base);
  return { level, into, span, pct: level >= MAX_LEVEL ? 1 : Math.min(1, into / span) };
}

export function maxHpBonus(level: number): number {
  let bonus = 0;
  if (level >= 2) bonus += 10;
  if (level >= 9) bonus += 15;
  if (level >= 10) bonus += 5;
  return bonus;
}

export function carryBonus(level: number): number {
  return (level >= 4 ? 5 : 0) + (level >= 10 ? 5 : 0);
}

export function meleeMul(level: number): number {
  return 1 + (level >= 5 ? 0.18 : 0) + (level >= 10 ? 0.08 : 0);
}

export function gunMul(level: number): number {
  return 1 + (level >= 6 ? 0.12 : 0) + (level >= 10 ? 0.08 : 0);
}

export function staminaRegenMul(level: number): number {
  return level >= 3 ? 1.35 : 1;
}

export function drainMul(level: number): number {
  return level >= 7 ? 0.85 : 1;
}

export function armorBonus(level: number): number {
  return level >= 8 ? 0.08 : 0;
}

export function xpLevel(xp: number): number {
  return levelForXp(xp);
}

function perkFor(level: number): Perk | undefined {
  for (const p of PERKS) if (p.level === level) return p;
  return undefined;
}

export function syncProgression(s: GameState): void {
  const level = levelForXp(s.xp);
  const max = 100 + maxHpBonus(level);
  if (s.player.maxHp !== max) s.player.maxHp = max;
  if (s.player.hp > max) s.player.hp = max;
  s.player.blood = Math.min(max * 55, s.player.hp * 55);
}

export function gainXp(s: GameState, amount: number): void {
  if (s.dead || !Number.isFinite(amount) || amount <= 0) return;
  const before = levelForXp(s.xp);
  s.xp += amount;
  const after = levelForXp(s.xp);
  if (after <= before) return;
  const oldMax = s.player.maxHp;
  syncProgression(s);
  const gainedHp = Math.max(0, s.player.maxHp - oldMax);
  if (gainedHp > 0) {
    s.player.hp = Math.min(s.player.maxHp, s.player.hp + gainedHp);
    s.player.blood = Math.min(s.player.maxHp * 55, s.player.hp * 55);
  }
  for (let level = before + 1; level <= after; level++) {
    const perk = perkFor(level);
    s.notices.push(perk ? `Level ${level}: ${perk.name} - ${perk.desc}` : `Level ${level}`);
  }
}
