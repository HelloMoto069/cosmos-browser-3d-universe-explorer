import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  BufferAttribute,
  Mesh,
  ShaderMaterial,
  type Scene,
} from 'three';
import type { DeepSpace, Galaxy } from '../../engine/deepSpace';
import { MEGAPARSEC, PARSEC } from '../../engine/core/units';
import { rotate, type Quatd } from '../../engine/core/quatd';
import { vec3, type Vec3d } from '../../engine/core/vec3d';
import { TURN_AT_SUN } from '../../engine/sim/galaxyTurn';
import { FIELD_REACH, type GalaxyEntry } from '../../engine/procgen/galaxyField';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { spriteFragment, spriteVertex } from '../shaders/galaxy.glsl';

const KINDS = { spiral: 0, lenticular: 1, elliptical: 2 } as const;
/** A galaxy's drawn radius, in megaparsecs. */
const RADIUS = (16_000 * PARSEC) / MEGAPARSEC;

type Sprites = Mesh<InstancedBufferGeometry, ShaderMaterial>;

/** All other galaxies in one draw call, and the Milky Way in another. */
export class GalaxySprites {
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;
  private others: Sprites | null = null;
  private readonly home: Sprites;
  private readonly offset = vec3();
  private entries: GalaxyEntry[] = [];
  private dimmed = -1;

  constructor(scene: Scene, resources: ResourceTracker, home: Galaxy) {
    this.scene = scene;
    this.resources = resources;
    const { spec } = home.model;
    this.home = this.make([{ key: spec.key, seed: 0.4, position: { x: 0, y: 0, z: 0 }, kind: 'spiral', size: 1, axes: spec.axes, magnitude: 0 }], 0);
  }

  /**
   * `eye` is the camera in megaparsecs from the Milky Way, along the universe's axes, which `axes` turns
   * to the camera frame's. `strength` is how much of the current
   * galaxy its full glow already shows. `fade` hides the others, whose places are made up, from
   * inside the Milky Way.
   */
  update(deep: DeepSpace, eye: Vec3d, axes: Quatd, focal: number, strength: number, fade: number): void {
    if (this.entries !== deep.field) {
      this.entries = deep.field;
      if (this.others) this.drop(this.others);
      this.others = this.entries.length > 0 ? this.make(this.entries, FIELD_REACH) : null;
      this.dimmed = -1;
    }
    const isHome = deep.current === deep.milkyWay;
    const place = (s: Sprites, f: number) => this.place(s, eye, axes, focal, f, TURN_AT_SUN * deep.years);
    place(this.home, 1);
    this.home.visible = true;
    this.weigh(this.home, 0, isHome ? 1 - strength : 1);
    if (!this.others) return;
    this.others.visible = fade > 0.01;
    place(this.others, fade);
    const { key } = deep.current.model.spec;
    const at = isHome ? -1 : this.entries.findIndex((e) => e.key === key);
    if (this.dimmed !== at && this.dimmed >= 0) this.weigh(this.others, this.dimmed, 1);
    if (at >= 0) this.weigh(this.others, at, 1 - strength);
    this.dimmed = at;
  }

  private place(sprites: Sprites, eye: Vec3d, axes: Quatd, focal: number, fade: number, turn: number): void {
    const p = rotate(this.offset, axes, eye);
    sprites.position.set(-p.x, -p.y, -p.z);
    sprites.quaternion.set(axes.x, axes.y, axes.z, axes.w);
    sprites.material.uniforms.uTurn!.value = turn;
    sprites.material.uniforms.uFocal!.value = focal;
    sprites.material.uniforms.uFade!.value = fade;
  }

  private weigh(sprites: Sprites, index: number, value: number): void {
    const shape = sprites.geometry.getAttribute('shape') as InstancedBufferAttribute;
    const rounded = Math.fround(value);
    if (shape.getW(index) === rounded) return;
    shape.setW(index, rounded);
    shape.addUpdateRange(index * 4, 4);
    shape.onUploadCallback = () => shape.clearUpdateRanges();
    shape.needsUpdate = true;
  }

  private make(entries: GalaxyEntry[], reach: number): Sprites {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const center = new Float32Array(entries.length * 3);
    const pole = new Float32Array(entries.length * 3);
    const shape = new Float32Array(entries.length * 4);
    entries.forEach((e, i) => {
      center.set([e.position.x, e.position.y, e.position.z], i * 3);
      pole.set(e.axes.slice(6, 9), i * 3);
      shape.set([RADIUS * e.size, KINDS[e.kind], (e.seed % 1000) / 1000 || 0.4, 1], i * 4);
    });
    geometry.setAttribute('center', new InstancedBufferAttribute(center, 3));
    geometry.setAttribute('pole', new InstancedBufferAttribute(pole, 3));
    geometry.setAttribute('shape', new InstancedBufferAttribute(shape, 4));
    geometry.instanceCount = entries.length;
    this.resources.add(geometry, geometryBytes(geometry));
    const material = this.resources.add(
      new ShaderMaterial({
        vertexShader: spriteVertex,
        fragmentShader: spriteFragment,
        uniforms: { uFocal: { value: 1 }, uFade: { value: 1 }, uReach: { value: reach }, uTurn: { value: 0 }, uUnit: { value: RADIUS } },
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    this.scene.add(mesh);
    return mesh;
  }

  private drop(sprites: Sprites): void {
    this.scene.remove(sprites);
    this.resources.remove(sprites.geometry);
    this.resources.remove(sprites.material);
  }
}
