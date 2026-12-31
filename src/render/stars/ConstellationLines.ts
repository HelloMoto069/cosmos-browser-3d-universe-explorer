import { AdditiveBlending, BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, type Scene } from 'three';
import { set, vec3, type Vec3d } from '../../engine/core/vec3d';
import type { Quatd } from '../../engine/core/quatd';
import type { StarCatalog } from '../../engine/stars/catalog';
import { UNPLACED_DISTANCE } from '../../engine/stars/format';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { lineFragment, lineVertex } from '../shaders/starField.glsl';

/** Constellation figures, joining the stars where they really are in space. */
export class ConstellationLines {
  private readonly placed: LineSegments<BufferGeometry, ShaderMaterial>;
  /** Lines with an end at a star of unknown distance only make sense from the Solar System. */
  private readonly unplaced: LineSegments<BufferGeometry, ShaderMaterial>;

  private readonly catalog: StarCatalog;

  constructor(scene: Scene, catalog: StarCatalog, resources: ResourceTracker) {
    this.catalog = catalog;
    const { positions, velocity } = catalog.fields;
    const empty = () => ({ points: [] as number[], speeds: [] as number[] });
    const real = empty();
    const flat = empty();
    const p = vec3();
    for (const line of catalog.text.constellations.flatMap((c) => c.lines)) {
      for (let i = 1; i < line.length; i++) {
        const ends = [line[i - 1]!, line[i]!];
        const known = ends.every((e) => catalog.hasDistance(e));
        for (const end of ends) {
          const to = known ? real : flat;
          set(p, positions[end * 3]!, positions[end * 3 + 1]!, positions[end * 3 + 2]!);
          // Lines that cannot be placed go on a far sphere around the Sun.
          const s = known ? 1 : UNPLACED_DISTANCE / Math.hypot(p.x, p.y, p.z);
          to.points.push(p.x * s, p.y * s, p.z * s);
          // Moved with the stretch, so the line keeps pointing at the star. Stored speeds of stars without a distance already are.
          const f = catalog.hasDistance(end) ? s : 1;
          for (let k = 0; k < 3; k++) to.speeds.push(velocity[end * 3 + k]! * f);
        }
      }
    }
    const add = ({ points, speeds }: ReturnType<typeof empty>) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
      geometry.setAttribute('velocity', new BufferAttribute(new Float32Array(speeds), 3));
      resources.add(geometry, geometryBytes(geometry));
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: lineVertex,
          fragmentShader: lineFragment,
          uniforms: { uFade: { value: 1 }, uDrift: { value: 0 } },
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

  update(sun: Vec3d, axes: Quatd, fade: number, show: boolean): void {
    for (const lines of [this.placed, this.unplaced]) {
      lines.quaternion.set(axes.x, axes.y, axes.z, axes.w);
      lines.material.uniforms.uDrift!.value = this.catalog.drift;
    }
    this.placed.visible = show;
    this.unplaced.visible = show && fade > 0.01;
    this.placed.position.set(sun.x, sun.y, sun.z);
    this.unplaced.material.uniforms.uFade!.value = fade;
  }
}
