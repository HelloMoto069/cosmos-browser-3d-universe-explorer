import { dcos, dsin } from '../core/dmath';
import { set, type Vec3d } from '../core/vec3d';

type Axis = readonly [number, number, number];
/** For each cube face: outward, then two directions along it. The three are right-handed. */
export const FACES: readonly { n: Axis; u: Axis; v: Axis }[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];

/** Spaces cells evenly by angle. Exactly odd, and exactly 1 at the edge, so faces meet. */
export function warp(a: number): number {
  if (a < 0) return -warp(-a);
  return a === 1 ? 1 : dsin((a * Math.PI) / 4) / dcos((a * Math.PI) / 4);
}

/**
 * Unit direction for a place on a face, -1 to 1 along both axes. A little past an edge it carries on
 * over the neighbouring face, landing exactly on that face's own points.
 */
export function direction(out: Vec3d, face: number, a: number, b: number): Vec3d {
  const { n, u, v } = FACES[face]!;
  let [cn, cu, cv] = [1, 0, 0];
  if (Math.abs(a) > 1) {
    cn = warp(2 - Math.abs(a));
    cu = a > 0 ? 1 : -1;
    cv = warp(b);
  } else if (Math.abs(b) > 1) {
    cn = warp(2 - Math.abs(b));
    cu = warp(a);
    cv = b > 0 ? 1 : -1;
  } else {
    cu = warp(a);
    cv = warp(b);
  }
  // Only one of the three terms is not zero, so the result does not depend on the face.
  const x = n[0] * cn + u[0] * cu + v[0] * cv;
  const y = n[1] * cn + u[1] * cu + v[1] * cv;
  const z = n[2] * cn + u[2] * cu + v[2] * cv;
  const l = Math.sqrt(x * x + y * y + z * z);
  return set(out, x / l, y / l, z / l);
}

/** The face under a direction, and the place on it. */
export function locate(d: Vec3d): { face: number; a: number; b: number } {
  const [x, y, z] = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)];
  const face = x >= y && x >= z ? (d.x > 0 ? 0 : 1) : y >= z ? (d.y > 0 ? 2 : 3) : d.z > 0 ? 4 : 5;
  return { face, ...onFace(d, face) };
}

/** Where a direction meets the plane of a face. Only meaningful in front of it. */
export function onFace(d: Vec3d, face: number): { a: number; b: number } {
  const { n, u, v } = FACES[face]!;
  const along = (k: Axis) => k[0] * d.x + k[1] * d.y + k[2] * d.z;
  const depth = along(n);
  return { a: (Math.atan2(along(u), depth) * 4) / Math.PI, b: (Math.atan2(along(v), depth) * 4) / Math.PI };
}

/** A square of ground. Level 0 is a whole face; each level halves the side. */
export interface PatchKey {
  face: number;
  level: number;
  x: number;
  y: number;
}

export const patchId = (k: PatchKey): number => ((k.level * 6 + k.face) * 2 ** 20 + k.x) * 2 ** 20 + k.y;

/** The equally large patch across an edge: 0 low a, 1 high a, 2 low b, 3 high b. */
export function neighbour(k: PatchKey, edge: number): PatchKey {
  const n = 2 ** k.level;
  const x = k.x + (edge === 0 ? -1 : edge === 1 ? 1 : 0);
  const y = k.y + (edge === 2 ? -1 : edge === 3 ? 1 : 0);
  if (x >= 0 && y >= 0 && x < n && y < n) return { face: k.face, level: k.level, x, y };
  const at = direction({ x: 0, y: 0, z: 0 }, k.face, (2 * x + 1) / n - 1, (2 * y + 1) / n - 1);
  const { face, a, b } = locate(at);
  const cell = (t: number) => Math.min(n - 1, Math.max(0, Math.floor(((t + 1) / 2) * n)));
  return { face, level: k.level, x: cell(a), y: cell(b) };
}
