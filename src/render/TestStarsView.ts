import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, type Scene } from 'three';
import type { Engine } from '../engine/Engine';
import { cameraRelative } from '../engine/core/floatingOrigin';
import { relativeOrientation, type Frame } from '../engine/core/frames';
import { quat } from '../engine/core/quatd';
import { PARSEC } from '../engine/core/units';
import { vec3 } from '../engine/core/vec3d';
import { testSectorsAround, type StarSector } from '../engine/testStars';
import type { ResourceTracker } from './ResourceTracker';
import { geometryBytes } from './geometryBytes';
import { starFragment, starVertex } from './shaders/stars.glsl';

/** Seeded test stars. Each sector gets its own camera offset, computed in float64. */
export class TestStarsView {
  private readonly sectors: { data: StarSector; points: Points }[];
  private readonly material: ShaderMaterial;
  private readonly relative = vec3();
  private readonly orientation = quat();
  private readonly galaxy: Frame;

  constructor(scene: Scene, engine: Engine, resources: ResourceTracker) {
    this.galaxy = engine.frames.galaxy;
    this.material = resources.add(
      new ShaderMaterial({
        vertexShader: starVertex,
        fragmentShader: starFragment,
        uniforms: { uPixelRatio: { value: 1 } },
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.sectors = testSectorsAround(engine.seed, engine.frames.system.position).map((data) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
      geometry.setAttribute('luminosity', new BufferAttribute(data.luminosity, 1));
      geometry.setAttribute('tint', new BufferAttribute(data.tint, 1));
      resources.add(geometry, geometryBytes(geometry));
      const points = new Points(geometry, this.material);
      scene.add(points);
      return { data, points };
    });
  }

  update(engine: Engine, pixelRatio: number): void {
    const { frame, position } = engine.camera;
    this.material.uniforms.uPixelRatio!.value = pixelRatio;
    const q = relativeOrientation(this.orientation, this.galaxy, frame);
    for (const { data, points } of this.sectors) {
      const p = cameraRelative(this.relative, this.galaxy, data.center, frame, position);
      points.position.set(p.x / PARSEC, p.y / PARSEC, p.z / PARSEC);
      points.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }
}
