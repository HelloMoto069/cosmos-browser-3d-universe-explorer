import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { MAIN_FAR, MAIN_NEAR } from '../engine/core/depth';
import { ResourceTracker } from './ResourceTracker';
import { TestSceneView } from './TestSceneView';
import { TestStarsView } from './TestStarsView';

const FOV = 60;

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Estimated bytes: geometry plus the canvas buffers. */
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
  private readonly objects: TestSceneView;
  private readonly stars: TestStarsView;
  private readonly gl: WebGLRenderer;
  private readonly engine: Engine;

  constructor(gl: WebGLRenderer, engine: Engine) {
    this.gl = gl;
    this.engine = engine;
    gl.autoClear = false;
    gl.info.autoReset = false;
    gl.setClearColor(0x020308, 1);
    this.stars = new TestStarsView(this.background, engine, this.resources);
    this.objects = new TestSceneView(this.main, engine.scene.objects, this.resources);
  }

  render(width: number, height: number): void {
    const { gl, engine } = this;
    if (width <= 0 || height <= 0) return;
    this.stars.update(engine, gl.getPixelRatio());
    this.objects.update(engine);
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

  stats(): RenderStats {
    const { info, domElement } = this.gl;
    const samples = this.gl.getContextAttributes()?.antialias ? 4 : 1;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      gpuBytes: this.resources.bytes + domElement.width * domElement.height * (8 * samples + 4),
    };
  }

  dispose(): void {
    this.resources.dispose();
    this.background.clear();
    this.main.clear();
  }
}
