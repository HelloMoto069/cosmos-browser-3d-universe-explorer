import { SiderealTime } from 'astronomy-engine';
import { multiply, quat, setQuat, type Quatd } from '../core/quatd';
import { set, type Vec3d } from '../core/vec3d';
import { SOLAR_SYSTEM, type BodyData } from './bodyData';
import { DEG } from './kepler';

const DAYS_PER_CENTURY = 36_525;
/** Obliquity used by JPL's element tables and Horizons to define the J2000 ecliptic. */
export const OBLIQUITY = (84381.448 / 3600) * DEG;

const COS_OBLIQUITY = Math.cos(OBLIQUITY);
const SIN_OBLIQUITY = Math.sin(OBLIQUITY);

/** Rotates ICRF equatorial axes to J2000 ecliptic axes. */
export const equatorialToEcliptic = (out: Vec3d, v: Vec3d): Vec3d =>
  set(
    out,
    v.x,
    v.y * COS_OBLIQUITY + v.z * SIN_OBLIQUITY,
    v.z * COS_OBLIQUITY - v.y * SIN_OBLIQUITY,
  );

const ECLIPTIC_FROM_EQUATORIAL = quat(Math.sin(-OBLIQUITY / 2), 0, 0, Math.cos(OBLIQUITY / 2));
const spinZ = quat();
const tiltX = quat();
const nodeZ = quat();

/**
 * Orientation of a plane or body, as a rotation to ecliptic axes. +Z is the pole, and +X is
 * `angle` east of the plane's ascending node on the ICRF equator. All angles in radians.
 */
export function poleOrientation(out: Quatd, ra: number, dec: number, angle: number): Quatd {
  const node = ra + Math.PI / 2;
  const tilt = Math.PI / 2 - dec;
  setQuat(nodeZ, 0, 0, Math.sin(node / 2), Math.cos(node / 2));
  setQuat(tiltX, Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2));
  setQuat(spinZ, 0, 0, Math.sin(angle / 2), Math.cos(angle / 2));
  multiply(out, nodeZ, tiltX);
  multiply(out, out, spinZ);
  return multiply(out, ECLIPTIC_FROM_EQUATORIAL, out);
}

function angleSum(
  coefficients: number[] | undefined,
  system: number,
  centuries: number,
  wave: (x: number) => number,
): number {
  const angles = SOLAR_SYSTEM.nutationAngles[system];
  if (!coefficients || !angles) return 0;
  const width = angles.degree + 1;
  let sum = 0;
  for (let i = 0; i < coefficients.length; i++) {
    const c = coefficients[i]!;
    if (c === 0) continue;
    let angle = 0;
    for (let k = width - 1; k >= 0; k--) angle = angle * centuries + angles.terms[i * width + k]!;
    sum += c * wave(angle * DEG);
  }
  return sum;
}

export interface PoleAndSpin {
  ra: number;
  dec: number;
  /** Prime meridian angle W. */
  spin: number;
}

/** How fast the equinox moves along the equator past the node W is counted from, degrees a century. */
const EQUINOX_DRIFT = 0.6406;

/**
 * Earth's spin angle from sidereal time. NAIF's formula for Earth assumes a perfectly even spin, and
 * is a third of a degree out even in 2000.
 */
const earthSpin = (ut: number): number =>
  SiderealTime(ut) * 15 - 90 - (EQUINOX_DRIFT * ut) / DAYS_PER_CENTURY;

/** IAU rotation model, in radians. `days` are TDB days since J2000. `ut` is used only for Earth. */
export function poleAndSpin(body: BodyData, days: number, ut = days): PoleAndSpin {
  const { ra, dec, pm, nutation } = body.rotation;
  const t = days / DAYS_PER_CENTURY;
  const system = Math.floor(body.naif / 100);
  const quadratic = (c: number[], x: number) => (c[0] ?? 0) + x * ((c[1] ?? 0) + x * (c[2] ?? 0));
  const spin =
    body.id === 'earth'
      ? earthSpin(ut)
      : quadratic(pm, days) + angleSum(nutation?.pm, system, t, Math.sin);
  return {
    ra: (quadratic(ra, t) + angleSum(nutation?.ra, system, t, Math.sin)) * DEG,
    dec: (quadratic(dec, t) + angleSum(nutation?.dec, system, t, Math.cos)) * DEG,
    // Reduced to one turn before converting, to keep precision over thousands of years.
    spin: (spin % 360) * DEG,
  };
}

/** Body-fixed axes (+Z pole, +X prime meridian) to ecliptic axes. */
export function bodyOrientation(out: Quatd, body: BodyData, days: number, ut = days): Quatd {
  const o = poleAndSpin(body, days, ut);
  return poleOrientation(out, o.ra, o.dec, o.spin);
}
