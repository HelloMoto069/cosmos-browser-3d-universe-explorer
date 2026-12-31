import { datan2, dpow } from '../core/dmath';
import { hashInts } from '../core/hash';
import { craters, noise3 } from './noise';
import { gridInfo, type GridId, type SurfaceSpec } from './surface';

/** Real heights in steps of `gridInfo().step` metres, and how much they vary in blocks of 4 by 4. */
export interface GridData {
  heights: Int16Array<ArrayBuffer>;
  rough: Float32Array<ArrayBuffer>;
}

/** Decodes the output of scripts/build-heights.ts, already decompressed. */
export function decodeGrid(id: GridId, planes: Uint8Array): GridData {
  const { width, step } = gridInfo(id);
  const n = (width * width) / 2;
  if (planes.length !== n * 2) throw new Error('The height map is incomplete');
  const heights = new Int16Array(n);
  for (let y = 0, i = 0; y < width / 2; y++)
    for (let x = 0; x < width; x++, i++) {
      const z = (planes[i]! << 8) | planes[n + i]!;
      const d = (z >>> 1) ^ -(z & 1);
      const left = x ? heights[i - 1]! : 0;
      const up = y ? heights[i - width]! : 0;
      const corner = x && y ? heights[i - width - 1]! : 0;
      heights[i] = d + left + up - corner;
    }
  const w = width / 4;
  const rough = new Float32Array((w * w) / 2);
  for (let y = 0; y < w / 2; y++)
    for (let x = 0; x < w; x++) {
      let [low, high] = [Infinity, -Infinity];
      for (let k = 0; k < 16; k++) {
        const v = heights[(y * 4 + (k >> 2)) * width + x * 4 + (k & 3)]!;
        if (v < low) low = v;
        if (v > high) high = v;
      }
      rough[y * w + x] = (high - low) * step;
    }
  return { heights, rough };
}

/** Real heights, longitude -180 to 180 and north first, with cubic smoothing between cells. */
export class HeightGrid {
  readonly width: number;
  private readonly data: Int16Array;
  private readonly step: number;
  private readonly rough: Float32Array;

  constructor(id: GridId, { heights, rough }: GridData) {
    const { width, step } = gridInfo(id);
    this.width = width;
    this.step = step;
    this.data = heights;
    this.rough = rough;
  }

  private at(x: number, y: number): number {
    const { width } = this;
    const half = width / 2;
    // Past a pole the map continues on the opposite side.
    if (y < 0 || y >= half) {
      y = y < 0 ? -1 - y : width - 1 - y;
      x += half;
    }
    return this.data[y * width + ((x + 2 * width) % width)]!;
  }

  /** `u` and `v` in cells from the north-west corner. */
  sample(u: number, v: number): number {
    const [ix, iy] = [Math.floor(u - 0.5), Math.floor(v - 0.5)];
    const [fx, fy] = [u - 0.5 - ix, v - 0.5 - iy];
    const row = (j: number) => cubic(this.at(ix - 1, j), this.at(ix, j), this.at(ix + 1, j), this.at(ix + 2, j), fx);
    return cubic(row(iy - 1), row(iy), row(iy + 1), row(iy + 2), fy) * this.step;
  }

  roughness(u: number, v: number): number {
    const w = this.width / 4;
    const h = w / 2;
    const [x, y] = [u / 4 - 0.5, Math.min(h - 1.001, Math.max(0, v / 4 - 0.5))];
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - ix, y - iy];
    const at = (i: number, j: number) => this.rough[j * w + ((i + w) % w)]!;
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
    const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
    return top + (low - top) * fy;
  }
}

function cubic(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Shortest hills made, in metres. Smaller bumps are drawn, but cannot be stood on. */
const SHORTEST = 5;
/** Each halving in length lowers hills by this much. */
const GAIN = 0.6;

const octavesFrom = (length: number): number => {
  let n = 1;
  while (length > SHORTEST && n < 20) {
    length /= 2;
    n++;
  }
  return n;
};

/**
 * Height of the ground anywhere on a world. The one source for what is drawn and what is stood on.
 * Directions are unit vectors along the body's axes: +Y north, +X longitude 0, -Z 90 degrees east.
 */
export class HeightField {
  readonly spec: SurfaceSpec;
  private readonly grid: HeightGrid | null;
  private readonly seeds: number[];
  private readonly hillLength: number;
  private readonly hillOctaves: number;
  /** Rim-to-floor scale of each size of crater. */
  private readonly craterSizes: { cell: number; depth: number }[] = [];

  constructor(spec: SurfaceSpec, grid: HeightGrid | null) {
    if (spec.grid && !grid) throw new Error(`No height map for ${spec.key}`);
    this.spec = spec;
    this.grid = grid;
    this.seeds = Array.from({ length: 64 }, (_, i) => hashInts(spec.seed, i) | 0);
    this.hillLength = grid ? (2 * Math.PI * spec.radius) / grid.width : Math.max(200, spec.radius / 60);
    this.hillOctaves = octavesFrom(this.hillLength);
    if (spec.craters === 0) return;
    for (let r = spec.craterRadius; this.craterSizes.length < 20 && r > 2.5; r /= 2) {
      // Wide craters slump and stay shallow: past about 10 km across, depth hardly grows.
      this.craterSizes.push({ cell: spec.radius / (r / 0.3), depth: r <= 5000 ? r : 5000 * dpow(r / 5000, 0.3) });
    }
  }

  /**
   * Metres above the reference shape. May lie under water: see `surface`. For pictures from afar,
   * shapes shorter than `skip` metres can be left out.
   */
  height(x: number, y: number, z: number, skip = 0): number {
    const { spec } = this;
    let h = this.grid ? this.measured(this.grid, x, y, z, skip) : this.made(x, y, z, skip);
    this.craterSizes.forEach(({ cell, depth }, i) => {
      if (spec.radius / cell < skip) return;
      h += depth * craters(this.seeds[44 + i]!, x * cell, y * cell, z * cell, spec.craters);
    });
    return h;
  }

  /** What can be stood on or hovered over: the ground, or the water above it. */
  surface(x: number, y: number, z: number): number {
    const h = this.height(x, y, z);
    return this.spec.sea === null ? h : Math.max(h, this.spec.sea);
  }

  /** Kelvin and wetness 0..1, for colouring the ground. */
  climate(x: number, y: number, z: number, h: number): [number, number] {
    const { climate: c, sea } = this.spec;
    const n = noise3(this.seeds[40]!, x * 3, y * 3, z * 3);
    const fine = noise3(this.seeds[41]!, x * 19, y * 19, z * 19);
    const warm = c.equator + (c.pole - c.equator) * y * y * (0.4 + 0.6 * Math.abs(y));
    // Rain falls most at the equator and in the middle latitudes, as on Earth.
    const belt = 0.35 - 1.3 * Math.abs(Math.abs(y) - 0.42) * (Math.abs(y) < 0.42 ? -0.6 : 1);
    const temperature = warm - Math.max(0, h - (sea ?? 0)) * c.lapse + 5 * n + 3 * fine;
    return [temperature, Math.min(1, Math.max(0, c.wet + 0.25 * belt - 0.1 + 0.45 * n + 0.2 * fine))];
  }

  private hills(x: number, y: number, z: number, amount: number, ridged: number, skip: number): number {
    let sum = 0;
    let f = this.spec.radius / this.hillLength;
    let a = amount;
    for (let i = 0; i < this.hillOctaves && this.spec.radius / f >= skip; i++, f *= 2, a *= GAIN) {
      const n = noise3(this.seeds[16 + i]!, x * f, y * f, z * f);
      sum += a * (i < 5 && ridged > 0 ? n + (0.75 - 2.4 * Math.abs(n) - n) * ridged : n);
    }
    return sum;
  }

  private measured(grid: HeightGrid, x: number, y: number, z: number, skip: number): number {
    const { width } = grid;
    const f = this.spec.radius / this.hillLength;
    // Bends the map a little, so its smooth square cells do not show.
    let [du, dv] = [0, 0];
    for (let i = 0, k = f * 0.7, a = 0.55; i < 4; i++, k *= 2.1, a *= 0.55) {
      du += a * noise3(this.seeds[i]!, x * k, y * k, z * k);
      dv += a * noise3(this.seeds[4 + i]!, x * k, y * k, z * k);
    }
    const u = (datan2(-z, x) / (2 * Math.PI) + 0.5) * width + du;
    const v = (0.5 - datan2(y, Math.sqrt(x * x + z * z)) / Math.PI) * (width / 2) + dv;
    const base = grid.sample(u, v);
    const rough = grid.roughness(u, v);
    const amount = 5 + 0.1 * rough;
    let detail = this.hills(x, y, z, amount, smooth(400, 1800, rough), skip);
    // Low land beside the sea stays above it.
    if (this.spec.sea !== null) detail *= Math.min(1, 0.05 + Math.abs(base - this.spec.sea) / (2.2 * amount));
    return base + detail;
  }

  private made(x: number, y: number, z: number, skip: number): number {
    const { spec, seeds } = this;
    const wx = x + 0.35 * noise3(seeds[8]!, x * 2.1, y * 2.1, z * 2.1);
    const wy = y + 0.35 * noise3(seeds[9]!, x * 2.1, y * 2.1, z * 2.1);
    const wz = z + 0.35 * noise3(seeds[10]!, x * 2.1, y * 2.1, z * 2.1);
    let broad = 0;
    for (let i = 0, f = 1.4, a = 1; i < 6; i++, f *= 2.03, a *= 0.53) broad += a * noise3(seeds[i]!, wx * f, wy * f, wz * f);
    // The noise spreads by about 0.4, so this puts roughly the wanted share above zero.
    broad += (spec.land - 0.5) * 1.5 * (spec.sea === null ? 0 : 1);
    const low = spec.continents * (broad > 0 ? broad * 0.75 : broad * 1.6);

    const chain = spec.mountains > 0
      ? smooth(0.02, 0.5, 0.25 * broad + noise3(seeds[11]!, wx * 2.7, wy * 2.7, wz * 2.7)) * smooth(-0.15, 0.2, broad)
      : 0;
    let peaks = 0;
    if (chain > 0) {
      let weight = 1;
      for (let i = 0, f = 9, a = 0.55; i < 7; i++, f *= 2.05, a *= 0.5) {
        const n = 1 - Math.abs(noise3(seeds[32 + i]!, wx * f, wy * f, wz * f)) * 1.7;
        const ridge = n > 0 ? n * n * weight : 0;
        peaks += a * ridge;
        weight = Math.min(1, 1.6 * ridge);
      }
    }
    return low + spec.mountains * chain * peaks + this.hills(x, y, z, spec.hills * (0.25 + chain * 1.4), chain * 0.8, skip);
  }
}
