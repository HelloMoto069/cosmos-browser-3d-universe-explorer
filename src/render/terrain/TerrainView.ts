import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix3,
  Mesh,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type DataTexture,
  type Scene,
} from 'three';
import type { Engine } from '../../engine/Engine';
import { cameraRelative } from '../../engine/core/floatingOrigin';
import { relativeOrientation } from '../../engine/core/frames';
import { quat, rotate } from '../../engine/core/quatd';
import { length, vec3, type Vec3d } from '../../engine/core/vec3d';
import { edgeVertex } from '../../engine/terrain/patch';
import type { PatchNode } from '../../engine/terrain/quadtree';
import { CELLS, type TerrainStreamer } from '../../engine/terrain/terrainStreamer';
import { ResourceTracker } from '../ResourceTracker';
import { skyVertex } from '../shaders/air.glsl';
import { cloudFragment, terrainFragment, terrainVertex } from '../shaders/terrain.glsl';
import { isTextureId, type TextureStore } from '../TextureStore';
import { smoothstep } from '../view';
import type { Look } from './look';
import type { Sky } from './Sky';

const ORIGIN = vec3();

/** Triangles for a patch and its skirts. The same for every patch. */
function patchIndex(): Uint16Array {
  const w = CELLS + 1;
  const list: number[] = [];
  for (let j = 0; j < CELLS; j++)
    for (let i = 0; i < CELLS; i++) {
      const a = j * w + i;
      // The diagonal follows the direction in which odd corners are averaged.
      list.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
    }
  for (let e = 0; e < 4; e++)
    for (let i = 0; i < CELLS; i++) {
      const [a, b] = [edgeVertex(CELLS, e, i), edgeVertex(CELLS, e, i + 1)];
      const [c, d] = [w * w + e * w + i, w * w + e * w + i + 1];
      // Seen from both sides.
      list.push(a, b, d, a, d, c, a, d, b, a, c, d);
    }
  return new Uint16Array(list);
}

function rimFlags(): Uint8Array {
  const w = CELLS + 1;
  const flags = new Uint8Array((w * w + 4 * w) * 4);
  for (let e = 0; e < 4; e++)
    for (let i = 0; i < w; i++) {
      flags[edgeVertex(CELLS, e, i) * 4 + e] = 255;
      flags[(w * w + e * w + i) * 4 + e] = 255;
    }
  return flags;
}

export interface TerrainOptions {
  look: Look;
  sky: Sky | null;
  star: readonly [number, number, number];
  color: string;
  detail: 'low' | 'high';
  noise: DataTexture;
}

/** Draws the loaded ground of one world, with its water and clouds. */
export class TerrainView {
  readonly terrain: TerrainStreamer;
  private readonly scene: Scene;
  private readonly resources = new ResourceTracker();
  private readonly meshes = new Map<number, Mesh<BufferGeometry, ShaderMaterial>>();
  private readonly shown = new Set<number>();
  private readonly index = new BufferAttribute(patchIndex(), 1);
  private readonly rim = new BufferAttribute(rimFlags(), 4, true);
  private readonly material: ShaderMaterial;
  private readonly clouds: Mesh<SphereGeometry, ShaderMaterial> | null;
  private readonly center = vec3();
  private readonly turn = quat();
  private readonly at = vec3();
  private risen = 0;
  private seconds = 0;
  private readonly unshared: ShaderMaterial['uniforms'];
  /** Colour and strength of the light. May be changed. */
  get light(): Vector3 {
    return this.unshared.uStar!.value as Vector3;
  }

  constructor(scene: Scene, terrain: TerrainStreamer, blank: ShaderMaterial['uniforms'][string]['value'], options: TerrainOptions) {
    this.scene = scene;
    this.terrain = terrain;
    const { world, host } = terrain.ground;
    const { look, sky, star, detail, noise } = options;
    const { spec, air, ground } = world;
    const clouds = air?.clouds ?? null;
    const defines: Record<string, string | number> = { AIR_STEPS: detail === 'high' ? 6 : 3 };
    if (sky) defines.AIR = '';
    if (spec.sea !== null) defines.SEA = '';
    if (host.id === 'earth') defines.EARTH = '';
    if (ground !== 'made') defines.MAPPED = '';
    if (clouds && clouds.source !== 'deck') defines.CLOUDS = '';
    if (clouds?.source === 'deck') defines.DECK = '';
    if (detail === 'low') defines.LOW = '';
    this.unshared = {
      ...look,
      ...sky?.model.uniforms,
      uNoise: { value: noise },
      uMap: { value: blank },
      uNight: { value: blank },
      uClouds: { value: blank },
      uHasMap: { value: 0 },
      uHasExtras: { value: 0 },
      uColor: { value: new Color(options.color) },
      uSunDir: { value: new Vector3() },
      uStar: { value: new Vector3(...star) },
      uRadii: { value: new Vector3(...spec.radii) },
      uTurn: { value: new Matrix3() },
      uSeconds: { value: 0 },
      uRise: { value: 0 },
      uFocal: { value: 900 },
      uRough: { value: 0.65 },
      uCloudShade: { value: (clouds?.height ?? 0) / spec.radius },
      uForwardF: { value: new Vector3() },
      uCloudHeight: { value: clouds?.height ?? 0 },
      uCenter: { value: new Vector3() },
      uBlock: { value: new Vector3() },
      uBlockSize: { value: 1 },
      uMorphUnit: { value: 1 },
      uMorphRange: { value: new Vector2() },
      uFloor: { value: 0 },
      uEdges: { value: new Vector4() },
    };
    this.material = this.resources.add(
      new ShaderMaterial({ vertexShader: terrainVertex, fragmentShader: terrainFragment, uniforms: this.unshared, defines }),
    );
    this.clouds = null;
    if (clouds && sky) {
      this.clouds = new Mesh(
        this.resources.add(new SphereGeometry(1, 64, 32), 64 * 32 * 60),
        this.resources.add(
          new ShaderMaterial({
            vertexShader: skyVertex,
            fragmentShader: cloudFragment,
            uniforms: this.unshared,
            defines: { ...defines, AIR_STEPS: detail === 'high' ? 5 : 3 },
            side: BackSide,
            transparent: true,
            depthWrite: false,
          }),
        ),
      );
      this.clouds.scale.setScalar((spec.radius + clouds.height) * 1.03);
      this.clouds.renderOrder = 6;
      this.clouds.frustumCulled = false;
      scene.add(this.clouds);
    }
    terrain.onDrop = (node) => this.drop(node.id);
  }

  get bytes(): number {
    return this.resources.bytes;
  }

  /** `toSun` is a unit direction along the camera frame's axes. */
  update(engine: Engine, textures: TextureStore | null, toSun: Vec3d, focal: number, seconds: number): void {
    const { terrain, unshared: u, center, turn, at } = this;
    const { ground, detail, drawn } = terrain;
    const { camera } = engine;
    const { spec } = ground.world;
    this.seconds += seconds;
    cameraRelative(center, ground.frame, ORIGIN, camera.frame, camera.position);
    relativeOrientation(turn, ground.frame, camera.frame);
    // Real shapes grow out of the smooth ball seen from afar.
    this.risen = Math.min(1, this.risen + (terrain.ready ? seconds / 1.2 : 0));
    const away = length(center) / spec.radius;
    u.uRise!.value = smoothstep(0, 1, this.risen) * smoothstep(3.1, 2.5, away);
    u.uSeconds!.value = this.seconds % 4096;
    u.uFocal!.value = focal;
    (u.uSunDir!.value as Vector3).set(toSun.x, toSun.y, toSun.z);
    const axes = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)].map((v) => rotate(v, turn, v)) as [Vec3d, Vec3d, Vec3d];
    const [x, y, z] = axes;
    (u.uTurn!.value as Matrix3).set(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z);
    const f = rotate(vec3(), camera.orientation, vec3(0, 0, -1));
    (u.uForwardF!.value as Vector3).set(f.x, f.y, f.z);
    if (textures) this.applyMaps(textures);

    this.shown.clear();
    const reach = detail.reach * terrain.quality;
    for (const d of drawn) {
      const { data, id, side } = d.node;
      const mesh = this.meshes.get(id) ?? this.make(d.node);
      this.shown.add(id);
      mesh.visible = true;
      // Worked out in 64 bits. Taking the centre from the camera first would lose centimetres.
      const near = camera.frame === ground.frame;
      if (near) {
        const { position: p } = camera;
        mesh.position.set(data.center.x - p.x, data.center.y - p.y, data.center.z - p.z);
      } else {
        rotate(at, turn, data.center);
        mesh.position.set(at.x + center.x, at.y + center.y, at.z + center.z);
      }
      mesh.quaternion.set(turn.x, turn.y, turn.z, turn.w);
      mesh.userData.drawn = d;
      mesh.userData.range = [side * reach * 1.45, side * reach * 1.95];
    }
    for (const [id, mesh] of this.meshes) if (!this.shown.has(id)) mesh.visible = false;
    if (this.clouds) {
      this.clouds.visible = terrain.ready;
      this.clouds.position.set(center.x, center.y, center.z);
    }
  }

  private applyMaps(textures: TextureStore): void {
    const { unshared: u, terrain } = this;
    const { id } = terrain.ground.host;
    if (!isTextureId(id)) return;
    const width = terrain.detail.keep > 500 ? 4096 : 2048;
    const map = textures.request(id, width);
    if (terrain.ground.world.air?.clouds?.source === 'deck') {
      u.uClouds!.value = map ?? textures.blank;
      u.uHasExtras!.value = map ? 1 : 0;
      return;
    }
    u.uMap!.value = map ?? textures.blank;
    u.uHasMap!.value = map ? 1 : 0;
    if (id !== 'earth') return;
    const [night, clouds] = [textures.request('earth_night', width), textures.request('earth_clouds', width)];
    u.uNight!.value = night ?? textures.blank;
    u.uClouds!.value = clouds ?? textures.blank;
    u.uHasExtras!.value = night && clouds ? 1 : 0;
  }

  private make(node: PatchNode): Mesh<BufferGeometry, ShaderMaterial> {
    const { data } = node;
    const g = new BufferGeometry();
    const add = (name: string, array: Float32Array | Int16Array | Uint8Array, size: number, normalized = false) => {
      const a = new BufferAttribute(array, size, normalized);
      g.setAttribute(name, a);
      return array.byteLength;
    };
    let bytes = add('position', data.positions, 3);
    bytes += add('morph', data.morph, 4, true);
    bytes += add('normal', data.normals, 4, true);
    bytes += add('coarse', data.coarseNormals, 4, true);
    bytes += add('height', data.heights, 1);
    bytes += add('climate', data.climate, 4, true);
    g.setAttribute('rim', this.rim);
    g.setIndex(this.index);
    g.boundingSphere = new Sphere(new Vector3(), data.reach * 1.05 + data.morphUnit);
    this.resources.add(g, bytes);

    const mesh = new Mesh(g, this.material);
    const { center: c } = data;
    // Large enough for the coarsest pattern on this patch, small enough for 32-bit numbers.
    const block = 2 ** (Math.ceil(Math.log2(node.side)) + 8);
    const own = {
      center: new Vector3(c.x, c.y, c.z),
      block: new Vector3(c.x % block, c.y % block, c.z % block),
    };
    mesh.onBeforeRender = () => {
      const { drawn, range } = mesh.userData as { drawn: { floor: number; edges: number[] }; range: [number, number] };
      const { uniforms: u } = this.material;
      (u.uCenter!.value as Vector3).copy(own.center);
      (u.uBlock!.value as Vector3).copy(own.block);
      u.uBlockSize!.value = block;
      u.uMorphUnit!.value = data.morphUnit;
      (u.uMorphRange!.value as Vector2).set(...range);
      u.uFloor!.value = drawn.floor;
      (u.uEdges!.value as Vector4).fromArray(drawn.edges);
      this.material.uniformsNeedUpdate = true;
    };
    this.scene.add(mesh);
    this.meshes.set(node.id, mesh);
    return mesh;
  }

  private drop(id: number): void {
    const mesh = this.meshes.get(id);
    if (!mesh) return;
    this.scene.remove(mesh);
    // Shared parts stay on the graphics card for the other patches.
    mesh.geometry.deleteAttribute('rim');
    mesh.geometry.setIndex(null);
    this.resources.remove(mesh.geometry);
    this.meshes.delete(id);
  }

  dispose(): void {
    this.terrain.onDrop = () => {};
    // The last one takes the shared parts with it.
    for (const id of [...this.meshes.keys()].slice(1)) this.drop(id);
    for (const mesh of this.meshes.values()) this.scene.remove(mesh);
    this.meshes.clear();
    if (this.clouds) this.scene.remove(this.clouds);
    this.resources.dispose();
  }
}
