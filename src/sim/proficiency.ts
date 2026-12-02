import type { GameState } from "./sim";

export const PROF_XP = [0, 25, 70, 140, 240, 380];

export function profLevel(s: GameState, weapon: string): number {
  const xp = s.proficiency[weapon] ?? 0;
  let level = 0;
  for (let i = 1; i < PROF_XP.length; i++) if (xp >= (PROF_XP[i] as number)) level = i;
  return level;
}

export function profProgress(s: GameState, weapon: string): { level: number; next: number | null; pct: number } {
  const xp = s.proficiency[weapon] ?? 0;
  const level = profLevel(s, weapon);
  const cur = PROF_XP[level] as number;
  const next = PROF_XP[level + 1] ?? null;
  if (next === null) return { level, next: null, pct: 1 };
  return { level, next, pct: Math.max(0, Math.min(1, (xp - cur) / (next - cur))) };
}

export function profDamageMul(level: number): number {
  return 1 + level * 0.025;
}

export function profSpreadMul(level: number): number {
  return Math.max(0.78, 1 - level * 0.03);
}

export function gainProficiency(s: GameState, weapon: string, amount: number): void {
  if (!Number.isFinite(amount) || amount <= 0) return;
  const before = profLevel(s, weapon);
  s.proficiency[weapon] = Math.max(0, (s.proficiency[weapon] ?? 0) + amount);
  const after = profLevel(s, weapon);
  if (after > before) s.notices.push(`${weapon.toUpperCase()} proficiency ${after}`);
}
