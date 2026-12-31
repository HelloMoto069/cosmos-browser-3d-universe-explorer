/** Mutable float64 vector. Functions write to `out` so hot paths do not allocate. */
export interface Vec3d {
  x: number;
  y: number;
  z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3d => ({ x, y, z });

export function set(out: Vec3d, x: number, y: number, z: number): Vec3d {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export const copy = (out: Vec3d, a: Vec3d): Vec3d => set(out, a.x, a.y, a.z);
export const sub = (out: Vec3d, a: Vec3d, b: Vec3d): Vec3d =>
  set(out, a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (out: Vec3d, a: Vec3d, s: number): Vec3d =>
  set(out, a.x * s, a.y * s, a.z * s);
/** out = a + b * s */
export const addScaled = (out: Vec3d, a: Vec3d, b: Vec3d, s: number): Vec3d =>
  set(out, a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a: Vec3d, b: Vec3d): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (out: Vec3d, a: Vec3d, b: Vec3d): Vec3d =>
  set(out, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3d): number => Math.sqrt(dot(a, a));

export const distance = (a: Vec3d, b: Vec3d): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export function normalize(out: Vec3d, a: Vec3d): Vec3d {
  const l = length(a);
  return l > 0 ? scale(out, a, 1 / l) : set(out, 0, 0, 0);
}
