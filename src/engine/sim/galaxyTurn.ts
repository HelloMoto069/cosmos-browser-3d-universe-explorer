import { fromAxisAngle, type Quatd } from '../core/quatd';
import { vec3, type Vec3d } from '../core/vec3d';
import type { GalaxyModel } from '../procgen/galaxyModel';

const KM_PER_PARSEC = 3.085_677_581_491_367e13;
const YEAR_SECONDS = 365.25 * 86_400;
/**
 * How fast the Milky Way turns at the Sun, in radians a year. McMillan (2017), MNRAS 465, 76,
 * as read from galpy: 233.1 km/s at 8.21 kpc from the centre.
 */
export const TURN_AT_SUN = ((233.1 / 8210) * YEAR_SECONDS) / KM_PER_PARSEC;

/** Angle a galaxy has turned through since 2000. Other galaxies are given the same speed at their edge. */
export function galaxyAngle(model: GalaxyModel, years: number): number {
  const { spec } = model;
  // Balls of old stars hardly turn.
  return spec.kind === 'elliptical' ? 0 : (TURN_AT_SUN * years) / spec.size;
}

/**
 * The axis a galaxy turns about, along scene axes. The Sun moves towards Cygnus, so seen from the
 * north the Milky Way turns clockwise. Made-up galaxies do so by definition.
 */
export const galaxyAxis = (model: GalaxyModel): Vec3d => model.toScene(vec3(), vec3(0, 0, -1));

/**
 * The whole galaxy turns as one plate. Really the inner stars take less time, and the arms are a
 * pattern with a speed of its own.
 */
export const galaxyOrientation = (out: Quatd, axis: Vec3d, angle: number): Quatd => fromAxisAngle(out, axis, angle % (2 * Math.PI));
