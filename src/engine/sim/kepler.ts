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

/**
 * An ellipse in space: position = p * (cos E - e) + q * sin E, in the units of `a`. With e >= 1 it
 * is a hyperbola, for something that leaves: the same, with cosh and sinh, and `p` facing away.
 */
export interface Ellipse {
  a: number;
  e: number;
  /** Semi-major axis vector, towards periapsis. */
  p: Vec3d;
  /** Semi-minor axis vector, in the direction of motion at periapsis. */
  q: Vec3d;
  /** Eccentric anomaly of the body now. */
  anomaly: number;
  /** How far back along an open path the body has come, in the units of `a`. Nothing if unknown. */
  behind?: number;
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
  const c = (o.e < 1 ? Math.cos(anomaly) : Math.cosh(anomaly)) - o.e;
  const s = o.e < 1 ? Math.sin(anomaly) : Math.sinh(anomaly);
  return set(out, o.p.x * c + o.q.x * s, o.p.y * c + o.q.y * s, o.p.z * c + o.q.z * s);
}

/** How large a path is now: its half-width, or for an open one the distance so far. */
export const pathSize = (o: Ellipse): number => (o.e < 1 ? o.a : Math.max(o.a, o.a * (o.e * Math.cosh(o.anomaly) - 1)));

/** The ellipse, or hyperbola if it is too fast to stay, that a body would follow from position r (km) and velocity v (km/s). */
export function fromState(out: Ellipse, r: Vec3d, v: Vec3d, gm: number): Ellipse {
  const distance = length(r);
  const h = cross(vec3(), r, v);
  // Exactly between the two, a path would be endlessly large.
  const bound = 2 / distance - dot(v, v) / gm;
  const a = 1 / (Math.abs(bound) * distance < 1e-9 ? 1e-9 / distance : bound);
  const ev = cross(vec3(), v, h);
  set(ev, ev.x / gm - r.x / distance, ev.y / gm - r.y / distance, ev.z / gm - r.z / distance);
  const e = length(ev);
  const p = e > 1e-12 ? scale(vec3(), ev, 1 / e) : scale(vec3(), r, 1 / distance);
  const q = cross(vec3(), scale(vec3(), h, 1 / length(h)), p);
  const b = Math.abs(a) * Math.sqrt(Math.abs(1 - e * e));
  out.a = Math.abs(a);
  out.e = e;
  out.anomaly = e < 1 ? Math.atan2(dot(r, q) / b, dot(r, p) / a + e) : Math.asinh(dot(r, q) / b);
  // `a` is negative for a hyperbola, which turns `p` round.
  scale(out.p, p, a);
  scale(out.q, q, b);
  return out;
}
