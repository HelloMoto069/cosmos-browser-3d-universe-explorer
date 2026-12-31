import { vec3, type Vec3d } from '../core/vec3d';
import { direction, type PatchKey } from './cubeSphere';
import type { HeightField } from './heightField';

/** One square of ground, ready for the graphics card. */
export interface PatchData {
  key: PatchKey;
  cells: number;
  /** Metres from the world's centre, along its axes. Positions are measured from here. */
  center: Vec3d;
  /** Farthest vertex from the centre, for hiding patches out of view. */
  reach: number;
  low: number;
  high: number;
  /** (cells + 1)^2 grid vertices, then a skirt vertex below each edge vertex. */
  positions: Float32Array<ArrayBuffer>;
  /** Way to the shape this patch has one level coarser, in units of `morphUnit`. */
  morph: Int16Array<ArrayBuffer>;
  morphUnit: number;
  normals: Int16Array<ArrayBuffer>;
  coarseNormals: Int16Array<ArrayBuffer>;
  /** Ground above the sea or reference level, in metres. Negative under water. */
  heights: Float32Array<ArrayBuffer>;
  /** Temperature and wetness as bytes. */
  climate: Uint8Array<ArrayBuffer>;
}

export const CLIMATE_FROM = 100;
export const CLIMATE_SPAN = 400;

export const patchBuffers = (p: PatchData): ArrayBuffer[] =>
  [p.positions, p.morph, p.normals, p.coarseNormals, p.heights, p.climate].map((a) => a.buffer);

/** Grid index of the edge vertex above skirt vertex `i` along `edge`, in the order of `neighbour`. */
export const edgeVertex = (cells: number, edge: number, i: number): number => {
  const w = cells + 1;
  if (edge === 0) return i * w;
  if (edge === 1) return i * w + cells;
  return edge === 2 ? i : cells * w + i;
};

export function buildPatch(field: HeightField, key: PatchKey, cells: number): PatchData {
  const { radii, sea } = field.spec;
  const side = 2 / 2 ** key.level;
  const [a0, b0] = [key.x * side - 1, key.y * side - 1];
  // Two extra rows on every side, for slopes at the edge.
  const w = cells + 5;
  const px = new Float64Array(w * w);
  const py = new Float64Array(w * w);
  const pz = new Float64Array(w * w);
  const hs = new Float64Array(w * w);
  const ds: Vec3d[] = [];
  const d = vec3();
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const [oi, oj] = [i < 2 || i > cells + 2, j < 2 || j > cells + 2];
      if (oi && oj) continue;
      direction(d, key.face, a0 + ((i - 2) * side) / cells, b0 + ((j - 2) * side) / cells);
      const h = field.height(d.x, d.y, d.z);
      const top = sea === null ? h : Math.max(h, sea);
      hs[k] = h - (sea ?? 0);
      px[k] = d.x * (radii[0] + top);
      py[k] = d.y * (radii[1] + top);
      pz[k] = d.z * (radii[2] + top);
      if (!oi && !oj) ds.push({ ...d });
    }

  const middle = (cells / 2 + 2) * w + cells / 2 + 2;
  const center = vec3(px[middle], py[middle], pz[middle]);
  const n = cells + 1;
  const count = n * n + 4 * n;
  const out: PatchData = {
    key,
    cells,
    center,
    reach: 0,
    low: Infinity,
    high: -Infinity,
    positions: new Float32Array(count * 3),
    morph: new Int16Array(count * 4),
    morphUnit: 0,
    normals: new Int16Array(count * 4),
    coarseNormals: new Int16Array(count * 4),
    heights: new Float32Array(count),
    climate: new Uint8Array(count * 4),
  };

  const slope = (k: number, step: number): [number, number, number] => {
    const [ax, ay, az] = [px[k + step]! - px[k - step]!, py[k + step]! - py[k - step]!, pz[k + step]! - pz[k - step]!];
    const s = step * w;
    const [bx, by, bz] = [px[k + s]! - px[k - s]!, py[k + s]! - py[k - s]!, pz[k + s]! - pz[k - s]!];
    const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    return [x / l, y / l, z / l];
  };
  const put = (to: Int16Array, at: number, v: readonly number[]) => {
    for (let c = 0; c < 3; c++) to[at * 4 + c] = Math.round(v[c]! * 32767);
  };

  const shift = new Float64Array(n * n * 3);
  let farthest = 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const at = j * n + i;
      const k = (j + 2) * w + i + 2;
      const [x, y, z] = [px[k]! - center.x, py[k]! - center.y, pz[k]! - center.z];
      out.positions.set([x, y, z], at * 3);
      out.reach = Math.max(out.reach, Math.sqrt(x * x + y * y + z * z));
      const h = hs[k]!;
      out.heights[at] = h;
      const top = sea === null ? h : Math.max(0, h) + sea;
      out.low = Math.min(out.low, top);
      out.high = Math.max(out.high, top);
      const dir = ds[at]!;
      const [warm, wet] = field.climate(dir.x, dir.y, dir.z, h);
      out.climate[at * 4] = Math.min(255, Math.max(0, ((warm - CLIMATE_FROM) / CLIMATE_SPAN) * 255));
      out.climate[at * 4 + 1] = wet * 255;
      put(out.normals, at, slope(k, 1));

      // One level up, odd vertices do not exist: the line between their neighbours is drawn there.
      const back = (j & 1) * w + (i & 1);
      const [p, q] = [k - back, k + back];
      const [sp, sq] = [slope(p, 2), slope(q, 2)];
      put(out.coarseNormals, at, [(sp[0] + sq[0]) / 2, (sp[1] + sq[1]) / 2, (sp[2] + sq[2]) / 2]);
      if (!back || key.level === 0) continue;
      const m = [(px[p]! + px[q]!) / 2 - px[k]!, (py[p]! + py[q]!) / 2 - py[k]!, (pz[p]! + pz[q]!) / 2 - pz[k]!];
      shift.set(m, at * 3);
      farthest = Math.max(farthest, Math.abs(m[0]!), Math.abs(m[1]!), Math.abs(m[2]!));
    }
  out.morphUnit = farthest || 1;
  for (let at = 0; at < n * n; at++)
    for (let c = 0; c < 3; c++) out.morph[at * 4 + c] = Math.round((shift[at * 3 + c]! / out.morphUnit) * 32767);

  // Skirts hang a little below the edges, behind any gap that rounding leaves.
  const drop = (field.spec.radius * side * 0.6) / cells + 1;
  for (let edge = 0; edge < 4; edge++)
    for (let i = 0; i < n; i++) {
      const from = edgeVertex(cells, edge, i);
      const to = n * n + edge * n + i;
      const dir = ds[from]!;
      const p = out.positions;
      p.set([p[from * 3]! - dir.x * drop, p[from * 3 + 1]! - dir.y * drop, p[from * 3 + 2]! - dir.z * drop], to * 3);
      for (const a of [out.morph, out.normals, out.coarseNormals, out.climate]) a.copyWithin(to * 4, from * 4, from * 4 + 4);
      out.heights[to] = out.heights[from]!;
    }
  return out;
}
