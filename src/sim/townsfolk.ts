import type { World } from "./world";
import type { Shop } from "./shops";

export type Profession =
  | "farmer"
  | "shopkeeper"
  | "fisher"
  | "handyman"
  | "gunsmith"
  | "medic"
  | "apothecary"
  | "innkeeper"
  | "guard"
  | "elder";

export interface Folk {
  id: number;
  name: string;
  prof: Profession;
  town: string;
  home: { x: number; y: number };
  work: { x: number; y: number };
  shop: number;
  /** Set for the innkeeper: what a night's bed costs. */
  rent: number;
}

const FIRST: Record<Profession, string[]> = {
  farmer: ["Tomas", "Henri", "Bram", "Otto"],
  shopkeeper: ["Marie", "Elise", "Nora", "Sabine"],
  fisher: ["Gil", "Rudy", "Piet", "Ansel"],
  handyman: ["Durk", "Bolt", "Marek"],
  gunsmith: ["Kessler", "Vane"],
  medic: ["Doctor Stein", "Sister Ada"],
  apothecary: ["Yvette", "Ilse"],
  innkeeper: ["Berthe", "Greta"],
  guard: ["Sergeant Cole", "Deputy Rask"],
  elder: ["Old Willem"],
};

const PROF_LABEL: Record<Profession, string> = {
  farmer: "farmer",
  shopkeeper: "shopkeeper",
  fisher: "fisher",
  handyman: "handyman",
  gunsmith: "gunsmith",
  medic: "medic",
  apothecary: "apothecary",
  innkeeper: "innkeeper",
  guard: "guard",
  elder: "elder",
};

const KEEPER_OF: Partial<Record<string, Profession>> = {
  general: "shopkeeper",
  farm: "farmer",
  fish: "fisher",
  pharmacy: "apothecary",
  hardware: "handyman",
  guns: "gunsmith",
  clinic: "medic",
};

export function professionLabel(p: Profession): string {
  return PROF_LABEL[p];
}

/**
 * Surnames used only to keep two townsfolk with the same first name apart.
 * Identity is `town:name` (see friendKey), so a duplicate "Rudy" in one town
 * would share one friendship record between two different people.
 */
const SURNAMES = [
  "Kell",
  "Marsh",
  "Voss",
  "Brenner",
  "Dahl",
  "Rook",
  "Strand",
  "Hale",
  "Fenner",
  "Ost",
  "Weiss",
  "Grimm",
] as const;

function hash(n: number, salt: number): number {
  let h = (n * 2654435761 + salt * 40503) | 0;
  h = (h ^ (h >>> 15)) * 2246822519 | 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * Each shop has a keeper with a home. The town gets a fisher, a guard, an
 * innkeeper and an elder too, so a town reads as people living in it rather
 * than a row of vending machines.
 */
export function createFolk(w: World, shops: Shop[]): Folk[] {
  const folk: Folk[] = [];
  const towns = w.pois.filter((p) => p.kind === "town");
  towns.forEach((town) => {
    const near = w.buildings
      .filter((b) => Math.hypot(b.doorX - town.x, b.doorY - town.y) < 460)
      .sort((a, b) => a.id - b.id);
    const townShops = shops.filter((s) => s.town === town.name);
    const usedHomes = new Set<number>();
    const usedNames = new Set<string>();

    const addFolk = (prof: Profession, work: { x: number; y: number }, shop = -1): void => {
      let homeIdx = -1;
      for (let i = near.length - 1; i >= 0; i--) {
        if (!usedHomes.has(i)) {
          usedHomes.add(i);
          homeIdx = i;
          break;
        }
      }
      const b = homeIdx >= 0 ? near[homeIdx] : undefined;
      const first = FIRST[prof][Math.floor(hash(folk.length + 1, 77) * FIRST[prof].length)]!;
      // Two keepers of the same trade (a fish market plus the town fisher) can
      // roll the same first name; suffix a surname so `town:name` stays a
      // unique identity and friendship never leaks between two people.
      let name = first;
      if (usedNames.has(name)) {
        const pick = SURNAMES[Math.floor(hash(folk.length + 1, 131) * SURNAMES.length)]!;
        name = `${first} ${pick}`;
        for (let n = 2; usedNames.has(name); n++) name = `${first} ${pick} ${n}`;
      }
      usedNames.add(name);
      folk.push({
        id: folk.length,
        name,
        prof,
        town: town.name,
        home: b ? { x: b.doorX, y: b.doorY + 12 } : { x: town.x + 20, y: town.y + 20 },
        work,
        shop,
        rent: prof === "innkeeper" ? 22 : 0,
      });
    };

    for (const shop of townShops) {
      const prof = KEEPER_OF[shop.kind];
      if (!prof) continue;
      addFolk(prof, { x: shop.x + 10, y: shop.y }, shop.id);
    }
    addFolk("fisher", { x: town.x - 74, y: town.y + 52 });
    addFolk("innkeeper", { x: town.x + 26, y: town.y - 34 });
    addFolk("guard", { x: town.x - 6, y: town.y + 30 });
    addFolk("elder", { x: town.x + 12, y: town.y + 46 });
  });
  return folk;
}

export interface FolkPose {
  x: number;
  y: number;
  /** Where they are headed next, used for facing. */
  dx: number;
  dy: number;
  /** At home, i.e. not on the street. */
  inside: boolean;
  /** Standing at their work station. */
  working: boolean;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * A day in the life: breakfast at home, walk to work, work until evening,
 * walk back, sleep. Positions are derived from the clock, so nothing here
 * needs saving.
 */
function townCentre(w: World | undefined, name: string): { x: number; y: number } | null {
  if (!w) return null;
  const p = w.pois.find((q) => q.kind === "town" && q.name === name);
  return p ? { x: p.x, y: p.y } : null;
}

/**
 * People walk the street, not through walls: the route legs off the town
 * centre, which is always open ground, instead of cutting across rooftops.
 */
function walkPose(
  from: { x: number; y: number },
  to: { x: number; y: number },
  centre: { x: number } | null,
  t: number,
): { x: number; y: number; dx: number; dy: number } {
  const clamp = Math.max(0, Math.min(1, t));
  if (!centre) {
    return {
      x: lerp(from.x, to.x, clamp),
      y: lerp(from.y, to.y, clamp),
      dx: to.x - from.x,
      dy: to.y - from.y,
    };
  }
  const via = { x: centre.x, y: from.y + (to.y - from.y) * 0.5 };
  const d1 = Math.hypot(via.x - from.x, via.y - from.y);
  const d2 = Math.hypot(to.x - via.x, to.y - via.y);
  const split = d1 + d2 === 0 ? 0.5 : d1 / (d1 + d2);
  if (clamp <= split) {
    const k = split === 0 ? 1 : clamp / split;
    return {
      x: lerp(from.x, via.x, k),
      y: lerp(from.y, via.y, k),
      dx: via.x - from.x,
      dy: via.y - from.y,
    };
  }
  const k = split >= 1 ? 1 : (clamp - split) / (1 - split);
  return { x: lerp(via.x, to.x, k), y: lerp(via.y, to.y, k), dx: to.x - via.x, dy: to.y - via.y };
}

export function folkPose(f: Folk, clock: number, world?: World): FolkPose {
  const h = (clock / 60) % 24;
  const home = f.home;
  const work = f.work;
  if (h < 6.4) return { x: home.x, y: home.y, dx: 0, dy: -1, inside: true, working: false };
  if (h < 7.0) {
    const t = (h - 6.4) / 0.6;
    const p = walkPose(home, work, townCentre(world, f.town), t);
    return { ...p, inside: false, working: false };
  }
  if (h < 12.0) return { x: work.x, y: work.y, dx: 0, dy: 1, inside: false, working: true };
  if (h < 13.0) {
    // midday errand: a walk around the workplace, back by one.
    const ang = (h - 12) * Math.PI * 2;
    return {
      x: work.x + Math.cos(ang) * 14,
      y: work.y + Math.sin(ang) * 10,
      dx: Math.cos(ang),
      dy: Math.sin(ang),
      inside: false,
      working: false,
    };
  }
  if (h < 18.0) return { x: work.x, y: work.y, dx: 0, dy: 1, inside: false, working: true };
  if (h < 19.0) {
    const t = (h - 18) / 1;
    const p = walkPose(work, home, townCentre(world, f.town), t);
    return { ...p, inside: false, working: false };
  }
  return { x: home.x, y: home.y, dx: 0, dy: 1, inside: true, working: false };
}

export function folkNear(
  folk: Folk[],
  x: number,
  y: number,
  clock: number,
  radius = 34,
  world?: World,
): { folk: Folk; pose: FolkPose } | null {
  let best: { folk: Folk; pose: FolkPose } | null = null;
  let bestD = radius * radius;
  for (const f of folk) {
    const pose = folkPose(f, clock, world);
    const d = (pose.x - x) ** 2 + (pose.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { folk: f, pose };
    }
  }
  return best;
}

export function friendKey(f: Folk): string {
  return `${f.town}:${f.name}`;
}

export function friendship(state: { friendship: Record<string, number> }, f: Folk): number {
  return state.friendship[friendKey(f)] ?? 0;
}

export function addFriendship(
  state: { friendship: Record<string, number> },
  f: Folk,
  amount: number,
): number {
  const k = friendKey(f);
  const cur = state.friendship[k] ?? 0;
  // NaN/infinity would poison the record: every later `>= gate` comparison
  // would be false and the person could never befriend you again. Refuse it.
  if (!Number.isFinite(amount)) return cur;
  const next = Math.max(-50, Math.min(100, cur + amount));
  state.friendship[k] = next;
  return next;
}

export function friendTitle(v: number): string {
  if (v >= 80) return "close friend";
  if (v >= 50) return "friend";
  if (v >= 20) return "acquaintance";
  if (v > 0) return "stranger who knows your name";
  return "stranger";
}

export const CHATTER: Record<Profession, string[]> = {
  farmer: [
    "Soil's good this year. If the rain holds, I'll have wheat for weeks.",
    "I bring in about fifty bundles a day. Buy them all and that's your lot till tomorrow.",
    "My wife runs the stand. I'm out in the field before the sun.",
  ],
  shopkeeper: [
    "Shelves are thin. Everything comes from someone in this town.",
    "If you want more than I've got, find me more suppliers. Or a better season.",
    "Cash only, friend. Gold, not promises.",
  ],
  fisher: [
    "Water's cold, but the nets are full.",
    "Come back in winter and you'll pay double for a fish.",
    "The lake feeds us. Don't foul it.",
  ],
  handyman: [
    "I can sell you nails, but I won't come hold the hammer.",
    "Planks, scrap, tape. That's a house if you're patient.",
    "Roof first, then the door. Get that order wrong and the rain wins.",
  ],
  gunsmith: [
    "Ammo's priced by the round. Always has been.",
    "You want the rifle? You want to pay for it, too.",
    "Clean it after every fight. Rust is slower than the infected, and just as sure.",
  ],
  medic: [
    "Bandages are cheap. Don't wait until you need them to buy them.",
    "I patch what I can. The rest is luck.",
    "Bring me clean water and I'll show you how to close a wound properly.",
  ],
  apothecary: [
    "Antibiotics are worth more than gold, and I price them like it.",
    "Wash the wound, then wash it again. Most fevers start with dirty hands.",
    "I can sell you something for the fever. The fear is your own business.",
  ],
  innkeeper: [
    "A bed's twenty-two gold. Friends of mine sleep free.",
    "No trouble under my roof. Understand?",
    "Boots off at the door. I mean it.",
  ],
  guard: [
    "Town's quiet. Keep it that way.",
    "Zombies don't come in here. You, I'm less sure about.",
    "Curfew isn't a rule, it's advice. Take it.",
  ],
  elder: [
    "This town was four hundred people once. Now count the roofs.",
    "Buy land, boy. Land doesn't rot.",
    "I remember when the lights stayed on. Don't ask me to describe it.",
  ],
};

export function chatter(f: Folk, clock: number): string {
  const lines = CHATTER[f.prof];
  return lines[Math.floor(hash(f.id + Math.floor(clock / 120), 19) * lines.length)] ?? "...";
}
