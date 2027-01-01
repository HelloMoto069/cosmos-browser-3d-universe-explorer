import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, type Scene } from 'three';
import type { Vec3d } from '../../engine/core/vec3d';
import type { Quatd } from '../../engine/core/quatd';
import { UNPLACED_DISTANCE } from '../../engine/stars/format';
import type { StarCatalog } from '../../engine/stars/catalog';
import { estimateStar } from '../../engine/stars/starPhysics';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { starFieldFragment, starFieldVertex } from '../shaders/starField.glsl';

/** Room for the Sun and every star of the loaded systems. */
const NEAR_SLOTS = 16;
/** Far dimmer than any limit, so the star is not drawn. */
export const HIDDEN = 99;

/**
 * The whole catalogue in one draw call. Positions are float32 parsecs from the Sun, which is fine
 * from far away but too coarse beside a star. So the Sun and all loaded stars are left out of the
 * big buffer, and drawn from positions worked out in float64 each frame.
 */
export class StarField {
  private readonly placed: Points<BufferGeometry, ShaderMaterial>;
  private readonly unplaced: Points<BufferGeometry, ShaderMaterial>;
  private readonly near: Points<BufferGeometry, ShaderMaterial>;
  private readonly materials: ShaderMaterial[] = [];
  private readonly tints: Uint8Array;
  private readonly catalog: StarCatalog;
  private hidden: number[] = [];

  constructor(scene: Scene, catalog: StarCatalog, resources: ResourceTracker) {
    this.catalog = catalog;
    const { count, total, unplaced } = catalog;
    const magnitudes = new Float32Array(total);
    const tints = new Uint8Array(total * 3);
    for (let i = 0; i < total; i++) {
      // Stars without a distance sit far away, with the brightness that looks right from the Sun.
      magnitudes[i] = catalog.magnitude(i) - (i < count ? 0 : 5 * Math.log10(UNPLACED_DISTANCE) - 5);
      const { color } = estimateStar(catalog.magnitude(i), catalog.colorIndex(i), catalog.spectralType(i));
      for (let k = 0; k < 3; k++) tints[i * 3 + k] = Math.round(color[k]! * 255);
    }
    this.tints = tints;
    const add = (positions: Float32Array<ArrayBuffer>, magnitude: Float32Array<ArrayBuffer>, tint: Uint8Array<ArrayBuffer>, velocity?: Int16Array<ArrayBuffer>) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(positions, 3));
      geometry.setAttribute('magnitude', new BufferAttribute(magnitude, 1));
      geometry.setAttribute('tint', new BufferAttribute(tint, 3, true));
      if (velocity) geometry.setAttribute('velocity', new BufferAttribute(velocity, 3));
      resources.add(geometry, geometryBytes(geometry));
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: starFieldVertex,
          fragmentShader: starFieldFragment,
          uniforms: { uPixelRatio: { value: 1 }, uLimit: { value: 6.5 }, uFade: { value: 1 }, uDrift: { value: 0 } },
          defines: velocity ? { MOVING: '' } : {},
          blending: AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          transparent: true,
        }),
      );
      this.materials.push(material);
      const points = new Points(geometry, material);
      points.frustumCulled = false;
      scene.add(points);
      return points;
    };
    const { positions, velocity } = catalog.fields;
    this.placed = add(positions.slice(0, count * 3), magnitudes.slice(0, count), tints.slice(0, count * 3), velocity.slice(0, count * 3));
    this.unplaced = add(
      positions.slice(count * 3).map((v) => v * UNPLACED_DISTANCE),
      magnitudes.slice(count),
      tints.slice(count * 3, (count + unplaced) * 3),
      velocity.slice(count * 3),
    );
    this.near = add(new Float32Array(NEAR_SLOTS * 3), new Float32Array(NEAR_SLOTS), new Uint8Array(NEAR_SLOTS * 3));
  }

  /** `sun` and `near` are in parsecs from the camera, and `axes` turns the galaxy's axes to the camera frame's. `fade` applies to stars without a distance. */
  update(sun: Vec3d, axes: Quatd, near: { index: number; at: Vec3d; look?: { magnitude: number; color: readonly number[] } }[], fade: number, limit: number, pixelRatio: number): void {
    for (const m of this.materials) {
      m.uniforms.uPixelRatio!.value = pixelRatio;
      m.uniforms.uLimit!.value = limit;
      m.uniforms.uDrift!.value = this.catalog.drift;
    }
    this.placed.position.set(sun.x, sun.y, sun.z);
    for (const p of [this.placed, this.unplaced]) p.quaternion.set(axes.x, axes.y, axes.z, axes.w);
    this.unplaced.visible = fade > 0.01;
    this.unplaced.material.uniforms.uFade!.value = fade;
    this.hide(near.map((n) => n.index));

    const { position, magnitude, tint } = this.near.geometry.attributes as Record<string, BufferAttribute>;
    const shown = near.slice(0, NEAR_SLOTS);
    shown.forEach(({ index, at, look }, i) => {
      position!.setXYZ(i, at.x, at.y, at.z);
      magnitude!.setX(i, look?.magnitude ?? this.catalog.magnitude(index));
      if (look) tint!.setXYZ(i, ...(look.color as [number, number, number]));
      else (tint!.array as Uint8Array).set(this.tints.subarray(index * 3, index * 3 + 3), i * 3);
    });
    for (const a of [position!, magnitude!, tint!]) a.needsUpdate = true;
    this.near.geometry.setDrawRange(0, shown.length);
  }

  /** Swaps which stars are left out of the big buffer. Only the changed entries are uploaded. */
  private hide(indices: number[]): void {
    if (indices.length === this.hidden.length && indices.every((v, i) => v === this.hidden[i])) return;
    const attribute = this.placed.geometry.getAttribute('magnitude') as BufferAttribute;
    for (const i of this.hidden) attribute.setX(i, this.catalog.magnitude(i));
    for (const i of indices) attribute.setX(i, HIDDEN);
    for (const i of new Set([...this.hidden, ...indices])) attribute.addUpdateRange(i, 1);
    attribute.onUploadCallback = () => attribute.clearUpdateRanges();
    attribute.needsUpdate = true;
    this.hidden = indices;
  }
}
