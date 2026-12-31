import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { MAIN_FAR, MAIN_NEAR } from '../engine/core/depth';
import { ResourceTracker } from './ResourceTracker';
import { SolarView } from './SolarView';
import { TestSceneView } from './TestSceneView';
import { TestStarsView } from './TestStarsView';
import type { DisplayOptions } from './view';

const FOV = 60;
const FOCAL_PER_HEIGHT = 0.5 / Math.tan((FOV * Math.PI) / 360);

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Estimated bytes: geometry, maps and the canvas buffers. */
  gpuBytes: number;
}

/**
 * Two passes. The background is in parsecs and has no depth. The main pass is in metres with a
 * logarithmic depth buffer. Both cameras stay at the origin and only turn.
 */
export class CosmosRenderer {
  private readonly background = new Scene();
  private readonly main = new Scene();
  // No depth here, so these planes only clip.
  private readonly backgroundCamera = new PerspectiveCamera(FOV, 1, 1e-9, 1e9);
  private readonly mainCamera = new PerspectiveCamera(FOV, 1, MAIN_NEAR, MAIN_FAR);
  private readonly resources = new ResourceTracker();
  private readonly solar: SolarView | null;
  private readonly test: TestSceneView | null;
  private readonly stars: TestStarsView;
  private readonly gl: WebGLRenderer;
  private readonly engine: Engine;

  constructor(gl: WebGLRenderer, engine: Engine, detail: 'low' | 'high') {
    this.gl = gl;
    this.engine = engine;
    gl.autoClear = false;
    gl.info.autoReset = false;
    gl.setClearColor(0x020308, 1);
    this.stars = new TestStarsView(this.background, engine, this.resources);
    this.solar = engine.solar ? new SolarView(gl, this.main, engine.solar, this.resources, detail) : null;
    this.test = engine.test ? new TestSceneView(this.main, engine.test.objects, this.resources) : null;
  }

  render(width: number, height: number, options: DisplayOptions, seconds: number): void {
    const { gl, engine } = this;
    if (width <= 0 || height <= 0) return;
    engine.aspect = width / height;
    const size = { width, height, focal: height * FOCAL_PER_HEIGHT };
    this.stars.update(engine, gl.getPixelRatio());
    this.solar?.update(engine, size, gl.getPixelRatio(), options, seconds);
    this.test?.update(engine);
    const q = engine.camera.orientation;
    for (const camera of [this.backgroundCamera, this.mainCamera]) {
      camera.quaternion.set(q.x, q.y, q.z, q.w);
      if (camera.aspect !== width / height) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
    }
    gl.info.reset();
    gl.clear();
    gl.render(this.background, this.backgroundCamera);
    gl.clearDepth();
    gl.render(this.main, this.mainCamera);
  }

  /** The body at a point on the canvas, in CSS pixels. */
  pick(x: number, y: number): string | null {
    return this.solar?.pick(x, y) ?? null;
  }

  stats(): RenderStats {
    const { info, domElement } = this.gl;
    const samples = this.gl.getContextAttributes()?.antialias ? 4 : 1;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      gpuBytes:
        this.resources.bytes +
        (this.solar?.textures.bytes ?? 0) +
        domElement.width * domElement.height * (8 * samples + 4),
    };
  }

  dispose(): void {
    this.solar?.dispose();
    this.resources.dispose();
    this.background.clear();
    this.main.clear();
  }
}
