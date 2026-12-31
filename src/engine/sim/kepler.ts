import { cross, dot, length, scale, set, vec3, type Vec3d } from '../core/vec3d';

const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const wrapAngle = (radians: number): number => radians - TAU * Math.round(radians / TAU);

/** Eccentric anomaly from mean anomaly, for 0 <= e < 1. Newton steps kept inside a bracket. */
export function solveKepler(meanAnomaly: number, e: number): number {
  const m = wrapAngle(meanAnomaly);
  let low = m - e;
  let high = m + e;
  let E = m + e * Math.sin(m);
  for (let i = 0; i < 60; i++) {
    const f = E - e * Math.sin(E) - m;
    if (f > 0) high = E;
    else low = E;
    let next = E - f / (1 - e * Math.cos(E));
    if (!(next >= low && next <= high)) next = (low + high) / 2;
    if (Math.abs(next - E) < 1e-15 * Math.max(1, Math.abs(E))) return next;
    E = next;
  }
  return E;
}

/** An ellipse in space: position = p * (cos E - e) + q * sin E, in the units of `a`. */
export interface Ellipse {
  a: number;
  e: number;
  /** Semi-major axis vector, towards periapsis. */
  p: Vec3d;
  /** Semi-minor axis vector, in the direction of motion at periapsis. */
  q: Vec3d;
  /** Eccentric anomaly of the body now. */
  anomaly: number;
}

export const ellipse = (): Ellipse => ({ a: 0, e: 0, p: vec3(), q: vec3(), anomaly: 0 });

/** Fills an ellipse from classical elements. Angles in radians. */
export function fromElements(
  out: Ellipse,
  a: number,
  e: number,
  inclination: number,
  node: number,
  argPeriapsis: number,
  meanAnomaly: number,
): Ellipse {
  const [cw, sw] = [Math.cos(argPeriapsis), Math.sin(argPeriapsis)];
  const [cn, sn] = [Math.cos(node), Math.sin(node)];
  const [ci, si] = [Math.cos(inclination), Math.sin(inclination)];
  const b = a * Math.sqrt(1 - e * e);
  out.a = a;
  out.e = e;
  set(out.p, a * (cw * cn - sw * sn * ci), a * (cw * sn + sw * cn * ci), a * sw * si);
  set(out.q, b * (-sw * cn - cw * sn * ci), b * (-sw * sn + cw * cn * ci), b * cw * si);
  out.anomaly = solveKepler(meanAnomaly, e);
  return out;
}

export function pointAt(out: Vec3d, o: Ellipse, anomaly: number): Vec3d {
  const c = Math.cos(anomaly) - o.e;
  const s = Math.sin(anomaly);
  return set(out, o.p.x * c + o.q.x * s, o.p.y * c + o.q.y * s, o.p.z * c + o.q.z * s);
}

/** The ellipse a body would follow from position r (km) and velocity v (km/s). */
export function fromState(out: Ellipse, r: Vec3d, v: Vec3d, gm: number): Ellipse {
  const distance = length(r);
  const h = cross(vec3(), r, v);
  const a = 1 / (2 / distance - dot(v, v) / gm);
  const ev = cross(vec3(), v, h);
  set(ev, ev.x / gm - r.x / distance, ev.y / gm - r.y / distance, ev.z / gm - r.z / distance);
  const e = length(ev);
  const p = e > 1e-12 ? scale(vec3(), ev, 1 / e) : scale(vec3(), r, 1 / distance);
  const q = cross(vec3(), scale(vec3(), h, 1 / length(h)), p);
  const b = a * Math.sqrt(1 - e * e);
  out.a = a;
  out.e = e;
  out.anomaly = Math.atan2(dot(r, q) / b, dot(r, p) / a + e);
  scale(out.p, p, a);
  scale(out.q, q, b);
  return out;
}
