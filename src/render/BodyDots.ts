import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, type Scene } from 'three';
import { geometryBytes } from './geometryBytes';
import type { ResourceTracker } from './ResourceTracker';
import { dotFragment, dotVertex } from './shaders/body.glsl';
import { smoothstep, type FrameView, type ViewBody } from './view';

/** Marks bodies too small to see. The size is for finding them, not their true brightness. */
export class BodyDots {
  private readonly geometry = new BufferGeometry();
  private readonly at: BufferAttribute;
  private readonly tone: BufferAttribute;
  private readonly material: ShaderMaterial;

  constructor(scene: Scene, bodies: readonly ViewBody[], resources: ResourceTracker, colorOf: (id: string) => string) {
    this.at = new BufferAttribute(new Float32Array(bodies.length * 3), 3);
    this.tone = new BufferAttribute(new Float32Array(bodies.length * 4), 4);
    bodies.forEach((b, i) => {
      const c = new Color(colorOf(b.id)).lerp(new Color('#ffffff'), 0.35);
      this.tone.setXYZW(i, c.r, c.g, c.b, 0);
    });
    this.geometry.setAttribute('position', this.at);
    this.geometry.setAttribute('tone', this.tone);
    resources.add(this.geometry, geometryBytes(this.geometry));
    this.material = resources.add(
      new ShaderMaterial({
        vertexShader: dotVertex,
        fragmentShader: dotFragment,
        uniforms: { uSize: { value: 4 } },
        transparent: true,
        depthWrite: false,
      }),
    );
    const points = new Points(this.geometry, this.material);
    points.frustumCulled = false;
    scene.add(points);
  }

  /**
   * `daylight`, 0 to 1, is how much of the stars the sky hides. The dots stay faintly visible.
   * `lit` is how much light falls on the bodies.
   */
  update(view: FrameView, pixelRatio: number, daylight = 0, lit = 1): void {
    const shown = (1 - 0.8 * daylight) * lit;
    this.material.uniforms.uSize!.value = 4 * pixelRatio;
    view.bodies.forEach((v, i) => {
      this.at.setXYZ(i, v.relative.x, v.relative.y, v.relative.z);
      this.tone.setW(i, v.body.kind === 'star' ? 0 : (1 - smoothstep(1.5, 4, v.pixelRadius)) * v.separation * shown);
    });
    this.at.needsUpdate = true;
    this.tone.needsUpdate = true;
  }
}
