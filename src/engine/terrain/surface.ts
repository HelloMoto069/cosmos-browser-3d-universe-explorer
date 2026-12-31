import heights from '../../../data/heights.json';
import { hashInts, SeedPurpose } from '../core/hash';
import { Rng } from '../core/rng';
import type { Planet } from '../planets';
import type { Body } from '../solarSystem';

export type GridId = keyof typeof heights;
export const isGridId = (id: string): id is GridId => id in heights;
export const gridInfo = (id: GridId): { width: number; step: number; min: number; max: number } => heights[id];

/** The ground of one world, as plain data that can be sent to a background thread. Lengths in metres. */
export interface SurfaceSpec {
  key: string;
  seed: number;
  /** Semi-axes along the body's own axes, +Y north. */
  radii: [number, number, number];
  radius: number;
  /** Real heights to start from. */
  grid: GridId | null;
  /** Everything below this is under water, or lava. */
  sea: number | null;
  /** Height of the broadest shapes, mountain chains and hills. */
  continents: number;
  mountains: number;
  hills: number;
  /** Share of places with a crater, 0 to 1, and the radius of the largest. */
  craters: number;
  craterRadius: number;
  /** Share of the surface above the sea, 0 to 1. */
  land: number;
  /** No ground is higher than this. */
  top: number;
  /** Kelvin at the equator, at the poles, and lost per metre of height. Wetness 0 to 1. */
  climate: { equator: number; pole: number; lapse: number; wet: number };
}

/** Air around a world. Strengths are per metre at the ground, for red, green and blue light. */
export interface Air {
  rayleigh: [number, number, number];
  rayleighHeight: number;
  haze: [number, number, number];
  hazeAbsorbs: [number, number, number];
  hazeHeight: number;
  /** How strongly haze throws light forwards. */
  forward: number;
  ozone: boolean;
  top: number;
  clouds: { height: number; cover: number; source: 'earth' | 'deck' | 'made'; tint: [number, number, number] } | null;
  /** True where the values are a likeness, not measurements. */
  approximate: boolean;
}

export type GroundKind = 'measured' | 'mapped' | 'made' | 'none';

export interface World {
  spec: SurfaceSpec;
  air: Air | null;
  ground: GroundKind;
}

/** Height in metres over which each giant's gas thins to a third, from memory, and a haze tint. */
const GIANTS: Record<string, { scale: number; tint: [number, number, number] }> = {
  jupiter: { scale: 27_000, tint: [1, 0.86, 0.68] },
  saturn: { scale: 59_500, tint: [1, 0.88, 0.62] },
  uranus: { scale: 27_700, tint: [0.62, 0.88, 0.95] },
  neptune: { scale: 19_700, tint: [0.42, 0.62, 1] },
};

/** Thin haze above the cloud tops of a gas or ice giant. A likeness. */
const giantAir = (scale: number, tint: [number, number, number]): Air => ({
  rayleigh: [0.014 / scale, 0.033 / scale, 0.075 / scale],
  rayleighHeight: scale,
  haze: [(0.07 * tint[0]) / scale, (0.07 * tint[1]) / scale, (0.07 * tint[2]) / scale],
  hazeAbsorbs: [(0.03 * (1 - tint[0])) / scale, (0.03 * (1 - tint[1])) / scale, (0.03 * (1 - tint[2])) / scale],
  hazeHeight: scale,
  forward: 0.5,
  ozone: false,
  top: scale * 8,
  clouds: null,
  approximate: true,
});

/** Bodies whose generated heights should differ from a plain cratered ball. Shapes are made up. */
const CHARACTER: Record<string, Partial<SurfaceSpec>> = {
  venus: { continents: 1800, mountains: 3500, hills: 260, craters: 0.02 },
  io: { continents: 700, mountains: 5000, hills: 120, craters: 0 },
  europa: { continents: 120, mountains: 250, hills: 90, craters: 0.02 },
  titan: { continents: 250, mountains: 500, hills: 70, craters: 0.01 },
  triton: { continents: 250, mountains: 300, hills: 110, craters: 0.05 },
  enceladus: { continents: 500, mountains: 700, hills: 110, craters: 0.12 },
};

/** Rayleigh and haze values for Earth as in Hillaire's published code, after Bruneton (2017). */
const EARTH_AIR: Air = {
  rayleigh: [5.802e-6, 13.558e-6, 33.1e-6],
  rayleighHeight: 8000,
  haze: [3.996e-6, 3.996e-6, 3.996e-6],
  hazeAbsorbs: [0.444e-6, 0.444e-6, 0.444e-6],
  hazeHeight: 1200,
  forward: 0.8,
  ozone: true,
  top: 80_000,
  clouds: { height: 5500, cover: 0.5, source: 'earth', tint: [1, 1, 1] },
  approximate: false,
};

/** Likenesses, tuned by eye. Scale heights for Mars and Venus are NASA's; Titan's is from memory. */
const AIRS: Record<string, Air> = {
  earth: EARTH_AIR,
  mars: {
    rayleigh: [1.2e-7, 2.6e-7, 6e-7], rayleighHeight: 11_100,
    haze: [4.6e-5, 3.3e-5, 1.7e-5], hazeAbsorbs: [1e-6, 8e-6, 2.2e-5], hazeHeight: 11_100,
    forward: 0.7, ozone: false, top: 80_000, clouds: null, approximate: true,
  },
  venus: {
    rayleigh: [6e-6, 1e-5, 1.4e-5], rayleighHeight: 15_900,
    haze: [2.2e-5, 1.5e-5, 6e-6], hazeAbsorbs: [1e-6, 8e-6, 2.4e-5], hazeHeight: 18_000,
    forward: 0.6, ozone: false, top: 120_000,
    clouds: { height: 60_000, cover: 1, source: 'deck', tint: [1, 1, 1] }, approximate: true,
  },
  titan: {
    rayleigh: [6e-7, 1.4e-6, 3.4e-6], rayleighHeight: 21_000,
    haze: [2.2e-5, 1.25e-5, 3.6e-6], hazeAbsorbs: [1e-6, 9e-6, 2.4e-5], hazeHeight: 35_000,
    forward: 0.6, ozone: false, top: 260_000, clouds: null, approximate: true,
  },
};

const triple = (b: Body): [number, number, number] => [b.radii.x, b.radii.y, b.radii.z];

/** The ground of a Solar System body, or null for the Sun. */
export function bodyWorld(body: Body, universeSeed: number): World | null {
  if (body.kind === 'star') return null;
  const { radius } = body;
  const grid = isGridId(body.id) ? body.id : null;
  const small = Math.min(1, radius / 1.2e6);
  const base: SurfaceSpec = {
    key: body.id,
    seed: hashInts(universeSeed, SeedPurpose.Terrain, ...[...body.id].map((c) => c.charCodeAt(0))),
    radii: triple(body),
    radius,
    grid,
    sea: body.id === 'earth' ? 0 : null,
    continents: grid ? 0 : Math.min(1500, 0.008 * radius * (1.2 - 0.9 * small)),
    mountains: 0,
    hills: grid ? 0 : 0.0016 * radius * (1.2 - 1.05 * small),
    craters: body.id === 'earth' ? 0 : body.id === 'mars' ? 0.08 : 0.4,
    craterRadius: grid ? 5000 : Math.min(0.28 * radius, 60_000),
    land: 1,
    top: 0,
    climate: { equator: 290, pole: 240, lapse: 0.0065, wet: 0.5 },
  };
  const spec = { ...base, ...CHARACTER[body.id] };
  spec.top = highest(spec);
  const giant = GIANTS[body.id];
  if (giant) return { spec, air: giantAir(giant.scale, giant.tint), ground: 'none' };
  return { spec, air: AIRS[body.id] ?? null, ground: grid ? 'measured' : body.id === 'venus' ? 'made' : 'mapped' };
}

/** The ground of a made-up planet. */
export function planetWorld(planet: Planet): World {
  const { plan, radius } = planet;
  const rng = new Rng(hashInts(plan.seed, SeedPurpose.Terrain));
  const gravity = plan.mass / (plan.radius * plan.radius);
  // Rock can only carry so much: the same mountain stands taller where it weighs less.
  const tall = Math.min(0.03 * radius, 8000 / Math.max(gravity, 0.25)) * rng.range(0.6, 1.1);
  const t = plan.type;
  const giant = t === 'gasGiant' || t === 'iceGiant';
  const airy = t === 'temperate' ? rng.range(0.6, 1.5) : t === 'desert' ? rng.range(0.1, 0.5) : t === 'lava' && rng.next() < 0.5 ? 0.15 : 0;
  // Air like Earth's keeps the ground about 33 degrees warmer than starlight alone would.
  const mean = plan.temperature + 33 * airy;
  const land = t === 'temperate' ? rng.range(0.2, 0.75) : t === 'lava' ? 0.72 : 1;
  const spec: SurfaceSpec = {
    key: planet.id,
    seed: hashInts(plan.seed, SeedPurpose.Terrain, 1),
    radii: [radius, radius, radius],
    radius,
    grid: null,
    sea: t === 'temperate' || t === 'lava' ? 0 : null,
    continents: tall * (t === 'ice' ? 0.2 : 0.45),
    mountains: tall * (t === 'ice' ? 0.35 : 1),
    hills: Math.min(260, tall * 0.045) * (t === 'ice' ? 0.6 : 1),
    craters: airy > 0.4 || t === 'lava' ? 0 : airy > 0 ? 0.06 : 0.35,
    craterRadius: Math.min(60_000, 0.05 * radius),
    land,
    top: 0,
    climate: {
      equator: mean + (airy > 0.5 ? 12 : 30),
      pole: mean - (airy > 0.5 ? 38 : 70),
      lapse: (0.0065 * gravity * Math.min(1, airy + 0.2)),
      wet: t === 'temperate' ? rng.range(0.5, 0.85) : 0.05,
    },
  };
  spec.top = highest(spec);
  const { r, g, b } = { r: rng.range(0.7, 1.4), g: rng.range(0.85, 1.15), b: rng.range(0.7, 1.15) };
  // Thickness of the air follows from warmth and gravity.
  const column = Math.min(60_000, (8000 * (mean / 288)) / Math.max(0.15, gravity));
  const dusty = t !== 'temperate';
  const air: Air | null = airy === 0 ? null : {
    rayleigh: dusty ? [1e-6 * airy, 2e-6 * airy, 4e-6 * airy] : [5.8e-6 * airy * r, 13.6e-6 * airy * g, 33e-6 * airy * b],
    rayleighHeight: column,
    haze: dusty ? [2.4e-5 * airy, 1.8e-5 * airy, 1.1e-5 * airy] : [4e-6, 4e-6, 4e-6],
    hazeAbsorbs: dusty ? [1e-6 * airy, 5e-6 * airy, 1e-5 * airy] : [4e-7, 4e-7, 4e-7],
    hazeHeight: dusty ? column : column * 0.15,
    forward: dusty ? 0.7 : 0.8,
    ozone: false,
    top: column * 9,
    clouds: t === 'temperate' ? { height: column * 0.65, cover: rng.range(0.3, 0.65), source: 'made', tint: [1, 1, 1] } : null,
    approximate: true,
  };
  if (giant) {
    // Hydrogen gas is light, so its layer is deep.
    const scale = Math.min(0.01 * radius, (105_000 * (plan.temperature / 288)) / gravity);
    return { spec, air: giantAir(scale, t === 'gasGiant' ? [1, 0.84, 0.64] : [0.55, 0.82, 1]), ground: 'none' };
  }
  return { spec, air, ground: 'made' };
}

function highest(s: SurfaceSpec): number {
  if (s.grid) return gridInfo(s.grid).max + 1500;
  // Rims are low next to the bowl, and overlap rarely.
  return s.continents * 1.5 + s.mountains * 2 + s.hills * 4 + (s.craters > 0 ? Math.min(5000, s.craterRadius) * 0.6 : 0);
}
