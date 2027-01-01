import { cameraRelative, naiveCameraRelative, stepSizes } from './core/floatingOrigin';
import {
  placeTraveller,
  relativeOrientation,
  resolveFrame,
  turnTraveller,
  type Frame,
  type FrameKind,
  type Traveller,
} from './core/frames';
import { DeepSpace, galaxyKey, isWithin, type Galaxy } from './deepSpace';
import { DAYS_PER_YEAR } from './sim/clock';
import { hashString } from './core/hash';
import { AU, PARSEC } from './core/units';
import { lookRotation, multiply, normalizeQuat, quat, rotate, rotateInverse, type Quatd } from './core/quatd';
import { addScaled, copy, dot, length, normalize, scale, set, vec3, type Vec3d } from './core/vec3d';
import { InputController } from './input/InputController';
import type { Intent } from './input/intent';
import { insideData } from './sim/dataRange';
import { ACCURATE_FROM, ACCURATE_TO } from './sim/ephemeris';
import { RATES, SimClock } from './sim/clock';
import { Flight, MAX_SPEED } from './sim/flight';
import { arrivalDirection, GoTo, LookAt } from './sim/goTo';
import { Descent, landingSite, Leveller, nearness, speedLimit } from './sim/hover';
import { GENERATOR_VERSION, needsStars, type Place } from './place';
import { movePlanets, parsePlanetId, type Planet } from './planets';
import { STANDS, type Loss } from './sandbox';
import { SolarSystem, type Body } from './solarSystem';
import { createSpecials, spinAxis, type Special } from './special/specialObjects';
import { DRIFT_YEARS, type StarCatalog } from './stars/catalog';
import { UNPLACED_DISTANCE } from './stars/format';
import { StarSystems, starIndex, type Star } from './stars/starSystems';
import { inlineGenerate, type Generate } from './streaming/generator';
import { Ground, HOVER, type Host, type LoadHeights } from './terrain/ground';
import { bodyWorld, planetWorld, type World } from './terrain/surface';
import { TerrainStreamer, type TerrainDetail } from './terrain/terrainStreamer';
import { createTestScene, type TestSceneData } from './testScene';
import type { TopFrames } from './topFrames';

export type WorldName = 'solar' | 'test';

export type Command =
  | { type: 'select'; id: string }
  /** Fly to a body, or jump to a site in the test scene. */
  | { type: 'goTo'; id?: string }
  /** Fly down to just above the target's ground. */
  | { type: 'descend' }
  /** Turn to face the target. */
  | { type: 'lookAt' }
  | { type: 'setLogSpeed'; value: number }
  | { type: 'setNaive'; enabled: boolean }
  | { type: 'stop' }
  | { type: 'togglePause' }
  | { type: 'reverse' }
  | { type: 'changeRate'; steps: number }
  | { type: 'setDate'; unixMs: number }
  | { type: 'realTime' }
  /** Puts something else where the Sun is, or brings the Sun back. */
  | { type: 'sandbox'; stand: string | null }
  /** Look down on the inner Solar System. */
  | { type: 'overview' }
  /** Go back to a place at once, without a flight. */
  | { type: 'restore'; place: Place };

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
  /** A saved or shared place is being loaded. */
  opening: boolean;
  /** Height above the ground or water of the world below, in metres. Null when none is near. */
  height: number | null;
  /** Null when no world is near enough to show its ground. */
  terrain: { name: string; state: Ground['state']; solid: boolean; loaded: number; waiting: number } | null;
  unixMs: number;
  paused: boolean;
  reversed: boolean;
  rateLabel: string;
  /** How far the planets can be trusted at this date. */
  accuracy: 'good' | 'lower' | 'approximate';
  /** What is targeted, or a planet of that star, moves too fast to show. */
  tooFast: boolean;
  /** So far from today that the real stars no longer move. */
  starsStopped: boolean;
  /** What stands in for the Sun, and how the bodies fare. Null in the real Solar System. */
  sandbox: SandboxSnapshot | null;
  frameName: string;
  frameKind: FrameKind;
  naive: boolean;
  step64: number;
  step32: number;
}

export interface SandboxSnapshot {
  stand: string;
  name: string;
  /** Simulated seconds since the swap. */
  elapsed: number;
  /** Energy gained or lost by rounding, as a share of all energy. */
  error: number;
  /** Time waits for the next positions. */
  waiting: boolean;
  failed: boolean;
  losses: Loss[];
  /** Names of planets on paths that lead away, and whether the Moon has left the Earth. */
  leaving: string[];
  moonFree: boolean;
}

/** Longest step taken in one frame, so a stalled tab does not fling the camera away. */
const MAX_STEP = 0.1;
/** Closest approach to the centre of a star, or a world whose ground is not loaded, in radii. */
const CLEARANCE = 1.02;
const PASSING_CLEARANCE = 1.15;
/** Seconds a journey takes to rise from the ground it starts on. */
const LIFT_OFF = 2.5;
/** The ground of a world loads within this many radii, and is dropped beyond the second number. */
const GROUND_WITHIN = 2.6;
const GROUND_BEYOND = 3.2;
/** Farther out than this many radii, a descent starts with an ordinary journey. */
const DESCEND_FROM = 12;
/** Above this many radians per second, terrain only shows its coarsest levels. */
const TOO_FAST = 0.6;
/** A body that moves further than this share of its frame per update cannot capture the camera. */
const CAPTURE_SHARE = 0.05;

/** Seconds to wait for the ground or orbits of a restored place before showing it anyway. */
const OPENING_PATIENCE = 20;

/** Arrival distance from a star or planet, in radii. */
const STAR_FIT = 3.3;
/** The same for a galaxy, whose outer parts are faint. */
const GALAXY_FIT = 1.9;
/** A star's system loads when the camera is this close, in parsecs. */
const LOAD_WITHIN = 0.5;
/** Updates between checks for a star close by. */
const STAR_CHECK = 10;

/** Parsecs from the centre of a galaxy like ours over which a camera stops being carried round. */
const CARRIED_WITHIN = 14_000;
const FREE_BEYOND = 22_000;

/** Time runs no faster than this in the sandbox, in seconds per second. */
const SANDBOX_RATE = 100 * DAYS_PER_YEAR * 86_400;
/** Rate the sandbox starts at, if time was slower: a month per second. */
const SANDBOX_START = RATES.findIndex((r) => r.label === '1 month/s');
/** Metres across which the overview fits on screen. */
const OVERVIEW = 1.9 * AU;

const REPLACES_OPENING = new Set<Command['type']>(['goTo', 'descend', 'overview', 'setDate', 'realTime', 'sandbox', 'restore', 'stop']);

const ORIGIN: Vec3d = { x: 0, y: 0, z: 0 };
const FORWARD: Vec3d = { x: 0, y: 0, z: -1 };
const noHeights: LoadHeights = () => Promise.reject(new Error('No height maps here'));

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
  /** Our galaxy's black hole, pulsars and nebulae. */
  readonly specials: Special[];
  readonly generate: Generate;
  /** Faintest magnitude shown, set by the renderer. Decides how many stars are made. */
  faintest = 6.5;
  naive = false;
  /** Set by the renderer to suit the device. */
  terrainDetail: TerrainDetail = { reach: 1.5, keep: 1300, perUpdate: 4, parallel: 4 };
  /** The world whose ground is near, and its loaded terrain. */
  ground: Ground | null = null;
  terrain: TerrainStreamer | null = null;
  /** Width over height, set by the renderer so arrivals fit narrow screens. */
  aspect = 16 / 9;

  /** Jump to places instead of flying there, for people who get sick from motion. */
  instant = false;
  /** Hears whether a restored place could be found. */
  onRestored: (place: Place, found: boolean) => void = () => {};

  private target: Target;
  /** A place to restore that still needs the star file. */
  private wanted: Place | null = null;
  private noStars = false;
  /** Keeps a restored camera still until its surroundings have loaded. */
  private hold: { frame: Frame; position: Vec3d; orientation: Quatd; days: number; seconds: number } | null = null;
  /** The date was set by hand, so even held bodies go to their new places. */
  private jumped = false;
  /** Time rate before the sandbox. */
  private usualRate = 0;
  private updates = 0;
  private journey: GoTo | Descent | null = null;
  /** A world to descend to once the camera and its heights are there. */
  private descendTo: string | null = null;
  /** The world a journey started on. */
  private leaving: { id: string; from: number; seconds: number } | null = null;
  private readonly grounds = new WeakMap<object, Ground>();
  private readonly leveller = new Leveller();
  private rolled = false;
  /** Metres above the ground below, or infinity. */
  private height = Infinity;
  /** Fastest speed that is safe near the planets and moons around, in m/s. */
  private limit = Infinity;
  /** Extra height kept above ground that is still coarse. Shrinks smoothly as it sharpens. */
  private rest = 0;
  readonly eye = { position: vec3(), forward: vec3() };
  private readonly before = vec3();
  private readonly groundUp = vec3();
  private readonly loadHeights: LoadHeights;
  private turn: LookAt | null = null;
  private readonly commands: Command[] = [];
  private readonly scratch = vec3();
  private readonly realNow: () => number;

  /** `generate` runs heavy work, in the app on background threads. */
  constructor(seedText: string, now: () => number, world: WorldName = 'solar', generate: Generate = inlineGenerate(), loadHeights: LoadHeights = noHeights) {
    this.seed = hashString(seedText);
    this.generate = generate;
    this.loadHeights = loadHeights;
    this.realNow = now;
    this.clock = new SimClock(now());
    this.world = world;
    this.solar = world === 'solar' ? new SolarSystem() : null;
    this.test = world === 'test' ? createTestScene() : null;
    this.frames = this.solar?.frames ?? this.test!;
    this.deep = this.solar ? new DeepSpace(this.seed, this.frames.universe, this.frames.galaxy, generate) : null;
    this.specials = this.solar ? createSpecials(this.frames.galaxy, this.frames.system.position) : [];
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
    this.noStars = false;
    this.starSystems = new StarSystems(catalog, this.frames.galaxy, this.frames.system.position, this.seed);
  }

  /** The star file will not come. Places that need it cannot be found. */
  starsFailed(): void {
    this.noStars = true;
  }

  /** The UI talks to the engine only through here. Commands run at the start of the next update. */
  dispatch(command: Command): void {
    this.commands.push(command);
  }

  /** Order: commands, time, bodies, camera, frame switch. The renderer then reads the result. */
  update(realSeconds: number): void {
    for (const command of this.commands) this.run(command);
    this.commands.length = 0;
    if (this.wanted && (this.catalog || this.noStars || !needsStars(this.wanted))) this.restore(this.wanted);
    if (!this.hold) this.clock.advance(realSeconds);
    this.holdSandbox();
    this.moveEverything();
    if (this.updates++ % STAR_CHECK === 0) {
      this.loadStarsNearby();
      this.deep?.update(this.camera, this.target.frame, this.faintest);
    }

    const dt = Math.min(MAX_STEP, realSeconds);
    const intent = this.input.consume();
    if (isSteering(intent)) {
      this.turn = null;
      this.descendTo = null;
      if (this.journey) this.endJourney();
    }
    this.findGround();
    this.startDescent();
    if (this.hold) this.keepHold(dt);
    else if (this.journey) {
      if (this.leaving) this.leaving.seconds += dt;
      if (this.journey.step(this.camera, dt, this.rest < 1)) this.endJourney();
      this.keepClear(this.journey ? PASSING_CLEARANCE : CLEARANCE);
    } else {
      this.fly(intent, dt);
      if (this.turn?.step(this.camera, this.toTarget(), dt)) this.turn = null;
      this.keepClear(CLEARANCE);
      resolveFrame(this.camera, this.mayEnter);
    }
    this.updateTerrain(dt);
  }

  /** In the sandbox, time can only run where the orbits have been worked out. */
  private holdSandbox(): void {
    const sandbox = this.solar?.sandbox;
    if (!sandbox) return;
    const { clock } = this;
    sandbox.hurry = this.hold !== null;
    const wanted = this.hold?.days ?? clock.daysSinceJ2000;
    const days = sandbox.reach(wanted);
    clock.daysSinceJ2000 = days;
    if (days === wanted) return;
    // Nothing comes before the swap.
    if (clock.reversed && !sandbox.waiting && days <= sandbox.since) clock.paused = true;
  }

  private startSandbox(id: string): void {
    const stand = STANDS.find((s) => s.id === id);
    const { solar, clock } = this;
    if (!stand || !solar) return;
    if (!solar.sandbox) this.usualRate = clock.rateIndex;
    solar.startSandbox(stand, clock.dynamicalDays, clock.daysSinceJ2000, this.generate);
    clock.rateIndex = Math.max(clock.rateIndex, SANDBOX_START);
    clock.limit(Math.min(SANDBOX_RATE, solar.sandbox!.fastest));
    clock.reversed = false;
    this.target = this.findTarget(this.target.id);
  }

  private endSandbox(): void {
    if (!this.solar?.sandbox) return;
    this.solar.endSandbox();
    this.clock.limit(Infinity);
    this.clock.rateIndex = this.usualRate;
    this.jumped = true;
    this.target = this.findTarget(this.target.id);
  }

  /** A new date starts the sandbox afresh from there. */
  private restartSandbox(): void {
    const sandbox = this.solar?.sandbox;
    if (sandbox) this.startSandbox(sandbox.stand.id);
  }

  /** The view as it is now, or null in the test scene. */
  place(): Place | null {
    if (!this.solar) return null;
    if (this.wanted) return this.wanted;
    const { camera, clock, solar, target, flight } = this;
    const { sandbox } = solar;
    return {
      version: GENERATOR_VERSION,
      frame: camera.frame.id,
      position: { ...camera.position },
      orientation: { ...camera.orientation },
      target: target.id,
      unixMs: this.hold ? SimClock.toUnixMs(this.hold.days) : clock.unixMs,
      paused: clock.paused,
      logSpeed: flight.logSpeed,
      sandbox: sandbox && { stand: sandbox.stand.id, since: SimClock.toUnixMs(sandbox.since) },
    };
  }

  /** The frame with this id, loading what it belongs to. Null if there is none. */
  private frameOf(id: string): Frame | null {
    const { frames, solar, deep } = this;
    const top = Object.values(frames).find((f) => f.id === id);
    if (top) return top;
    const world = id.endsWith('/ground') ? id.slice(0, -'/ground'.length) : null;
    const body = solar?.bodies.find((b) => b.id === (world ?? id) && b.kind !== 'star');
    const planet = this.planet(world ?? id);
    if (world !== null) return body || planet ? this.groundOf((body ?? planet)!).frame : null;
    const system = id.startsWith('system:') ? id.slice('system:'.length) : null;
    if (system !== null) return this.star(/^\d+$/.test(system) ? `star:${system}` : system)?.frame ?? null;
    return body?.frame ?? planet?.frame ?? this.special(id)?.frame ?? (galaxyKey(id) === null ? null : deep?.galaxy(id)?.frame) ?? null;
  }

  /** Puts time, the sandbox and the camera back, then holds them until the surroundings are there. */
  private restore(place: Place): void {
    this.wanted = null;
    if (!this.solar) return;
    const { clock, camera } = this;
    let frame: Frame | null = null;
    let target: Target | null = null;
    try {
      frame = this.frameOf(place.frame);
      target = this.findTarget(place.target);
    } catch {
      // An id that leads nowhere.
    }
    if (!frame || !target) return this.onRestored(place, false);
    this.journey = null;
    this.descendTo = null;
    this.leaving = null;
    this.turn = null;
    this.rolled = false;
    this.endSandbox();
    clock.setUnixMs(place.sandbox?.since ?? place.unixMs);
    clock.rateIndex = 0;
    clock.reversed = false;
    this.jumped = true;
    if (place.sandbox) {
      this.moveEverything();
      this.startSandbox(place.sandbox.stand);
      clock.rateIndex = 0;
    }
    clock.paused = place.paused;
    this.target = this.findTarget(place.target);
    placeTraveller(camera, frame, place.position, place.orientation);
    this.flight.setLogSpeed(place.logSpeed);
    const days = Math.max(place.sandbox ? this.solar.sandbox!.since : -Infinity, SimClock.toDays(place.unixMs));
    this.hold = { frame, position: { ...place.position }, orientation: { ...place.orientation }, days, seconds: 0 };
    this.onRestored(place, true);
  }

  /** Loads the ground again with the current `terrainDetail`, without moving the camera. */
  refreshGround(): void {
    const { ground, terrain, camera, clock } = this;
    if (!ground || !terrain) return;
    terrain.close();
    this.terrain = new TerrainStreamer(ground, this.generate, this.terrainDetail);
    if (this.journey || this.hold) return;
    this.hold = { frame: camera.frame, position: { ...camera.position }, orientation: { ...camera.orientation }, days: clock.daysSinceJ2000, seconds: 0 };
  }

  private keepHold(dt: number): void {
    const { camera, ground, terrain, solar } = this;
    const hold = this.hold!;
    hold.seconds += dt;
    placeTraveller(camera, hold.frame, hold.position, hold.orientation);
    const late = hold.seconds > OPENING_PATIENCE;
    if (solar!.sandbox && !solar!.sandbox.failed && this.clock.daysSinceJ2000 !== hold.days) {
      // A long run of the sandbox has no time limit: the date would be wrong.
      hold.seconds = 0;
      return;
    }
    const standing = hold.frame.kind === 'ground' && ground?.solid;
    const settled = !standing || ground.state === 'failed' || (terrain?.ready && this.rest < 1);
    if (!settled && !late) return;
    this.hold = null;
    this.keepClear(CLEARANCE);
    resolveFrame(camera, this.mayEnter);
  }

  private sandboxSnapshot(): SandboxSnapshot | null {
    const { solar } = this;
    if (!solar?.sandbox) return null;
    const { stand, elapsed, error, waiting, failed, losses, places } = solar.sandbox;
    const planets = solar.bodies.filter((b) => b.kind === 'planet' && !b.gone);
    return {
      stand: stand.id,
      name: stand.name,
      elapsed,
      error,
      waiting,
      failed,
      losses: losses.filter((l) => l.at <= elapsed),
      leaving: planets.filter((b) => places[b.id]!.period === null).map((b) => b.name),
      moonFree: !places.moon!.gone && places.moon!.path === null,
    };
  }

  /** Puts everything where it is at the clock's time. The camera comes after. */
  private moveEverything(): void {
    const { clock, catalog, deep, jumped } = this;
    this.solar?.update(clock.dynamicalDays, clock.daysSinceJ2000, clock.rate, jumped);
    this.jumped = false;
    for (const star of this.stars()) movePlanets(star, clock.daysSinceJ2000, clock.rate, jumped);
    if (catalog) {
      catalog.setYears(clock.yearsSinceJ2000);
      this.starSystems!.move();
      const index = this.target.reachable ? null : starIndex(this.target.id);
      if (index !== null) this.unplaced(this.target.focus, index);
    }
    if (deep) this.turnGalaxies(deep);
  }

  /**
   * Inside a galaxy the camera is carried round with it. Outside, it stays behind and sees the galaxy
   * turn, although it still counts its place from the galaxy's centre.
   */
  private turnGalaxies(deep: DeepSpace): void {
    const { camera } = this;
    const around = camera.frame.kind === 'galaxy' ? [...deep.galaxies.values()].find((g) => g.frame === camera.frame) : undefined;
    const before = around?.angle ?? 0;
    deep.turn(this.clock.yearsSinceJ2000);
    if (!around || around.angle === before) return;
    const x = (length(camera.position) / around.model.spec.size - CARRIED_WITHIN) / (FREE_BEYOND - CARRIED_WITHIN);
    const free = Math.min(1, Math.max(0, x));
    if (free === 0) return;
    const q = turnTraveller(camera, around.axis, -(((around.angle - before) * (free * free * (3 - 2 * free))) % (2 * Math.PI)));
    if (this.journey instanceof GoTo) this.journey.turn(q);
    this.turn?.turn(q);
  }

  private fly(intent: Intent, dt: number): void {
    const { camera, ground, flight } = this;
    const before = copy(this.before, camera.position);
    const { height } = this;
    const { radius } = ground?.host ?? { radius: 1 };
    flight.step(camera, intent, dt, Math.min(MAX_SPEED, this.limit, ground ? speedLimit(height, radius) : MAX_SPEED));
    if (intent.roll !== 0 || intent.rollDelta !== 0) this.rolled = true;
    if (!ground || camera.frame !== ground.frame) this.rolled = false;
    else if (!this.turn) this.leveller.step(camera, before, nearness(height, radius), !this.rolled, dt);
  }

  /** The solid worlds and giants that could have ground below, with their surfaces. */
  private groundOf(host: Host & (Body | Planet)): Ground {
    let ground = this.grounds.get(host);
    if (!ground) {
      const world: World = 'plan' in host ? planetWorld(host) : bodyWorld(host, this.seed)!;
      ground = new Ground(host, world);
      this.grounds.set(host, ground);
    }
    return ground;
  }

  /** Keeps the ground of the closest world loaded, and drops it after leaving. */
  private findGround(): void {
    if (!this.solar) return;
    const { camera, scratch } = this;
    let near: Ground | null = null;
    let closest = Infinity;
    this.limit = Infinity;
    for (const body of this.obstacles()) {
      if ('kind' in body && body.kind === 'star') continue;
      if (!('orbitFrame' in body)) continue;
      const away = length(cameraRelative(scratch, body.frame, body.position, camera.frame, camera.position));
      const current = this.ground?.host === body;
      if (!current) this.limit = Math.min(this.limit, speedLimit(away - body.radius, body.radius));
      // On the way down, that world comes first, from any height.
      const chosen = body.id === this.descendTo ? !this.journey : current && this.journey instanceof Descent;
      const within = chosen ? Infinity : current ? GROUND_BEYOND : GROUND_WITHIN;
      const rank = chosen ? -Infinity : away - body.radius;
      if (away > within * body.radius || rank >= closest) continue;
      closest = rank;
      near = this.groundOf(body as Body | Planet);
    }
    if (near === this.ground) return;
    this.terrain?.close();
    this.ground?.unload();
    this.terrain = null;
    this.ground = near;
    this.height = near ? length(this.aboveGround(near)) - near.radiusBelow(this.eye.position) : Infinity;
    this.rest = 0;
    if (!near?.solid) return;
    void near.load(this.generate, this.loadHeights);
    this.terrain = new TerrainStreamer(near, this.generate, this.terrainDetail);
  }

  /** Low enough to turn with the ground, where orbit lines would only clutter the sky. */
  get nearGround(): boolean {
    return this.camera.frame.kind === 'ground';
  }

  /** The camera along the turning axes of the world below, metres from its centre. */
  private aboveGround(ground: Ground): Vec3d {
    const { camera, eye } = this;
    return camera.frame === ground.frame
      ? copy(eye.position, camera.position)
      : cameraRelative(eye.position, camera.frame, camera.position, ground.frame, ORIGIN);
  }

  private updateTerrain(dt: number): void {
    const { ground, terrain, camera, eye } = this;
    if (!ground) return;
    const p = this.aboveGround(ground);
    this.height = length(p) - ground.radiusBelow(p);
    if (!terrain) return;
    rotate(eye.forward, relativeOrientation(quat(), camera.frame, ground.frame), rotate(eye.forward, camera.orientation, FORWARD));
    // How fast the ground turns below a camera that does not turn with it.
    const spin = camera.frame === ground.frame ? 0 : length(addScaled(vec3(), normalize(vec3(), p), this.groundUp, -1)) / Math.max(dt, 1e-3);
    normalize(this.groundUp, p);
    terrain.update(eye, dt, spin > TOO_FAST ? 1 : Infinity);
    // Squares that are still coarse can stand a little above the true ground.
    const want = terrain.ready ? Math.min(0.01 * ground.host.radius, 0.3 * Math.max(0, terrain.cellBelow(eye) - 2.6)) : 0;
    this.rest = want > this.rest ? want : want + (this.rest - want) * Math.exp(-dt * 3);
  }

  /** Unit direction to the light, along a world's turning axes. */
  private sunOver(ground: Ground): Vec3d {
    const { host } = ground;
    const star = 'star' in host ? (host as Planet).star : this.solar!.sun;
    const d = cameraRelative(vec3(), star.frame, star.position, host.frame, host.position);
    return normalize(d, rotateInverse(d, host.orientation, d));
  }

  private startDescent(): void {
    const { ground, camera, journey } = this;
    if (this.descendTo === null || journey || !ground || ground.host.id !== this.descendTo) return;
    if (ground.solid && ground.state !== 'ready' && ground.state !== 'failed') return;
    this.descendTo = null;
    this.turn = null;
    this.rolled = false;
    const at = copy(vec3(), this.aboveGround(ground));
    const turn = relativeOrientation(quat(), camera.frame, ground.frame);
    normalizeQuat(camera.orientation, multiply(camera.orientation, turn, camera.orientation));
    copy(camera.position, at);
    camera.frame = ground.frame;
    this.journey = new Descent(camera, ground, landingSite(ground, at, this.sunOver(ground)));
  }

  /** Position relative to the camera in metres, ready to be stored as float32. */
  relative(out: Vec3d, frame: Frame, position: Vec3d): Vec3d {
    const convert = this.naive ? naiveCameraRelative : cameraRelative;
    return convert(out, frame, position, this.camera.frame, this.camera.position);
  }

  /** Rotation from a frame's axes to the camera frame's, along which everything is drawn. */
  axesOf(out: Quatd, frame: Frame): Quatd {
    return relativeOrientation(out, frame, this.camera.frame);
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
      travelling: this.journey !== null || this.descendTo !== null,
      opening: this.hold !== null || this.wanted !== null,
      height: this.ground && Number.isFinite(this.height) ? Math.max(0, this.height) : null,
      terrain: this.ground && {
        name: this.ground.host.name,
        state: this.ground.state,
        solid: this.ground.solid,
        loaded: this.terrain?.loaded ?? 0,
        waiting: this.terrain?.waiting ?? 0,
      },
      unixMs: clock.unixMs,
      paused: clock.paused,
      reversed: clock.reversed,
      rateLabel: RATES[clock.rateIndex]!.label,
      accuracy: !this.solar || (days >= ACCURATE_FROM && days <= ACCURATE_TO) ? 'good' : days === insideData(days) ? 'lower' : 'approximate',
      tooFast: this.targetTooFast(),
      starsStopped: Math.abs(clock.yearsSinceJ2000) > DRIFT_YEARS && this.catalog !== null,
      sandbox: this.sandboxSnapshot(),
      frameName: frame.name,
      frameKind: frame.kind,
      naive: this.naive,
      step64: steps.frame64,
      step32: steps.naive32,
    };
  }

  private targetTooFast(): boolean {
    const { id } = this.target;
    const planets = this.star(id)?.planets;
    if (planets) return planets.some((p) => p.held);
    if (!this.solar || galaxyKey(id) !== null || starIndex(id) || this.special(id)) return false;
    if (id === 'sun') return this.solar.bodies.some((b) => b.kind === 'planet' && b.held);
    const body = this.planet(id) ?? this.solar.body(id);
    return body.held || body.spinHeld;
  }

  private run(command: Command): void {
    // A new journey or date replaces a place that is still loading.
    if (REPLACES_OPENING.has(command.type)) this.wanted = this.hold = null;
    switch (command.type) {
      case 'select':
        this.target = this.findTarget(command.id);
        break;
      case 'goTo':
        this.goTo(command.id ?? this.target.id);
        break;
      case 'descend':
        this.descend();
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
        this.descendTo = null;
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
        this.jumped = true;
        this.restartSandbox();
        break;
      case 'realTime':
        this.clock.setUnixMs(this.realNow());
        this.jumped = true;
        this.clock.rateIndex = 0;
        this.clock.reversed = false;
        this.clock.paused = false;
        this.restartSandbox();
        break;
      case 'sandbox':
        if (command.stand) this.startSandbox(command.stand);
        else this.endSandbox();
        break;
      case 'overview':
        if (this.solar) this.goTo('sun', true);
        break;
      case 'restore':
        this.wanted = command.place;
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

  /** A black hole, pulsar or nebula. */
  special(id: string): Special | null {
    return this.specials.find((s) => s.id === id) ?? null;
  }

  private findTarget(id: string): Target {
    const special = this.special(id);
    if (special) {
      const { name, frame, position, radius } = special;
      return { id, name, frame, focus: position, radius, reachable: true };
    }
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
    return {
      id: `star:${index}`,
      name: catalog.name(index),
      frame: frames.galaxy,
      focus: this.unplaced(vec3(), index),
      radius: 0,
      reachable: false,
    };
  }

  /** A far point in the direction of a star whose distance is unknown. */
  private unplaced(out: Vec3d, index: number): Vec3d {
    return addScaled(out, this.frames.system.position, this.catalog!.position(out, index), UNPLACED_DISTANCE);
  }

  private jumpToSite(id: string): void {
    this.target = this.findTarget(id);
    const s = this.test!.sites.find((x) => x.id === id)!;
    placeTraveller(this.camera, s.frame, s.start, s.facing);
    this.flight.setLogSpeed(s.logSpeed);
  }

  /** Whether a target has ground, or air, to fly down to. */
  canDescend(id: string): boolean {
    return this.solar !== null && (this.planet(id) !== null || this.solar.bodies.some((b) => b.id === id && b.kind !== 'star' && !b.gone));
  }

  private descend(): void {
    const { id } = this.target;
    if (!this.canDescend(id)) return;
    const { target } = this;
    if (length(this.toTarget()) > DESCEND_FROM * target.radius) this.goTo(id);
    this.journey &&= this.journey instanceof Descent ? null : this.journey;
    this.descendTo = id;
  }

  private goTo(id: string, overview = false): void {
    if (!this.solar) {
      this.jumpToSite(id);
      return;
    }
    this.turn = null;
    this.descendTo = null;
    this.target = this.findTarget(id);
    this.moveMadeUpPlanets();
    const { camera, target } = this;
    if (!target.reachable) return;
    const { ground } = this;
    this.leaving = ground && ground.host.id !== id ? { id: ground.host.id, from: length(this.aboveGround(ground)) / ground.host.radius, seconds: 0 } : null;
    // Fly in the target's own frame from the start, so its motion does not matter.
    const offset = cameraRelative(vec3(), camera.frame, camera.position, target.frame, target.focus);
    const turn = relativeOrientation(quat(), camera.frame, target.frame);
    normalizeQuat(camera.orientation, multiply(camera.orientation, turn, camera.orientation));
    addScaled(camera.position, target.focus, offset, 1 / target.frame.metresPerUnit);
    camera.frame = target.frame;
    const from = normalize(vec3(), offset);
    const { direction, distance } = overview ? { direction: vec3(0, 0.85, 0.53), distance: this.fit(OVERVIEW, 1.9) } : this.arrivalAt(id, from);
    this.journey = new GoTo(camera, target.focus, direction, distance / target.frame.metresPerUnit);
    if (!this.instant) return;
    this.journey.step(camera, Infinity);
    this.endJourney();
  }

  /** Direction from the target, and distance in metres, at which a journey ends. */
  private arrivalAt(id: string, from: Vec3d): { direction: Vec3d; distance: number } {
    const special = this.special(id);
    if (special) return this.specialArrival(special, from);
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

  private specialArrival(special: Special, from: Vec3d): { direction: Vec3d; distance: number } {
    const { data, viewRadius } = special;
    if (data.kind === 'nebula') return { direction: from, distance: this.fit(viewRadius, 2.3) };
    // Across the spin axis of a pulsar, and a little above the disc of a black hole.
    const axis = data.kind === 'pulsar' ? spinAxis(special, data.spinAxis) : this.discAxis;
    const lift = data.kind === 'pulsar' ? 0.25 : 0.2;
    const height = dot(from, axis);
    const flat = normalize(vec3(), addScaled(vec3(), from, axis, -height));
    const direction = addScaled(flat, scale(flat, flat, Math.sqrt(1 - lift * lift)), axis, height < 0 ? -lift : lift);
    return { direction, distance: this.fit(viewRadius, STAR_FIT) };
  }

  /** What the black hole's disc turns about: made up, the same as our galaxy. Along the galaxy's axes. */
  get discAxis(): Vec3d {
    return this.deep!.milkyWay.model.toScene(vec3(), vec3(0, 0, 1));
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
    const ringed = body.kind === 'planet' && body.viewRadius !== body.radius;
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
    const landed = this.journey instanceof Descent;
    this.journey = null;
    this.leaving = null;
    set(this.camera.velocity, 0, 0, 0);
    // A brisk pace over the ground.
    if (landed) this.flight.setLogSpeed(2.2);
    else this.matchSpeed();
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
    for (const star of this.stars()) movePlanets(star, this.clock.daysSinceJ2000, this.clock.rate);
  }

  private *obstacles(): Generator<Body | Star | Planet | Special> {
    for (const body of this.solar!.bodies) if (!body.gone) yield body;
    for (const special of this.specials) if (special.radius > 0) yield special;
    for (const star of this.stars()) {
      yield star;
      yield* star.planets;
    }
  }

  /** How near the camera may be to a body's centre, in metres. */
  private closestTo(body: Body | Star | Planet | Special, distance: number, clearance: number): number {
    const { ground } = this;
    const passing = clearance > CLEARANCE && body.id !== this.target.id;
    let floor = body.radius * CLEARANCE;
    if (ground?.host === body && distance < body.radius * 1.3 + ground.world.spec.top) {
      floor = ground.radiusBelow(this.aboveGround(ground)) + HOVER;
      floor += this.rest;
    }
    if (!passing) return floor;
    const full = body.radius * PASSING_CLEARANCE;
    if (this.leaving?.id !== body.id || this.leaving.from > PASSING_CLEARANCE) return full;
    // Rise smoothly from the ground at the start of a journey.
    const t = Math.min(1, this.leaving.seconds / LIFT_OFF);
    return Math.max(floor, body.radius * this.leaving.from + (full - body.radius * this.leaving.from) * t * t * (3 - 2 * t));
  }

  /** Slides the camera around any body it would otherwise fly into. */
  private keepClear(clearance: number): void {
    if (!this.solar) return;
    const { camera, scratch } = this;
    for (const body of this.obstacles()) {
      cameraRelative(scratch, body.frame, body.position, camera.frame, camera.position);
      const distance = length(scratch);
      const limit = this.closestTo(body, distance, clearance);
      if (distance >= limit || distance === 0) continue;
      const out = scale(scratch, scratch, -1 / distance);
      addScaled(camera.position, camera.position, out, (limit - distance) / camera.frame.metresPerUnit);
      const inward = dot(camera.velocity, out);
      if (inward < 0) addScaled(camera.velocity, camera.velocity, out, -inward);
    }
  }
}

