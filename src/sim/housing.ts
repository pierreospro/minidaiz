import type { GameState } from "./sim";
import { inTown as worldInTown, townOf, type World } from "./world";
import { addFriendship, friendship, type Folk } from "./townsfolk";
import { goldTotal, payGold } from "./economy";

/**
 * A place to sleep is the first thing a survivor actually needs. There are
 * three ways to get one and they cost different things:
 *
 *  - buy a lot inside a town (gold, permanent)
 *  - claim open ground out in the wild (free, permanent, no walls around you)
 *  - rent a room at the inn, or earn a bed at a friend's house for a few days
 */
export const PLOT_COST = 3000;
export const ROOM_RENT = 22;
export const FRIEND_STAY_DAYS = 3;
export const FRIEND_GATE = 50;

export type HomeKind = "owned" | "rented" | "friend";

export interface Home {
  x: number;
  y: number;
  town: string;
  kind: HomeKind;
  /** Day the stay runs out; 0 means permanent. */
  until: number;
}

/** Town land, with a pad so the shops on the edge still count as the town. */
export function inTown(w: World, x: number, y: number): string | null {
  const t = townOf(w, x, y);
  if (t) return t.name;
  if (!worldInTown(w, x, y, 10 * 16)) return null;
  let best: { name: string; d: number } | null = null;
  for (const p of w.pois) {
    if (p.kind !== "town") continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (!best || d < best.d) best = { name: p.name, d };
  }
  return best ? best.name : null;
}

/** True when the town still has a free lot for sale. */
export function plotAvailable(state: GameState, w: World): { ok: boolean; reason: string; cost: number; town: string } {
  const town = inTown(w, state.player.x, state.player.y);
  if (!town) return { ok: false, reason: "You have to stand in a town to buy a lot", cost: PLOT_COST, town: "" };
  const taken = state.home && state.home.town === town && state.home.kind === "owned";
  if (taken) return { ok: false, reason: `You already own the lot in ${town}`, cost: PLOT_COST, town };
  if (goldTotal(state.inventory) < PLOT_COST) {
    return { ok: false, reason: `A lot costs ${PLOT_COST} gold`, cost: PLOT_COST, town };
  }
  return { ok: true, reason: "", cost: PLOT_COST, town };
}

export function claimPlot(state: GameState, w: World): { ok: boolean; msg: string } {
  const check = plotAvailable(state, w);
  if (!check.ok) return { ok: false, msg: check.reason };
  payGold(state.inventory, check.cost);
  state.home = { x: state.player.x, y: state.player.y, town: check.town, kind: "owned", until: 0 };
  return { ok: true, msg: `Bought a lot in ${check.town}. It's yours now.` };
}

export function claimWild(state: GameState, w: World): { ok: boolean; msg: string } {
  if (inTown(w, state.player.x, state.player.y)) {
    return { ok: false, msg: "Ground inside a town has an owner - buy the lot instead" };
  }
  if (state.home && state.home.kind === "owned") {
    return { ok: false, msg: `You already hold land near ${state.home.town || "here"}` };
  }
  state.home = { x: state.player.x, y: state.player.y, town: "", kind: "owned", until: 0 };
  return { ok: true, msg: "Staked a claim. Nobody owns this ground but you." };
}

export function canRentRoom(state: GameState, f: Folk): { ok: boolean; reason: string; cost: number } {
  const cost = f.rent > 0 ? f.rent : ROOM_RENT;
  if (f.prof !== "innkeeper") return { ok: false, reason: "", cost };
  // A bed you own is a 3000 gold lot; a 22 gold night must not silently
  // replace it. Renting is for people with nowhere to sleep.
  if (state.home?.kind === "owned") {
    return { ok: false, reason: "You already own a bed — a room would replace it", cost };
  }
  if (goldTotal(state.inventory) < cost) return { ok: false, reason: `A room is ${cost} gold a night`, cost };
  return { ok: true, reason: "", cost };
}

export function rentRoom(state: GameState, f: Folk): { ok: boolean; msg: string } {
  const check = canRentRoom(state, f);
  if (!check.ok) return { ok: false, msg: check.reason || "No rooms to let" };
  payGold(state.inventory, check.cost);
  const day = state.day;
  state.home = { x: f.home.x, y: f.home.y, town: f.town, kind: "rented", until: day + 1 };
  return { ok: true, msg: `${f.name} hands you a key. Paid ${check.cost} gold for the night.` };
}

export function canStayWith(state: GameState, f: Folk): { ok: boolean; reason: string } {
  if (f.prof === "innkeeper") return { ok: false, reason: "" };
  // Same reasoning as the inn: a friend's floor must not overwrite a lot.
  if (state.home?.kind === "owned") {
    return { ok: false, reason: `You already own a bed — ${f.name}'s floor would replace it` };
  }
  const v = friendship(state, f);
  if (v < FRIEND_GATE) {
    return { ok: false, reason: `${f.name} doesn't know you well enough to put you up` };
  }
  return { ok: true, reason: "" };
}

export function stayWith(state: GameState, f: Folk): { ok: boolean; msg: string } {
  const check = canStayWith(state, f);
  if (!check.ok) return { ok: false, msg: check.reason };
  const days = friendship(state, f) >= 80 ? FRIEND_STAY_DAYS + 3 : FRIEND_STAY_DAYS;
  state.home = { x: f.home.x, y: f.home.y, town: f.town, kind: "friend", until: state.day + days };
  return { ok: true, msg: `${f.name} clears a corner for you. ${days} nights, no charge.` };
}

/** Beds inside buildings count as a place to sleep, but only if you belong there. */
export function homeIsCurrent(state: GameState): boolean {
  const h = state.home;
  if (!h) return false;
  if (h.kind === "owned") return true;
  return state.day <= h.until;
}

export function homeLabel(state: GameState): string {
  const h = state.home;
  if (!h) return "no bed";
  if (h.kind === "owned") return h.town ? `lot in ${h.town}` : "homestead in the wild";
  if (h.kind === "rented") return homeIsCurrent(state) ? `room in ${h.town}` : `room in ${h.town} (expired)`;
  return homeIsCurrent(state) ? `staying with a friend in ${h.town}` : `friend's floor in ${h.town} (over)`;
}

/** Talking to someone warms them to you; buying from their shop does too. */
export function chatWith(state: GameState, f: Folk, clock: number): number {
  const before = friendship(state, f);
  const gain = before >= 80 ? 0 : 2;
  return addFriendship(state, f, gain);
}

export function giftItem(state: GameState, f: Folk, id: string, value: number): { ok: boolean; msg: string } {
  const have = state.inventory[id] ?? 0;
  if (have <= 0) return { ok: false, msg: `You have no ${id}` };
  if (have === 1) delete state.inventory[id];
  else state.inventory[id] = have - 1;
  const before = friendship(state, f);
  // A non-finite price (a caller bug, a broken item table) used to write NaN
  // into the friendship record, which then compared false against every gate
  // forever. A gift is always worth at least one point.
  const worth = Number.isFinite(value) ? Math.max(1, Math.min(12, Math.round(value / 3))) : 1;
  const after = addFriendship(state, f, worth);
  return {
    ok: true,
    msg: `${f.name} takes it. Friendship ${before} -> ${after}.`,
  };
}
