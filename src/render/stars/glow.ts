import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { AU } from '../../engine/core/units';
import type { Vec3d } from '../../engine/core/vec3d';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { glowFragment, glowVertex } from '../shaders/body.glsl';
import { smoothstep } from '../view';

const PIXELS = 26;
/** Between these distances the glow shrinks away and leaves the ordinary point of light. */
const NEAR = Math.log10(300 * AU);
const FAR = Math.log10(6000 * AU);

/** Soft light around a star seen from inside its system. */
export class StarGlow {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(resources: ResourceTracker) {
    const geometry = new PlaneGeometry(2, 2);
    resources.add(geometry, geometryBytes(geometry));
    this.mesh = new Mesh(
      geometry,
      resources.add(
        new ShaderMaterial({
          vertexShader: glowVertex,
          fragmentShader: glowFragment,
          uniforms: {
            uSize: { value: 1 },
            uDisc: { value: 0.1 },
            uTint: { value: new Vector3(1, 0.82, 0.58) },
          },
          blending: AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    this.mesh.frustumCulled = false;
  }

  set tint([r, g, b]: [number, number, number]) {
    (this.mesh.material.uniforms.uTint!.value as Vector3).set(r, g, b);
  }

  place(relative: Vec3d, distance: number, radius: number, focal: number): void {
    const pixels = PIXELS * (1 - smoothstep(NEAR, FAR, Math.log10(distance)));
    const size = Math.max(radius * 4.5, (pixels / focal) * distance);
    this.mesh.visible = (size / distance) * focal > 1;
    if (!this.mesh.visible) return;
    this.mesh.position.set(relative.x, relative.y, relative.z);
    this.mesh.material.uniforms.uSize!.value = size;
    this.mesh.material.uniforms.uDisc!.value = Math.min(0.9, radius / size);
  }
}
