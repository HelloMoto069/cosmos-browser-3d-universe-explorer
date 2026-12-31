import { Frame, moveFrame } from './core/frames';
import { fromAxisAngle, fromUnitVectors, multiply, quat, type Quatd } from './core/quatd';
import { AU, KM } from './core/units';
import { addScaled, cross, normalize, scale, set, vec3, type Vec3d } from './core/vec3d';
import { planPlanets, type PlanetPlan } from './procgen/planets';
import { tooFast } from './sim/dataRange';
import { ellipse, fromElements, pointAt, solveKepler, type Ellipse } from './sim/kepler';
import type { Star } from './stars/starSystems';

const EARTH_RADIUS = 6371 * KM;
const UP: Vec3d = { x: 0, y: 1, z: 0 };
const TAU = Math.PI * 2;

/** A made-up planet on its orbit. Sits at the origin of its own frame. */
export interface Planet {
  readonly id: string;
  readonly name: string;
  readonly star: Star;
  readonly plan: PlanetPlan;
  readonly frame: Frame;
  readonly position: Vec3d;
  /** Metres. */
  readonly radius: number;
  readonly orientation: Quatd;
  readonly ellipse: Ellipse;
  readonly orbitFrame: Frame;
  /** Days. */
  readonly period: number;
  readonly axis: Vec3d;
  /** Not moving along its orbit, or not turning, because time runs too fast to show it. */
  held: boolean;
  spinHeld: boolean;
  /** False until first put in its place. */
  placed: boolean;
}

export const planetId = (star: string, n: number): string => `${star}#${n}`;
/** Splits a planet's id into its star and number, or returns null. */
export function parsePlanetId(id: string): { star: string; n: number } | null {
  const at = id.indexOf('#');
  return at < 0 ? null : { star: id.slice(0, at), n: Number(id.slice(at + 1)) };
}

/** Gives a star its planets, each with a frame inside the star system's frame. */
export function addPlanets(star: Star, seed: number, mass: number, companion: number | null): void {
  const { estimate } = star;
  if (estimate.temperature === null || estimate.radius === null) return;
  const { pole, planets } = planPlanets(seed, {
    temperature: estimate.temperature,
    radius: estimate.radius,
    mass,
    companion,
  });
  const u = normalize(vec3(), cross(vec3(), Math.abs(pole.y) < 0.9 ? UP : vec3(1, 0, 0), pole));
  const v = cross(vec3(), pole, u);
  /** From axes with Z along the system's pole to scene axes. */
  const turn = (p: Vec3d) => {
    const [x, y, z] = [p.x, p.y, p.z];
    addScaled(p, addScaled(p, scale(p, u, x), v, y), pole, z);
  };
  planets.forEach((plan, i) => {
    const a = (plan.semiMajorAxis * AU) / KM;
    const orbit = fromElements(ellipse(), a, plan.eccentricity, plan.inclination, plan.node, plan.argument, plan.anomaly);
    turn(orbit.p);
    turn(orbit.q);
    const radius = plan.radius * EARTH_RADIUS;
    const enter = Math.min(30 * radius, 0.25 * plan.semiMajorAxis * AU);
    const n = i + 1;
    const axis = normalize(vec3(), addScaled(vec3(), pole, u, Math.tan(Math.min(1.2, plan.tilt))));
    star.planets.push({
      id: planetId(star.id, n),
      name: `${star.name} P${n}`,
      star,
      plan,
      frame: new Frame({
        id: planetId(star.id, n),
        name: `${star.name} P${n}`,
        kind: 'planet',
        metresPerUnit: 1,
        parent: star.frame,
        enterRadius: enter,
        exitRadius: enter * 1.3,
      }),
      position: vec3(),
      radius,
      orientation: quat(),
      ellipse: orbit,
      orbitFrame: star.frame,
      // Kepler's third law, in years, AU and solar masses.
      period: Math.sqrt(plan.semiMajorAxis ** 3 / mass) * 365.25,
      axis,
      held: false,
      spinHeld: false,
      placed: false,
    });
  });
}

const at = vec3();
const spin = quat();

/** Moves a star's planets along their orbits. `days` since the start of 2000. `rate` and `jumped` are as for the Solar System. */
export function movePlanets(star: Star, days: number, rate = 0, jumped = false): void {
  for (const p of star.planets) {
    const force = jumped || !p.placed;
    p.placed = true;
    p.held = tooFast(rate, p.period);
    p.spinHeld = tooFast(rate, p.plan.day / 24);
    if (force || !p.spinHeld) {
      fromUnitVectors(p.orientation, UP, p.axis);
      multiply(p.orientation, p.orientation, fromAxisAngle(spin, UP, TAU * (((days * 24) / p.plan.day) % 1)));
    }
    if (p.held && !force) {
      p.frame.lastMove = 0;
      continue;
    }
    p.ellipse.anomaly = solveKepler(p.plan.anomaly + TAU * ((days / p.period) % 1), p.plan.eccentricity);
    pointAt(at, p.ellipse, p.ellipse.anomaly);
    moveFrame(p.frame, set(at, at.x + star.position.x, at.y + star.position.y, at.z + star.position.z));
  }
}
