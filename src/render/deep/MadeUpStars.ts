import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, type Scene } from 'three';
import type { DeepSpace, MadeUpStar } from '../../engine/deepSpace';
import { rotate, type Quatd } from '../../engine/core/quatd';
import { set, vec3, type Vec3d } from '../../engine/core/vec3d';
import { BANDS, type BandStars } from '../../engine/procgen/starCells';
import { estimateStar } from '../../engine/stars/starPhysics';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { starFieldFragment, starFieldVertex } from '../shaders/starField.glsl';

const HIDDEN = 99;
const NEAR_SLOTS = 8;
const FADE_SECONDS = 0.7;

type Cloud = Points<BufferGeometry, ShaderMaterial>;

interface Band {
  cloud: Cloud;
  stars: BandStars | null;
  hidden: number[];
  /** 0..1 as a band first appears. */
  fade: number;
}

const tints = new Map<number, [number, number, number]>();
/** Colours repeat, so they are worked out once per small step of brightness and colour. */
function tintOf(magnitude: number, colorIndex: number): [number, number, number] {
  const key = Math.round(magnitude * 2) * 1000 + Math.round(colorIndex * 25);
  let tint = tints.get(key);
  if (!tint) tints.set(key, (tint = estimateStar(magnitude, colorIndex, '').color));
  return tint;
}

/** Made-up stars as points, one draw call per band of brightness. */
export class MadeUpStars {
  private readonly bands: Band[];
  private readonly near: Cloud;
  private readonly offset = vec3();
  private readonly scene: Scene;
  private readonly resources: ResourceTracker;

  constructor(scene: Scene, resources: ResourceTracker) {
    this.scene = scene;
    this.resources = resources;
    this.bands = Array.from({ length: BANDS }, () => ({ cloud: this.make(null), stars: null, hidden: [], fade: 0 }));
    this.near = this.make(NEAR_SLOTS);
  }

  /** `eye` is the camera in parsecs from the current galaxy's centre, and `axes` turns the galaxy's axes to the camera frame's; `at` gives a loaded star's place from it. */
  update(deep: DeepSpace, eye: Vec3d, axes: Quatd, at: (star: MadeUpStar) => Vec3d, limit: number, pixelRatio: number, seconds: number): void {
    const loaded = [...deep.systems.values()].flatMap((s) => s.stars);
    this.bands.forEach((band, i) => {
      const stars = deep.streamer.bands[i]!;
      if (band.stars !== stars) this.fill(band, stars);
      band.cloud.visible = stars !== null && stars.count > 0;
      if (!stars) {
        band.fade = 0;
        return;
      }
      band.fade = Math.min(1, band.fade + seconds / FADE_SECONDS);
      const { anchor } = stars;
      const p = rotate(this.offset, axes, set(this.offset, anchor.x - eye.x, anchor.y - eye.y, anchor.z - eye.z));
      band.cloud.position.set(p.x, p.y, p.z);
      band.cloud.quaternion.set(axes.x, axes.y, axes.z, axes.w);
      this.tune(band.cloud, limit, pixelRatio, band.fade);
      this.hide(band, loaded);
    });

    const { position, magnitude, tint } = this.near.geometry.attributes as Record<string, BufferAttribute>;
    const shown = loaded.slice(0, NEAR_SLOTS);
    shown.forEach((star, i) => {
      const p = at(star);
      position!.setXYZ(i, p.x, p.y, p.z);
      magnitude!.setX(i, star.magnitude);
      const [r, g, b] = star.estimate.color;
      tint!.setXYZ(i, r, g, b);
    });
    for (const a of [position!, magnitude!, tint!]) a.needsUpdate = true;
    this.near.geometry.setDrawRange(0, shown.length);
    this.near.visible = shown.length > 0;
    this.tune(this.near, limit, pixelRatio, 1);
  }

  private tune(cloud: Cloud, limit: number, pixelRatio: number, fade: number): void {
    const { uniforms } = cloud.material;
    uniforms.uLimit!.value = limit;
    uniforms.uPixelRatio!.value = pixelRatio;
    uniforms.uFade!.value = fade;
  }

  private make(slots: number | null): Cloud {
    const geometry = slots === null ? new BufferGeometry() : this.geometry(new Float32Array(slots * 3), new Float32Array(slots), new Uint8Array(slots * 3));
    const material = this.resources.add(
      new ShaderMaterial({
        vertexShader: starFieldVertex,
        fragmentShader: starFieldFragment,
        uniforms: { uPixelRatio: { value: 1 }, uLimit: { value: 6.5 }, uFade: { value: 1 } },
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    const cloud = new Points(geometry, material);
    cloud.frustumCulled = false;
    cloud.visible = false;
    this.scene.add(cloud);
    return cloud;
  }

  private geometry(positions: Float32Array<ArrayBuffer>, magnitude: Float32Array<ArrayBuffer>, tint: Uint8Array<ArrayBuffer>): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('magnitude', new BufferAttribute(magnitude, 1));
    geometry.setAttribute('tint', new BufferAttribute(tint, 3, true));
    return this.resources.add(geometry, geometryBytes(geometry));
  }

  /** Swaps in newly made stars and frees the old ones. */
  private fill(band: Band, stars: BandStars | null): void {
    this.resources.remove(band.cloud.geometry);
    band.stars = stars;
    band.hidden = [];
    if (!stars) {
      band.cloud.geometry = new BufferGeometry();
      return;
    }
    const tint = new Uint8Array(stars.count * 3);
    for (let i = 0; i < stars.count; i++) {
      const [r, g, b] = tintOf(stars.magnitude[i]!, stars.colorIndex[i]!);
      tint[i * 3] = r * 255;
      tint[i * 3 + 1] = g * 255;
      tint[i * 3 + 2] = b * 255;
    }
    // A copy, because loaded stars are blanked out in it.
    band.cloud.geometry = this.geometry(stars.positions, stars.magnitude.slice(), tint);
  }

  /** Leaves loaded stars out of the band. They are drawn from exact positions instead. */
  private hide(band: Band, loaded: MadeUpStar[]): void {
    const stars = band.stars!;
    const wanted: number[] = [];
    for (const star of loaded) {
      const [b, depth, x, y, z, index] = star.id.slice(star.id.indexOf('/') + 1).split('.').map(Number) as number[];
      if (b !== stars.band) continue;
      const c = stars.cells;
      for (let cell = 0; cell < c.length / 4; cell++) {
        const k = cell * 4;
        if (c[k] !== depth || c[k + 1] !== x || c[k + 2] !== y || c[k + 3] !== z) continue;
        for (let i = 0; i < stars.count; i++) if (stars.ids[i * 2] === cell && stars.ids[i * 2 + 1] === index) wanted.push(i);
        break;
      }
    }
    if (wanted.length === band.hidden.length && wanted.every((v, i) => v === band.hidden[i])) return;
    const attribute = band.cloud.geometry.getAttribute('magnitude') as BufferAttribute;
    for (const i of band.hidden) attribute.setX(i, stars.magnitude[i]!);
    for (const i of wanted) attribute.setX(i, HIDDEN);
    band.hidden = wanted;
    attribute.needsUpdate = true;
  }
}
