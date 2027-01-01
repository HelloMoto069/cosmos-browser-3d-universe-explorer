import {
  Color,
  DoubleSide,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Scene,
} from 'three';
import type { Engine } from '../engine/Engine';
import { multiply, quat, rotate } from '../engine/core/quatd';
import { normalize, sub, vec3 } from '../engine/core/vec3d';
import { SOLAR_SYSTEM } from '../engine/sim/bodyData';
import type { Body } from '../engine/solarSystem';
import type { Rgb } from './light';
import { geometryBytes } from './geometryBytes';
import type { ResourceTracker } from './ResourceTracker';
import {
  bodyFragment,
  bodyVertex,
  ringFragment,
  ringVertex,
  sunFragment,
} from './shaders/body.glsl';
import { StarGlow } from './stars/glow';
import { isTextureId, textureInfo, type TextureId, type TextureStore } from './TextureStore';
import { Sky } from './terrain/Sky';
import { bodyWorld, type World } from '../engine/terrain/surface';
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
  world: World | null;
  sky: Sky | null;
}

/** Colour of a neutron star: made up, a hot bluish white. */
const NEUTRON: Rgb = [0.72, 0.84, 1];

/** On-screen radius, in pixels, at which a world gets its air. */
const AIR_AT = 4;

const NORTH = { x: 0, y: 1, z: 0 };

export class BodiesView {
  private readonly items: Item[];
  private readonly coarse: SphereGeometry;
  private readonly fine: SphereGeometry;
  private readonly rings: Mesh<RingGeometry, ShaderMaterial>;
  private readonly glow: StarGlow;
  private readonly textures: TextureStore;
  private readonly maxWidth: number;
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;
  private readonly detail: 'low' | 'high';
  /** Shared by all materials, so one change reaches every planet. */
  private readonly light = { value: new Vector3(1, 1, 1) };
  private readonly toSun = vec3();
  private readonly turn = quat();
  private readonly pole = vec3();

  constructor(scene: Scene, bodies: Body[], textures: TextureStore, resources: ResourceTracker, maxWidth: number, detail: 'low' | 'high') {
    this.scene = scene;
    this.resources = resources;
    this.detail = detail;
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
        uSunLight: this.light,
        uFlatten: { value: new Vector3(body.radius / x, body.radius / y, body.radius / z) },
        uRingNormal: { value: new Vector3(0, 1, 0) },
        uRingSpan: { value: span },
        uLift: { value: new Vector3(0.3, 0.2, 0.09) },
        uLimb: { value: new Vector3(0.45, 0.62, 0.8) },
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
      return { body, mesh, maps, smallFor: Infinity, world: null, sky: null };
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
            uSunLight: this.light,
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

    this.glow = new StarGlow(resources);
    scene.add(this.glow.mesh);
  }

  /** `light` is what falls on the planets. */
  update(engine: Engine, view: FrameView, seconds: number, light: Rgb): void {
    this.light.value.set(...light);
    for (const item of this.items) item.sky?.model.setLight(light);
    const sun = view.bodies.find((v) => v.body.kind === 'star')!;
    this.items.forEach((item, i) => this.place(item, view.bodies[i]!, sun, seconds, engine));
    this.glow.place(sun.relative, sun.distance, sun.body.radius, view.focal);
    this.dressSun(engine);
  }

  /** Shows what stands in for the Sun in the sandbox. A black hole is drawn elsewhere. */
  private dressSun(engine: Engine): void {
    const { mesh, body } = this.items.find((i) => i.body.kind === 'star')!;
    const stand = engine.solar?.sandbox?.stand;
    const u = mesh.material.uniforms;
    mesh.scale.set(body.radii.x, body.radii.y, body.radii.z);
    (u.uLift!.value as Vector3).set(0.3, 0.2, 0.09);
    (u.uColor!.value as Color).set(bodyColor(body.id));
    this.glow.tint = [1, 0.82, 0.58];
    if (!stand) return;
    const color = stand.light?.color ?? NEUTRON;
    (u.uColor!.value as Color).setRGB(...color);
    u.uHasMap!.value = 0;
    (u.uLift!.value as Vector3).set(0.05, 0.05, 0.05);
    this.glow.tint = color;
    const shines = stand.kind === 'star' || stand.kind === 'neutronStar';
    mesh.visible &&= shines;
    this.glow.mesh.visible &&= shines;
  }

  private place(item: Item, v: BodyView, sun: BodyView, seconds: number, engine: Engine): void {
    const { body, mesh } = item;
    const size = (v.pixelRadius * body.viewRadius) / body.radius;
    item.smallFor = size > RELEASE_AT ? 0 : item.smallFor + seconds;
    // The next stop on a journey starts loading straight away.
    const wanted = size > SHOW_AT || (engine.targetId === body.id && item.smallFor < KEEP_SECONDS);
    const ground = engine.ground?.host === body && engine.terrain?.ready;
    mesh.visible = size > SHOW_AT;
    if (wanted || engine.targetId === body.id) this.applyMaps(item, v.pixelRadius);
    else if (item.smallFor > KEEP_SECONDS) this.releaseMaps(item);
    if (body.id === 'saturn') this.rings.visible = mesh.visible;
    if (!mesh.visible) {
      item.sky?.hide();
      return;
    }

    mesh.geometry = v.pixelRadius > 60 ? this.fine : this.coarse;
    mesh.position.set(v.relative.x, v.relative.y, v.relative.z);
    const q = engine.axesOf(this.turn, body.frame);
    multiply(q, q, body.orientation);
    mesh.quaternion.set(q.x, q.y, q.z, q.w);
    const { uniforms } = mesh.material;
    const s = normalize(this.toSun, sub(this.toSun, sun.relative, v.relative));
    (uniforms.uSunDir!.value as Vector3).set(s.x, s.y, s.z);
    if (v.pixelRadius > AIR_AT) this.giveAir(item, engine);
    item.sky?.update(v.relative, rotate(this.pole, q, NORTH), s, [body.radii.x, body.radii.y, body.radii.z], engine.solar?.sandbox && !engine.solar.sandbox.stand.light ? 0 : sun.body.radius / sun.distance);
    // The real ground has taken over.
    if (ground) mesh.visible = false;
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

  /** The air of a body, once it has been close enough to need it. */
  sky(id: string): Sky | null {
    return this.items.find((i) => i.body.id === id)?.sky ?? null;
  }

  private giveAir(item: Item, engine: Engine): void {
    const { body, mesh } = item;
    if (item.sky || item.world) return;
    item.world = bodyWorld(body, engine.seed);
    const air = item.world?.air;
    if (!air) return;
    item.sky = new Sky(this.scene, this.resources, air, body.radius, [1, 1, 1], this.detail);
    const deck = air.clouds?.source === 'deck' ? air.clouds.height : 0;
    mesh.scale.addScalar(deck);
    const { material } = mesh;
    Object.assign(material.uniforms, item.sky.model.uniforms, { uBase: { value: deck } });
    material.defines = { ...material.defines, AIR: '', AIR_STEPS: this.detail === 'high' ? 7 : 4 };
    material.needsUpdate = true;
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
}
