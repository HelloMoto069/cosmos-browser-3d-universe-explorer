import type { Traveller } from '../core/frames';
import { copyQuat, lookRotation, normalizeQuat, quat, setQuat, type Quatd } from '../core/quatd';
import { addScaled, cross, dot, length, normalize, scale, set, vec3, type Vec3d } from '../core/vec3d';

const UP: Vec3d = { x: 0, y: 1, z: 0 };
const ORIGIN: Vec3d = { x: 0, y: 0, z: 0 };

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

function slerp(out: Quatd, a: Quatd, b: Quatd, t: number): Quatd {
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

/**
 * Where to stop: slightly above and to one side of the line to the Sun, so the body shows mostly
 * daylight with a clear shadow edge. Picks the side the camera comes from. `ringPole` lifts the view
 * towards the sunlit face of a ring instead.
 */
export function arrivalDirection(
  out: Vec3d,
  from: Vec3d,
  toSun: Vec3d | null,
  ringPole: Vec3d | null = null,
): Vec3d {
  if (!toSun) {
    normalize(out, from);
    return normalize(out, set(out, out.x, Math.min(0.4, Math.max(0.15, out.y)), out.z));
  }
  const side = normalize(vec3(), cross(vec3(), UP, toSun));
  if (dot(side, from) < 0) scale(side, side, -1);
  addScaled(out, scale(out, toSun, 0.78), side, 0.6);
  if (!ringPole) return normalize(out, addScaled(out, out, UP, 0.22));
  const lit = dot(toSun, ringPole) < 0 ? -1 : 1;
  // Keep a fixed height of about 17 degrees above the ring plane, however low the Sun is.
  addScaled(out, out, ringPole, -dot(out, ringPole));
  return normalize(out, addScaled(out, normalize(out, out), ringPole, 0.3 * lit));
}

/**
 * A flight in the target's own frame, so the target may keep moving. Distance eases on a log scale:
 * every tenfold step gets the same time, whether it covers light years or kilometres.
 */
export class GoTo {
  readonly duration: number;
  private elapsed = 0;
  private readonly startDirection = vec3();
  private readonly startDistance: number;
  private readonly startFacing = quat();
  private readonly target = quat();
  private readonly direction = vec3();

  private readonly center: Vec3d;
  private readonly endDirection: Vec3d;
  private readonly endDistance: number;

  /** The traveller must already be in the target's frame. `center` is the target's place there. */
  constructor(t: Traveller, center: Vec3d, endDirection: Vec3d, endDistance: number) {
    this.center = center;
    this.endDirection = endDirection;
    this.endDistance = endDistance;
    const offset = addScaled(vec3(), t.position, center, -1);
    this.startDistance = Math.max(length(offset), endDistance * 1e-6);
    normalize(this.startDirection, offset);
    copyQuat(this.startFacing, t.orientation);
    set(t.velocity, 0, 0, 0);
    const decades = Math.abs(Math.log10(this.startDistance / endDistance));
    this.duration = Math.min(8, 3.6 + 0.45 * decades);
  }

  /** Returns true on arrival. */
  step(t: Traveller, dt: number): boolean {
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    const progress = this.elapsed / this.duration;
    const eased = smooth(progress);
    // Swing round the target late in the flight, once it is close.
    this.swing(smooth(progress * 1.15 - 0.15));
    const distance = this.startDistance * (this.endDistance / this.startDistance) ** eased;
    addScaled(t.position, this.center, this.direction, distance);
    lookRotation(this.target, t.position, this.center, UP);
    slerp(t.orientation, this.startFacing, this.target, smooth(progress / 0.45));
    return progress >= 1;
  }

  private swing(amount: number): void {
    const { startDirection: a, endDirection: b } = this;
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
    const s = Math.sin(angle);
    if (s < 1e-6) {
      // Parallel needs no swing. Exactly opposite is broken by going over the top.
      const lift = angle > 1 ? Math.sin(Math.PI * amount) : 0;
      scale(this.direction, a, 1 - amount);
      addScaled(this.direction, this.direction, b, amount);
      addScaled(this.direction, this.direction, UP, lift);
    } else {
      scale(this.direction, a, Math.sin((1 - amount) * angle) / s);
      addScaled(this.direction, this.direction, b, Math.sin(amount * angle) / s);
    }
    normalize(this.direction, this.direction);
  }
}

/** Turns on the spot to face a direction that may keep changing. */
export class LookAt {
  private elapsed = 0;
  private readonly start = quat();
  private readonly target = quat();

  constructor(t: Traveller) {
    copyQuat(this.start, t.orientation);
  }

  /** `offset` runs from the traveller to the target. Returns true when done. */
  step(t: Traveller, offset: Vec3d, dt: number): boolean {
    this.elapsed += dt;
    lookRotation(this.target, ORIGIN, offset, UP);
    slerp(t.orientation, this.start, this.target, smooth(this.elapsed / 1.4));
    return this.elapsed >= 1.4;
  }
}
