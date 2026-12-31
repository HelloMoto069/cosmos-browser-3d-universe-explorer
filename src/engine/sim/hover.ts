import type { Traveller } from '../core/frames';
import { fromAxisAngle, fromUnitVectors, lookRotation, multiply, normalizeQuat, quat, rotate, slerp } from '../core/quatd';
import { addScaled, copy, cross, dot, length, normalize, scale, vec3, type Vec3d } from '../core/vec3d';
import type { Ground } from '../terrain/ground';

/** Height at which a descent ends, in metres. */
export const LANDING_HEIGHT = 12;
/** Longest wait for the ground at the end of a descent, in seconds. */
const PATIENCE = 8;
/** Rates of levelling out, per second. */
const LEVEL_RATE = 1.4;
const FORWARD: Vec3d = { x: 0, y: 0, z: -1 };
const RIGHT: Vec3d = { x: 1, y: 0, z: 0 };

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/**
 * Fastest speed at a height above a world, in m/s. Close by it follows the height, so the ground has
 * time to load and nothing is flown through. It grows so fast that far away it does not matter.
 */
export function speedLimit(height: number, radius: number): number {
  const h = Math.max(0, height);
  return 25 + 1.5 * h * (1 + h / (0.3 * radius));
}

/** Keeps the horizon where it is while flying round a ball, and turns the view upright. */
export class Leveller {
  private readonly up = vec3();
  private readonly before = vec3();
  private readonly turn = quat();
  private readonly a = vec3();
  private readonly b = vec3();

  /** `share` fades the effect in, 0 to 1. `from` is the place before this step. */
  step(t: Traveller, from: Vec3d, share: number, level: boolean, dt: number): void {
    const up = normalize(this.up, t.position);
    normalize(this.before, from);
    if (share >= 1) {
      fromUnitVectors(this.turn, this.before, up);
      multiply(t.orientation, this.turn, t.orientation);
    }
    if (level && share > 0) {
      const forward = rotate(this.a, t.orientation, FORWARD);
      const right = rotate(this.b, t.orientation, RIGHT);
      const flat = cross(vec3(), forward, up);
      const upright = length(flat);
      if (upright > 0.05) {
        scale(flat, flat, 1 / upright);
        const lean = Math.atan2(dot(cross(vec3(), right, flat), forward), dot(right, flat));
        const angle = lean * (1 - Math.exp(-dt * LEVEL_RATE * share * upright));
        multiply(t.orientation, fromAxisAngle(this.turn, forward, angle), t.orientation);
      }
    }
    normalizeQuat(t.orientation, t.orientation);
  }
}

/** A daylit spot near `from`, on land and with something to see. Directions along the world's axes. */
export function landingSite(ground: Ground, from: Vec3d, sun: Vec3d): { at: Vec3d; heading: Vec3d } {
  const start = normalize(vec3(), from);
  // Start from where the Sun stands at least about 30 degrees high.
  const high = dot(start, sun);
  if (high < 0.5) {
    const side = normalize(vec3(), addScaled(vec3(), start, sun, -high));
    if (length(side) === 0) normalize(side, cross(side, sun, vec3(0.3, 1, 0.2)));
    addScaled(start, scale(start, sun, 0.55), side, 0.835);
    normalize(start, start);
  }
  const field = ground.field;
  const { radius, sea } = ground.world.spec;
  const u = normalize(vec3(), cross(vec3(), Math.abs(start.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0), start));
  const v = cross(vec3(), start, u);
  /** `angle` radians away from `base`, in the direction `turn` between `x` and `y`. */
  const spot = (out: Vec3d, base: Vec3d, x: Vec3d, y: Vec3d, angle: number, turn: number) => {
    scale(out, base, Math.cos(angle));
    addScaled(out, out, x, Math.sin(angle) * Math.cos(turn));
    return normalize(out, addScaled(out, out, y, Math.sin(angle) * Math.sin(turn)));
  };
  const height = (d: Vec3d) => field?.height(d.x, d.y, d.z) ?? 0;
  const at = copy(vec3(), start);
  const d = vec3();
  const near = vec3();
  if (field) {
    let best = -Infinity;
    for (let i = 0; i < 220; i++) {
      const angle = 0.9 * Math.sqrt(i / 220);
      spot(d, start, u, v, angle, i * 2.399963);
      const h = height(d);
      // Steepest look up or down, and whether there is a shore close by.
      let relief = 0;
      let shore = 0;
      for (let k = 0; k < 6; k++) {
        const away = Math.min(radius * 0.1, k < 3 ? 3000 : 9000);
        const other = height(spot(near, d, u, v, away / radius, k * 2.1));
        relief = Math.max(relief, Math.abs(other - h) / away);
        if (sea !== null && other < sea) shore = 0.35;
      }
      const score =
        -0.5 * angle -
        5 * Math.max(0, 0.4 - dot(d, sun)) -
        (sea !== null && h < sea + 5 ? 2 : 0) +
        0.9 * Math.min(1, relief * 5) +
        shore -
        0.8 * Math.max(0, Math.abs(d.y) - 0.8) * 5;
      if (score > best) {
        best = score;
        copy(at, d);
      }
    }
  }
  const east = normalize(vec3(), cross(vec3(), Math.abs(at.y) < 0.99 ? vec3(0, 1, 0) : vec3(1, 0, 0), at));
  const north = cross(vec3(), at, east);
  const here = height(at);
  const heading = copy(vec3(), north);
  let best = -Infinity;
  for (let i = 0; i < 16; i++) {
    const turn = (i / 16) * Math.PI * 2;
    const way = addScaled(vec3(), scale(vec3(), east, Math.cos(turn)), north, Math.sin(turn));
    const rise = (metres: number) => height(spot(d, at, east, north, metres / radius, turn)) - here;
    const score =
      5 * Math.min(0.25, Math.max(0, ...[1500, 4000, 9000, 20_000].map((m) => (rise(m) - (m * m) / 2 / radius) / m))) -
      Math.max(0, rise(200) / 30) -
      Math.max(0, rise(900) / 150) -
      0.5 * dot(way, sun);
    if (score > best) {
      best = score;
      copy(heading, way);
    }
  }
  return { at, heading };
}

/** Flies from anywhere near a world down to just above its ground, in the world's own turning frame. */
export class Descent {
  readonly duration: number;
  private elapsed = 0;
  private waited = 0;
  private readonly from = vec3();
  private readonly to = vec3();
  private readonly fromHeight: number;
  private readonly startFacing = quat();
  private readonly down = quat();
  private readonly level = quat();
  private readonly aim = quat();
  private readonly end = vec3();
  private readonly ahead: Vec3d;
  private readonly floor: number;

  /** The traveller must already be in the ground's frame. */
  constructor(t: Traveller, ground: Ground, site: { at: Vec3d; heading: Vec3d }) {
    this.ahead = site.heading;
    ground.point(this.end, site.at);
    this.floor = length(this.end);
    normalize(this.to, this.end);
    normalize(this.from, t.position);
    this.fromHeight = Math.max(LANDING_HEIGHT, length(t.position) - this.floor);
    Object.assign(this.startFacing, t.orientation);
    scale(t.velocity, t.velocity, 0);
    this.duration = Math.min(15, 5 + 1.6 * Math.abs(Math.log10(this.fromHeight / LANDING_HEIGHT)));
  }

  /** Returns true on arrival. Waits a little for the ground to load, if it is not `detailed` yet. */
  step(t: Traveller, dt: number, detailed: boolean): boolean {
    if (this.elapsed >= this.duration) this.waited += dt;
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    const progress = this.elapsed / this.duration;
    // Go round the world while still high.
    const swing = smooth(progress * 1.7);
    const angle = Math.acos(Math.min(1, Math.max(-1, dot(this.from, this.to))));
    const s = Math.sin(angle);
    if (s > 1e-6) {
      scale(t.position, this.from, Math.sin((1 - swing) * angle) / s);
      addScaled(t.position, t.position, this.to, Math.sin(swing * angle) / s);
    } else copy(t.position, this.to);
    normalize(t.position, t.position);
    const height = this.fromHeight * (LANDING_HEIGHT / this.fromHeight) ** smooth(progress);
    scale(t.position, t.position, this.floor + height);

    lookRotation(this.down, t.position, this.end, this.ahead);
    const horizon = addScaled(vec3(), t.position, this.ahead, 1000);
    addScaled(horizon, horizon, this.to, -50);
    lookRotation(this.level, t.position, horizon, this.to);
    slerp(this.aim, this.down, this.level, smooth((progress - 0.5) / 0.45));
    slerp(t.orientation, this.startFacing, this.aim, smooth(progress / 0.35));
    return progress >= 1 && (detailed || this.waited > PATIENCE);
  }
}

/** How strongly the ground holds the view level: fully at 0.3% of the radius, not at all at 4%. */
export const nearness = (height: number, radius: number): number =>
  1 - Math.min(1, Math.max(0, (height / radius - 0.003) / 0.037));
