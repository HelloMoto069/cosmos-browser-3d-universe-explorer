import { hashInts, SeedPurpose } from '../core/hash';
import type { GalaxyModel } from './galaxyModel';

/** Smooth random values on a grid, from 0 to 1, repeating every `period` cells. */
function noise(seed: number, x: number, y: number, z: number, period: number): number {
  const wrap = (v: number) => ((v % period) + period) % period;
  const [x0, y0, z0] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [fx, fy, fz] = [ease(x - x0), ease(y - y0), ease(z - z0)];
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const [a, b, c] = [i & 1, (i >> 1) & 1, i >> 2];
    const w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
    if (w > 0) sum += (w * hashInts(seed, wrap(x0 + a), wrap(y0 + b), wrap(z0 + c))) / 4_294_967_296;
  }
  return sum;
}

/** Several sizes of noise added up. */
function clouds(seed: number, x: number, y: number, z: number, octaves: number, period: number): number {
  let [sum, weight, total] = [0, 0.5, 0];
  for (let o = 0; o < octaves; o++) {
    sum += weight * noise(hashInts(seed, o), x, y, z, period * 2 ** o);
    total += weight;
    weight *= 0.55;
    [x, y, z] = [x * 2, y * 2, z * 2];
  }
  return sum / total;
}

export const MAP_SIZE = 512;
export const CLOUD_SIZE = 64;
/** Values in the map are stored divided by this. */
export const MAP_SCALE = 4;

export interface GalaxyMap {
  /** MAP_SIZE squared, looking down on the disc: young stars, dust, glowing gas, spare. */
  disc: Uint8Array<ArrayBuffer>;
}

/** The disc as an image, from the same model that places the stars. The clumps are for looks only. */
export function drawGalaxyMap(model: GalaxyModel): GalaxyMap {
  const { spec } = model;
  const disc = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
  if (spec.kind === 'elliptical') return { disc };
  const seed = hashInts(spec.seed, SeedPurpose.Clouds);
  const store = (v: number) => Math.min(255, Math.max(0, Math.round((v / MAP_SCALE) * 255)));
  for (let j = 0, k = 0; j < MAP_SIZE; j++) {
    for (let i = 0; i < MAP_SIZE; i++, k += 4) {
      const x = ((i + 0.5) / MAP_SIZE - 0.5) * 2 * spec.radius;
      const y = ((j + 0.5) / MAP_SIZE - 0.5) * 2 * spec.radius;
      const r = Math.sqrt(x * x + y * y);
      if (r > spec.radius) continue;
      const u = x / (900 * spec.size);
      const v = y / (900 * spec.size);
      const rough = clouds(seed, u * 1.6 + 40, v * 1.6 + 40, 0, 5, 128);
      const fine = clouds(seed + 1, u * 2.3 + 90, v * 2.3 + 90, 0, 4, 256);
      const arm = spec.arms.length > 0 ? model.arm(x, y) : 0;
      // Dust sits on the arms' inner edge, so it is looked up a little further out.
      const out = 1 + (320 * spec.size) / Math.max(r, 500 * spec.size);
      const lane = spec.arms.length > 0 ? model.arm(x * out, y * out) : 0;
      const clump = Math.max(0, rough * 3.6 - 1.05);
      disc[k] = store((0.14 + arm * 1.25) * clump);
      disc[k + 1] = store((0.35 + lane * 1.5) * Math.max(0, fine * 2.8 - 0.7));
      disc[k + 2] = store(arm * Math.max(0, fine * 5 - 3.05) * clump * 2);
      disc[k + 3] = 255;
    }
  }
  return { disc };
}

/** A block of cloud detail that repeats in every direction. Shared by all galaxies. */
export function drawClouds(universeSeed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(CLOUD_SIZE ** 3);
  const seed = hashInts(universeSeed, SeedPurpose.Clouds);
  const cells = 6;
  for (let z = 0, k = 0; z < CLOUD_SIZE; z++)
    for (let y = 0; y < CLOUD_SIZE; y++)
      for (let x = 0; x < CLOUD_SIZE; x++, k++) {
        const s = cells / CLOUD_SIZE;
        out[k] = Math.round(255 * Math.min(1, Math.max(0, clouds(seed, x * s, y * s, z * s, 3, cells) * 1.7 - 0.35)));
      }
  return out;
}
