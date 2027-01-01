import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import type { Engine } from '../engine/Engine';
import { MAIN_FAR, MAIN_NEAR } from '../engine/core/depth';
import { DeepSpaceView } from './deep/DeepSpaceView';
import { LabelLayer } from './LabelLayer';
import { ResourceTracker } from './ResourceTracker';
import { SolarView } from './SolarView';
import { SpecialView } from './special/SpecialView';
import { StarsView } from './stars/StarsView';
import { TestSceneView } from './TestSceneView';
import { TestStarsView } from './TestStarsView';
import { GroundLayer } from './terrain/GroundLayer';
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
  private readonly testStars: TestStarsView | null;
  /** Null until the star file has loaded. */
  private stars: StarsView | null = null;
  private readonly deep: DeepSpaceView | null;
  private readonly special: SpecialView | null;
  private readonly ground: GroundLayer | null;
  private readonly labels: LabelLayer | null;
  private faintest = 6.5;
  private readonly gl: WebGLRenderer;
  private readonly engine: Engine;

  constructor(gl: WebGLRenderer, engine: Engine, detail: 'low' | 'high') {
    this.gl = gl;
    this.engine = engine;
    gl.autoClear = false;
    gl.info.autoReset = false;
    gl.setClearColor(0x020308, 1);
    this.testStars = engine.test ? new TestStarsView(this.background, engine, this.resources) : null;
    this.labels = engine.solar ? new LabelLayer(gl.domElement.parentElement ?? document.body) : null;
    this.solar = engine.solar ? new SolarView(gl, this.main, engine.solar, this.resources, detail) : null;
    this.deep = engine.deep ? new DeepSpaceView(this.background, this.main, engine, this.resources, detail) : null;
    this.special = engine.deep ? new SpecialView(this.background, this.main, engine, this.resources, detail) : null;
    this.ground = engine.solar ? new GroundLayer(this.main, engine, this.resources, detail) : null;
    this.test = engine.test ? new TestSceneView(this.main, engine.test.objects, this.resources) : null;
  }

  render(width: number, height: number, options: DisplayOptions, seconds: number): void {
    const { gl, engine } = this;
    if (width <= 0 || height <= 0) return;
    engine.aspect = width / height;
    const size = { width, height, focal: height * FOCAL_PER_HEIGHT };
    gl.info.reset();
    this.testStars?.update(engine, gl.getPixelRatio());
    if (this.solar) this.drawSpace(this.solar, size, options, seconds);
    this.test?.update(engine);
    const q = engine.camera.orientation;
    for (const camera of [this.backgroundCamera, this.mainCamera]) {
      camera.quaternion.set(q.x, q.y, q.z, q.w);
      if (camera.aspect !== width / height) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
    }
    gl.clear();
    gl.render(this.background, this.backgroundCamera);
    gl.clearDepth();
    gl.render(this.main, this.mainCamera);
  }

  /**
   * Draws the view at another size into a canvas of its own, names included. Draw a normal frame
   * right after, since this clears the one on screen.
   */
  capture(width: number, height: number, longest: number | null, options: DisplayOptions): HTMLCanvasElement {
    const { gl } = this;
    const usual = gl.getPixelRatio();
    const most = Math.min(gl.capabilities.maxTextureSize, longest ?? Infinity);
    const ratio = longest === null ? usual : most / Math.max(width, height);
    const canvas = document.createElement('canvas');
    try {
      gl.setPixelRatio(ratio);
      this.render(width, height, options, 0);
      canvas.width = gl.domElement.width;
      canvas.height = gl.domElement.height;
      const c = canvas.getContext('2d');
      if (!c) throw new Error('There is not enough memory for a picture of this size');
      c.drawImage(gl.domElement, 0, 0);
      if (options.labels) this.labels?.draw(c, ratio);
    } finally {
      gl.setPixelRatio(usual);
    }
    return canvas;
  }

  /** The body or star at a point on the canvas, in CSS pixels. */
  pick(x: number, y: number): string | null {
    const id = this.labels?.pick(x, y) ?? null;
    if (id || !this.solar || this.labels?.blocks(x, y)) return id;
    const { view } = this.solar;
    const found = [this.stars?.pick(this.engine, view, x, y, this.faintest), this.deep?.pick(this.engine, view, x, y)];
    return found.reduce((a, b) => (b && (!a || b.score < a.score) ? b : a), null)?.id ?? null;
  }

  private drawSpace(
    solar: SolarView,
    size: { width: number; height: number; focal: number },
    options: DisplayOptions,
    seconds: number,
  ): void {
    const { engine, gl, main, background, resources } = this;
    const { faintest } = options;
    this.faintest = faintest;
    solar.update(engine, size, gl.getPixelRatio(), options, seconds);
    if (!this.stars && engine.catalog) this.stars = new StarsView(background, main, engine.catalog, resources);
    this.stars?.update(engine, solar.view, faintest, options.constellations, gl.getPixelRatio());
    this.deep?.update(gl, engine, solar.view, options, seconds);
    if (this.deep) this.special?.update(gl, engine, solar.view, this.deep.noise, this.deep.pose, seconds);
    this.ground?.update(
      engine,
      solar.textures,
      (id) => solar.bodies.sky(id) ?? this.deep?.planets.sky(id) ?? null,
      size.focal * gl.getPixelRatio(),
      seconds,
      solar.light,
    );
    const markers = [
      ...solar.markers(faintest),
      ...(this.stars?.markers(engine, solar.view, faintest) ?? []),
      ...(this.deep?.markers(engine, solar.view) ?? []),
      ...(this.special?.markers(engine, solar.view) ?? []),
    ];
    this.labels?.update(markers, size, engine.targetId, options.labels);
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
        (this.ground?.bytes ?? 0) +
        (this.deep?.planets.bytes ?? 0) +
        domElement.width * domElement.height * (8 * samples + 4),
    };
  }

  dispose(): void {
    this.solar?.dispose();
    this.ground?.dispose();
    this.labels?.dispose();
    this.deep?.dispose();
    this.resources.dispose();
    this.background.clear();
    this.main.clear();
  }
}
