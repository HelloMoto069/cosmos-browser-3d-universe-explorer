import { AddEquation, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, type DataTexture, type Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { cameraRelative } from '../../engine/core/floatingOrigin';
import { normalize, sub, vec3 } from '../../engine/core/vec3d';
import type { Planet } from '../../engine/planets';
import type { ResourceTracker } from '../ResourceTracker';
import { veilFragment, veilVertex } from '../shaders/air.glsl';
import type { TextureStore } from '../TextureStore';
import { bodyLook, planetLook, starTint } from './look';
import { noiseTexture } from './noiseTexture';
import type { Sky } from './Sky';
import { TerrainView } from './TerrainView';

const DETAIL = {
  high: { reach: 1.5, keep: 1300, perUpdate: 4, parallel: 4 },
  low: { reach: 1.35, keep: 450, perUpdate: 2, parallel: 2 },
} as const;

/** The ground of the world being visited, and the daylight that hides the stars. */
export class GroundLayer {
  private view: TerrainView | null = null;
  private noise: DataTexture | null = null;
  private readonly veil: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;
  private readonly detail: 'low' | 'high';
  private readonly toStar = vec3();
  private readonly toWorld = vec3();

  constructor(scene: Scene, engine: Engine, resources: ResourceTracker, detail: 'low' | 'high') {
    this.scene = scene;
    this.resources = resources;
    this.detail = detail;
    engine.terrainDetail = DETAIL[detail];
    // Drawn before the rest of the scene, over the stars behind it.
    this.veil = new Mesh(
      resources.add(new PlaneGeometry(2, 2), 200),
      resources.add(
        new ShaderMaterial({
          vertexShader: veilVertex,
          fragmentShader: veilFragment,
          uniforms: { uVeil: { value: 0 } },
          depthTest: false,
          depthWrite: false,
          blending: CustomBlending,
          blendEquation: AddEquation,
          blendSrc: OneFactor,
          blendDst: OneMinusSrcAlphaFactor,
        }),
      ),
    );
    this.veil.renderOrder = -10;
    this.veil.frustumCulled = false;
    this.veil.visible = false;
    scene.add(this.veil);
  }

  get bytes(): number {
    return this.view?.bytes ?? 0;
  }

  /** `skyOf` finds the air already drawn around a world. Run after the worlds have been placed. */
  update(engine: Engine, textures: TextureStore, skyOf: (id: string) => Sky | null, focal: number, seconds: number, light: readonly [number, number, number]): void {
    const { terrain, ground, camera, solar } = engine;
    const sky = ground ? skyOf(ground.host.id) : null;
    this.veil.material.uniforms.uVeil!.value = sky?.model.veil ?? 0;
    this.veil.visible = (sky?.model.veil ?? 0) > 0.002;

    if (this.view && this.view.terrain !== terrain) {
      this.view.dispose();
      this.view = null;
    }
    // A world with air is only drawn once its air is there.
    if (!terrain?.ready || (ground!.world.air && !sky)) return;
    const { host, world } = ground!;
    const planet = 'plan' in host ? (host as Planet) : null;
    if (!this.view) {
      this.noise ??= this.resources.add(noiseTexture(), 256 * 256 * 5);
      const look = planet ? planetLook(planet, world) : bodyLook(host.id, world);
      const star = planet ? starTint(planet.star.estimate.color) : ([1, 1, 1] as const);
      this.view = new TerrainView(this.scene, terrain, textures.blank, { look, sky, star, color: '#8a8a8a', detail: this.detail, noise: this.noise });
    }
    if (!planet) this.view.light.set(...light);
    const from = planet ? planet.star : solar!.sun;
    cameraRelative(this.toStar, from.frame, from.position, camera.frame, camera.position);
    cameraRelative(this.toWorld, host.frame, host.position, camera.frame, camera.position);
    normalize(this.toStar, sub(this.toStar, this.toStar, this.toWorld));
    this.view.update(engine, textures, this.toStar, focal, seconds);
  }

  dispose(): void {
    this.view?.dispose();
    this.view = null;
  }
}
