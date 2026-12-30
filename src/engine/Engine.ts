import { cameraRelative, naiveCameraRelative, stepSizes } from './core/floatingOrigin';
import { placeTraveller, resolveFrame, type Frame, type FrameKind, type Traveller } from './core/frames';
import { hashString } from './core/hash';
import { quat } from './core/quatd';
import { length, set, vec3, type Vec3d } from './core/vec3d';
import { InputController } from './input/InputController';
import { SimClock } from './sim/clock';
import { Flight } from './sim/flight';
import { createTestScene, type SiteId, type TestSite } from './testScene';

export type Command =
  | { type: 'jump'; site: SiteId }
  | { type: 'setLogSpeed'; value: number }
  | { type: 'setNaive'; enabled: boolean }
  | { type: 'stop' };

/** Small read-only copy of the state, taken about ten times a second for the UI. */
export interface EngineSnapshot {
  speed: number;
  logSpeed: number;
  distance: number;
  targetId: SiteId;
  targetName: string;
  unixMs: number;
  frameName: string;
  frameKind: FrameKind;
  naive: boolean;
  step64: number;
  step32: number;
}

/** Longest step taken in one frame, so a stalled tab does not fling the camera away. */
const MAX_STEP = 0.1;

export class Engine {
  readonly seed: number;
  readonly scene = createTestScene();
  readonly input = new InputController();
  readonly flight = new Flight();
  readonly clock: SimClock;
  readonly camera: Traveller;
  naive = false;

  private target: TestSite;
  private readonly commands: Command[] = [];
  private readonly scratch = vec3();

  constructor(seedText: string, unixMs: number) {
    this.seed = hashString(seedText);
    this.clock = new SimClock(unixMs);
    this.target = this.site('au');
    this.camera = {
      frame: this.target.frame,
      position: vec3(),
      velocity: vec3(),
      orientation: quat(),
    };
    this.jump('au');
    this.input.onStop = () => this.dispatch({ type: 'stop' });
  }

  /** The UI talks to the engine only through here. Commands run at the start of the next update. */
  dispatch(command: Command): void {
    this.commands.push(command);
  }

  /** Order: commands, time, flight, frame switch. The renderer then reads the result. */
  update(realSeconds: number): void {
    for (const command of this.commands) this.run(command);
    this.commands.length = 0;
    this.clock.advance(realSeconds);
    this.flight.step(this.camera, this.input.consume(), Math.min(MAX_STEP, realSeconds));
    resolveFrame(this.camera);
  }

  /** Position relative to the camera in metres, ready to be stored as float32. */
  relative(out: Vec3d, frame: Frame, position: Vec3d): Vec3d {
    const convert = this.naive ? naiveCameraRelative : cameraRelative;
    return convert(out, frame, position, this.camera.frame, this.camera.position);
  }

  snapshot(): EngineSnapshot {
    const { frame, position, velocity } = this.camera;
    const steps = stepSizes(frame, position);
    cameraRelative(this.scratch, this.target.frame, this.target.focus, frame, position);
    return {
      speed: length(velocity),
      logSpeed: this.flight.logSpeed,
      distance: length(this.scratch),
      targetId: this.target.id,
      targetName: this.target.name,
      unixMs: this.clock.unixMs,
      frameName: frame.name,
      frameKind: frame.kind,
      naive: this.naive,
      step64: steps.frame64,
      step32: steps.naive32,
    };
  }

  private run(command: Command): void {
    switch (command.type) {
      case 'jump':
        this.jump(command.site);
        break;
      case 'setLogSpeed':
        this.flight.setLogSpeed(command.value);
        break;
      case 'setNaive':
        this.naive = command.enabled;
        break;
      case 'stop':
        set(this.camera.velocity, 0, 0, 0);
        break;
    }
  }

  private site(id: SiteId): TestSite {
    const found = this.scene.sites.find((s) => s.id === id);
    if (!found) throw new Error(`Unknown site: ${id}`);
    return found;
  }

  private jump(id: SiteId): void {
    const s = this.site(id);
    this.target = s;
    placeTraveller(this.camera, s.frame, s.start, s.facing);
    this.flight.setLogSpeed(s.logSpeed);
  }
}
