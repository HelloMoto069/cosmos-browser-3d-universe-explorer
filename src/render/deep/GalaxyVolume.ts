import {
  BufferAttribute,
  BufferGeometry,
  Data3DTexture,
  DataTexture,
  LinearFilter,
  Matrix3,
  Mesh,
  OrthographicCamera,
  AdditiveBlending,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import population from '../../../data/star-population.json';
import type { Galaxy } from '../../engine/deepSpace';
import type { Quatd } from '../../engine/core/quatd';
import { rotate } from '../../engine/core/quatd';
import { vec3, type Vec3d } from '../../engine/core/vec3d';
import { CLOUD_SIZE, MAP_SIZE } from '../../engine/procgen/galaxyMap';
import type { Generate } from '../../engine/streaming/generator';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { glowScreenFragment, marchFragment, screenVertex } from '../shaders/galaxy.glsl';
import { smoothstep } from '../view';

const KPC = 1000;
/** The stored cube is drawn in this many tiles per side of each face, one tile per frame. */
const TILES = 4;
const FACES = 6;
/** Longest side of the live image, in pixels. */
const LIVE_SIZE = 400;
const SIDE_SIZE = 160;

const light = (group: 'young' | 'middle' | 'old') => new Vector3(...(population.light[group] as [number, number, number]));

interface Stored {
  target: WebGLCubeRenderTarget;
  key: string;
  eye: Vec3d;
}

/**
 * The glow of the galaxy the camera is in or near. While the camera flies fast through it, it is
 * drawn afresh each frame at low resolution. Once the view settles, a sharp all-round picture is
 * drawn bit by bit and used instead, which costs next to nothing.
 */
export class GalaxyVolume {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly live: WebGLRenderTarget;
  private shown: Stored;
  private next: Stored;
  /** One face for another camera. Made when first needed. */
  private side: WebGLRenderTarget | null = null;
  /** What the live image shows. */
  private liveOf = '';
  private tile = -1;
  private still = 0;
  private readonly lastEye = vec3(Infinity);
  private readonly triangle: BufferGeometry;
  private readonly liveMaterial: ShaderMaterial;
  private readonly cubeMaterial: ShaderMaterial;
  private readonly screen: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly painter: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly shared: Record<string, { value: unknown }>;
  private readonly maps = new Map<string, DataTexture | null>();
  private clouds: Data3DTexture | null = null;
  private readonly turn = new Matrix3();
  private readonly span = new Vector2();
  private readonly mainTurn = new Matrix3();
  private readonly mainSpan = new Vector2();
  private readonly resources: ResourceTracker;
  private readonly generate: Generate;

  constructor(background: Scene, resources: ResourceTracker, generate: Generate, seed: number, detail: 'low' | 'high') {
    this.resources = resources;
    this.generate = generate;
    this.triangle = new BufferGeometry();
    this.triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    resources.add(this.triangle, geometryBytes(this.triangle));
    const size = detail === 'high' ? 640 : 384;
    const cube = (): Stored => ({
      target: resources.add(new WebGLCubeRenderTarget(size, { depthBuffer: false }), size * size * 4 * FACES),
      key: '',
      eye: vec3(),
    });
    this.shown = cube();
    this.next = cube();
    this.live = resources.add(new WebGLRenderTarget(LIVE_SIZE, LIVE_SIZE, { depthBuffer: false }), LIVE_SIZE ** 2 * 4);

    this.shared = {
      uToGalaxy: { value: new Matrix3() },
      uEye: { value: new Vector3() },
      uRadius: { value: 16 },
      uSize: { value: 1 },
      uReference: { value: 8 },
      uThin: { value: new Vector3() },
      uThick: { value: new Vector3() },
      uYoung: { value: new Vector2() },
      uBulge: { value: new Vector4() },
      uBar: { value: new Vector3() },
      uGas: { value: 1 },
      uMap: { value: null },
      uClouds: { value: null },
      uOldLight: { value: light('old') },
      uMiddleLight: { value: light('middle') },
      uYoungLight: { value: light('young') },
      uExposure: { value: 1 },
      uFace: { value: 0 },
      uTurn: { value: this.turn },
      uSpan: { value: this.span },
    };
    const march = (defines: Record<string, unknown>) =>
      resources.add(
        new ShaderMaterial({
          vertexShader: screenVertex,
          fragmentShader: marchFragment,
          uniforms: this.shared,
          defines,
          depthTest: false,
          depthWrite: false,
        }),
      );
    this.liveMaterial = march({ STEPS: detail === 'high' ? 40 : 28 });
    this.cubeMaterial = march({ STEPS: detail === 'high' ? 96 : 64, CUBE: '' });
    this.painter = new Mesh(this.triangle, this.liveMaterial);
    this.painter.frustumCulled = false;
    this.scene.add(this.painter);

    this.screen = new Mesh(
      this.triangle,
      resources.add(
        new ShaderMaterial({
          vertexShader: screenVertex,
          fragmentShader: glowScreenFragment,
          uniforms: {
            uCube: { value: this.shown.target.texture },
            uLive: { value: this.live.texture },
            uTurn: { value: this.turn },
            uSpan: { value: this.span },
            uStill: { value: 0 },
            uStrength: { value: 0 },
          },
          blending: AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          transparent: true,
        }),
      ),
    );
    this.screen.frustumCulled = false;
    this.screen.renderOrder = -3;
    this.screen.visible = false;
    background.add(this.screen);

    generate<'clouds'>({ type: 'clouds', seed }).then(
      (data) => {
        const t = new Data3DTexture(data, CLOUD_SIZE, CLOUD_SIZE, CLOUD_SIZE);
        t.format = RedFormat;
        t.minFilter = t.magFilter = LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
        t.unpackAlignment = 1;
        t.needsUpdate = true;
        this.clouds = resources.add(t, data.byteLength);
      },
      (error: unknown) => console.warn('Could not make dust clouds:', error),
    );
  }

  /** Noise that repeats in every direction. Null until it has been made. */
  get noise(): Data3DTexture | null {
    return this.clouds;
  }

  /** Points the stored picture at a face of a cube, for another camera. Null goes back to the screen's view. */
  pose(gl: WebGLRenderer, facing: Quatd | null): void {
    const { uniforms } = this.screen.material;
    if (!facing) {
      this.turn.copy(this.mainTurn);
      this.span.copy(this.mainSpan);
      uniforms.uStill!.value = this.still;
      uniforms.uLive!.value = this.live.texture;
      return;
    }
    this.aim(facing);
    // three's cube cameras look through a mirror both ways.
    this.span.set(-1, -1);
    uniforms.uStill!.value = this.still;
    if (this.still === 1 || !this.screen.visible) return;
    // The stored picture is not ready yet, so draw this face now.
    this.side ??= this.resources.add(new WebGLRenderTarget(SIDE_SIZE, SIDE_SIZE, { depthBuffer: false }), SIDE_SIZE ** 2 * 4);
    uniforms.uLive!.value = this.side.texture;
    this.paint(gl, this.side, this.lastEye);
  }

  private aim(facing: Quatd): void {
    const right = rotate(vec3(), facing, vec3(1, 0, 0));
    const up = rotate(vec3(), facing, vec3(0, 1, 0));
    const back = rotate(vec3(), facing, vec3(0, 0, 1));
    this.turn.set(right.x, up.x, back.x, right.y, up.y, back.y, right.z, up.z, back.z);
  }

  /** True once the glow is on screen, so its flat stand-in can go. */
  get ready(): boolean {
    return this.screen.visible;
  }

  /**
   * Draws what is needed before the main image. `eye` is the camera in parsecs from the galaxy's
   * centre, scene axes. `strength` fades the glow in as the galaxy grows on screen.
   */
  update(gl: WebGLRenderer, galaxy: Galaxy, eye: Vec3d, facing: Quatd, view: { width: number; height: number; focal: number }, strength: number, seconds: number): void {
    const map = strength > 0 ? this.map(galaxy) : null;
    this.screen.visible = Boolean(map && this.clouds);
    if (!map || !this.clouds) return;
    const { spec } = galaxy.model;
    const local = galaxy.model.toGalaxy(vec3(), eye);
    const away = Math.hypot(local.x, local.y, local.z);

    // How far the camera may drift before the stored picture is visibly wrong.
    const nearest = Math.max(50 * spec.size, away - 0.8 * spec.radius);
    const slack = nearest * 0.006;
    const off = (s: Stored) => (s.key === spec.key ? Math.hypot(s.eye.x - local.x, s.eye.y - local.y, s.eye.z - local.z) : Infinity);
    const moved = Math.hypot(this.lastEye.x - local.x, this.lastEye.y - local.y, this.lastEye.z - local.z);
    Object.assign(this.lastEye, local);

    this.aim(facing);
    this.span.set(view.width / 2 / view.focal, view.height / 2 / view.focal);
    this.mainTurn.copy(this.turn);
    this.mainSpan.copy(this.span);

    // Eyes adapt: darker outside the galaxy, so the disc shows, and dimmed near its bright core.
    const core = 0.06 + 0.94 * smoothstep(0, 0.1 * spec.radius, away);
    const inside = 1 - smoothstep(0.9 * spec.radius, 1.7 * spec.radius, away);
    // Balls of old stars have no dust to tame their middles.
    const outside = spec.kind === 'spiral' ? 2.3 : 1;
    this.describe(galaxy, map, core * (outside + (1.25 - outside) * inside));

    const good = off(this.shown) < slack;
    if (!good && this.tile < 0 && moved < slack * 0.02) {
      this.next.key = spec.key;
      this.next.eye = { ...local };
      this.tile = 0;
    }
    if (this.tile >= 0) {
      if (off(this.next) > slack) this.tile = -1;
      else this.paintTile(gl);
    }
    const settled = off(this.shown) < slack;
    this.still = settled ? Math.min(1, this.still + seconds * 3) : 0;
    if (this.still < 1) {
      // A camera at rest needs no new picture.
      const { x, y, z, w } = facing;
      const now = [spec.key, local.x, local.y, local.z, x, y, z, w, view.width, view.height, view.focal].join();
      if (now !== this.liveOf) this.paintLive(gl, local, view);
      this.liveOf = now;
    }

    const { uniforms } = this.screen.material;
    uniforms.uCube!.value = this.shown.target.texture;
    uniforms.uStill!.value = this.still;
    uniforms.uStrength!.value = strength;
  }

  /** Forgets maps of galaxies that are no longer loaded. */
  prune(keep: (key: string) => boolean): void {
    for (const [key, texture] of this.maps) {
      if (keep(key)) continue;
      if (texture) this.resources.remove(texture);
      this.maps.delete(key);
    }
  }

  private map(galaxy: Galaxy): DataTexture | null {
    const { spec } = galaxy.model;
    const known = this.maps.get(spec.key);
    if (known !== undefined) return known;
    this.maps.set(spec.key, null);
    this.generate<'map'>({ type: 'map', spec }).then(
      (data) => {
        if (!this.maps.has(spec.key)) return;
        const t = new DataTexture(data, MAP_SIZE, MAP_SIZE);
        t.minFilter = t.magFilter = LinearFilter;
        t.needsUpdate = true;
        this.maps.set(spec.key, this.resources.add(t, data.byteLength));
      },
      (error: unknown) => console.warn('Could not make a galaxy map:', error),
    );
    return null;
  }

  private describe(galaxy: Galaxy, map: DataTexture, exposure: number): void {
    const { spec } = galaxy.model;
    const u = this.shared;
    (u.uToGalaxy!.value as Matrix3).set(...(spec.axes as [number, number, number, number, number, number, number, number, number]));
    u.uRadius!.value = spec.radius / KPC;
    u.uSize!.value = spec.size;
    u.uReference!.value = spec.reference / KPC;
    (u.uThin!.value as Vector3).set(spec.thin.length / KPC, spec.thin.height / KPC, spec.thin.amount);
    (u.uThick!.value as Vector3).set(spec.thick.length / KPC, spec.thick.height / KPC, spec.thick.amount);
    (u.uYoung!.value as Vector2).set(spec.young.height / KPC, spec.young.amount);
    const { bulge } = spec;
    (u.uBulge!.value as Vector4).set(bulge.amount, bulge.core / KPC, bulge.cut / KPC, bulge.flatten);
    (u.uBar!.value as Vector3).set(bulge.stretch, Math.cos(bulge.angle), Math.sin(bulge.angle));
    u.uGas!.value = spec.gas;
    u.uMap!.value = map;
    u.uClouds!.value = this.clouds;
    u.uExposure!.value = exposure;
  }

  private paintLive(gl: WebGLRenderer, eye: Vec3d, view: { width: number; height: number }): void {
    const shrink = LIVE_SIZE / Math.max(view.width, view.height);
    const [w, h] = [view.width, view.height].map((v) => Math.max(1, Math.round(v * shrink))) as [number, number];
    if (this.live.width !== w || this.live.height !== h) this.live.setSize(w, h);
    this.paint(gl, this.live, eye);
  }

  private paint(gl: WebGLRenderer, target: WebGLRenderTarget, eye: Vec3d): void {
    this.setEye(eye);
    this.painter.material = this.liveMaterial;
    gl.setRenderTarget(target);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(null);
  }

  private paintTile(gl: WebGLRenderer): void {
    const { target, eye } = this.next;
    const perFace = TILES * TILES;
    const face = Math.floor(this.tile / perFace);
    const part = this.tile % perFace;
    const side = target.width / TILES;
    this.setEye(eye);
    this.shared.uFace!.value = face;
    this.painter.material = this.cubeMaterial;
    target.scissorTest = true;
    target.scissor.set((part % TILES) * side, Math.floor(part / TILES) * side, side, side);
    gl.setRenderTarget(target, face);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(null);
    if (++this.tile < FACES * perFace) return;
    this.tile = -1;
    [this.shown, this.next] = [this.next, this.shown];
    this.next.key = '';
  }

  private setEye(eye: Vec3d): void {
    (this.shared.uEye!.value as Vector3).set(eye.x / KPC, eye.y / KPC, eye.z / KPC);
  }
}
