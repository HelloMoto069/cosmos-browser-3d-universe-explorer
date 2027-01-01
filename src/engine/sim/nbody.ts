/**
 * Bodies pulling on one another, in km and seconds. Steps are of one fixed length and the method is
 * symplectic, so the energy error swings but does not build up. Running a step backwards undoes it.
 */

/** Numbers per body in a state: position, then velocity. */
export const STRIDE = 6;

/** Extended Forest-Ruth, fourth order: Omelyan, Mryglod and Folk (2002), Comput. Phys. Commun. 146, 188. */
const XI = 0.1786178958448091;
const LAMBDA = -0.2123418310626054;
const CHI = -0.06626458266981849;
const DRIFT = [XI, CHI, 1 - 2 * (CHI + XI), CHI, XI];
const KICK = [(1 - 2 * LAMBDA) / 2, LAMBDA, LAMBDA, (1 - 2 * LAMBDA) / 2];

function drift(s: Float64Array, h: number): void {
  for (let i = 0; i < s.length; i += STRIDE) {
    s[i]! += s[i + 3]! * h;
    s[i + 1]! += s[i + 4]! * h;
    s[i + 2]! += s[i + 5]! * h;
  }
}

/** Written out with plain numbers, since nearly all the time goes here. */
function kick(s: Float64Array, gm: readonly number[], h: number): void {
  const n = gm.length;
  for (let i = 0; i < n; i++) {
    const a = i * STRIDE;
    const ax = s[a]!;
    const ay = s[a + 1]!;
    const az = s[a + 2]!;
    const mine = gm[i]! * h;
    let u = 0;
    let v = 0;
    let w = 0;
    for (let j = i + 1; j < n; j++) {
      const b = j * STRIDE;
      const x = s[b]! - ax;
      const y = s[b + 1]! - ay;
      const z = s[b + 2]! - az;
      const d2 = x * x + y * y + z * z;
      const f = 1 / (d2 * Math.sqrt(d2));
      const onA = f * gm[j]! * h;
      const onB = f * mine;
      u += x * onA;
      v += y * onA;
      w += z * onA;
      s[b + 3]! -= x * onB;
      s[b + 4]! -= y * onB;
      s[b + 5]! -= z * onB;
    }
    s[a + 3]! += u;
    s[a + 4]! += v;
    s[a + 5]! += w;
  }
}

export function step(s: Float64Array, gm: readonly number[], h: number): void {
  for (let i = 0; i < 4; i++) {
    drift(s, DRIFT[i]! * h);
    kick(s, gm, KICK[i]! * h);
  }
  drift(s, DRIFT[4]! * h);
}

/** Energy of motion and of gravity. Both are multiplied by G, which makes no difference to ratios. */
export function energy(s: Float64Array, gm: readonly number[]): { total: number; size: number } {
  let motion = 0;
  let pull = 0;
  for (let i = 0; i < gm.length; i++) {
    const a = i * STRIDE;
    motion += 0.5 * gm[i]! * (s[a + 3]! ** 2 + s[a + 4]! ** 2 + s[a + 5]! ** 2);
    for (let j = i + 1; j < gm.length; j++) {
      const b = j * STRIDE;
      pull += (gm[i]! * gm[j]!) / Math.hypot(s[a]! - s[b]!, s[a + 1]! - s[b + 1]!, s[a + 2]! - s[b + 2]!);
    }
  }
  return { total: motion - pull, size: motion + pull };
}

/** Lets the average motion be zero, so the whole system stays in place. */
export function centre(s: Float64Array, gm: readonly number[]): void {
  const all = gm.reduce((a, b) => a + b, 0);
  for (let k = 3; k < 6; k++) {
    let p = 0;
    gm.forEach((g, i) => (p += g * s[i * STRIDE + k]!));
    gm.forEach((_, i) => (s[i * STRIDE + k]! -= p / all));
  }
}

/** Time, as 2π over its fastest turning rate, that a pair would need if it kept to one orbit. */
export function tightness(s: Float64Array, gm: readonly number[], i: number, j: number): number {
  const d = Array.from({ length: STRIDE }, (_, k) => s[i * STRIDE + k]! - s[j * STRIDE + k]!) as [number, number, number, number, number, number];
  const [x, y, z, u, v, w] = d;
  const mu = gm[i]! + gm[j]!;
  const r = Math.hypot(x, y, z);
  const h = Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u);
  const bound = (u * u + v * v + w * w) / 2 - mu / r;
  const e = Math.sqrt(Math.max(0, 1 + (2 * bound * h * h) / (mu * mu)));
  const closest = (h * h) / mu / (1 + e);
  return (2 * Math.PI * closest * closest) / h;
}

/** Two bodies that touch become one, which keeps their mass and momentum. */
export function merge(s: Float64Array, gm: readonly number[], keep: number, lose: number): { state: Float64Array; gm: number[] } {
  const all = gm[keep]! + gm[lose]!;
  const state = s.slice();
  for (let k = 0; k < STRIDE; k++) {
    state[keep * STRIDE + k] = (s[keep * STRIDE + k]! * gm[keep]! + s[lose * STRIDE + k]! * gm[lose]!) / all;
  }
  const out = new Float64Array(s.length - STRIDE);
  out.set(state.subarray(0, lose * STRIDE));
  out.set(state.subarray((lose + 1) * STRIDE), lose * STRIDE);
  return { state: out, gm: gm.flatMap((g, i) => (i === lose ? [] : [i === keep ? all : g])) };
}

export interface Run {
  /** The last known state, and its bodies. */
  state: Float64Array<ArrayBuffer>;
  gm: number[];
  /** km. Bodies closer than their radii together have collided. */
  radii: number[];
  /** Seconds. Negative to go back in time. */
  step: number;
  steps: number;
  /** Steps from one stored state to the next. */
  every: number;
}

export interface Track {
  /** States one after another, starting with the one after the given state. */
  states: Float64Array<ArrayBuffer>;
  /** The larger and the smaller body, if two touched at the last stored state. */
  hit: [number, number] | null;
  energy: number;
}

/** Runs the bodies on. Ends early when two touch. */
export function run({ state, gm, radii, step: h, steps, every }: Run): Track {
  const s = state.slice();
  const count = Math.floor(steps / every);
  const states = new Float64Array(count * s.length);
  let hit: Track['hit'] = null;
  let k = 0;
  while (k < count && !hit) {
    for (let i = 0; i < every; i++) {
      step(s, gm, h);
      // Going back retraces a path already known to be free.
      if (h > 0) hit ??= touching(s, gm, radii);
    }
    states.set(s, k++ * s.length);
  }
  return { states: k === count ? states : states.slice(0, k * s.length), hit, energy: energy(s, gm).total };
}

function touching(s: Float64Array, gm: readonly number[], radii: readonly number[]): [number, number] | null {
  for (let i = 0; i < gm.length; i++) {
    for (let j = i + 1; j < gm.length; j++) {
      const [a, b] = [i * STRIDE, j * STRIDE];
      const reach = radii[i]! + radii[j]!;
      const [x, y, z] = [s[a]! - s[b]!, s[a + 1]! - s[b + 1]!, s[a + 2]! - s[b + 2]!];
      if (x * x + y * y + z * z < reach * reach) return gm[j]! > gm[i]! ? [j, i] : [i, j];
    }
  }
  return null;
}
