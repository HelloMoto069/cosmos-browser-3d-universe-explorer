import { cameraRelative, naiveCameraRelative, stepSizes } from './core/floatingOrigin';
import {
  placeTraveller,
  relativeOrientation,
  resolveFrame,
  type Frame,
  type FrameKind,
  type Traveller,
} from './core/frames';
import { hashString } from './core/hash';
import { lookRotation, multiply, normalizeQuat, quat, rotate } from './core/quatd';
import { addScaled, dot, length, normalize, scale, set, vec3, type Vec3d } from './core/vec3d';
import { InputController } from './input/InputController';
import type { Intent } from './input/intent';
import { ACCURATE_FROM, ACCURATE_TO } from './sim/ephemeris';
import { RATES, SimClock } from './sim/clock';
import { Flight } from './sim/flight';
import { arrivalDirection, GoTo } from './sim/goTo';
import { SolarSystem, type Body } from './solarSystem';
import { createTestScene, type TestSceneData } from './testScene';
import type { TopFrames } from './topFrames';

export type WorldName = 'solar' | 'test';

export type Command =
  | { type: 'select'; id: string }
  /** Fly to a body, or jump to a site in the test scene. */
  | { type: 'goTo'; id?: string }
  | { type: 'setLogSpeed'; value: number }
  | { type: 'setNaive'; enabled: boolean }
  | { type: 'stop' }
  | { type: 'togglePause' }
  | { type: 'reverse' }
  | { type: 'changeRate'; steps: number }
  | { type: 'setDate'; unixMs: number }
  | { type: 'realTime' };

/** What the camera is aimed at: a body or a test site. */
interface Target {
  id: string;
  name: string;
  frame: Frame;
  focus: Vec3d;
  radius: number;
}

/** Small read-only copy of the state, taken about ten times a second for the UI. */
export interface EngineSnapshot {
  speed: number;
  logSpeed: number;
  /** To the target's surface, or its centre for a test site. */
  distance: number;
  targetId: string;
  targetName: string;
  travelling: boolean;
  unixMs: number;
  paused: boolean;
  reversed: boolean;
  rateLabel: string;
  lowerAccuracy: boolean;
  frameName: string;
  frameKind: FrameKind;
  naive: boolean;
  step64: number;
  step32: number;
}

/** Longest step taken in one frame, so a stalled tab does not fling the camera away. */
const MAX_STEP = 0.1;
/** Closest approach to a body's centre, in radii. Real ground contact arrives in Phase 5. */
const CLEARANCE = 1.02;
const PASSING_CLEARANCE = 1.15;
/** A body that moves further than this share of its frame per update cannot capture the camera. */
const CAPTURE_SHARE = 0.05;

const isSteering = (i: Intent): boolean =>
  i.moveX !== 0 || i.moveY !== 0 || i.moveZ !== 0 || i.roll !== 0 || i.rollDelta !== 0 || i.lookX !== 0 || i.lookY !== 0;

export class Engine {
  readonly seed: number;
  readonly world: WorldName;
  readonly frames: TopFrames;
  readonly solar: SolarSystem | null;
  readonly test: TestSceneData | null;
  readonly input = new InputController();
  readonly flight = new Flight();
  readonly clock: SimClock;
  readonly camera: Traveller;
  naive = false;
  /** Width over height, set by the renderer so arrivals fit narrow screens. */
  aspect = 16 / 9;

  private target: Target;
  private journey: GoTo | null = null;
  private readonly commands: Command[] = [];
  private readonly scratch = vec3();
  private readonly realNow: () => number;

  constructor(seedText: string, now: () => number, world: WorldName = 'solar') {
    this.seed = hashString(seedText);
    this.realNow = now;
    this.clock = new SimClock(now());
    this.world = world;
    this.solar = world === 'solar' ? new SolarSystem() : null;
    this.test = world === 'test' ? createTestScene() : null;
    this.frames = this.solar?.frames ?? this.test!;
    this.solar?.update(this.clock.dynamicalDays, this.clock.daysSinceJ2000);
    this.target = this.findTarget(this.solar ? 'earth' : 'au');
    this.camera = {
      frame: this.target.frame,
      position: vec3(),
      velocity: vec3(),
      orientation: quat(),
    };
    if (this.solar) this.placeAt(this.solar.body('earth'));
    else this.jumpToSite('au');
    this.input.onCommand = (command) => this.dispatch(command);
  }

  /** The UI talks to the engine only through here. Commands run at the start of the next update. */
  dispatch(command: Command): void {
    this.commands.push(command);
  }

  /** Order: commands, time, bodies, camera, frame switch. The renderer then reads the result. */
  update(realSeconds: number): void {
    for (const command of this.commands) this.run(command);
    this.commands.length = 0;
    this.clock.advance(realSeconds);
    this.solar?.update(this.clock.dynamicalDays, this.clock.daysSinceJ2000);

    const dt = Math.min(MAX_STEP, realSeconds);
    const intent = this.input.consume();
    if (this.journey && isSteering(intent)) this.endJourney();
    if (this.journey) {
      if (this.journey.step(this.camera, dt)) this.endJourney();
      this.keepClear(this.journey ? PASSING_CLEARANCE : CLEARANCE);
    } else {
      this.flight.step(this.camera, intent, dt);
      this.keepClear(CLEARANCE);
      resolveFrame(this.camera, this.mayEnter);
    }
  }

  /** Position relative to the camera in metres, ready to be stored as float32. */
  relative(out: Vec3d, frame: Frame, position: Vec3d): Vec3d {
    const convert = this.naive ? naiveCameraRelative : cameraRelative;
    return convert(out, frame, position, this.camera.frame, this.camera.position);
  }

  get targetId(): string {
    return this.target.id;
  }

  snapshot(): EngineSnapshot {
    const { frame, position, velocity } = this.camera;
    const { clock, target } = this;
    const steps = stepSizes(frame, position);
    cameraRelative(this.scratch, target.frame, target.focus, frame, position);
    const days = clock.daysSinceJ2000;
    return {
      speed: length(velocity),
      logSpeed: this.flight.logSpeed,
      distance: Math.max(0, length(this.scratch) - target.radius),
      targetId: target.id,
      targetName: target.name,
      travelling: this.journey !== null,
      unixMs: clock.unixMs,
      paused: clock.paused,
      reversed: clock.reversed,
      rateLabel: RATES[clock.rateIndex]!.label,
      lowerAccuracy: this.solar !== null && (days < ACCURATE_FROM || days > ACCURATE_TO),
      frameName: frame.name,
      frameKind: frame.kind,
      naive: this.naive,
      step64: steps.frame64,
      step32: steps.naive32,
    };
  }

  private run(command: Command): void {
    switch (command.type) {
      case 'select':
        this.target = this.findTarget(command.id);
        break;
      case 'goTo':
        this.goTo(command.id ?? this.target.id);
        break;
      case 'setLogSpeed':
        this.flight.setLogSpeed(command.value);
        break;
      case 'setNaive':
        this.naive = command.enabled;
        break;
      case 'stop':
        this.journey = null;
        set(this.camera.velocity, 0, 0, 0);
        break;
      case 'togglePause':
        this.clock.paused = !this.clock.paused;
        break;
      case 'reverse':
        this.clock.reversed = !this.clock.reversed;
        this.clock.paused = false;
        break;
      case 'changeRate':
        this.clock.changeRate(command.steps);
        break;
      case 'setDate':
        this.clock.setUnixMs(command.unixMs);
        break;
      case 'realTime':
        this.clock.setUnixMs(this.realNow());
        this.clock.rateIndex = 0;
        this.clock.reversed = false;
        this.clock.paused = false;
        break;
    }
  }

  private findTarget(id: string): Target {
    if (this.solar) {
      const b = this.solar.body(id);
      return { id, name: b.name, frame: b.frame, focus: b.position, radius: b.radius };
    }
    const s = this.test!.sites.find((x) => x.id === id);
    if (!s) throw new Error(`Unknown site: ${id}`);
    return { id, name: s.name, frame: s.frame, focus: s.focus, radius: 0 };
  }

  private jumpToSite(id: string): void {
    this.target = this.findTarget(id);
    const s = this.test!.sites.find((x) => x.id === id)!;
    placeTraveller(this.camera, s.frame, s.start, s.facing);
    this.flight.setLogSpeed(s.logSpeed);
  }

  private goTo(id: string): void {
    if (!this.solar) {
      this.jumpToSite(id);
      return;
    }
    const body = this.solar.body(id);
    this.target = this.findTarget(id);
    const { camera } = this;
    // Fly in the target's own frame from the start, so its motion does not matter.
    const offset = cameraRelative(vec3(), camera.frame, camera.position, body.frame, body.position);
    const turn = relativeOrientation(quat(), camera.frame, body.frame);
    normalizeQuat(camera.orientation, multiply(camera.orientation, turn, camera.orientation));
    addScaled(camera.position, body.position, offset, 1 / body.frame.metresPerUnit);
    camera.frame = body.frame;
    const { direction, distance } = this.arrival(body, normalize(vec3(), offset));
    this.journey = new GoTo(camera, body.position, direction, distance / body.frame.metresPerUnit);
  }

  /** Direction and distance in metres at which a body is shown on arrival. */
  private arrival(body: Body, from: Vec3d): { direction: Vec3d; distance: number } {
    const sun = this.solar!.sun;
    const toSun =
      body === sun
        ? null
        : normalize(vec3(), cameraRelative(vec3(), sun.frame, sun.position, body.frame, body.position));
    const ringed = body.viewRadius !== body.radius;
    const pole = ringed ? rotate(vec3(), body.orientation, vec3(0, 1, 0)) : null;
    const fit = ringed ? 2.7 : 3.3;
    return {
      direction: arrivalDirection(vec3(), from, toSun, pole),
      distance: body.viewRadius * fit * Math.max(1, 1.05 / this.aspect),
    };
  }

  private placeAt(body: Body): void {
    const { direction, distance } = this.arrival(body, vec3(1, 0, 0));
    const at = addScaled(vec3(), body.position, direction, distance / body.frame.metresPerUnit);
    const facing = lookRotation(quat(), at, body.position, vec3(0, 1, 0));
    placeTraveller(this.camera, body.frame, at, facing);
    this.matchSpeed();
  }

  private endJourney(): void {
    this.journey = null;
    set(this.camera.velocity, 0, 0, 0);
    this.matchSpeed();
  }

  /** Picks a cruise speed that crosses the remaining distance in a few seconds. */
  private matchSpeed(): void {
    const { target, camera } = this;
    cameraRelative(this.scratch, target.frame, target.focus, camera.frame, camera.position);
    this.flight.setLogSpeed(Math.log10(Math.max(1, length(this.scratch) * 0.3)));
  }

  private readonly mayEnter = (frame: Frame): boolean =>
    frame === this.target.frame ||
    frame.lastMove * frame.parent!.metresPerUnit < CAPTURE_SHARE * frame.enterRadius * frame.metresPerUnit;

  /** Slides the camera around any body it would otherwise fly into. */
  private keepClear(clearance: number): void {
    if (!this.solar) return;
    const { camera, scratch } = this;
    for (const body of this.solar.bodies) {
      cameraRelative(scratch, body.frame, body.position, camera.frame, camera.position);
      const distance = length(scratch);
      const limit = body.radius * (body.id === this.target.id ? CLEARANCE : clearance);
      if (distance >= limit || distance === 0) continue;
      const out = scale(scratch, scratch, -1 / distance);
      addScaled(camera.position, camera.position, out, (limit - distance) / camera.frame.metresPerUnit);
      const inward = dot(camera.velocity, out);
      if (inward < 0) addScaled(camera.velocity, camera.velocity, out, -inward);
    }
  }
}

