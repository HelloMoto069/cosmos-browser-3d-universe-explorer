import { dot, length, scale, set, sub, vec3, type Vec3d } from './core/vec3d';
import dwarfTable from '../../data/dwarf-stars.json';
import special from '../../data/special-objects.json';
import { SOLAR_SYSTEM } from './sim/bodyData';
import { horizonRadius, SUN_GM } from './sim/blackHole';
import { orbitState, solveOrbit } from './sim/ephemeris';
import type { Ellipse } from './sim/kepler';
import { fromState } from './sim/kepler';
import { centre, energy, merge, STRIDE, tightness, type Track } from './sim/nbody';
import { colorOf } from './stars/starPhysics';
import type { Generate } from './streaming/generator';

/** What can stand where the Sun was. */
export interface Stand {
  readonly id: string;
  readonly name: string;
  readonly kind: 'blackHole' | 'neutronStar' | 'star' | 'nothing';
  /** In Suns. */
  readonly mass: number;
  /** What collides with planets, in km. The horizon, for a black hole. */
  readonly radiusKm: number;
  /** Kelvin, colour and absolute magnitude. Only for ordinary stars. */
  readonly light: { temperature: number; color: [number, number, number]; magnitude: number } | null;
}

const SUN_KM = 695_700;
function star(id: string, name: string, type: string): Stand {
  const row = (dwarfTable.rows as [string, number, number, number, number, number][]).find((r) => r[0] === type)!;
  const [, temperature, radius, magnitude, , mass] = row;
  return { id, name, kind: 'star', mass, radiusKm: radius * SUN_KM, light: { temperature, color: colorOf(temperature), magnitude } };
}
const hole = (id: string, name: string, mass: number): Stand => ({ id, name, kind: 'blackHole', mass, radiusKm: horizonRadius(mass) / 1e3, light: null });

export const STANDS: readonly Stand[] = [
  hole('hole', 'Black hole, same mass', 1),
  hole('heavy-hole', 'Black hole, 10 × the mass', 10),
  { id: 'neutron', name: 'Neutron star', kind: 'neutronStar', mass: special.neutronStar.mass, radiusKm: special.neutronStar.radiusKm, light: null },
  star('red', 'Red dwarf star', 'M4'),
  star('blue', 'Heavy blue star', 'B4'),
  { id: 'nothing', name: 'Nothing', kind: 'nothing', mass: 0, radiusKm: 0, light: null },
];

/** The Sun and everything that pulls or is pulled. Smaller moons ride along with their planets. */
export const MEMBERS = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'] as const;
const EARTH = MEMBERS.indexOf('earth');
const MOON = MEMBERS.indexOf('moon');

const DAY = 86_400;
/** Steps in one turn at the speed of the fastest moment of the tightest orbit. */
const STEPS_PER_TURN = 40;
/** Steps from one stored state to the next. */
const EVERY = 4;
/** What a phone can work out without falling behind. Sets how fast time may run. */
const STEPS_PER_SECOND = 66_000;
/** Seconds of viewing worked out in advance, and kept behind. */
const AHEAD = 1.2;
const BEHIND = 4;
const LEAST_STEPS = 400;
const MOST_STEPS = 32_000;

/** Places and speeds on a date, in km and km/s along ecliptic axes, from the same formulas that move the planets. */
export function startState(days: number): Float64Array<ArrayBuffer> {
  const out = new Float64Array(MEMBERS.length * STRIDE);
  const h = 0.01;
  const [before, now, after] = [orbitState(), orbitState(), orbitState()];
  MEMBERS.forEach((id, i) => {
    const data = SOLAR_SYSTEM.bodies.find((b) => b.id === id)!;
    solveOrbit(before, data, days - h);
    solveOrbit(after, data, days + h);
    const { position: p } = solveOrbit(now, data, days);
    const v = scale(vec3(), sub(vec3(), after.position, before.position), 1 / (2 * h * DAY));
    out.set([p.x, p.y, p.z, v.x, v.y, v.z], i * STRIDE);
  });
  for (let k = 0; k < STRIDE; k++) out[MOON * STRIDE + k]! += out[EARTH * STRIDE + k]!;
  return out;
}

/** A stretch of time in which no bodies collide. */
interface Epoch {
  /** Steps since the swap. */
  first: number;
  state: Float64Array<ArrayBuffer>;
  gm: number[];
  radii: number[];
  /** Which member each body is. */
  members: number[];
  total: number;
  size: number;
  /** Its final state, and the collision that ended it. */
  last: Float64Array<ArrayBuffer> | null;
}

interface Chunk {
  epoch: Epoch;
  start: number;
  end: number;
  states: Float64Array<ArrayBuffer>;
  error: number;
}

export interface Loss {
  id: string;
  into: string;
  /** Seconds since the swap. */
  at: number;
}

export interface Place {
  /** km, along ecliptic axes, from what stands in the middle. */
  position: Vec3d;
  /** The path it is on round its parent. Null if it has none. */
  path: Ellipse | null;
  /** Days per turn. Null when not bound. */
  period: number | null;
  gone: boolean;
}

/**
 * The Solar System with something else in place of the Sun. Bodies follow gravity alone. A
 * background thread works out the way ahead, and this reads positions between its stored states.
 */
export class Sandbox {
  readonly stand: Stand;
  /** UTC days since J2000 of the swap. */
  readonly since: number;
  /** Seconds per step. */
  readonly step: number;
  /** Simulated seconds per real second that can be kept up with. */
  readonly fastest: number;
  readonly places: Record<string, Place> = {};
  losses: Loss[] = [];
  failed = false;
  /** Energy gained or lost by rounding and finite steps, as a share of all energy. */
  error = 0;
  /** True when the clock had to wait for the next positions. */
  waiting = true;
  /** Works ahead as fast as it can, to catch up with a saved date. */
  hurry = false;
  private epochs: Epoch[];
  private chunks: Chunk[] = [];
  private busy = false;
  private closed = false;
  private at = 0;
  private readonly generate: Generate;

  constructor(stand: Stand, since: number, dynamicalDays: number, generate: Generate) {
    this.stand = stand;
    this.since = since;
    this.generate = generate;
    const all = startState(dynamicalDays);
    const first = stand.mass > 0 ? 0 : 1;
    const data = MEMBERS.map((id) => SOLAR_SYSTEM.bodies.find((b) => b.id === id)!);
    const members = MEMBERS.map((_, i) => i).slice(first);
    const state = all.slice(first * STRIDE);
    const gm = members.map((m) => (m === 0 ? stand.mass * SUN_GM : data[m]!.gm));
    if (first === 0) centre(state, gm);
    this.epochs = [this.epoch(0, state, gm, members.map((m) => (m === 0 ? stand.radiusKm : Math.max(...data[m]!.radiiKm))), members)];

    let fastest = Infinity;
    gm.forEach((_, i) => {
      if (first === 0 && i > 0) fastest = Math.min(fastest, tightness(state, gm, 0, i));
    });
    fastest = Math.min(fastest, tightness(state, gm, members.indexOf(EARTH), members.indexOf(MOON)));
    this.step = fastest / STEPS_PER_TURN;
    this.fastest = this.step * STEPS_PER_SECOND;
    for (const id of MEMBERS) this.places[id] = { position: vec3(), path: null, period: null, gone: false };
    this.place(0);
  }

  private epoch(first: number, state: Epoch['state'], gm: number[], radii: number[], members: number[]): Epoch {
    const { total, size } = energy(state, gm);
    return { first, state, gm, radii, members, total, size, last: null };
  }

  /** Seconds since the swap. */
  get elapsed(): number {
    return this.at * this.step;
  }

  /** The days since J2000 that can be shown, closest to those asked for. */
  reach(days: number): number {
    const wanted = ((days - this.since) * DAY) / this.step;
    const low = this.chunks[0]?.start ?? 0;
    const high = this.chunks.at(-1)?.end ?? 0;
    const at = Math.min(high, Math.max(low, wanted));
    // Before the swap there is nothing to wait for.
    this.waiting = at !== wanted && wanted > 0;
    return at === wanted ? days : this.since + (at * this.step) / DAY;
  }

  /** Puts every body where it is at this time, and sees to the time around it. */
  update(days: number, rate: number): void {
    this.place(Math.max(0, ((days - this.since) * DAY) / this.step));
    this.work(rate);
  }

  close(): void {
    this.closed = true;
  }

  private place(at: number): void {
    this.at = at;
    let chunk: Chunk | undefined;
    for (const c of this.chunks) if (c.start <= at) chunk = c;
    const epoch = chunk?.epoch ?? this.epochs[0]!;
    const width = epoch.members.length * STRIDE;
    const along = chunk ? Math.min((at - chunk.start) / EVERY, (chunk.end - chunk.start) / EVERY) : 0;
    const states = chunk?.states ?? epoch.state;
    const k = Math.min(Math.floor(along), Math.max(0, states.length / width - 2));
    const t = along - k;
    const a = k * width;
    const b = states.length > width ? a + width : a;
    // The stored state closest in time gives the shape of each path.
    const near = t < 0.5 ? a : b;
    this.error = chunk?.error ?? 0;

    const center = epoch.members[0] === 0 ? 0 : -1;
    const positions = new Map<number, Vec3d>();
    const middle = vec3();
    epoch.members.forEach((m, i) => {
      const p = between(vec3(), states, a + i * STRIDE, b + i * STRIDE, t, EVERY * this.step);
      if (i === center) set(middle, p.x, p.y, p.z);
      positions.set(m, sub(p, p, middle));
    });
    const stored = (i: number, k0: number) => vec3(states[near + i * STRIDE + k0]!, states[near + i * STRIDE + k0 + 1]!, states[near + i * STRIDE + k0 + 2]!);
    MEMBERS.forEach((id, m) => {
      const place = this.places[id]!;
      const i = epoch.members.indexOf(m);
      place.gone = i < 0 && !(m === 0 && center < 0);
      if (i < 0 || m === 0) return;
      Object.assign(place.position, positions.get(m));
      const host = m === MOON ? epoch.members.indexOf(EARTH) : center;
      const mu = epoch.gm[i]! + (host >= 0 ? epoch.gm[host]! : 0);
      const round = host >= 0 ? sub(vec3(), stored(i, 0), stored(host, 0)) : stored(i, 0);
      const speed = host >= 0 ? sub(vec3(), stored(i, 3), stored(host, 3)) : stored(i, 3);
      const here = host > 0 ? sub(vec3(), place.position, positions.get(EARTH)!) : place.position;
      // With nothing in the middle, a path is straight but for the small pull of other planets.
      place.path = fromState(place.path ?? { a: 0, e: 0, p: vec3(), q: vec3(), anomaly: 0 }, round, speed, host >= 0 ? mu : SUN_GM * 1e-6);
      follow(place.path, here);
      place.period = place.path.e < 1 ? (2 * Math.PI * Math.sqrt(place.path.a ** 3 / mu)) / DAY : null;
      if (m === MOON && place.path.e >= 1) place.path = null;
      if (place.path) place.path.behind = length(speed) * this.elapsed;
    });
  }

  /** Asks for the next stretch of time in the direction the clock runs, and lets go of old ones. */
  private work(rate: number): void {
    const perSecond = (this.hurry ? 10 * this.fastest : Math.abs(rate)) / this.step;
    const [low, high] = [this.chunks[0]?.start ?? 0, this.chunks.at(-1)?.end ?? 0];
    const back = rate < 0;
    while (this.chunks.length > 2) {
      const spare = Math.max(4 * LEAST_STEPS, perSecond * BEHIND);
      if (!back && this.chunks[1]!.start < this.at - spare) this.chunks.shift();
      else if (back && this.chunks.at(-2)!.end > this.at + spare) this.chunks.pop();
      else break;
    }
    if (this.busy || this.failed || this.closed) return;
    const wanted = Math.max(2 * LEAST_STEPS, perSecond * AHEAD);
    if (back ? low <= 0 || this.at - low > wanted : high - this.at > wanted) return;
    let steps = Math.min(MOST_STEPS, Math.max(LEAST_STEPS, perSecond * 0.5));
    steps = Math.ceil(steps / EVERY) * EVERY;

    const edge = back ? this.chunks[0] : this.chunks.at(-1);
    let epoch = edge?.epoch ?? this.epochs[0]!;
    let from = back ? low : high;
    let state = edge ? (back ? edge.states.slice(0, epoch.members.length * STRIDE) : edge.states.slice(-epoch.members.length * STRIDE)) : epoch.state;
    const place = this.epochs.indexOf(epoch);
    const next = this.epochs[place + 1];
    if (back && from === epoch.first) {
      epoch = this.epochs[place - 1]!;
      state = epoch.last!;
    } else if (!back && next && from >= next.first) {
      epoch = next;
      from = next.first;
      state = next.state;
    }
    const limit = back ? from - epoch.first : (this.epochs[this.epochs.indexOf(epoch) + 1]?.first ?? Infinity) - from;
    steps = Math.min(steps, limit);

    this.busy = true;
    this.generate<'orbits'>({ type: 'orbits', run: { state: state.slice(), gm: epoch.gm, radii: epoch.radii, step: back ? -this.step : this.step, steps, every: EVERY } }).then(
      (track) => this.store(track, epoch, from, state, back),
      (error: unknown) => {
        this.failed = true;
        console.warn('Could not work out the orbits:', error);
      },
    ).finally(() => (this.busy = false));
  }

  private store(track: Track, epoch: Epoch, from: number, seed: Float64Array<ArrayBuffer>, back: boolean): void {
    const width = seed.length;
    const count = track.states.length / width;
    const states = new Float64Array((count + 1) * width);
    if (back) {
      for (let i = 0; i < count; i++) states.set(track.states.subarray(i * width, (i + 1) * width), (count - 1 - i) * width);
      states.set(seed, count * width);
    } else {
      states.set(seed);
      states.set(track.states, width);
    }
    const span = count * EVERY;
    const chunk: Chunk = {
      epoch,
      start: back ? from - span : from,
      end: back ? from : from + span,
      states,
      error: Math.abs(track.energy - epoch.total) / epoch.size,
    };
    if (back) this.chunks.unshift(chunk);
    else this.chunks.push(chunk);
    if (track.hit) this.collide(epoch, chunk.end, states.slice(-width), track.hit);
  }

  private collide(epoch: Epoch, at: number, last: Float64Array<ArrayBuffer>, [keep, lose]: [number, number]): void {
    const place = this.epochs.indexOf(epoch);
    epoch.last = last;
    const { state, gm } = merge(last, epoch.gm, keep, lose);
    const without = <T>(list: T[]) => list.filter((_, i) => i !== lose);
    this.epochs = [...this.epochs.slice(0, place + 1), this.epoch(at, state as Float64Array<ArrayBuffer>, gm, without(epoch.radii), without(epoch.members))];
    this.losses = [...this.losses.slice(0, place), { id: MEMBERS[epoch.members[lose]!]!, into: MEMBERS[epoch.members[keep]!]!, at: at * this.step }];
  }
}

/** Smooth path between two stored states, `span` seconds apart. */
function between(out: Vec3d, s: Float64Array, a: number, b: number, t: number, span: number): Vec3d {
  if (a === b) return set(out, s[a]!, s[a + 1]!, s[a + 2]!);
  const u = 1 - t;
  const [p0, p1] = [u * u * (1 + 2 * t), t * t * (3 - 2 * t)];
  const [v0, v1] = [t * u * u * span, -t * t * u * span];
  const at = (k: number) => p0 * s[a + k]! + p1 * s[b + k]! + v0 * s[a + k + 3]! + v1 * s[b + k + 3]!;
  return set(out, at(0), at(1), at(2));
}

/** Moves the marked point of a path to where the body is now. */
function follow(path: Ellipse, at: Vec3d): void {
  const { p, q, e } = path;
  const up = dot(at, q) / dot(q, q);
  path.anomaly = e < 1 ? Math.atan2(up, dot(at, p) / dot(p, p) + e) : Math.asinh(up);
}

