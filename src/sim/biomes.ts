export const BIOME = {
  Meadow: 0,
  Forest: 1,
  Marsh: 2,
  Highlands: 3,
  Farmland: 4,
  Burnt: 5,
} as const;

export type BiomeId = number;

export interface BiomeInfo {
  name: string;
  minimap: string;
  tint: string | null;
}

export const BIOME_INFO: BiomeInfo[] = [
  { name: "Meadow", minimap: "#617f46", tint: null },
  { name: "Deep Forest", minimap: "#34512b", tint: "rgba(24,50,26,0.12)" },
  { name: "Marsh", minimap: "#5b6444", tint: "rgba(82,82,40,0.13)" },
  { name: "Highlands", minimap: "#6f7278", tint: "rgba(74,84,96,0.10)" },
  { name: "Farmland", minimap: "#8b7c50", tint: "rgba(124,100,52,0.11)" },
  { name: "Burnt Reach", minimap: "#4d4440", tint: "rgba(58,46,42,0.16)" },
];

export function biomeName(id: number): string {
  return (BIOME_INFO[id] as BiomeInfo | undefined)?.name ?? "Wilderness";
}

export function pickBiome(elev: number, moist: number, heat: number): number {
  if (elev > 0.69) return BIOME.Highlands;
  if (moist > 0.59 && elev < 0.55) return BIOME.Marsh;
  if (moist > 0.49) return BIOME.Forest;
  if (heat > 0.555 && moist < 0.5) return BIOME.Burnt;
  if (heat > 0.525 && moist < 0.47) return BIOME.Farmland;
  return BIOME.Meadow;
}
