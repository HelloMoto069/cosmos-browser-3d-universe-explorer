import { dcos, dexp, dlog, dpow, dsin } from '../core/dmath';
import { hashInts, SeedPurpose } from '../core/hash';
import { Rng } from '../core/rng';
import { vec3, type Vec3d } from '../core/vec3d';

export type PlanetType = 'lava' | 'rock' | 'desert' | 'temperate' | 'ice' | 'iceGiant' | 'gasGiant';

/** One made-up planet. Everything here is generated, never measured. */
export interface PlanetPlan {
  seed: number;
  type: PlanetType;
  /** Earth radii and masses. */
  radius: number;
  mass: number;
  /** AU. */
  semiMajorAxis: number;
  eccentricity: number;
  /** Radians. The plane is given by the system's pole and a small tilt from it. */
  inclination: number;
  node: number;
  argument: number;
  anomaly: number;
  /** Kelvin, from starlight alone with 30% reflected. */
  temperature: number;
  /** Hours. */
  day: number;
  /** Tilt of the spin axis from the orbit, radians. */
  tilt: number;
}

export interface StarForPlanets {
  temperature: number;
  /** Suns. */
  radius: number;
  mass: number;
  /** Closest companion star in AU, or null. */
  companion: number | null;
}

/** One solar radius in AU. */
const SUN_AU = 0.00465047;
/** Kelvin below which water ice was solid in the young disc. Giants form mostly beyond. */
const ICE_LINE = 170;
const ALBEDO = 0.3;

/** Share of stars with a gas giant: 3% for small red dwarfs to 14% for twice the Sun's mass. */
const giantShare = (mass: number): number =>
  // Johnson et al. (2010), PASP 122, 905, for giants within about 2.5 AU. Doubled to include wide
  // orbits, as Cumming et al. (2008), PASP 120, 531, find 10.5% close in and 17 to 20% within 20 AU.
  2 * Math.min(0.14, Math.max(0.03, 0.03 + (0.11 * (mass - 0.5)) / 1.5));

export const balanceTemperature = (star: StarForPlanets, au: number): number =>
  star.temperature * Math.sqrt((star.radius * SUN_AU) / (2 * au)) * dpow(1 - ALBEDO, 0.25);

/** The planets of one star, from the inside out. The same seed always gives the same system. */
export function planPlanets(seed: number, star: StarForPlanets): { pole: Vec3d; planets: PlanetPlan[] } {
  const rng = new Rng(hashInts(seed, SeedPurpose.Planets));
  const up = rng.range(-1, 1);
  const turn = rng.range(0, 2 * Math.PI);
  const flat = Math.sqrt(1 - up * up);
  const pole = vec3(flat * dcos(turn), up, flat * dsin(turn));

  // Orbits must clear the star itself and stay well inside a companion's.
  const inner = Math.max(0.03 * Math.sqrt(star.mass), star.radius * SUN_AU * 4);
  const outer = Math.min(45 * Math.sqrt(star.mass), (star.companion ?? Infinity) * 0.2);
  const hasGiant = rng.next() < giantShare(star.mass);
  // Small stars have about 2.5 small planets with orbits under 200 days: Dressing and
  // Charbonneau (2015), ApJ 807, 45. Wider orbits are little known, so the rest is a choice.
  const count = Math.min(9, Math.floor(rng.next() * 5) + Math.floor(rng.next() * 4) + (hasGiant ? 1 : 0));
  const planets: PlanetPlan[] = [];
  let a = inner * dexp(rng.range(0, 1.6));
  let giants = hasGiant ? 1 + Math.floor(rng.next() * 2) : 0;
  for (let i = 0; i < count && a < outer; i++) {
    const temperature = balanceTemperature(star, a);
    const cold = temperature < ICE_LINE;
    const giant = giants > 0 && (cold || rng.next() < 0.06);
    if (giant) giants--;
    const radius = giant
      ? rng.range(8, 13)
      : cold && rng.next() < 0.45
        ? rng.range(3, 5)
        : dexp(rng.range(dlog(0.4), dlog(rng.next() < 0.35 ? 3 : 1.7)));
    const type = typeOf(radius, temperature);
    planets.push({
      seed: hashInts(seed, i, SeedPurpose.Planets),
      type,
      radius,
      mass: massOf(radius, rng),
      semiMajorAxis: a,
      eccentricity: 0.12 * rng.next() * rng.next(),
      inclination: 0.05 * rng.next(),
      node: rng.range(0, 2 * Math.PI),
      argument: rng.range(0, 2 * Math.PI),
      anomaly: rng.range(0, 2 * Math.PI),
      temperature,
      day: giant ? rng.range(9, 18) : dexp(rng.range(dlog(8), dlog(200))),
      tilt: rng.next() * rng.next() * 1.2,
    });
    a *= rng.range(1.45, 2.3) * (giant ? 1.25 : 1);
  }
  return { pole, planets };
}

function typeOf(radius: number, temperature: number): PlanetType {
  if (radius >= 7) return 'gasGiant';
  if (radius >= 2.4) return 'iceGiant';
  if (temperature > 900) return 'lava';
  if (temperature > 330) return radius > 0.8 ? 'desert' : 'rock';
  if (temperature > 235 && radius > 0.7) return 'temperate';
  return temperature < ICE_LINE ? 'ice' : 'rock';
}

/** Earth masses. Rocky planets follow R = M^0.28 and larger ones R = 0.81 M^0.59. */
function massOf(radius: number, rng: Rng): number {
  // Chen and Kipping (2017), ApJ 834, 17. Giants of one size span a wide range of mass.
  if (radius < 1.23) return dpow(radius, 1 / 0.28);
  if (radius < 7) return dpow(radius / 0.81, 1 / 0.59);
  return dexp(rng.range(dlog(60), dlog(1500)));
}
