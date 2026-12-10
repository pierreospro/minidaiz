/**
 * Shelter: is the player under a roof, inside a car, or out in the open?
 *
 * Why this module exists
 * ----------------------
 * Warmth used to be a single outdoor formula: wind, rain and night drained it
 * wherever you stood. Two gameplay holes came from that:
 *
 * 1. The camper interior was a separate scene where the clock and the vitals
 *    froze (see `stepCamper`). It was the only way to survive a night without
 *    freezing, which is not what a survival game should teach.
 * 2. Standing inside a looted house offered no more protection than standing
 *    in the road, so the shelves-and-walls art was purely decorative.
 *
 * The rule implemented here is deliberately blunt and easy to reason about:
 * a roof stops most of the *loss*; it does not create heat. Only a fire does
 * that (see `updateVitals`). Each shelter class has an exposure multiplier and
 * a warmth floor, so a body that walks in already freezing warms up slowly
 * towards the floor instead of snapping to it or staying frozen forever.
 *
 * This file only reads state: no mutation, no randomness, so it is safe to
 * call from tests and from the renderer.
 */
import { TILE, type Building, type World } from "./world";
import type { GameState } from "./sim";

export type ShelterKind = "open" | "interior" | "vehicle";

/**
 * How much of the outdoor cold reaches a sheltered body, and the warmth level
 * below which the shelter stops the fall.
 *
 * - `interior` is a real building: thick walls, a roof, no wind. Drafty and
 *   unheated, hence 46 and not 100: you are not warm, you are merely not dying.
 * - `vehicle` is a steel shell on wheels: it kills the wind and the rain but
 *   the cab is not insulated like a house, so the floor is lower.
 * - `open` keeps the old behaviour exactly (multiplier 1, floor 0).
 */
export const SHELTER_PROFILE: Record<ShelterKind, { exposure: number; floor: number }> = {
  open: { exposure: 1, floor: 0 },
  interior: { exposure: 0.28, floor: 46 },
  vehicle: { exposure: 0.45, floor: 36 },
};

/** Warmth floor for a roofed interior, kept as a name because tests cite it. */
export const SHELTER_WARMTH_FLOOR = SHELTER_PROFILE.interior.floor;

/** Warmth gained per in-game hour by a body that is colder than the floor. */
export const SHELTER_WARMUP_PER_HOUR = 9;

/**
 * Vitals tick at this fraction of the normal rate while standing inside the
 * camper. The clock never slows: time is real, only the body is resting.
 */
export const SHELTER_VITALS_SCALE = 0.5;

/**
 * The building whose footprint contains this point, if any.
 *
 * `Building.x/y` are top-left tile coordinates and `w/h` are tile counts, so
 * the test is a plain rectangle check in pixels. Walls are part of the
 * rectangle on purpose: a body wedged in a doorway is out of the rain.
 */
export function buildingAt(w: World, x: number, y: number): Building | null {
  for (const b of w.buildings) {
    const x0 = b.x * TILE;
    const y0 = b.y * TILE;
    const x1 = (b.x + b.w) * TILE;
    const y1 = (b.y + b.h) * TILE;
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return b;
  }
  return null;
}

/**
 * Where the player currently is.
 *
 * Order matters: the camper interior and a moving car win over the map, since
 * a parked camper can sit inside a garage footprint. The camper interior is
 * reported as `vehicle` — it is a vehicle you happen to be sitting in.
 */
export function shelterAt(s: GameState, w: World, x = s.player.x, y = s.player.y): ShelterKind {
  if (s.camper.inside || s.driving) return "vehicle";
  if (buildingAt(w, x, y)) return "interior";
  return "open";
}

/** Short label for the HUD / notices. */
export function shelterLabel(kind: ShelterKind): string {
  if (kind === "interior") return "indoors";
  if (kind === "vehicle") return "in shelter";
  return "in the open";
}

/**
 * Warmth after one vitals step under a given shelter.
 *
 * Split out of `updateVitals` so the floor rule can be tested without running
 * a whole simulation tick, and so the "a roof does not heat you" invariant is
 * visible in one place.
 *
 * @param warmth current warmth (0..100)
 * @param drain  degrees lost per in-game hour *before* the shelter multiplier;
 *               negative when a fire more than covers the loss
 * @param hours  elapsed in-game hours
 */
export function shelteredWarmth(kind: ShelterKind, warmth: number, drain: number, hours: number): number {
  const profile = SHELTER_PROFILE[kind];
  const exposed = drain * profile.exposure;
  let next = warmth - exposed * hours;
  if (kind !== "open" && next < profile.floor) {
    // Above the floor: the shelter simply stops the fall at the floor.
    // Below it: the body climbs towards the floor at a fixed rate, so entering
    // a house at 10 warmth is slow relief rather than an instant heal.
    const climb = Math.min(profile.floor, warmth + SHELTER_WARMUP_PER_HOUR * hours);
    next = warmth >= profile.floor ? profile.floor : Math.max(next, climb);
  }
  return Math.max(0, Math.min(100, next));
}
