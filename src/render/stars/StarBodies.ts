import { Color, DataTexture, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { vec3, length } from '../../engine/core/vec3d';
import type { Star } from '../../engine/stars/starSystems';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { bodyVertex, sunFragment } from '../shaders/body.glsl';
import { smoothstep, type FrameView } from '../view';
import { StarGlow } from './glow';

/** More stars than this are never close at once: no system in the catalogue has more than three. */
const SLOTS = 6;

interface Slot {
  sphere: Mesh<SphereGeometry, ShaderMaterial>;
  glow: StarGlow;
}

/** Turns loaded stars into glowing spheres. Their surfaces are plain, since no real maps exist. */
export class StarBodies {
  private readonly slots: Slot[];
  private readonly relative = vec3();

  constructor(scene: Scene, resources: ResourceTracker) {
    const geometry = new SphereGeometry(1, 128, 64);
    resources.add(geometry, geometryBytes(geometry));
    const blank = resources.add(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), 4);
    this.slots = Array.from({ length: SLOTS }, () => {
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: bodyVertex,
          fragmentShader: sunFragment,
          uniforms: {
            uMap: { value: blank },
            uHasMap: { value: 0 },
            uColor: { value: new Color() },
            uLift: { value: new Vector3() },
            uLimb: { value: new Vector3() },
            uFlatten: { value: new Vector3(1, 1, 1) },
          },
        }),
      );
      const sphere = new Mesh(geometry, material);
      const glow = new StarGlow(resources);
      scene.add(sphere, glow.mesh);
      return { sphere, glow };
    });
  }

  update(engine: Engine, stars: Star[], view: FrameView): void {
    this.slots.forEach(({ sphere, glow }, i) => {
      const star = stars[i];
      if (!star) {
        sphere.visible = false;
        glow.mesh.visible = false;
        return;
      }
      const r = engine.relative(this.relative, star.frame, star.position);
      const distance = Math.max(1, length(r));
      const { color } = star.estimate;
      sphere.visible = (star.radius / distance) * view.focal > 0.6;
      if (sphere.visible) {
        sphere.position.set(r.x, r.y, r.z);
        sphere.scale.setScalar(star.radius);
        (sphere.material.uniforms.uColor!.value as Color).setRGB(...color);
        // Cool stars darken more, and redder, towards the edge than hot ones.
        const cool = 1 - smoothstep(5000, 10_000, star.estimate.temperature ?? 6000);
        (sphere.material.uniforms.uLimb!.value as Vector3).set(0.35 + 0.1 * cool, 0.35 + 0.3 * cool, 0.35 + 0.45 * cool);
      }
      glow.tint = color;
      glow.place(r, distance, star.radius, view.focal);
    });
  }
}
