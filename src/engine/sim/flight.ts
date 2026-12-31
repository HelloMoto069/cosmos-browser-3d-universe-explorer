import type { Traveller } from '../core/frames';
import { fromAxisAngle, multiply, normalizeQuat, quat, rotate } from '../core/quatd';
import { LIGHT_YEAR } from '../core/units';
import { length, normalize, scale, set, vec3, type Vec3d } from '../core/vec3d';
import type { Intent } from '../input/intent';

export const MIN_SPEED = 1;
/** One million light years per second: enough to cross between galaxies. */
export const MAX_SPEED = 1e6 * LIGHT_YEAR;
export const MAX_LOG_SPEED = Math.log10(MAX_SPEED);
export const BOOST = 10;

/** Time constant for velocity to approach its target, in seconds. */
const RESPONSE = 0.18;
const ROLL_RATE = 1.1;

const AXIS_X: Vec3d = { x: 1, y: 0, z: 0 };
const AXIS_Y: Vec3d = { x: 0, y: 1, z: 0 };
const AXIS_Z: Vec3d = { x: 0, y: 0, z: 1 };

export class Flight {
  /** Chosen cruise speed as log10(m/s), so one scroll notch feels the same at any scale. */
  logSpeed = 0;

  private readonly target = vec3();
  private readonly turn = quat();

  get cruiseSpeed(): number {
    return 10 ** this.logSpeed;
  }

  setLogSpeed(value: number): void {
    this.logSpeed = Math.min(MAX_LOG_SPEED, Math.max(0, value));
  }

  step(t: Traveller, intent: Intent, dt: number, limit = MAX_SPEED): void {
    this.setLogSpeed(this.logSpeed + intent.speedDelta);
    this.steer(t, AXIS_Y, -intent.lookX);
    this.steer(t, AXIS_X, -intent.lookY);
    this.steer(t, AXIS_Z, -(intent.rollDelta + intent.roll * ROLL_RATE * dt));
    normalizeQuat(t.orientation, t.orientation);

    const target = set(this.target, intent.moveX, intent.moveY, intent.moveZ);
    const push = Math.min(1, length(target));
    const speed = Math.min(limit, this.cruiseSpeed * (intent.boost ? BOOST : 1)) * push;
    scale(target, normalize(target, target), speed);
    rotate(target, t.orientation, target);

    // Exact solution of v' = (target - v) / RESPONSE, so the path does not depend on frame rate.
    const decay = Math.exp(-dt / RESPONSE);
    const coast = RESPONSE * (1 - decay);
    const perUnit = 1 / t.frame.metresPerUnit;
    const { position: p, velocity: v } = t;
    const now = length(v);
    if (now > limit) scale(v, v, limit / now);
    p.x += (target.x * dt + (v.x - target.x) * coast) * perUnit;
    p.y += (target.y * dt + (v.y - target.y) * coast) * perUnit;
    p.z += (target.z * dt + (v.z - target.z) * coast) * perUnit;
    v.x = target.x + (v.x - target.x) * decay;
    v.y = target.y + (v.y - target.y) * decay;
    v.z = target.z + (v.z - target.z) * decay;
    if (push === 0 && length(v) < this.cruiseSpeed * 1e-3) set(v, 0, 0, 0);
  }

  private steer(t: Traveller, axis: Vec3d, angle: number): void {
    if (angle !== 0) multiply(t.orientation, t.orientation, fromAxisAngle(this.turn, axis, angle));
  }
}
