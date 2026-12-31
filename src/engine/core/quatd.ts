import { cross, dot, normalize, set, sub, vec3, type Vec3d } from './vec3d';

/** Mutable float64 unit quaternion. */
export interface Quatd {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const quat = (x = 0, y = 0, z = 0, w = 1): Quatd => ({ x, y, z, w });

export function setQuat(out: Quatd, x: number, y: number, z: number, w: number): Quatd {
  out.x = x;
  out.y = y;
  out.z = z;
  out.w = w;
  return out;
}

export const copyQuat = (out: Quatd, a: Quatd): Quatd => setQuat(out, a.x, a.y, a.z, a.w);
export const conjugate = (out: Quatd, a: Quatd): Quatd => setQuat(out, -a.x, -a.y, -a.z, a.w);

/** out = a * b: apply b first, then a. */
export const multiply = (out: Quatd, a: Quatd, b: Quatd): Quatd =>
  setQuat(
    out,
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  );

export function normalizeQuat(out: Quatd, a: Quatd): Quatd {
  const l = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z + a.w * a.w);
  return l > 0 ? setQuat(out, a.x / l, a.y / l, a.z / l, a.w / l) : setQuat(out, 0, 0, 0, 1);
}

export function fromAxisAngle(out: Quatd, axis: Vec3d, angle: number): Quatd {
  const s = Math.sin(angle / 2);
  return setQuat(out, axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
}

function rotateWith(out: Vec3d, qx: number, qy: number, qz: number, qw: number, v: Vec3d): Vec3d {
  const tx = 2 * (qy * v.z - qz * v.y);
  const ty = 2 * (qz * v.x - qx * v.z);
  const tz = 2 * (qx * v.y - qy * v.x);
  return set(
    out,
    v.x + qw * tx + qy * tz - qz * ty,
    v.y + qw * ty + qz * tx - qx * tz,
    v.z + qw * tz + qx * ty - qy * tx,
  );
}

export const rotate = (out: Vec3d, q: Quatd, v: Vec3d): Vec3d =>
  rotateWith(out, q.x, q.y, q.z, q.w, v);
export const rotateInverse = (out: Vec3d, q: Quatd, v: Vec3d): Vec3d =>
  rotateWith(out, -q.x, -q.y, -q.z, q.w, v);

/** Orientation whose -Z points from `eye` to `target`, with +Y as close to `up` as possible. */
export function lookRotation(out: Quatd, eye: Vec3d, target: Vec3d, up: Vec3d): Quatd {
  const z = normalize(vec3(), sub(vec3(), eye, target));
  const x = cross(vec3(), up, z);
  if (dot(x, x) < 1e-12) cross(x, Math.abs(z.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0), z);
  normalize(x, x);
  const y = cross(vec3(), z, x);
  const trace = x.x + y.y + z.z;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    setQuat(out, (y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
  } else if (x.x > y.y && x.x > z.z) {
    const s = 2 * Math.sqrt(1 + x.x - y.y - z.z);
    setQuat(out, 0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
  } else if (y.y > z.z) {
    const s = 2 * Math.sqrt(1 + y.y - x.x - z.z);
    setQuat(out, (y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s);
  } else {
    const s = 2 * Math.sqrt(1 + z.z - x.x - y.y);
    setQuat(out, (z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
  }
  return normalizeQuat(out, out);
}

/** Shortest rotation taking unit vector `a` to unit vector `b`. */
export function fromUnitVectors(out: Quatd, a: Vec3d, b: Vec3d): Quatd {
  const w = 1 + dot(a, b);
  if (w < 1e-9) {
    const axis = cross(vec3(), a, Math.abs(a.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0));
    normalize(axis, axis);
    return setQuat(out, axis.x, axis.y, axis.z, 0);
  }
  const c = cross(vec3(), a, b);
  return normalizeQuat(out, setQuat(out, c.x, c.y, c.z, w));
}

/** Turns from `a` (t = 0) to `b` (t = 1) the short way round. */
export function slerp(out: Quatd, a: Quatd, b: Quatd, t: number): Quatd {
  let c = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const sign = c < 0 ? -1 : 1;
  c = Math.min(1, Math.abs(c));
  const angle = Math.acos(c);
  const s = Math.sin(angle);
  const u = s < 1e-6 ? 1 - t : Math.sin((1 - t) * angle) / s;
  const v = (s < 1e-6 ? t : Math.sin(t * angle) / s) * sign;
  setQuat(out, a.x * u + b.x * v, a.y * u + b.y * v, a.z * u + b.z * v, a.w * u + b.w * v);
  return normalizeQuat(out, out);
}
