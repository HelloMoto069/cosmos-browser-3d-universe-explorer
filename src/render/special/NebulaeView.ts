import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Data3DTexture,
  Matrix3,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Engine } from '../../engine/Engine';
import { hashInts, hashString, SeedPurpose } from '../../engine/core/hash';
import { multiply, quat, rotateInverse, type Quatd } from '../../engine/core/quatd';
import { Rng } from '../../engine/core/rng';
import { PARSEC } from '../../engine/core/units';
import { addScaled, cross, dot, length, normalize, scale, vec3, type Vec3d } from '../../engine/core/vec3d';
import type { NebulaShape, Special } from '../../engine/special/specialObjects';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { screenVertex } from '../shaders/galaxy.glsl';
import { nebulaFragment, sheetFragment, sheetVertex } from '../shaders/nebula.glsl';
import { smoothstep, type FrameView } from '../view';

const SHAPES: Record<NebulaShape, number> = { cloud: 0, shell: 1, remnant: 2 };
/** On-screen radius in pixels at which a nebula is drawn at all, and at which it gets its own fine picture. */
const SHOW_AT = 1.5;
const FINE_AT = 40;
/** Closer than this many radii it surrounds the camera, and fills the screen instead of a sheet. */
const AROUND = 1.6;
const SMALL = 128;
/** A fine picture is drawn in this many strips each way, one part per frame. */
const TILES = 5;

/** Where a picture was drawn from, and what part of the sky it covers. */
interface Pose {
  /** In the nebula's own unit ball. */
  eye: Vec3d;
  /** Picture axes to the galaxy's axes. */
  facing: Quatd;
  span: [number, number];
}

interface Picture {
  target: WebGLRenderTarget;
  pose: Pose | null;
}

interface Item {
  special: Special;
  march: { rough: ShaderMaterial; fine: ShaderMaterial };
  /** Galaxy axes to unit ball. */
  toBall: Matrix3;
  small: Picture;
  sheet: Mesh<PlaneGeometry, ShaderMaterial>;
  pixels: number;
  around: boolean;
  /** Galaxy axes, parsecs, from the nebula to the camera. */
  offset: Vec3d;
}

/**
 * Nebulae as soft gas. The one that looks largest is drawn afresh while the camera moves, and
 * sharply once it rests. The others keep a small picture, redrawn when seen from a new side.
 */
export class NebulaeView {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly painter: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly items: Item[];
  private rough: Picture | null = null;
  private fine: Picture | null = null;
  private fineSheet: Mesh<PlaneGeometry, ShaderMaterial>;
  private main: Item | null = null;
  private tile = -1;
  private shown = 0;
  private readonly resources: ResourceTracker;
  private readonly detail: 'low' | 'high';
  private readonly axes = quat();

  constructor(background: Scene, specials: Special[], seed: number, resources: ResourceTracker, detail: 'low' | 'high') {
    this.resources = resources;
    this.detail = detail;
    const triangle = new BufferGeometry();
    triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    resources.add(triangle, geometryBytes(triangle));
    const plane = new PlaneGeometry(2, 2);
    resources.add(plane, geometryBytes(plane));
    const sheet = (order: number) => {
      const mesh = new Mesh(
        plane,
        resources.add(
          new ShaderMaterial({
            vertexShader: sheetVertex,
            fragmentShader: sheetFragment,
            uniforms: { uPicture: { value: null }, uFade: { value: 1 } },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: CustomBlending,
            blendEquation: AddEquation,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
          }),
        ),
      );
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = order;
      background.add(mesh);
      return mesh;
    };

    this.items = specials
      .filter((s) => s.data.kind === 'nebula')
      .map((special): Item => {
        const data = special.data as Extract<Special['data'], { kind: 'nebula' }>;
        const rng = new Rng(hashInts(seed, hashString(data.id), SeedPurpose.Nebulae));
        const uniforms = {
          uClouds: { value: null },
          uEye: { value: new Vector3() },
          uTurn: { value: new Matrix3() },
          uSpan: { value: new Vector2() },
          uSeed: { value: new Vector3(rng.next(), rng.next(), rng.next()) },
          uHeart: { value: new Vector3(rng.range(-0.2, 0.2), rng.range(-0.2, 0.2), rng.range(-0.2, 0.2)) },
          uAxis: { value: new Vector3() },
          uNested: { value: data.id === 'cats-eye-nebula' ? 1 : 0 },
        };
        const [half, other] = special.size!;
        // How the long side lies on the sky is not in the catalogue, nor is the depth: both are made up.
        const lean = rng.range(0, Math.PI);
        const { north, east, towards } = special.sky;
        const long = addScaled(vec3(), scale(vec3(), north, Math.cos(lean)), east, Math.sin(lean));
        const short = cross(vec3(), towards, long);
        // Seen nearly end on, a shell looks like the rings we know.
        (uniforms.uAxis.value as Vector3).set(rng.range(-0.3, 0.3), rng.range(-0.3, 0.3), 1).normalize();
        const rows = ([[long, half], [short, other], [towards, Math.sqrt(half * other)]] as const).map(([v, size]) => scale(vec3(), v, 1 / size));
        const toBall = new Matrix3().set(...(rows.flatMap((v) => [v.x, v.y, v.z]) as Parameters<Matrix3['set']>));
        const march = (steps: number) =>
          resources.add(
            new ShaderMaterial({
              vertexShader: screenVertex,
              fragmentShader: nebulaFragment,
              defines: { SHAPE: SHAPES[data.shape], STEPS: steps },
              uniforms,
              depthTest: false,
              depthWrite: false,
            }),
          );
        return {
          special,
          march: { rough: march(detail === 'high' ? 40 : 26), fine: march(detail === 'high' ? 110 : 72) },
          toBall,
          small: this.picture(SMALL, SMALL),
          sheet: sheet(5),
          pixels: 0,
          around: false,
          offset: vec3(),
        };
      });
    this.fineSheet = sheet(5);
    this.painter = new Mesh(triangle, this.items[0]!.march.rough);
    this.painter.frustumCulled = false;
    this.scene.add(this.painter);
  }

  private picture(w: number, h: number): Picture {
    return { target: this.resources.add(new WebGLRenderTarget(w, h, { depthBuffer: false }), w * h * 4), pose: null };
  }

  /** On-screen radius of a nebula in pixels, or 0 when it surrounds the camera. */
  pixelsOf(id: string): number {
    const item = this.items.find((i) => i.special.id === id);
    return item && !item.around ? item.pixels : 0;
  }

  /** Pictures that fill the screen only fit the main camera. */
  hideAround(hide: boolean): void {
    for (const i of this.items) if (i.around) i.sheet.visible = !hide && i.pixels > SHOW_AT && i === this.main && this.shown < 1;
    if (this.main?.around) this.fineSheet.visible = !hide && this.shown > 0;
  }

  update(gl: WebGLRenderer, engine: Engine, view: FrameView, clouds: Data3DTexture | null, seconds: number): void {
    engine.axesOf(this.axes, engine.frames.galaxy);
    let largest: Item | null = null;
    for (const item of this.items) {
      const { special, offset } = item;
      const r = engine.relative(offset, special.frame, special.position);
      // The engine measures from the camera, along its frame's axes.
      scale(r, rotateInverse(r, this.axes, r), -1 / PARSEC);
      const radius = special.viewRadius / PARSEC;
      const away = length(offset);
      item.pixels = away > radius * 1.02 ? (radius / Math.sqrt(away * away - radius * radius)) * view.focal : Infinity;
      item.around = away < AROUND * radius;
      if (!largest || item.pixels > largest.pixels || (item.pixels === largest.pixels && away < length(largest.offset))) largest = item;
    }
    const main = largest && largest.pixels > FINE_AT && clouds ? largest : null;
    if (main !== this.main) this.changeMain(main);
    let redrawn = false;
    for (const item of this.items) {
      const visible = clouds !== null && item.pixels > SHOW_AT && (!item.around || item === main);
      item.sheet.visible = visible;
      if (!visible || item === main) continue;
      const pose = this.sheetPose(item);
      const { small } = item;
      const stale = !small.pose || differs(small.pose, pose) > 0.04;
      if (stale && (!redrawn || !small.pose)) {
        this.paint(gl, item, small, pose, clouds!, item.march.rough);
        redrawn = true;
      }
      this.place(item.sheet, small, item);
      item.sheet.material.uniforms.uFade!.value = this.fade(item);
    }
    if (main) this.updateMain(gl, engine, view, main, clouds!, seconds);
    else this.fineSheet.visible = false;
  }

  /** Long exposures show far more than the eye. Small patches in a starry sky are kept dimmer. */
  private fade(item: Item): number {
    const inside = 1 - smoothstep(0.5, AROUND, (length(item.offset) * PARSEC) / item.special.viewRadius);
    return (0.35 + 0.65 * smoothstep(20, 160, item.pixels)) * (1 - 0.72 * inside);
  }

  private changeMain(main: Item | null): void {
    this.main = main;
    this.tile = -1;
    this.shown = 0;
    for (const p of [this.rough, this.fine]) if (p) p.pose = null;
    if (main) return;
    for (const p of [this.rough, this.fine]) if (p) this.resources.remove(p.target);
    this.rough = null;
    this.fine = null;
  }

  private updateMain(gl: WebGLRenderer, engine: Engine, view: FrameView, item: Item, clouds: Data3DTexture, seconds: number): void {
    const high = this.detail === 'high';
    const pose = item.around ? this.screenPose(engine, view) : this.sheetPose(item);
    pose.eye = this.ballEye(item);
    const aspect = pose.span[0] / pose.span[1];
    const fit = (longest: number): [number, number] =>
      aspect >= 1 ? [longest, Math.max(8, Math.round(longest / aspect))] : [Math.max(8, Math.round(longest * aspect)), longest];

    const [w, h] = fit(high ? 300 : 200);
    this.rough ??= this.picture(w, h);
    this.resize(this.rough, w, h);
    const moved = this.fine?.pose ? differs(this.fine.pose, pose) : Infinity;
    const settled = moved < 0.002 && this.tile < 0;
    if (!settled && (!this.rough.pose || differs(this.rough.pose, pose) > 0.0005)) {
      this.paint(gl, item, this.rough, pose, clouds, item.march.rough);
      this.tile = -1;
    } else if (!settled) {
      // At rest: draw the fine picture part by part.
      if (this.tile < 0 || !this.fine) {
        const [W, H] = fit(high ? 1000 : 560);
        this.fine ??= this.picture(W, H);
        this.resize(this.fine, W, H);
        this.fine.pose = { ...pose, eye: { ...pose.eye }, facing: { ...pose.facing } };
        this.tile = 0;
        this.shown = 0;
      }
      this.paint(gl, item, this.fine, this.fine.pose!, clouds, item.march.fine, this.tile);
      if (++this.tile === TILES * TILES) this.tile = -1;
    }
    const ready = this.fine?.pose && this.tile < 0 && differs(this.fine.pose, pose) < 0.002;
    this.shown = ready ? Math.min(1, this.shown + seconds * 3) : 0;
    const fade = this.fade(item);
    this.place(item.sheet, this.rough, item);
    item.sheet.visible = this.shown < 1;
    item.sheet.material.uniforms.uFade!.value = fade * (1 - this.shown);
    this.fineSheet.visible = this.shown > 0;
    if (this.fineSheet.visible) {
      this.place(this.fineSheet, this.fine!, item);
      this.fineSheet.material.uniforms.uFade!.value = fade * this.shown;
    }
  }

  private resize(p: Picture, w: number, h: number): void {
    if (p.target.width === w && p.target.height === h) return;
    p.target.setSize(w, h);
    this.resources.add(p.target, w * h * 4);
    p.pose = null;
  }

  private ballEye({ toBall, offset }: Item): Vec3d {
    const m = toBall.elements;
    const { x, y, z } = offset;
    return vec3(m[0]! * x + m[3]! * y + m[6]! * z, m[1]! * x + m[4]! * y + m[7]! * z, m[2]! * x + m[5]! * y + m[8]! * z);
  }

  /** A square facing the camera, just covering the nebula. */
  private sheetPose(item: Item): Pose {
    const { offset, special } = item;
    const away = length(offset);
    const radius = (special.viewRadius / PARSEC) * 1.01;
    const back = scale(vec3(), offset, 1 / away);
    const { north, east } = special.sky;
    const upright = Math.abs(dot(back, north)) < 0.95 ? north : east;
    const right = normalize(vec3(), cross(vec3(), upright, back));
    const up = cross(vec3(), back, right);
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(toThree(right), toThree(up), toThree(back)));
    const s = radius / Math.sqrt(away * away - radius * radius);
    return { eye: this.ballEye(item), facing: quat(q.x, q.y, q.z, q.w), span: [s, s] };
  }

  /** The whole screen. */
  private screenPose(engine: Engine, view: FrameView): Pose {
    const { x, y, z, w } = this.axes;
    const facing = multiply(quat(), quat(-x, -y, -z, w), engine.camera.orientation);
    return { eye: vec3(), facing, span: [(view.width / 2 / view.focal) * 1.001, (view.height / 2 / view.focal) * 1.001] };
  }

  private paint(gl: WebGLRenderer, item: Item, picture: Picture, pose: Pose, clouds: Data3DTexture, material: ShaderMaterial, tile = -1): void {
    const { uniforms: u } = material;
    const { target } = picture;
    u.uClouds!.value = clouds;
    (u.uEye!.value as Vector3).set(pose.eye.x, pose.eye.y, pose.eye.z);
    (u.uSpan!.value as Vector2).set(...pose.span);
    const { x, y, z, w } = pose.facing;
    (u.uTurn!.value as Matrix3).setFromMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion(x, y, z, w))).premultiply(item.toBall);
    this.painter.material = material;
    target.scissorTest = tile >= 0;
    if (tile >= 0) {
      const [column, row] = [tile % TILES, Math.floor(tile / TILES)];
      const [x0, x1] = [column, column + 1].map((i) => Math.round((i * target.width) / TILES)) as [number, number];
      const [y0, y1] = [row, row + 1].map((i) => Math.round((i * target.height) / TILES)) as [number, number];
      target.scissor.set(x0, y0, x1 - x0, y1 - y0);
    }
    gl.setRenderTarget(target);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(null);
    if (picture.pose !== pose) picture.pose = { eye: { ...pose.eye }, facing: { ...pose.facing }, span: [...pose.span] };
  }

  /** Hangs a picture in the sky, as it was drawn. A square one follows the nebula until its next redraw. */
  private place(sheet: Mesh<PlaneGeometry, ShaderMaterial>, picture: Picture, item: Item): void {
    const pose = picture.pose!;
    const now = item.around ? pose : this.sheetPose(item);
    const q = multiply(quat(), this.axes, now.facing);
    sheet.quaternion.set(q.x, q.y, q.z, q.w);
    sheet.scale.set(now.span[0], now.span[1], 1);
    sheet.position.set(0, 0, -1).applyQuaternion(sheet.quaternion);
    sheet.material.uniforms.uPicture!.value = picture.target.texture;
  }
}

const toThree = (v: Vec3d): Vector3 => new Vector3(v.x, v.y, v.z);

/** How far apart two views are: turns in radians, moves as a share of the distance. */
function differs(a: Pose, b: Pose): number {
  const reach = Math.max(0.3, length(b.eye));
  const moved = length(addScaled(vec3(), a.eye, b.eye, -1)) / reach;
  const same = Math.abs(a.facing.x * b.facing.x + a.facing.y * b.facing.y + a.facing.z * b.facing.z + a.facing.w * b.facing.w);
  const turned = 2 * Math.sqrt(Math.max(0, 1 - same * same));
  return Math.max(moved, turned, Math.abs(a.span[0] - b.span[0]) / b.span[0], Math.abs(a.span[1] - b.span[1]) / b.span[1]);
}
