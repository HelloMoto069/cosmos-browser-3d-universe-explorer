import { CubeCamera, HalfFloatType, WebGLCubeRenderTarget, type Camera, type PerspectiveCamera, type Scene, type ShaderMaterial, type WebGLRenderer } from 'three';
import type { Quatd } from '../../engine/core/quatd';
import type { ResourceTracker } from '../ResourceTracker';

const FACES = 6;

/** Lets something that fills the screen draw for another camera than the main one. */
export type Pose = (gl: WebGLRenderer, facing: Quatd | null) => void;

/** An all-round picture of the background, kept up to date one face per frame. */
export class SkyCapture {
  private target: WebGLCubeRenderTarget | null = null;
  private cameras: CubeCamera | null = null;
  private face = 0;
  private readonly size: number;
  private readonly resources: ResourceTracker;

  constructor(resources: ResourceTracker, detail: 'low' | 'high') {
    this.resources = resources;
    this.size = detail === 'high' ? 1024 : 512;
  }

  get texture(): WebGLCubeRenderTarget['texture'] | null {
    return this.target?.texture ?? null;
  }

  /** `spread` is how large star points are, compared with the main picture. */
  update(gl: WebGLRenderer, background: Scene, pose: Pose, spread: number): void {
    const { size } = this;
    const fresh = !this.target;
    if (!this.target) {
      this.target = new WebGLCubeRenderTarget(size, { depthBuffer: false, type: HalfFloatType });
      this.resources.add(this.target, size * size * 8 * FACES);
      this.cameras = new CubeCamera(1e-9, 1e9, this.target);
      this.cameras.coordinateSystem = gl.coordinateSystem;
      this.cameras.updateCoordinateSystem();
      this.cameras.updateMatrixWorld(true);
    }
    const dots: { value: number }[] = [];
    background.traverse((o) => {
      const dot = (o as { material?: ShaderMaterial }).material?.uniforms?.uPixelRatio;
      if (dot && !dots.includes(dot)) dots.push(dot);
    });
    const before = dots.map((d) => d.value);
    for (const d of dots) d.value *= spread;
    for (let i = 0; i < (fresh ? FACES : 1); i++) this.draw(gl, background, pose);
    dots.forEach((d, i) => (d.value = before[i]!));
    pose(gl, null);
    gl.setRenderTarget(null);
  }

  private draw(gl: WebGLRenderer, background: Scene, pose: Pose): void {
    const camera = this.cameras!.children[this.face] as PerspectiveCamera & Camera;
    pose(gl, camera.quaternion);
    gl.setRenderTarget(this.target, this.face);
    gl.clear();
    gl.render(background, camera);
    this.face = (this.face + 1) % FACES;
  }

  /** Gives the memory back. */
  release(): void {
    if (this.target) this.resources.remove(this.target);
    this.target = null;
    this.cameras = null;
  }
}
