import type { Scene, WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { cameraRelative } from '../engine/core/floatingOrigin';
import { rotateInverse } from '../engine/core/quatd';
import { length, vec3 } from '../engine/core/vec3d';
import { PARSEC } from '../engine/core/units';
import { apparentMagnitude } from '../engine/stars/starPhysics';
import type { SolarSystem } from '../engine/solarSystem';
import { BodiesView } from './BodiesView';
import { BodyDots } from './BodyDots';
import { OrbitLines } from './OrbitLines';
import type { ResourceTracker } from './ResourceTracker';
import { TextureStore } from './TextureStore';
import { smoothstep, type DisplayOptions, type FrameView, type Marker } from './view';

const RANK = { star: 1, planet: 2, moon: 3 } as const;
const PICK_REACH = 16;
/** The Sun's absolute magnitude in the star catalogue. */
const SUN_MAGNITUDE = 4.85;

export class SolarView {
  readonly textures: TextureStore;
  private readonly bodies: BodiesView;
  private readonly orbits: OrbitLines;
  private readonly dots: BodyDots;
  private readonly markerList: Marker[];
  readonly view: FrameView;
  private readonly local = vec3();

  constructor(gl: WebGLRenderer, scene: Scene, solar: SolarSystem, resources: ResourceTracker, detail: 'low' | 'high') {
    this.textures = new TextureStore(gl.capabilities.getMaxAnisotropy());
    const maxWidth = Math.min(gl.capabilities.maxTextureSize, detail === 'high' ? 4096 : 2048);
    this.bodies = new BodiesView(scene, solar.bodies, this.textures, resources, maxWidth);
    this.orbits = new OrbitLines(scene, solar.bodies, resources);
    this.dots = new BodyDots(scene, solar.bodies, resources);
    this.view = {
      width: 1,
      height: 1,
      focal: 1,
      bodies: solar.bodies.map((body) => ({
        body,
        relative: vec3(),
        distance: 1,
        pixelRadius: 0,
        x: 0,
        y: 0,
        ahead: false,
        separation: 1,
      })),
    };
    this.markerList = solar.bodies.map((b) => ({
      id: b.id,
      name: b.name,
      kind: b.kind,
      rank: RANK[b.kind],
      x: 0,
      y: 0,
      distance: 1,
      pixelRadius: 0,
      show: false,
      reach: 0,
    }));
  }

  update(
    engine: Engine,
    size: { width: number; height: number; focal: number },
    pixelRatio: number,
    options: DisplayOptions,
    seconds: number,
  ): void {
    Object.assign(this.view, size);
    this.measure(engine);
    this.bodies.update(engine, this.view, seconds);
    this.orbits.update(engine, this.view, options.orbits);
    this.dots.update(this.view, pixelRatio);
  }

  /** `faintest` hides the Sun's name where the Sun itself is too dim to see. */
  markers(faintest: number): Marker[] {
    this.view.bodies.forEach((v, i) => {
      const m = this.markerList[i]!;
      m.x = v.x;
      m.y = v.y;
      m.distance = v.distance;
      m.pixelRadius = v.pixelRadius;
      const bright = v.body.kind !== 'star' || apparentMagnitude(SUN_MAGNITUDE, v.distance / PARSEC) < faintest;
      m.show = v.ahead && v.separation > 0.9 && bright;
      m.reach = v.separation > 0.5 && bright ? PICK_REACH : 0;
    });
    return this.markerList;
  }

  dispose(): void {
    this.textures.dispose();
  }

  private measure(engine: Engine): void {
    const { width, height, focal, bodies } = this.view;
    const { frame, position, orientation } = engine.camera;
    for (const v of bodies) {
      cameraRelative(v.relative, v.body.frame, v.body.position, frame, position);
      v.distance = Math.max(1, length(v.relative));
      const { radius } = v.body;
      // Exact outline of a sphere, which matters close up.
      const beyond = Math.sqrt(Math.max(v.distance ** 2 - radius ** 2, (radius * 0.05) ** 2));
      v.pixelRadius = (radius / beyond) * focal;
      const p = rotateInverse(this.local, orientation, v.relative);
      v.ahead = p.z < 0 && Math.abs(p.x) < -p.z * 20 && Math.abs(p.y) < -p.z * 20;
      v.x = v.ahead ? width / 2 - (p.x / p.z) * focal : 0;
      v.y = v.ahead ? height / 2 + (p.y / p.z) * focal : 0;
    }
    for (const v of bodies) {
      if (v.body.kind === 'star') continue;
      const parent = bodies.find((o) => o.body === v.body.parent)!;
      const orbit = ((v.body.ellipse?.a ?? 0) * 1e3 * focal) / Math.max(parent.distance, 1);
      v.separation = Math.max(smoothstep(12, 30, orbit), smoothstep(1, 4, v.pixelRadius));
    }
  }
}
