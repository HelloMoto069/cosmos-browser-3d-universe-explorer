import { cameraRelative, naiveCameraRelative, stepSizes } from './core/floatingOrigin';
import {
  placeTraveller,
  relativeOrientation,
  resolveFrame,
  type Frame,
  type FrameKind,
  type Traveller,
} from './core/frames';
import { DeepSpace, galaxyKey, isWithin, type Galaxy } from './deepSpace';
import { hashString } from './core/hash';
import { PARSEC } from './core/units';
import { lookRotation, multiply, normalizeQuat, quat, rotate } from './core/quatd';
import { addScaled, dot, length, normalize, scale, set, vec3, type Vec3d } from './core/vec3d';
import { InputController } from './input/InputController';
import type { Intent } from './input/intent';
import { ACCURATE_FROM, ACCURATE_TO } from './sim/ephemeris';
import { RATES, SimClock } from './sim/clock';
import { Flight } from './sim/flight';
import { arrivalDirection, GoTo, LookAt } from './sim/goTo';
import { movePlanets, parsePlanetId, type Planet } from './planets';
import { SolarSystem, type Body } from './solarSystem';
import type { StarCatalog } from './stars/catalog';
import { StarSystems, starIndex, type Star } from './stars/starSystems';
import { inlineGenerate, type Generate } from './streaming/generator';
import { createTestScene, type TestSceneData } from './testScene';
import type { TopFrames } from './topFrames';

export type WorldName = 'solar' | 'test';

export type Command =
  | { type: 'select'; id: string }
  /** Fly to a body, or jump to a site in the test scene. */
  | { type: 'goTo'; id?: string }
  /** Turn to face the target. */
  | { type: 'lookAt' }
  | { type: 'setLogSpeed'; value: number }
  | { type: 'setNaive'; enabled: boolean }
  | { type: 'stop' }
  | { type: 'togglePause' }
  | { type: 'reverse' }
  | { type: 'changeRate'; steps: number }
  | { type: 'setDate'; unixMs: number }
  | { type: 'realTime' };

/** What the camera is aimed at: a body, star, planet, galaxy or test site. */
interface Target {
  id: string;
  name: string;
  frame: Frame;
  focus: Vec3d;
  radius: number;
  /** False for a star of unknown distance. Then `focus` only gives the direction. */
  reachable: boolean;
}

/** Small read-only copy of the state, taken about ten times a second for the UI. */
export interface EngineSnapshot {
  speed: number;
  logSpeed: number;
  /** To the target's surface, or its centre for a test site. Null if unknown. */
  distance: number | null;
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

/** Arrival distance from a star or planet, in radii. */
const STAR_FIT = 3.3;
/** The same for a galaxy, whose outer parts are faint. */
const GALAXY_FIT = 1.9;
/** A star's system loads when the camera is this close, in parsecs. */
const LOAD_WITHIN = 0.5;
/** Updates between checks for a star close by. */
const STAR_CHECK = 10;
/** Where stars of unknown distance are drawn, in parsecs. Only their direction means anything. */
export const UNPLACED_DISTANCE = 1000;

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
  /** Null until the star file has loaded. */
  catalog: StarCatalog | null = null;
  starSystems: StarSystems | null = null;
  /** Generated stars, planets and galaxies. Null in the test scene. */
  readonly deep: DeepSpace | null;
  readonly generate: Generate;
  /** Faintest magnitude shown, set by the renderer. Decides how many stars are made. */
  faintest = 6.5;
  naive = false;
  /** Width over height, set by the renderer so arrivals fit narrow screens. */
  aspect = 16 / 9;

  private target: Target;
  private updates = 0;
  private journey: GoTo | null = null;
  private turn: LookAt | null = null;
  private readonly commands: Command[] = [];
  private readonly scratch = vec3();
  private readonly realNow: () => number;

  /** `generate` runs heavy work, in the app on background threads. */
  constructor(seedText: string, now: () => number, world: WorldName = 'solar', generate: Generate = inlineGenerate()) {
    this.seed = hashString(seedText);
    this.generate = generate;
    this.realNow = now;
    this.clock = new SimClock(now());
    this.world = world;
    this.solar = world === 'solar' ? new SolarSystem() : null;
    this.test = world === 'test' ? createTestScene() : null;
    this.frames = this.solar?.frames ?? this.test!;
    this.deep = this.solar ? new DeepSpace(this.seed, this.frames.universe, this.frames.galaxy, generate) : null;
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

  /** Adds the real stars. Everything else works without them. */
  addStars(catalog: StarCatalog): void {
    this.catalog = catalog;
    this.starSystems = new StarSystems(catalog, this.frames.galaxy, this.frames.system.position, this.seed);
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

    this.moveMadeUpPlanets();
    if (this.updates++ % STAR_CHECK === 0) {
      this.loadStarsNearby();
      this.deep?.update(this.camera, this.target.frame, this.faintest);
    }

    const dt = Math.min(MAX_STEP, realSeconds);
    const intent = this.input.consume();
    if (isSteering(intent)) {
      this.turn = null;
      if (this.journey) this.endJourney();
    }
    if (this.journey) {
      if (this.journey.step(this.camera, dt)) this.endJourney();
      this.keepClear(this.journey ? PASSING_CLEARANCE : CLEARANCE);
    } else {
      this.flight.step(this.camera, intent, dt);
      if (this.turn?.step(this.camera, this.toTarget(), dt)) this.turn = null;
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

  /** From the camera to the target's centre, in metres. */
  private toTarget(): Vec3d {
    const { target, camera, scratch } = this;
    return cameraRelative(scratch, target.frame, target.focus, camera.frame, camera.position);
  }

  snapshot(): EngineSnapshot {
    const { frame, position, velocity } = this.camera;
    const { clock, target } = this;
    const steps = stepSizes(frame, position);
    const away = length(this.toTarget());
    const days = clock.daysSinceJ2000;
    return {
      speed: length(velocity),
      logSpeed: this.flight.logSpeed,
      distance: target.reachable ? Math.max(0, away - target.radius) : null,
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
      case 'lookAt':
        if (!this.journey) this.turn = new LookAt(this.camera);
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

  /** Loads the system around the closest star, and drops those that are no longer needed. */
  private loadStarsNearby(): void {
    const { starSystems, catalog, camera, frames, target } = this;
    if (!starSystems || !catalog) return;
    let near: Frame | null = null;
    // Inside a star system no other star is close.
    if (camera.frame === frames.galaxy) {
      const p = cameraRelative(this.scratch, camera.frame, camera.position, frames.system, vec3());
      const closest = catalog.nearest(scale(p, p, 1 / PARSEC));
      if (closest.index !== 0 && closest.distance < LOAD_WITHIN) near = starSystems.star(closest.index).frame;
    }
    starSystems.prune((s) => s.frame === near || isWithin(camera.frame, s.frame) || isWithin(target.frame, s.frame));
  }

  private findTarget(id: string): Target {
    const planet = this.planet(id);
    if (planet) {
      return { id, name: planet.name, frame: planet.frame, focus: planet.position, radius: planet.radius, reachable: true };
    }
    const galaxy = galaxyKey(id) === null ? null : this.deep?.galaxy(id);
    if (galaxy) return { id, name: galaxy.name, frame: galaxy.frame, focus: vec3(), radius: 0, reachable: true };
    const madeUp = this.deep?.star(id);
    if (madeUp) {
      return { id, name: madeUp.name, frame: madeUp.frame, focus: madeUp.position, radius: madeUp.radius, reachable: true };
    }
    const star = starIndex(id);
    if (star !== null && star !== 0) return this.starTarget(star);
    if (this.solar) {
      const b = this.solar.body(id);
      return { id, name: b.name, frame: b.frame, focus: b.position, radius: b.radius, reachable: true };
    }
    const s = this.test!.sites.find((x) => x.id === id);
    if (!s) throw new Error(`Unknown site: ${id}`);
    return { id, name: s.name, frame: s.frame, focus: s.focus, radius: 0, reachable: true };
  }

  /** A star with a loaded or loadable system, real or made up. Null for anything else. */
  star(id: string): Star | null {
    const index = starIndex(id);
    if (index === null) return this.deep?.star(id) ?? null;
    if (index === 0 || !this.catalog?.hasDistance(index)) return null;
    return this.starSystems?.star(index) ?? null;
  }

  planet(id: string): Planet | null {
    const parts = parsePlanetId(id);
    return (parts && this.star(parts.star)?.planets[parts.n - 1]) ?? null;
  }

  private starTarget(index: number): Target {
    const { catalog, starSystems, frames } = this;
    if (!catalog || !starSystems || !(index < catalog.total)) throw new Error(`Unknown star: ${index}`);
    if (catalog.hasDistance(index)) {
      const s = starSystems.star(index);
      return { id: s.id, name: s.name, frame: s.frame, focus: s.position, radius: s.radius, reachable: true };
    }
    const direction = catalog.position(vec3(), index);
    const focus = addScaled(vec3(), frames.system.position, direction, UNPLACED_DISTANCE);
    return {
      id: `star:${index}`,
      name: catalog.name(index),
      frame: frames.galaxy,
      focus,
      radius: 0,
      reachable: false,
    };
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
    this.turn = null;
    this.target = this.findTarget(id);
    this.moveMadeUpPlanets();
    const { camera, target } = this;
    if (!target.reachable) return;
    // Fly in the target's own frame from the start, so its motion does not matter.
    const offset = cameraRelative(vec3(), camera.frame, camera.position, target.frame, target.focus);
    const turn = relativeOrientation(quat(), camera.frame, target.frame);
    normalizeQuat(camera.orientation, multiply(camera.orientation, turn, camera.orientation));
    addScaled(camera.position, target.focus, offset, 1 / target.frame.metresPerUnit);
    camera.frame = target.frame;
    const from = normalize(vec3(), offset);
    const { direction, distance } = this.arrivalAt(id, from);
    this.journey = new GoTo(camera, target.focus, direction, distance / target.frame.metresPerUnit);
  }

  /** Direction from the target, and distance in metres, at which a journey ends. */
  private arrivalAt(id: string, from: Vec3d): { direction: Vec3d; distance: number } {
    const planet = this.planet(id);
    if (planet) {
      const toStar = cameraRelative(vec3(), planet.star.frame, planet.star.position, planet.frame, planet.position);
      const direction = arrivalDirection(vec3(), from, normalize(toStar, toStar));
      return { direction, distance: this.fit(planet.radius, STAR_FIT) };
    }
    const galaxy = galaxyKey(id) === null ? null : this.deep!.galaxy(id);
    if (galaxy) return this.galaxyArrival(galaxy, from);
    if (starIndex(id) === 0 || this.star(id) === null) return this.arrival(this.solar!.body(id), from);
    return { direction: arrivalDirection(vec3(), from, null), distance: this.fit(this.target.radius, STAR_FIT) };
  }

  /** Well above the disc, on the side the camera comes from, so the arms show. */
  private galaxyArrival(galaxy: Galaxy, from: Vec3d): { direction: Vec3d; distance: number } {
    const { spec } = galaxy.model;
    const pole = galaxy.model.toScene(vec3(), vec3(0, 0, 1));
    const height = dot(from, pole);
    const flat = normalize(vec3(), addScaled(vec3(), from, pole, -height));
    const direction = addScaled(vec3(), scale(flat, flat, 0.68), pole, height < 0 ? -0.73 : 0.73);
    return { direction: normalize(direction, direction), distance: this.fit(spec.radius * PARSEC, GALAXY_FIT) };
  }

  /** Direction and distance in metres at which a body is shown on arrival. */
  private arrival(body: Body, from: Vec3d): { direction: Vec3d; distance: number } {
    const sun = this.solar!.sun;
    const toSun = normalize(vec3(), cameraRelative(vec3(), sun.frame, sun.position, body.frame, body.position));
    const ringed = body.viewRadius !== body.radius;
    const pole = ringed ? rotate(vec3(), body.orientation, vec3(0, 1, 0)) : null;
    const fit = ringed ? 2.7 : 3.3;
    return {
      direction: arrivalDirection(vec3(), from, toSun, pole),
      distance: this.fit(body.viewRadius, fit),
    };
  }

  /** Viewing distance in metres, larger on narrow screens. */
  private readonly fit = (radius: number, times: number): number =>
    radius * times * Math.max(1, 1.05 / this.aspect);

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
    this.flight.setLogSpeed(Math.log10(Math.max(1, length(this.toTarget()) * 0.3)));
  }

  private readonly mayEnter = (frame: Frame): boolean =>
    frame === this.target.frame ||
    frame.lastMove * frame.parent!.metresPerUnit < CAPTURE_SHARE * frame.enterRadius * frame.metresPerUnit;

  /** Stars of all loaded systems other than ours, real ones first. */
  *stars(): Generator<Star> {
    for (const system of this.starSystems?.loaded.values() ?? []) yield* system.stars;
    for (const system of this.deep?.systems.values() ?? []) yield* system.stars;
  }

  private moveMadeUpPlanets(): void {
    for (const star of this.stars()) movePlanets(star, this.clock.daysSinceJ2000);
  }

  private *obstacles(): Generator<Body | Star | Planet> {
    yield* this.solar!.bodies;
    for (const star of this.stars()) {
      yield star;
      yield* star.planets;
    }
  }

  /** Slides the camera around any body it would otherwise fly into. */
  private keepClear(clearance: number): void {
    if (!this.solar) return;
    const { camera, scratch } = this;
    for (const body of this.obstacles()) {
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

