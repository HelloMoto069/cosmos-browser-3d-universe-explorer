import { Frame, moveFrame } from './core/frames';
import { Sandbox, type Stand } from './sandbox';
import type { Generate } from './streaming/generator';
import { quat, setQuat, type Quatd } from './core/quatd';
import { KM } from './core/units';
import { set, sub, vec3, type Vec3d } from './core/vec3d';
import { orbitPeriod, SOLAR_SYSTEM, type BodyData } from './sim/bodyData';
import { tooFast } from './sim/dataRange';
import { orbitState, solveOrbit, type OrbitState } from './sim/ephemeris';
import type { Ellipse } from './sim/kepler';
import { bodyOrientation, spinPeriod } from './sim/rotation';
import { sunInGalaxy } from './procgen/galaxyModel';
import { createTopFrames, type TopFrames } from './topFrames';

export interface Body {
  readonly id: string;
  /** The Sun's name and size change when the sandbox puts something else in its place. */
  name: string;
  readonly kind: 'star' | 'planet' | 'moon';
  readonly parent: Body | null;
  readonly data: BodyData;
  /** The body is at `position` in this frame. Planets and moons sit at their own frame's origin. */
  readonly frame: Frame;
  readonly position: Vec3d;
  /** Semi-axes in metres along mesh axes: +X prime meridian, +Y north pole. */
  readonly radii: Vec3d;
  radius: number;
  /** Radius that must fit on screen when arriving, so Saturn includes its rings. */
  viewRadius: number;
  /** Mesh axes to frame axes. */
  readonly orientation: Quatd;
  /** Orbit in km, along the axes of `orbitFrame` and centred on its origin. Null for the Sun. */
  readonly ellipse: Ellipse | null;
  readonly orbitFrame: Frame | null;
  /** Not moving along its orbit, or not turning, because time runs too fast to show it. */
  held: boolean;
  spinHeld: boolean;
  /** Swallowed by another body in the sandbox. */
  gone: boolean;
}

/** JPL uses +Z for north, the scene uses +Y. */
export const toScene = (out: Vec3d, v: Vec3d): Vec3d => set(out, v.x, v.z, -v.y);

const metres = (km: number): number => km * KM;

function kindOf(data: BodyData): Body['kind'] {
  if (!data.parent) return 'star';
  return data.parent === 'sun' ? 'planet' : 'moon';
}

const maxRadius = (data: BodyData): number => metres(Math.max(...data.radiiKm));
const orbitRadius = (data: BodyData): number => metres(data.moonFit?.aKm ?? data.moon?.a ?? 0);

/** A frame reaches past all of the body's moons, and a moon's frame stays clear of its planet. */
function enterRadius(data: BodyData): number {
  if (data.moon) return Math.min(20 * maxRadius(data), 0.3 * orbitRadius(data));
  const moons = SOLAR_SYSTEM.bodies.filter((b) => b.parent === data.id);
  return Math.max(30 * maxRadius(data), ...moons.map((m) => 1.6 * orbitRadius(m)));
}

export class SolarSystem {
  readonly frames: TopFrames = createTopFrames('Solar System', sunInGalaxy());
  readonly bodies: Body[] = [];
  readonly sun: Body;
  /** Set while something else stands where the Sun was. */
  sandbox: Sandbox | null = null;
  /** The planets' orbits from before the swap. */
  usualOrbits: { id: string; ellipse: Ellipse }[] = [];
  private readonly states = new Map<string, OrbitState>();
  private readonly scratch = vec3();

  constructor() {
    for (const data of SOLAR_SYSTEM.bodies) {
      const parent = data.parent ? this.body(data.parent) : null;
      const [a, b, c] = data.radiiKm as [number, number, number];
      const radius = maxRadius(data);
      let frame = this.frames.system;
      if (parent) {
        const enter = enterRadius(data);
        frame = new Frame({
          id: data.id,
          name: data.name,
          kind: 'planet',
          metresPerUnit: 1,
          parent: parent.frame,
          enterRadius: enter,
          exitRadius: enter * 1.3,
        });
      }
      this.states.set(data.id, orbitState());
      this.bodies.push({
        id: data.id,
        name: data.name,
        kind: kindOf(data),
        parent,
        data,
        frame,
        position: vec3(),
        radii: vec3(metres(a), metres(c), metres(b)),
        radius,
        viewRadius: data.id === 'saturn' ? metres(SOLAR_SYSTEM.rings.outerKm) : radius,
        orientation: quat(),
        ellipse: parent ? { a: 0, e: 0, p: vec3(), q: vec3(), anomaly: 0 } : null,
        orbitFrame: parent?.frame ?? null,
        held: false,
        spinHeld: false,
        gone: false,
      });
    }
    this.sun = this.body('sun');
  }

  body(id: string): Body {
    const found = this.bodies.find((b) => b.id === id);
    if (!found) throw new Error(`Unknown body: ${id}`);
    return found;
  }

  /** Swaps the Sun. From here on the planets follow gravity from where they were. */
  startSandbox(stand: Stand, dynamical: number, universal: number, generate: Generate): void {
    this.sandbox?.close();
    const { sun } = this;
    this.sandbox = null;
    for (const body of this.bodies) body.gone = false;
    this.update(dynamical, universal, 0, true);
    this.usualOrbits = this.bodies
      .filter((b) => b.kind === 'planet')
      .map(({ id, ellipse: o }) => ({ id, ellipse: { ...o!, p: { ...o!.p }, q: { ...o!.q } } }));
    this.sandbox = new Sandbox(stand, universal, dynamical, generate);
    const radius = Math.max(1, metres(stand.radiusKm));
    const hole = stand.kind === 'blackHole';
    sun.name = stand.kind === 'nothing' ? 'Where the Sun was' : stand.name;
    sun.radius = hole ? 2.95 * radius : radius;
    sun.viewRadius = hole ? 7 * radius : sun.radius;
    set(sun.radii, radius, radius, radius);
  }

  endSandbox(): void {
    this.sandbox?.close();
    this.sandbox = null;
    const { sun } = this;
    const [a, b, c] = sun.data.radiiKm as [number, number, number];
    sun.name = sun.data.name;
    sun.radius = sun.viewRadius = maxRadius(sun.data);
    set(sun.radii, metres(a), metres(c), metres(b));
    for (const body of this.bodies) {
      body.gone = false;
      if (body.ellipse) body.ellipse.behind = undefined;
    }
  }

  /**
   * Places every body. `dynamical` and `universal` are days since J2000 on those time scales. `rate`
   * is simulated seconds per real second: what would only flicker at that rate stays where it is,
   * unless `jumped` says the date was set by hand.
   */
  update(dynamical: number, universal: number, rate = 0, jumped = false): void {
    this.sandbox?.update(universal, rate);
    for (const body of this.bodies) {
      const period = orbitPeriod(body.data);
      body.held = period !== null && tooFast(rate, period);
      body.spinHeld = tooFast(rate, spinPeriod(body.data));
      if (jumped || !body.spinHeld) this.turn(body, dynamical, universal);
      if (this.sandbox) this.moveFreely(this.sandbox, body, dynamical, rate, jumped);
      else if (jumped || !body.held) this.move(body, dynamical);
      else body.frame.lastMove = 0;
    }
  }

  /** The same as `move`, for a system without the Sun. */
  private moveFreely(sandbox: Sandbox, body: Body, dynamical: number, rate: number, jumped: boolean): void {
    const place = sandbox.places[body.id];
    const { parent, frame, orbitFrame, ellipse } = body;
    frame.lastMove = 0;
    if (!parent || !orbitFrame || !ellipse) return;
    body.gone = place?.gone ?? parent.gone;
    if (body.gone) {
      body.held = false;
      return;
    }
    if (!place) {
      if (jumped || !body.held) this.move(body, dynamical);
      return;
    }
    const { path, period, position } = place;
    // A moon that broke free is placed from where its planet is drawn.
    const loose = parent.kind === 'planet' && !path;
    body.held = period === null ? loose && parent.held : tooFast(rate, period);
    if (body.held && !jumped) return;
    const at = toScene(this.scratch, position);
    if (loose) sub(at, at, parent.frame.position);
    else if (parent.kind === 'planet') sub(at, at, toScene(vec3(), sandbox.places[parent.id]!.position));
    ellipse.a = path?.a ?? 0;
    if (path) {
      toScene(ellipse.p, path.p);
      toScene(ellipse.q, path.q);
      ellipse.e = path.e;
      ellipse.anomaly = path.anomaly;
      ellipse.behind = path.behind;
    }
    const perUnit = KM / orbitFrame.metresPerUnit;
    moveFrame(frame, set(at, at.x * perUnit, at.y * perUnit, at.z * perUnit));
  }

  private turn(body: Body, dynamical: number, universal: number): void {
    const q = bodyOrientation(body.orientation, body.data, dynamical, universal);
    // The same change of axes as toScene, applied to a rotation.
    setQuat(q, q.x, q.z, -q.y, q.w);
  }

  private move(body: Body, dynamical: number): void {
    if (!body.ellipse || !body.orbitFrame) return;
    const state = solveOrbit(this.states.get(body.id)!, body.data, dynamical);
    const { a, e, p, q: minor, anomaly } = state.ellipse;
    toScene(body.ellipse.p, p);
    toScene(body.ellipse.q, minor);
    body.ellipse.a = a;
    body.ellipse.e = e;
    body.ellipse.anomaly = anomaly;
    const perUnit = KM / body.orbitFrame.metresPerUnit;
    const at = toScene(this.scratch, state.position);
    moveFrame(body.frame, set(at, at.x * perUnit, at.y * perUnit, at.z * perUnit));
  }
}
