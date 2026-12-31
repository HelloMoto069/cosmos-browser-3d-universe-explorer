import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Mesh,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three';
import type { Engine } from '../engine/Engine';
import { rotate } from '../engine/core/quatd';
import { normalize, sub, vec3 } from '../engine/core/vec3d';
import { SOLAR_SYSTEM } from '../engine/sim/bodyData';
import type { Body } from '../engine/solarSystem';
import { geometryBytes } from './geometryBytes';
import type { ResourceTracker } from './ResourceTracker';
import {
  bodyFragment,
  bodyVertex,
  glowFragment,
  glowVertex,
  ringFragment,
  ringVertex,
  sunFragment,
} from './shaders/body.glsl';
import { isTextureId, textureInfo, type TextureId, type TextureStore } from './TextureStore';
import type { BodyView, FrameView } from './view';

/** On-screen radius, in pixels, at which a body gets its mesh and map. */
const SHOW_AT = 1.2;
const RELEASE_AT = 0.8;
/** Seconds a map is kept after its body becomes tiny. */
const KEEP_SECONDS = 6;
/** Bodies without a sourced map use a neutral grey. */
const PLACEHOLDER = '#8a8a8a';

export const bodyColor = (id: string): string => (isTextureId(id) ? textureInfo(id).color : PLACEHOLDER);

interface Item {
  body: Body;
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  maps: { uniform: string; id: TextureId; flag: string }[];
  smallFor: number;
}

const NORTH = { x: 0, y: 1, z: 0 };

export class BodiesView {
  private readonly items: Item[];
  private readonly coarse: SphereGeometry;
  private readonly fine: SphereGeometry;
  private readonly rings: Mesh<RingGeometry, ShaderMaterial>;
  private readonly glow: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly textures: TextureStore;
  private readonly maxWidth: number;
  private readonly toSun = vec3();
  private readonly pole = vec3();

  constructor(scene: Scene, bodies: Body[], textures: TextureStore, resources: ResourceTracker, maxWidth: number) {
    const own = <T extends BufferGeometry>(g: T): T => resources.add(g, geometryBytes(g));
    this.textures = textures;
    this.maxWidth = maxWidth;
    this.coarse = own(new SphereGeometry(1, 48, 24));
    this.fine = own(new SphereGeometry(1, 256, 128));
    const { innerKm, outerKm, mapInnerKm, mapOuterKm } = SOLAR_SYSTEM.rings;
    const span = new Vector2(mapInnerKm * 1e3, mapOuterKm * 1e3);

    this.items = bodies.map((body) => {
      const { x, y, z } = body.radii;
      const maps: Item['maps'] = isTextureId(body.id) ? [{ uniform: 'uMap', id: body.id, flag: 'uHasMap' }] : [];
      if (body.id === 'earth') {
        maps.push({ uniform: 'uNight', id: 'earth_night', flag: 'uHasExtras' });
        maps.push({ uniform: 'uClouds', id: 'earth_clouds', flag: 'uHasExtras' });
      }
      if (body.id === 'saturn') maps.push({ uniform: 'uRing', id: 'saturn_ring', flag: 'uHasRing' });
      const uniforms: ShaderMaterial['uniforms'] = {
        uColor: { value: new Color(bodyColor(body.id)) },
        uSunDir: { value: new Vector3(1, 0, 0) },
        uFlatten: { value: new Vector3(body.radius / x, body.radius / y, body.radius / z) },
        uRingNormal: { value: new Vector3(0, 1, 0) },
        uRingSpan: { value: span },
      };
      for (const m of maps) {
        uniforms[m.uniform] = { value: textures.blank };
        uniforms[m.flag] = { value: 0 };
      }
      uniforms.uMap ??= { value: textures.blank };
      uniforms.uHasMap ??= { value: 0 };
      const defines: Record<string, string> = {};
      if (body.id === 'earth') defines.EARTH = '';
      if (body.id === 'saturn') defines.RINGED = '';
      const material = resources.add(
        new ShaderMaterial({
          vertexShader: bodyVertex,
          fragmentShader: body.kind === 'star' ? sunFragment : bodyFragment,
          uniforms,
          defines,
        }),
      );
      const mesh = new Mesh<BufferGeometry, ShaderMaterial>(this.coarse, material);
      mesh.scale.set(x, y, z);
      mesh.visible = false;
      scene.add(mesh);
      return { body, mesh, maps, smallFor: Infinity };
    });

    const ringGeometry = own(new RingGeometry(innerKm * 1e3, outerKm * 1e3, 256, 1));
    // RingGeometry faces +Z. The planet's pole is +Y.
    ringGeometry.rotateX(-Math.PI / 2);
    const saturn = bodies.find((b) => b.id === 'saturn')!;
    this.rings = new Mesh(
      ringGeometry,
      resources.add(
        new ShaderMaterial({
          vertexShader: ringVertex,
          fragmentShader: ringFragment,
          uniforms: {
            uRing: { value: textures.blank },
            uHasMap: { value: 0 },
            uSunDir: { value: new Vector3(1, 0, 0) },
            uRingNormal: { value: new Vector3(0, 1, 0) },
            uRingSpan: { value: span },
            uPlanet: { value: new Vector2(saturn.radii.x, saturn.radii.x / saturn.radii.y) },
          },
          side: DoubleSide,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    this.rings.visible = false;
    scene.add(this.rings);

    this.glow = new Mesh(
      own(new PlaneGeometry(2, 2)),
      resources.add(
        new ShaderMaterial({
          vertexShader: glowVertex,
          fragmentShader: glowFragment,
          uniforms: { uSize: { value: 1 }, uDisc: { value: 0.1 } },
          blending: AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    this.glow.frustumCulled = false;
    scene.add(this.glow);
  }

  update(engine: Engine, view: FrameView, seconds: number): void {
    const sun = view.bodies.find((v) => v.body.kind === 'star')!;
    this.items.forEach((item, i) => this.place(item, view.bodies[i]!, sun, seconds, engine));
    this.placeGlow(sun, view);
  }

  private place(item: Item, v: BodyView, sun: BodyView, seconds: number, engine: Engine): void {
    const { body, mesh } = item;
    const size = (v.pixelRadius * body.viewRadius) / body.radius;
    item.smallFor = size > RELEASE_AT ? 0 : item.smallFor + seconds;
    // The next stop on a journey starts loading straight away.
    const wanted = size > SHOW_AT || (engine.targetId === body.id && item.smallFor < KEEP_SECONDS);
    mesh.visible = size > SHOW_AT;
    if (wanted || engine.targetId === body.id) this.applyMaps(item, v.pixelRadius);
    else if (item.smallFor > KEEP_SECONDS) this.releaseMaps(item);
    if (body.id === 'saturn') this.rings.visible = mesh.visible;
    if (!mesh.visible) return;

    mesh.geometry = v.pixelRadius > 60 ? this.fine : this.coarse;
    mesh.position.set(v.relative.x, v.relative.y, v.relative.z);
    const q = body.orientation;
    mesh.quaternion.set(q.x, q.y, q.z, q.w);
    const { uniforms } = mesh.material;
    const s = normalize(this.toSun, sub(this.toSun, sun.relative, v.relative));
    (uniforms.uSunDir!.value as Vector3).set(s.x, s.y, s.z);
    if (body.id !== 'saturn') return;

    const n = rotate(this.pole, q, NORTH);
    (uniforms.uRingNormal!.value as Vector3).set(n.x, n.y, n.z);
    const ring = this.rings.material.uniforms;
    this.rings.position.copy(mesh.position);
    this.rings.quaternion.copy(mesh.quaternion);
    (ring.uSunDir!.value as Vector3).set(s.x, s.y, s.z);
    (ring.uRingNormal!.value as Vector3).set(n.x, n.y, n.z);
    ring.uRing!.value = uniforms.uRing!.value;
    ring.uHasMap!.value = uniforms.uHasRing!.value;
  }

  private applyMaps(item: Item, pixelRadius: number): void {
    const width = pixelRadius > 260 ? this.maxWidth : 2048;
    const { uniforms } = item.mesh.material;
    const loaded = item.maps.map((m) => this.textures.request(m.id, width));
    item.maps.forEach((m, i) => {
      uniforms[m.uniform]!.value = loaded[i] ?? this.textures.blank;
      // Maps sharing a flag appear together.
      uniforms[m.flag]!.value = item.maps.every((o, k) => o.flag !== m.flag || loaded[k]) ? 1 : 0;
    });
  }

  private releaseMaps(item: Item): void {
    const { uniforms } = item.mesh.material;
    for (const m of item.maps) {
      this.textures.release(m.id);
      uniforms[m.uniform]!.value = this.textures.blank;
      uniforms[m.flag]!.value = 0;
    }
    if (item.body.id === 'saturn') this.rings.material.uniforms.uRing!.value = this.textures.blank;
  }

  private placeGlow(sun: BodyView, view: FrameView): void {
    // Never smaller than a few pixels, so the Sun stays the brightest thing from any planet.
    const radius = Math.max(sun.body.radius * 4.5, (26 / view.focal) * sun.distance);
    const { uniforms } = this.glow.material;
    this.glow.position.set(sun.relative.x, sun.relative.y, sun.relative.z);
    uniforms.uSize!.value = radius;
    uniforms.uDisc!.value = Math.min(0.9, sun.body.radius / radius);
  }
}
