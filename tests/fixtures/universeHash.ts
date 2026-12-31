import { hashInts, hashString } from '../../src/engine/core/hash';
import { vec3 } from '../../src/engine/core/vec3d';
import { galaxiesAround, specFor } from '../../src/engine/procgen/galaxyField';
import { drawClouds, drawGalaxyMap } from '../../src/engine/procgen/galaxyMap';
import { GalaxyModel, sunInGalaxy } from '../../src/engine/procgen/galaxyModel';
import { milkyWay } from '../../src/engine/procgen/galaxySpec';
import { planPlanets } from '../../src/engine/procgen/planets';
import { BANDS, StarCells } from '../../src/engine/procgen/starCells';
import type { Planet } from '../../src/engine/planets';
import { drawGlobe } from '../../src/engine/terrain/globe';
import { decodeGrid, HeightField, HeightGrid } from '../../src/engine/terrain/heightField';
import { buildPatch, patchBuffers } from '../../src/engine/terrain/patch';
import { planetWorld, type SurfaceSpec } from '../../src/engine/terrain/surface';

function hashBytes(view: ArrayBufferView): number {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  let h = bytes.length;
  for (let i = 0; i < bytes.length; i += 4096) h = hashInts(h, ...bytes.subarray(i, i + 4096));
  return h;
}
/** Every digit counts, so the smallest difference in arithmetic shows. */
const hashNumbers = (values: number[]): number => hashBytes(new Float64Array(values));

function groundHash(spec: SurfaceSpec, grid: HeightGrid | null): number {
  const field = new HeightField(spec, grid);
  const patches = [0, 1, 2, 3, 4, 5].map((face) => {
    const n = 2 ** (face * 3);
    return buildPatch(field, { face, level: face * 3, x: Math.floor(n * 0.4), y: Math.floor(n * 0.7) }, 16);
  });
  return hashInts(...patches.flatMap((p) => [hashNumbers([p.center.x, p.center.y, p.center.z]), ...patchBuffers(p).map((b) => hashBytes(new Uint8Array(b)))]));
}

/** Fingerprints of what one seed generates. Run in Node and in the browser, which must agree. */
export function universeHashes(seedText: string): Record<string, number> {
  const seed = hashString(seedText);
  const home = new GalaxyModel(milkyWay(seed));
  const sun = sunInGalaxy();
  const cells = new StarCells(home);
  const stars = [sun, vec3(sun.x * 0.5, sun.y * 0.5, sun.z * 0.5)].flatMap((at) =>
    Array.from({ length: BANDS }, (_, band) => {
      const s = cells.around(band, at, 6.5);
      return [s.positions, s.magnitude, s.colorIndex, s.ids, s.cells].map(hashBytes);
    }).flat(),
  );
  const planets = Array.from({ length: 300 }, (_, i) => {
    const { pole, planets: list } = planPlanets(i, { temperature: 3000 + i * 20, radius: 0.3 + i / 200, mass: 0.2 + i / 200, companion: i % 3 ? null : 25 });
    return [pole.x, pole.y, pole.z, ...list.flatMap((p) => Object.values(p).filter((v) => typeof v === 'number'))];
  }).flat();
  const field = galaxiesAround(seed, vec3());
  const galaxies = field.flatMap((g) => [g.seed, g.position.x, g.position.y, g.position.z, g.magnitude, g.size, ...g.axes]);
  const other = field.find((g) => g.kind === 'spiral')!;
  const worlds = (['temperate', 'rock', 'lava', 'ice'] as const).map(
    (type, i) => planetWorld({ id: type, radius: 5e6 + i * 1e6, plan: { type, seed: seed + i, mass: 1, radius: 1, temperature: 260 } } as Planet).spec,
  );
  // Stands in for a file of real heights, which this test does not load.
  const planes = Uint8Array.from({ length: 2048 * 1024 * 2 }, (_, i) => (i < 2048 * 1024 ? 0 : (Math.imul(i, 0x9e3779b1) >>> 28) % 5));
  const grid = new HeightGrid('mars', decodeGrid('mars', planes));
  return {
    ground: hashInts(...worlds.map((w) => groundHash(w, null)), groundHash({ ...worlds[1]!, grid: 'mars' }, grid)),
    globe: hashBytes(drawGlobe(worlds[0]!, 128)),
    stars: hashInts(...stars),
    planets: hashNumbers(planets),
    galaxies: hashNumbers(galaxies),
    milkyWayMap: hashBytes(drawGalaxyMap(home).disc),
    otherMap: hashBytes(drawGalaxyMap(new GalaxyModel(specFor(other))).disc),
    clouds: hashBytes(drawClouds(seed)),
  };
}
