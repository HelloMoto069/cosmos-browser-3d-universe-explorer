import type { Scene, WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { PARSEC } from '../engine/core/units';
import { apparentMagnitude } from '../engine/stars/starPhysics';
import type { SolarSystem } from '../engine/solarSystem';
import { BodiesView, bodyColor } from './BodiesView';
import { BodyDots } from './BodyDots';
import { OrbitLines } from './OrbitLines';
import type { ResourceTracker } from './ResourceTracker';
import { createView, measureBodies } from './measure';
import { TextureStore } from './TextureStore';
import { type DisplayOptions, type FrameView, type Marker } from './view';

const RANK = { star: 1, planet: 2, moon: 3 } as const;
const PICK_REACH = 16;
/** The Sun's absolute magnitude in the star catalogue. */
const SUN_MAGNITUDE = 4.85;

export class SolarView {
  readonly textures: TextureStore;
  readonly bodies: BodiesView;
  private readonly orbits: OrbitLines;
  private readonly dots: BodyDots;
  private readonly markerList: Marker[];
  readonly view: FrameView;

  constructor(gl: WebGLRenderer, scene: Scene, solar: SolarSystem, resources: ResourceTracker, detail: 'low' | 'high') {
    this.textures = new TextureStore(gl.capabilities.getMaxAnisotropy());
    const maxWidth = Math.min(gl.capabilities.maxTextureSize, detail === 'high' ? 4096 : 2048);
    this.bodies = new BodiesView(scene, solar.bodies, this.textures, resources, maxWidth, detail);
    this.orbits = new OrbitLines(scene, solar.bodies, resources, bodyColor);
    this.dots = new BodyDots(scene, solar.bodies, resources, bodyColor);
    this.view = createView(solar.bodies);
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
    measureBodies(engine, this.view);
    this.bodies.update(engine, this.view, seconds);
    this.orbits.update(engine, this.view, options.orbits && !engine.nearGround);
    this.dots.update(this.view, pixelRatio, this.bodies.sky(engine.ground?.host.id ?? '')?.model.veil);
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
}
