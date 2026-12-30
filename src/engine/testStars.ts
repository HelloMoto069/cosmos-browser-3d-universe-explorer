import { objectSeed, SeedPurpose } from './core/hash';
import { Rng } from './core/rng';
import type { Vec3d } from './core/vec3d';

export const SECTOR_SIZE = 100;
const STARS_PER_SECTOR = 260;

export interface StarSector {
  /** Sector centre, in the galaxy frame (parsecs). */
  center: Vec3d;
  /** Offsets from the centre, in parsecs. Small enough for float32. */
  positions: Float32Array;
  /** Relative light output, arbitrary units: test stars only. */
  luminosity: Float32Array;
  /** 0 = warm, 1 = cool. */
  tint: Float32Array;
}

/** Placeholder stars that prove seeding and sector offsets. Not a model of any real sky. */
export function generateTestSector(universeSeed: number, x: number, y: number, z: number): StarSector {
  const positions = new Float32Array(STARS_PER_SECTOR * 3);
  const luminosity = new Float32Array(STARS_PER_SECTOR);
  const tint = new Float32Array(STARS_PER_SECTOR);
  for (let i = 0; i < STARS_PER_SECTOR; i++) {
    const rng = new Rng(objectSeed(universeSeed, { x, y, z }, i, SeedPurpose.TestStars));
    for (let axis = 0; axis < 3; axis++) {
      positions[i * 3 + axis] = rng.range(-SECTOR_SIZE / 2, SECTOR_SIZE / 2);
    }
    const u = rng.next();
    luminosity[i] = 1 / (0.004 + u * u);
    tint[i] = rng.next();
  }
  return {
    center: { x: (x + 0.5) * SECTOR_SIZE, y: (y + 0.5) * SECTOR_SIZE, z: (z + 0.5) * SECTOR_SIZE },
    positions,
    luminosity,
    tint,
  };
}

/** The block of sectors around a galaxy-frame point. */
export function testSectorsAround(universeSeed: number, p: Vec3d, reach = 1): StarSector[] {
  const [cx, cy, cz] = [p.x, p.y, p.z].map((v) => Math.floor(v / SECTOR_SIZE)) as [number, number, number];
  const sectors: StarSector[] = [];
  for (let x = cx - reach; x <= cx + reach; x++) {
    for (let y = cy - reach; y <= cy + reach; y++) {
      for (let z = cz - reach; z <= cz + reach; z++) {
        sectors.push(generateTestSector(universeSeed, x, y, z));
      }
    }
  }
  return sectors;
}
