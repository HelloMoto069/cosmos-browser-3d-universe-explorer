import { cross, dot, length, normalize, scale, set, vec3, type Vec3d } from '../core/vec3d';
import { KM, LIGHT_SPEED } from '../core/units';

/** km³/s², from the same JPL table as the planets. */
export const SUN_GM = 132_712_440_041.279;

/**
 * Light and gas round a black hole that does not spin (Schwarzschild). Lengths are in units of its
 * horizon radius. The shader in render/shaders/blackHole.glsl.ts follows the same formulas.
 */

/** Horizon radius 2GM/c² in metres, for a mass in Suns. */
export const horizonRadius = (suns: number): number => (2 * suns * SUN_GM * KM ** 3) / LIGHT_SPEED ** 2;

/** Light aimed closer than this falls in: √27/2. The dark disc seen from afar has this radius. */
export const SHADOW = Math.sqrt(27) / 2;
/** Gas cannot circle steadily any closer. The disc ends here. */
export const DISC_INNER = 3;
export const DISC_OUTER = 13;

/** Angle from the hole's centre within which a still observer at distance r sees only black. */
export function shadowAngle(r: number): number {
  const s = Math.min(1, (SHADOW / r) * Math.sqrt(1 - 1 / r));
  return r < 1.5 ? Math.PI - Math.asin(s) : Math.asin(s);
}

/** Seconds of one orbit at radius r, seen from far away. `horizon` in metres. */
export const discPeriod = (r: number, horizon: number): number => (2 * Math.PI * Math.sqrt(2 * r ** 3) * horizon) / LIGHT_SPEED;

/** Temperature of a thin disc, 1 at its hottest (Shakura and Sunyaev 1973). */
export function discHeat(r: number): number {
  if (r <= DISC_INNER) return 0;
  const shape = (x: number) => x ** -0.75 * (1 - Math.sqrt(DISC_INNER / x)) ** 0.25;
  return shape(r) / shape((49 / 36) * DISC_INNER);
}

/**
 * Frequency seen over frequency sent, for gas circling at r. `turn` is the light's angular momentum
 * about the disc's axis over its energy: positive when the gas comes towards the viewer.
 */
export const discShift = (r: number, turn: number): number => Math.sqrt(1 - 1.5 / r) / (1 - Math.sqrt(0.5 / r ** 3) * turn);

export interface TracedLight {
  /** Where the light came from, or null if out of the hole. */
  from: Vec3d | null;
}

/**
 * Follows light backwards from a still observer at `eye`, looking along `look`. The path bends as if
 * pulled by 1.5 h²/r⁴, which gives exactly the path of light round the hole.
 */
export function traceLight(eye: Vec3d, look: Vec3d, steps = 4000, reach = 1000): TracedLight {
  const x = { ...eye };
  const r0 = length(eye);
  // A still observer sees angles to the hole differently from flat space.
  const v = normalize(vec3(), look);
  const inward = dot(v, x) / r0;
  const k = (Math.sqrt(1 - 1 / r0) - 1) * (inward / r0);
  set(v, v.x + x.x * k, v.y + x.y * k, v.z + x.z * k);
  const h = cross(vec3(), x, v);
  const pull = -1.5 * dot(h, h);
  const limit = Math.max(reach, r0 * 1.01);
  for (let i = 0; i < steps; i++) {
    const r = length(x);
    if (r < 1) return { from: null };
    if (r > limit && dot(x, v) > 0) break;
    const dt = (0.02 * r) / length(v);
    const kick = (half: number) => {
      const f = (pull / length(x) ** 5) * half;
      set(v, v.x + x.x * f, v.y + x.y * f, v.z + x.z * f);
    };
    kick(dt / 2);
    set(x, x.x + v.x * dt, x.y + v.y * dt, x.z + v.z * dt);
    kick(dt / 2);
  }
  return { from: scale(v, v, 1 / length(v)) };
}
