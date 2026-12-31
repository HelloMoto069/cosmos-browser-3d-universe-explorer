import population from '../../../data/star-population.json';
import { dexp, dlog, dpow } from '../core/dmath';
import { hashInts, SeedPurpose } from '../core/hash';
import { Rng } from '../core/rng';
import { set, vec3, type Vec3d } from '../core/vec3d';
import type { GalaxyModel } from './galaxyModel';

/**
 * The galaxy's stars, split into bands of true brightness. Bright stars are rare and seen from afar,
 * so they live in large cells; dim ones in small cells. Crowded cells split into eight, as an octree.
 */
export const BANDS = 11;
const BRIGHTEST = -9;
const BAND_WIDTH = 1.5;
const LARGEST_CELL = 8192;
/** The last band holds every star dimmer than this. */
const LAST = BANDS - 1;
const SPLIT_ABOVE = 1200;
const MAX_DEPTH = 12;
/** Most stars made per band. In crowded places the faintest are left to the glow. */
const BAND_BUDGET = 60_000;
/** No made-up star may look brighter than this from the Sun: the real catalogue covers those. */
export const REAL_SKY_LIMIT = 8;
/** Nor may any lie this close to the Sun, in parsecs, where real surveys have looked hard. */
export const REAL_ONLY_WITHIN = 25;

export const bandBrightest = (band: number): number => BRIGHTEST + band * BAND_WIDTH;
export const cellSize = (band: number): number => LARGEST_CELL / 2 ** Math.min(band, LAST - 1);

type Row = [magnitude: number, colorIndex: number, group: 'young' | 'middle' | 'old', density: number];
type Part = 'young' | 'thin' | 'thick' | 'bulge';
const PARTS: Part[] = ['young', 'thin', 'thick', 'bulge'];
const USES: Record<Part, Row[2][]> = { young: ['young'], thin: ['middle', 'old'], thick: ['old'], bulge: ['old'] };

/** For one band and part of the galaxy: stars per cubic parsec at the Sun, and the running mix. */
interface Mix {
  density: number;
  rows: Row[];
  upTo: number[];
}
const MIXES: Record<Part, Mix>[] = Array.from({ length: BANDS }, (_, band) => {
  const top = bandBrightest(band);
  const inBand = (population.rows as Row[]).filter(
    ([m]) => (m >= top || band === 0) && (m < top + BAND_WIDTH || band === LAST),
  );
  return Object.fromEntries(
    PARTS.map((part) => {
      const rows = inBand.filter((r) => USES[part].includes(r[2]));
      let density = 0;
      const upTo = rows.map((r) => (density += r[3]));
      return [part, { density, rows, upTo }];
    }),
  ) as Record<Part, Mix>;
});

/** Identifies a cell: how often it was split, and its place in the grid of that size. */
export interface CellKey {
  band: number;
  depth: number;
  x: number;
  y: number;
  z: number;
}

export interface CellStars {
  key: CellKey;
  count: number;
  /** Parsecs from the cell's corner, along galaxy axes. */
  positions: Float64Array;
  magnitude: Float32Array;
  colorIndex: Float32Array;
}

/** Stars of one band around a point, joined up for the graphics card. */
export interface BandStars {
  band: number;
  count: number;
  /** Where the positions are measured from, in parsecs from the galaxy's centre, scene axes. */
  anchor: Vec3d;
  /** Along scene axes, from the anchor. */
  positions: Float32Array<ArrayBuffer>;
  magnitude: Float32Array<ArrayBuffer>;
  colorIndex: Float32Array<ArrayBuffer>;
  /** For each star: its cell in the list below, and its number in that cell. */
  ids: Uint32Array<ArrayBuffer>;
  /** For each cell: depth, x, y and z. */
  cells: Int32Array<ArrayBuffer>;
  /** The set is good while the camera stays within the box of this size round the anchor. */
  box: number;
  /** Stars fainter than this, as seen from the middle, are missing. */
  limit: number;
}

const log10 = (x: number): number => dlog(x) / Math.LN10;
const sizeOf = (key: CellKey): number => cellSize(key.band) / 2 ** key.depth;

/** Average of exp(-|z|/h) over a range of heights, times its length. */
function heightIntegral(z0: number, z1: number, h: number): number {
  if (z0 >= 0) return h * (dexp(-z0 / h) - dexp(-z1 / h));
  if (z1 <= 0) return h * (dexp(z1 / h) - dexp(z0 / h));
  return h * (2 - dexp(z0 / h) - dexp(-z1 / h));
}

/** A height drawn from exp(-|z|/h) within a range. */
function drawHeight(z0: number, z1: number, h: number, u: number): number {
  const below = (z: number) => (z < 0 ? 0.5 * dexp(z / h) : 1 - 0.5 * dexp(-z / h));
  const p = below(z0) + (below(z1) - below(z0)) * u;
  const z = p < 0.5 ? h * dlog(Math.max(2 * p, 1e-300)) : -h * dlog(Math.max(2 * (1 - p), 1e-300));
  return Math.min(z1, Math.max(z0, z));
}

interface Plan {
  part: Part;
  expected: number;
  /** Highest density met in the cell, for picking positions by trial. */
  peak: number;
}

export class StarCells {
  private readonly model: GalaxyModel;
  private readonly cache = new Map<string, { plan: Plan[]; expected: number; stars: CellStars | null }>();

  constructor(model: GalaxyModel) {
    this.model = model;
  }

  /** Number of stars the model expects in a cell, by part of the galaxy. */
  private look(key: CellKey): { plan: Plan[]; expected: number; stars: CellStars | null } {
    const id = `${key.band},${key.depth},${key.x},${key.y},${key.z}`;
    let entry = this.cache.get(id);
    if (entry) {
      // Moves it to the end, so the least used are dropped first.
      this.cache.delete(id);
    } else {
      const plan = PARTS.map((part) => this.plan(key, part)).filter((p) => p.expected > 0);
      entry = { plan, expected: plan.reduce((n, p) => n + p.expected, 0), stars: null };
    }
    this.cache.set(id, entry);
    if (this.cache.size > 12_000) this.cache.delete(this.cache.keys().next().value!);
    return entry;
  }

  private plan(key: CellKey, part: Part): Plan {
    const { density } = MIXES[key.band]![part];
    const none = { part, expected: 0, peak: 0 };
    const { spec } = this.model;
    if (density === 0) return none;
    const size = sizeOf(key);
    const [x0, y0, z0] = [key.x * size, key.y * size, key.z * size];
    const steps = Math.min(8, Math.max(2, Math.ceil(size / 350)));
    const at = (origin: number, i: number) => origin + ((i + 0.5) / steps) * size;
    let sum = 0;
    let peak = 0;
    if (part === 'bulge') {
      const reach = 4 * spec.bulge.cut * spec.bulge.stretch;
      const gap = (a: number) => Math.max(0, a, -a - size);
      if (gap(x0) > reach || gap(y0) > reach || gap(z0) > reach) return none;
      for (let i = 0; i < steps; i++)
        for (let j = 0; j < steps; j++)
          for (let k = 0; k < steps; k++) {
            const d = this.model.bulge(at(x0, i), at(y0, j), at(z0, k));
            sum += d;
            peak = Math.max(peak, d);
          }
      const middle = this.model.bulge(clampTo(x0, size), clampTo(y0, size), clampTo(z0, size));
      return { part, expected: (density * sum * size * size * size) / steps ** 3, peak: Math.min(middle, peak * 4) };
    }
    const height = spec[part].height;
    const column = heightIntegral(z0, z0 + size, height);
    if (column * density * size * size * 40 < 1e-4) return none;
    for (let i = 0; i < steps; i++)
      for (let j = 0; j < steps; j++) {
        const d = this.inPlane(part, at(x0, i), at(y0, j));
        sum += d;
        peak = Math.max(peak, d);
      }
    // The mix was counted at the Sun, a little above the plane.
    const local = spec.sun ? dexp(-spec.sun[2] / height) : 1;
    return { part, expected: (density * sum * size * size * column) / (steps * steps * local), peak: peak * 1.4 };
  }

  private inPlane(part: 'young' | 'thin' | 'thick', x: number, y: number): number {
    return part === 'young' ? this.model.young(x, y) : this.model.disc(part, x, y);
  }

  /** The stars of one cell. Always the same for the same galaxy and cell. */
  stars(key: CellKey): CellStars {
    const entry = this.look(key);
    return (entry.stars ??= this.fill(key, entry.plan, entry.expected));
  }

  private fill(key: CellKey, plan: Plan[], expected: number): CellStars {
    const room = Math.ceil(expected + 8 * Math.sqrt(expected) + 24);
    const positions = new Float64Array(room * 3);
    const magnitude = new Float32Array(room);
    const colorIndex = new Float32Array(room);
    const size = sizeOf(key);
    const [x0, y0, z0] = [key.x * size, key.y * size, key.z * size];
    const { spec } = this.model;
    let count = 0;
    for (const { part, expected: mean, peak } of plan) {
      const rng = new Rng(hashInts(spec.seed, key.band, key.depth, key.x, key.y, key.z, PARTS.indexOf(part), SeedPurpose.Stars));
      const mix = MIXES[key.band]![part];
      const wanted = poisson(rng, mean);
      for (let n = 0; n < wanted && count < room; n++) {
        let [x, y, z] = [0, 0, 0];
        for (let attempt = 0; attempt < 60; attempt++) {
          x = x0 + rng.next() * size;
          y = y0 + rng.next() * size;
          z = z0 + rng.next() * size;
          const d = part === 'bulge' ? this.model.bulge(x, y, z) : this.inPlane(part, x, y);
          if (rng.next() * peak < d) break;
        }
        if (part !== 'bulge') z = drawHeight(z0, z0 + size, spec[part].height, rng.next());
        const row = pickRow(mix, rng.next());
        const m = row[0] + rng.next() * population.magnitudeStep;
        const c = row[1] + rng.next() * population.colorStep;
        if (spec.sun && spoilsRealSky(spec.sun, x, y, z, m)) continue;
        positions[count * 3] = x - x0;
        positions[count * 3 + 1] = y - y0;
        positions[count * 3 + 2] = z - z0;
        magnitude[count] = m;
        colorIndex[count] = c;
        count++;
      }
    }
    return {
      key,
      count,
      positions: positions.slice(0, count * 3),
      magnitude: magnitude.slice(0, count),
      colorIndex: colorIndex.slice(0, count),
    };
  }

  /** Every star of a band that could look brighter than `limit` from near `at` (scene axes). */
  around(band: number, at: Vec3d, limit: number): BandStars {
    const { model } = this;
    const size = cellSize(band);
    const p = model.toGalaxy(vec3(), at);
    const point = [p.x, p.y, p.z];
    const found: CellKey[] = [];
    let expected = 0;
    // The result holds for the whole box of size `box` that the camera is in.
    let box = size;
    let home: number[] = [];
    let reach = 0;

    const gather = (key: CellKey) => {
      const s = sizeOf(key);
      const at0 = [key.x, key.y, key.z];
      let gap2 = 0;
      for (let i = 0; i < 3; i++) {
        const d = Math.max(0, at0[i]! * s - (home[i]! + 1) * box, home[i]! * box - (at0[i]! + 1) * s);
        gap2 += d * d;
      }
      if (gap2 > reach * reach || expected > BAND_BUDGET) return;
      const n = this.look(key).expected;
      if (n < 1e-6 && key.depth > 0) return;
      if (n > SPLIT_ABOVE && key.depth < MAX_DEPTH) {
        for (let i = 0; i < 8; i++) {
          gather({ band, depth: key.depth + 1, x: key.x * 2 + (i & 1), y: key.y * 2 + ((i >> 1) & 1), z: key.z * 2 + (i >> 2) });
        }
      } else if (n > 0) {
        found.push(key);
        expected += n;
      }
    };

    // In a crowd it looks less far, rather than drawing millions of stars.
    for (let shown = limit; ; shown -= 0.5) {
      reach = dpow(10, (shown - bandBrightest(band) + 5) / 5);
      // Neighbours are kept, however dim, so there is somewhere to fly to.
      if (band === LAST) reach = Math.max(reach, size * 0.9 * dpow(10, (shown - limit) / 5));
      box = size;
      while (box > reach * 0.7) box /= 2;
      home = point.map((v) => Math.floor(v / box));
      found.length = 0;
      expected = 0;
      const first = home.map((h) => Math.floor((h * box - reach) / size));
      const last = home.map((h) => Math.floor(((h + 1) * box + reach) / size));
      for (let x = first[0]!; x <= last[0]!; x++)
        for (let y = first[1]!; y <= last[1]!; y++)
          for (let z = first[2]!; z <= last[2]!; z++) gather({ band, depth: 0, x, y, z });
      if (expected <= BAND_BUDGET || shown < -12) break;
    }
    const anchorHere = vec3((home[0]! + 0.5) * box, (home[1]! + 0.5) * box, (home[2]! + 0.5) * box);
    const covered = Math.min(limit, bandBrightest(band) - 5 + 5 * log10(reach));

    const room = found.reduce((n, key) => n + this.stars(key).count, 0);
    const positions = new Float32Array(room * 3);
    const magnitude = new Float32Array(room);
    const colorIndex = new Float32Array(room);
    const ids = new Uint32Array(room * 2);
    const v = vec3();
    let n = 0;
    found.forEach((key, c) => {
      const cell = this.stars(key);
      const s = sizeOf(key);
      for (let i = 0; i < cell.count; i++) {
        set(
          v,
          key.x * s - anchorHere.x + cell.positions[i * 3]!,
          key.y * s - anchorHere.y + cell.positions[i * 3 + 1]!,
          key.z * s - anchorHere.z + cell.positions[i * 3 + 2]!,
        );
        // Leaves out what could not be seen from anywhere in the box.
        const gap = Math.max(1e-3, Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) - box * 0.87);
        if (cell.magnitude[i]! + 5 * log10(gap) - 5 > limit && (band !== LAST || gap > size * 0.9)) continue;
        model.toScene(v, v);
        positions[n * 3] = v.x;
        positions[n * 3 + 1] = v.y;
        positions[n * 3 + 2] = v.z;
        magnitude[n] = cell.magnitude[i]!;
        colorIndex[n] = cell.colorIndex[i]!;
        ids[n * 2] = c;
        ids[n * 2 + 1] = i;
        n++;
      }
    });
    return {
      band,
      count: n,
      box,
      anchor: model.toScene(vec3(), anchorHere),
      positions: positions.slice(0, n * 3),
      magnitude: magnitude.slice(0, n),
      colorIndex: colorIndex.slice(0, n),
      ids: ids.slice(0, n * 2),
      cells: new Int32Array(found.flatMap((k) => [k.depth, k.x, k.y, k.z])),
      limit: covered,
    };
  }

  /** Where a star is, in parsecs from the galaxy's centre, along scene axes. */
  place(out: Vec3d, cell: CellStars, index: number): Vec3d {
    const s = sizeOf(cell.key);
    const p = cell.positions;
    set(out, cell.key.x * s + p[index * 3]!, cell.key.y * s + p[index * 3 + 1]!, cell.key.z * s + p[index * 3 + 2]!);
    return this.model.toScene(out, out);
  }
}

/** The point of a stretch closest to zero, but not closer than a tenth of its length. */
function clampTo(from: number, size: number): number {
  if (from > 0) return from;
  return from + size < 0 ? from + size : 0;
}

function spoilsRealSky(sun: [number, number, number], x: number, y: number, z: number, magnitude: number): boolean {
  const [dx, dy, dz] = [x - sun[0], y - sun[1], z - sun[2]];
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < REAL_ONLY_WITHIN ** 2) return true;
  // Same as magnitude + 5 log10(d) - 5 < limit, by powers instead of a logarithm.
  return d2 < dexp((REAL_SKY_LIMIT - magnitude + 5) * 0.4 * Math.LN10);
}

function pickRow(mix: Mix, u: number): Row {
  const wanted = u * mix.density;
  let [low, high] = [0, mix.rows.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (mix.upTo[middle]! > wanted) high = middle;
    else low = middle + 1;
  }
  return mix.rows[low]!;
}

function poisson(rng: Rng, mean: number): number {
  if (mean > 60) {
    // Close to a bell curve by then: the sum of twelve even draws.
    let sum = -6;
    for (let i = 0; i < 12; i++) sum += rng.next();
    return Math.max(0, Math.round(mean + sum * Math.sqrt(mean)));
  }
  const stop = dexp(-mean);
  let n = 0;
  for (let p = rng.next(); p > stop; p *= rng.next()) n++;
  return n;
}
