import { AdditiveBlending, BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, type Scene } from 'three';
import { vec3, type Vec3d } from '../../engine/core/vec3d';
import { UNPLACED_DISTANCE } from '../../engine/Engine';
import type { StarCatalog } from '../../engine/stars/catalog';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { lineFragment, lineVertex } from '../shaders/starField.glsl';

/** Constellation figures, joining the stars where they really are in space. */
export class ConstellationLines {
  private readonly placed: LineSegments<BufferGeometry, ShaderMaterial>;
  /** Lines with an end at a star of unknown distance only make sense from the Solar System. */
  private readonly unplaced: LineSegments<BufferGeometry, ShaderMaterial>;

  constructor(scene: Scene, catalog: StarCatalog, resources: ResourceTracker) {
    const real: number[] = [];
    const flat: number[] = [];
    const p = vec3();
    for (const line of catalog.text.constellations.flatMap((c) => c.lines)) {
      for (let i = 1; i < line.length; i++) {
        const ends = [line[i - 1]!, line[i]!];
        const known = ends.every((e) => catalog.hasDistance(e));
        for (const end of ends) {
          catalog.position(p, end);
          // Lines that cannot be placed go on a far sphere around the Sun.
          const s = known ? 1 : UNPLACED_DISTANCE / Math.hypot(p.x, p.y, p.z);
          (known ? real : flat).push(p.x * s, p.y * s, p.z * s);
        }
      }
    }
    const add = (points: number[]) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
      resources.add(geometry, geometryBytes(geometry));
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: lineVertex,
          fragmentShader: lineFragment,
          uniforms: { uFade: { value: 1 } },
          blending: AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          transparent: true,
        }),
      );
      const lines = new LineSegments(geometry, material);
      lines.frustumCulled = false;
      scene.add(lines);
      return lines;
    };
    this.placed = add(real);
    this.unplaced = add(flat);
  }

  update(sun: Vec3d, fade: number, show: boolean): void {
    this.placed.visible = show;
    this.unplaced.visible = show && fade > 0.01;
    this.placed.position.set(sun.x, sun.y, sun.z);
    this.unplaced.material.uniforms.uFade!.value = fade;
  }
}
