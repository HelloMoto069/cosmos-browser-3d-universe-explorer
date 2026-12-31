import type { Scene, WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { cameraRelative } from '../engine/core/floatingOrigin';
import { rotateInverse } from '../engine/core/quatd';
import { length, vec3 } from '../engine/core/vec3d';
import type { SolarSystem } from '../engine/solarSystem';
import { BodiesView } from './BodiesView';
import { BodyDots } from './BodyDots';
import { LabelLayer } from './LabelLayer';
import { OrbitLines } from './OrbitLines';
import type { ResourceTracker } from './ResourceTracker';
import { TextureStore } from './TextureStore';
import { smoothstep, type DisplayOptions, type FrameView } from './view';

export class SolarView {
  readonly textures: TextureStore;
  private readonly bodies: BodiesView;
  private readonly orbits: OrbitLines;
  private readonly dots: BodyDots;
  private readonly labels: LabelLayer;
  private readonly view: FrameView;
  private readonly local = vec3();

  constructor(gl: WebGLRenderer, scene: Scene, solar: SolarSystem, resources: ResourceTracker, detail: 'low' | 'high') {
    this.textures = new TextureStore(gl.capabilities.getMaxAnisotropy());
    const maxWidth = Math.min(gl.capabilities.maxTextureSize, detail === 'high' ? 4096 : 2048);
    this.bodies = new BodiesView(scene, solar.bodies, this.textures, resources, maxWidth);
    this.orbits = new OrbitLines(scene, solar.bodies, resources);
    this.dots = new BodyDots(scene, solar.bodies, resources);
    this.labels = new LabelLayer(gl.domElement.parentElement ?? document.body, solar.bodies);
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
    this.labels.update(this.view, engine.targetId, options.labels);
  }

  pick(x: number, y: number): string | null {
    return this.labels.pick(this.view, x, y);
  }

  dispose(): void {
    this.textures.dispose();
    this.labels.dispose();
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
      if (v.body.kind !== 'moon') continue;
      const parent = bodies.find((o) => o.body === v.body.parent)!;
      const orbit = ((v.body.ellipse?.a ?? 0) * 1e3 * focal) / Math.max(parent.distance, 1);
      v.separation = Math.max(smoothstep(12, 30, orbit), smoothstep(1, 4, v.pixelRadius));
    }
  }
}
