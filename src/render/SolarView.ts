import type { Scene, WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { AU, PARSEC } from '../engine/core/units';
import { apparentMagnitude } from '../engine/stars/starPhysics';
import type { SolarSystem } from '../engine/solarSystem';
import { BodiesView, bodyColor } from './BodiesView';
import { BodyDots } from './BodyDots';
import { OrbitLines } from './OrbitLines';
import { ResourceTracker } from './ResourceTracker';
import { createView, measureBodies } from './measure';
import { TextureStore } from './TextureStore';
import { isDark, sunLight, type Rgb } from './light';
import { type DisplayOptions, type FrameView, type Marker, type ViewBody } from './view';

const RANK = { star: 1, planet: 2, moon: 3 } as const;
const PICK_REACH = 16;
/** The Sun's absolute magnitude in the star catalogue. */
const SUN_MAGNITUDE = 4.85;
/** The place of something dark keeps its name this close, in metres. */
const DARK_NAME = 400 * AU;

export class SolarView {
  readonly textures: TextureStore;
  readonly bodies: BodiesView;
  private readonly orbits: OrbitLines;
  private readonly dots: BodyDots;
  private readonly markerList: Marker[];
  readonly view: FrameView;
  /** Light on the planets this frame. */
  light: Rgb = [1, 1, 1];
  /** The orbits from before the Sun was swapped, drawn faintly. */
  private ghosts: { of: unknown; lines: OrbitLines; resources: ResourceTracker } | null = null;
  private readonly scene: Scene;
  private readonly solar: SolarSystem;

  constructor(gl: WebGLRenderer, scene: Scene, solar: SolarSystem, resources: ResourceTracker, detail: 'low' | 'high') {
    this.scene = scene;
    this.solar = solar;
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
    this.light = sunLight(this.solar, options.helperLight);
    this.bodies.update(engine, this.view, seconds, this.light);
    const lines = options.orbits && !engine.nearGround;
    // The sandbox's new paths stand out from the old ones.
    this.orbits.strength = this.solar.sandbox ? 2.6 : 1;
    this.orbits.update(engine, this.view, lines);
    this.updateGhosts(engine, lines);
    this.dots.update(this.view, pixelRatio, this.bodies.sky(engine.ground?.host.id ?? '')?.model.veil, isDark(this.solar) ? (options.helperLight ? 0.6 : 0) : 1);
  }

  private updateGhosts(engine: Engine, show: boolean): void {
    const { solar, scene } = this;
    if (this.ghosts && this.ghosts.of !== solar.sandbox) this.dropGhosts();
    if (!solar.sandbox) return;
    if (!this.ghosts) {
      const resources = new ResourceTracker();
      const bodies = solar.usualOrbits.map(({ id, ellipse }): ViewBody => {
        const { kind, parent, frame, position, radius, orbitFrame } = solar.body(id);
        return { id, kind, parent, frame, position, radius, ellipse, orbitFrame, held: true };
      });
      this.ghosts = { of: solar.sandbox, resources, lines: new OrbitLines(scene, bodies, resources, () => '#7f93b0', 0.25) };
    }
    this.ghosts.lines.update(engine, this.view, show);
  }

  private dropGhosts(): void {
    this.ghosts?.lines.remove(this.scene);
    this.ghosts?.resources.dispose();
    this.ghosts = null;
  }

  /** `faintest` hides the Sun's name where the Sun itself is too dim to see. */
  markers(faintest: number): Marker[] {
    this.view.bodies.forEach((v, i) => {
      const m = this.markerList[i]!;
      m.x = v.x;
      m.y = v.y;
      m.distance = v.distance;
      m.pixelRadius = v.pixelRadius;
      m.name = v.body === this.solar.sun ? this.solar.sun.name : m.name;
      const bright = v.body.kind !== 'star' || (isDark(this.solar) ? v.distance < DARK_NAME : apparentMagnitude(this.solar.sandbox?.stand.light?.magnitude ?? SUN_MAGNITUDE, v.distance / PARSEC) < faintest);
      m.show = v.ahead && v.separation > 0.9 && bright;
      m.reach = v.separation > 0.5 && bright ? PICK_REACH : 0;
    });
    return this.markerList;
  }

  dispose(): void {
    this.dropGhosts();
    this.textures.dispose();
  }
}
