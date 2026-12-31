import { dcos, dexp, dsin } from '../core/dmath';
import { hashInts, SeedPurpose } from '../core/hash';
import { Rng } from '../core/rng';
import type { Vec3d } from '../core/vec3d';
import { proceduralGalaxy, type GalaxyKind, type GalaxySpec } from './galaxySpec';

/** Cubes of the universe, in megaparsecs, each with its own galaxies. */
export const FIELD_CELL = 16;
/** How far out galaxies are drawn. */
export const FIELD_REACH = 40;
/** The Milky Way's real neighbours, such as Andromeda, are not included, so this space stays empty. */
export const EMPTY_WITHIN = 5;

/**
 * Galaxy brightness counts: Blanton et al. (2003), ApJ 592, 819, red light. 1.49e-2 h^3 galaxies
 * per cubic megaparsec, M* - 5 log h = -20.44, slope -1.05, with h = 0.7.
 */
const DENSITY = 1.49e-2 * 0.343;
const M_STAR = -20.44 - 0.774_510;
const SLOPE = -1.05;
const FAINTEST = -18;
const BRIGHTEST = -23;
const STEP = 0.05;

const COUNTS: number[] = [];
{
  let total = 0;
  for (let m = BRIGHTEST; m < FAINTEST - 1e-9; m += STEP) {
    const x = dexp(-0.4 * Math.LN10 * (m + STEP / 2 - M_STAR));
    total += 0.4 * Math.LN10 * DENSITY * dexp((SLOPE + 1) * (-0.4 * Math.LN10) * (m + STEP / 2 - M_STAR)) * dexp(-x) * STEP;
    COUNTS.push(total);
  }
}
/** Galaxies per cubic megaparsec between the two brightness limits. */
export const GALAXY_DENSITY = COUNTS[COUNTS.length - 1]!;

/** Roughly the Milky Way's brightness. Ours is seen from inside, so the real value is uncertain. */
export const MILKY_WAY_MAGNITUDE = -21;

export interface GalaxyEntry {
  /** Cell and number, "x,y,z,i". */
  key: string;
  seed: number;
  /** Megaparsecs from the Milky Way, scene axes. */
  position: Vec3d;
  magnitude: number;
  kind: GalaxyKind;
  size: number;
  /** Galaxy axes in scene axes. */
  axes: number[];
}

export function galaxiesIn(universeSeed: number, x: number, y: number, z: number): GalaxyEntry[] {
  const rng = new Rng(hashInts(universeSeed, x, y, z, SeedPurpose.Galaxies));
  const mean = GALAXY_DENSITY * FIELD_CELL ** 3;
  const count = Math.max(0, Math.round(mean + (rng.next() + rng.next() + rng.next() - 1.5) * 2 * Math.sqrt(mean)));
  const list: GalaxyEntry[] = [];
  for (let i = 0; i < count; i++) {
    const position = {
      x: (x + rng.next()) * FIELD_CELL,
      y: (y + rng.next()) * FIELD_CELL,
      z: (z + rng.next()) * FIELD_CELL,
    };
    const wanted = rng.next() * GALAXY_DENSITY;
    const step = Math.max(0, COUNTS.findIndex((c) => c >= wanted));
    const magnitude = BRIGHTEST + (step + rng.next()) * STEP;
    const u = rng.next();
    const kind: GalaxyKind = u < 0.68 ? 'spiral' : u < 0.83 ? 'lenticular' : 'elliptical';
    const axes = randomAxes(rng);
    if (position.x * position.x + position.y * position.y + position.z * position.z < EMPTY_WITHIN ** 2) continue;
    list.push({
      key: `${x},${y},${z},${i}`,
      seed: hashInts(universeSeed, x, y, z, i, SeedPurpose.GalaxyShape),
      position,
      magnitude,
      kind,
      // The same star density in every galaxy, so light grows with volume.
      size: dexp((-0.4 * Math.LN10 * (magnitude - MILKY_WAY_MAGNITUDE)) / 3),
      axes,
    });
  }
  return list;
}

export function galaxyByKey(universeSeed: number, key: string): GalaxyEntry | null {
  const [x, y, z] = key.split(',').map(Number) as [number, number, number];
  if (![x, y, z].every(Number.isInteger)) return null;
  return galaxiesIn(universeSeed, x, y, z).find((g) => g.key === key) ?? null;
}

export const specFor = (g: GalaxyEntry): GalaxySpec => proceduralGalaxy(g.key, g.seed, g.size, g.kind, g.axes);

/** All galaxies near a point, given in megaparsecs. */
export function galaxiesAround(universeSeed: number, p: Vec3d): GalaxyEntry[] {
  const cell = [p.x, p.y, p.z].map((v) => Math.floor(v / FIELD_CELL)) as [number, number, number];
  const n = Math.ceil(FIELD_REACH / FIELD_CELL);
  const list: GalaxyEntry[] = [];
  for (let x = -n; x <= n; x++)
    for (let y = -n; y <= n; y++)
      for (let z = -n; z <= n; z++) {
        const gap = [x, y, z].reduce((sum, d) => sum + Math.max(0, Math.abs(d) - 1) ** 2, 0) * FIELD_CELL ** 2;
        if (gap <= FIELD_REACH ** 2) list.push(...galaxiesIn(universeSeed, cell[0] + x, cell[1] + y, cell[2] + z));
      }
  return list;
}

/** A random turn, evenly spread over all directions (Marsaglia's method). */
function randomAxes(rng: Rng): number[] {
  const up = rng.range(-1, 1);
  const flat = Math.sqrt(1 - up * up);
  const [a, b] = [rng.range(0, 2 * Math.PI), rng.range(0, 2 * Math.PI)];
  const z = [flat * dcos(a), up, flat * dsin(a)] as const;
  const u = [-dsin(a), 0, dcos(a)] as const;
  const v = [z[1] * u[2] - z[2] * u[1], z[2] * u[0] - z[0] * u[2], z[0] * u[1] - z[1] * u[0]] as const;
  const [c, s] = [dcos(b), dsin(b)];
  const x = [0, 1, 2].map((i) => u[i]! * c + v[i]! * s);
  const y = [z[1] * x[2]! - z[2] * x[1]!, z[2] * x[0]! - z[0] * x[2]!, z[0] * x[1]! - z[1] * x[0]!];
  return [...x, ...y, ...z];
}
