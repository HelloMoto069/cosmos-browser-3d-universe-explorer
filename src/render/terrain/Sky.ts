import { AddEquation, BackSide, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SphereGeometry, Vector3, type Scene } from 'three';
import type { Vec3d } from '../../engine/core/vec3d';
import type { Air } from '../../engine/terrain/surface';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { skyFragment, skyVertex } from '../shaders/air.glsl';
import { AirModel } from './AirModel';

let shell: SphereGeometry | null = null;

/** The glow of a world's air against space: a blue sky from below, a thin rim from outside. */
export class Sky {
  readonly model: AirModel;
  private readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;

  constructor(scene: Scene, resources: ResourceTracker, air: Air, radius: number, light: readonly [number, number, number], detail: 'low' | 'high') {
    this.scene = scene;
    this.resources = resources;
    this.model = new AirModel(air, light, resources, radius);
    shell ??= new SphereGeometry(1, 96, 48);
    resources.add(shell, geometryBytes(shell));
    this.mesh = new Mesh(
      shell,
      resources.add(
        new ShaderMaterial({
          vertexShader: skyVertex,
          fragmentShader: skyFragment,
          defines: { AIR_STEPS: detail === 'high' ? 16 : 10 },
          uniforms: { ...this.model.uniforms, uDisc: { value: 1 }, uDiscShown: { value: 1 }, uSunDir: { value: new Vector3() } },
          side: BackSide,
          transparent: true,
          depthWrite: false,
          blending: CustomBlending,
          blendEquation: AddEquation,
          blendSrc: OneFactor,
          blendDst: OneMinusSrcAlphaFactor,
        }),
      ),
    );
    // The flat sides of the shell must stay outside the air.
    this.mesh.scale.setScalar((radius + air.top) * 1.004);
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** All along the camera frame's axes. `starAngle` is the star's half-width in radians, or 0 if nothing shines there. */
  update(center: Vec3d, pole: Vec3d, toSun: Vec3d, radii: readonly [number, number, number], starAngle: number): void {
    this.model.update(center, pole, toSun, radii);
    this.mesh.visible = true;
    this.mesh.position.set(center.x, center.y, center.z);
    const { uniforms } = this.mesh.material;
    uniforms.uDiscShown!.value = starAngle > 0 ? 1 : 0;
    uniforms.uDisc!.value = Math.cos(Math.max(starAngle, 0.002));
    (uniforms.uSunDir!.value as Vector3).set(toSun.x, toSun.y, toSun.z);
  }

  hide(): void {
    this.mesh.visible = false;
    this.model.veil = 0;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.resources.remove(this.mesh.material);
    this.resources.remove(this.model.uniforms.uAirTable.value);
  }
}
