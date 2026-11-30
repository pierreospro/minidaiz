import { biomeName, BIOME_INFO } from "../src/sim/biomes";
import { generateWorld, blockedAt, tilesHash, biomeHash } from "../src/sim/world";
import { itemName } from "../src/sim/loot";

const seeds = process.argv.slice(2).map(Number);
const list = seeds.length ? seeds : [20261130, 12345, 777];

for (const seed of list) {
  const t0 = performance.now();
  const w = generateWorld(seed);
  const ms = performance.now() - t0;

  const counts = new Array(BIOME_INFO.length).fill(0) as number[];
  for (const b of w.biome) counts[b] = (counts[b] as number) + 1;
  const total = w.biome.length;
  const shares = counts.map((c, i) => `${biomeName(i)} ${((c / total) * 100).toFixed(1)}%`);

  const containerKinds: Record<string, number> = {};
  for (const c of w.containers) containerKinds[c.kind] = (containerKinds[c.kind] ?? 0) + 1;
  const propKinds: Record<string, number> = {};
  for (const p of w.props) propKinds[p.kind] = (propKinds[p.kind] ?? 0) + 1;

  const poiList = w.pois.map((p) => `${p.name} (${Math.round(p.x / 16)},${Math.round(p.y / 16)})`);

  console.log(
    JSON.stringify(
      {
        seed,
        ms: +ms.toFixed(1),
        spawnBlocked: blockedAt(w, w.spawn.x, w.spawn.y),
        tilesHash: tilesHash(w),
        biomeHash: biomeHash(w),
        biomes: shares,
        pois: w.pois.length,
        poiList,
        props: w.props.length,
        propKinds,
        containers: w.containers.length,
        containerKinds,
        lootSample: w.containers.slice(0, 3).map((c) => c.loot.map((s) => `${s.n}x ${itemName(s.id)}`)),
      },
      null,
      2,
    ),
  );
}
