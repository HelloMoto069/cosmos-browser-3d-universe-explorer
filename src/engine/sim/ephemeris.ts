import { AstroTime, GeoMoonState } from 'astronomy-engine';
import { rotate, quat, type Quatd } from '../core/quatd';
import { AU, KM } from '../core/units';
import { addScaled, scale, set, vec3, type Vec3d } from '../core/vec3d';
import { MONTH, SOLAR_SYSTEM, type BodyData, type ElementRow, type MoonFit } from './bodyData';
import { insideData } from './dataRange';
import { DEG, ellipse, fromElements, fromState, pointAt, solveKepler, type Ellipse } from './kepler';
import { equatorialToEcliptic, poleOrientation } from './rotation';

/**
 * Positions in J2000 ecliptic axes (+Z north), in km, relative to the parent body.
 * Planets: JPL approximate elements. For Uranus and Neptune these really follow the Solar System's
 * centre of mass, so the Sun's wobble leaves errors of up to an arcminute or two. Moon: Brown's lunar theory, from astronomy-engine.
 * Other moons: precessing ellipses fitted to JPL Horizons between 1800 and 2050. JPL's own table of
 * mean elements is not used for positions: it is not meant for that, and its starting angles for
 * Saturn's moons disagree with Horizons by up to 160 degrees.
 */
const DAYS_PER_CENTURY = 36_525;
const DAYS_PER_YEAR = 365.25;
const AU_KM = AU / KM;
const DAY_SECONDS = 86_400;

/** Range of JPL's more accurate table, 1800-01-01 to 2050-01-01, as days since J2000. */
export const ACCURATE_FROM = (Date.UTC(1800, 0, 1) - Date.UTC(2000, 0, 1, 12)) / 864e5;
export const ACCURATE_TO = (Date.UTC(2050, 0, 1) - Date.UTC(2000, 0, 1, 12)) / 864e5;
/** The two tables are cross-faded over this span outside the range, so nothing jumps. */
const BLEND_DAYS = 5 * DAYS_PER_YEAR;

export interface OrbitState {
  position: Vec3d;
  ellipse: Ellipse;
}

const scratch = vec3();

function planetEllipse(out: Ellipse, row: ElementRow & { extra?: number[] }, t: number): Ellipse {
  const inside = insideData(t * DAYS_PER_CENTURY) / DAYS_PER_CENTURY;
  const at = (i: number) => row.value[i]! + row.rate[i]! * inside;
  const [a, e, i, longitude, periapsis, node] = [at(0), at(1), at(2), at(3), at(4), at(5)];
  let m = longitude - periapsis;
  if (row.extra) {
    const [b, c, s, f] = row.extra as [number, number, number, number];
    m += b * inside * inside + c * Math.cos(f * inside * DEG) + s * Math.sin(f * inside * DEG);
  }
  m += (row.rate[3]! * (t - inside)) % 360;
  return fromElements(
    out,
    a * AU_KM,
    e,
    i * DEG,
    node * DEG,
    (periapsis - node) * DEG,
    (m % 360) * DEG,
  );
}

function blendEllipse(near: Ellipse, far: Ellipse, weight: number): void {
  const mix = (x: number, y: number) => x + (y - x) * weight;
  near.a = mix(near.a, far.a);
  near.e = mix(near.e, far.e);
  // The angles are nearly equal, but may sit either side of a full turn.
  const turn = Math.PI * 2 * Math.round((near.anomaly - far.anomaly) / (Math.PI * 2));
  near.anomaly = mix(near.anomaly, far.anomaly + turn);
  for (const k of ['p', 'q'] as const) {
    set(near[k], mix(near[k].x, far[k].x), mix(near[k].y, far[k].y), mix(near[k].z, far[k].z));
  }
}

const farEllipse = ellipse();

function solvePlanet(out: OrbitState, body: BodyData, days: number): void {
  const { near, far } = body.planet!;
  const t = days / DAYS_PER_CENTURY;
  const outside = Math.max(ACCURATE_FROM - days, days - ACCURATE_TO, 0) / BLEND_DAYS;
  if (outside >= 1) planetEllipse(out.ellipse, far, t);
  else {
    planetEllipse(out.ellipse, near, t);
    if (outside > 0) blendEllipse(out.ellipse, planetEllipse(farEllipse, far, t), outside);
  }
  pointAt(out.position, out.ellipse, out.ellipse.anomaly);
}

/** Moon position from a fitted orbit: an ellipse whose node and periapsis turn steadily. */
export function solveFittedMoon(out: OrbitState, f: MoonFit, plane: Quatd, days: number): void {
  const [l0, l1, l2] = f.longitude;
  const inside = insideData(days);
  let longitude = l0 + ((l1 * days) % 360) + l2 * inside * inside;
  if (f.swing) longitude += f.swing[0] * Math.sin((f.swing[1] * inside + f.swing[2]) * DEG);
  const node = Math.atan2(f.tilt[1], f.tilt[0]) + f.nodeRate * inside * DEG;
  const periapsis = Math.atan2(f.e[1], f.e[0]) + f.apsisRate * inside * DEG;
  fromElements(
    out.ellipse,
    f.aKm,
    Math.hypot(f.e[0], f.e[1]),
    2 * Math.asin(Math.min(1, Math.hypot(f.tilt[0], f.tilt[1]))),
    node,
    periapsis - node,
    longitude * DEG - periapsis,
  );
  rotate(out.ellipse.p, plane, out.ellipse.p);
  rotate(out.ellipse.q, plane, out.ellipse.q);
  pointAt(out.position, out.ellipse, out.ellipse.anomaly);
}

const planes = new Map<string, Quatd>();

function fittedPlane(id: string, f: MoonFit): Quatd {
  let q = planes.get(id);
  if (!q) planes.set(id, (q = poleOrientation(quat(), f.pole[0] * DEG, f.pole[1] * DEG, 0)));
  return q;
}

const EARTH = SOLAR_SYSTEM.bodies.find((b) => b.id === 'earth')!;
const MOON = SOLAR_SYSTEM.bodies.find((b) => b.id === 'moon')!;
const MOON_SHARE = MOON.gm / (EARTH.gm + MOON.gm);

function solveMoon(out: OrbitState, days: number): void {
  const inside = insideData(days);
  const s = GeoMoonState(AstroTime.FromTerrestrialTime(inside));
  equatorialToEcliptic(out.position, scale(out.position, s, AU_KM));
  set(scratch, s.vx, s.vy, s.vz);
  equatorialToEcliptic(scratch, scale(scratch, scratch, AU_KM / DAY_SECONDS));
  fromState(out.ellipse, out.position, scratch, EARTH.gm + MOON.gm);
  if (days === inside) return;
  const { e, anomaly } = out.ellipse;
  const turned = 2 * Math.PI * (((days - inside) / MONTH) % 1);
  out.ellipse.anomaly = solveKepler(anomaly - e * Math.sin(anomaly) + turned, e);
  pointAt(out.position, out.ellipse, out.ellipse.anomaly);
}

const moonState: OrbitState = { position: vec3(), ellipse: ellipse() };

/** `days` are TDB days since J2000. */
export function solveOrbit(out: OrbitState, body: BodyData, days: number): OrbitState {
  if (body.id === 'moon') solveMoon(out, days);
  else if (body.planet) {
    solvePlanet(out, body, days);
    if (body.id === 'earth') {
      // JPL lists the Earth-Moon balance point. Earth itself sits opposite the Moon from it.
      solveMoon(moonState, days);
      addScaled(out.position, out.position, moonState.position, -MOON_SHARE);
    }
  } else if (body.moonFit) {
    solveFittedMoon(out, body.moonFit, fittedPlane(body.id, body.moonFit), days);
  }
  else set(out.position, 0, 0, 0);
  return out;
}

export const orbitState = (): OrbitState => ({ position: vec3(), ellipse: ellipse() });
