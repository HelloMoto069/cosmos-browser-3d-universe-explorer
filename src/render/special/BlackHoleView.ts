import {
  BufferAttribute,
  BufferGeometry,
  Data3DTexture,
  DataTexture,
  HalfFloatType,
  DataUtils,
  LinearFilter,
  Matrix3,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Scene,
  type WebGLRenderer,
} from 'three';
import type { Engine } from '../../engine/Engine';
import type { Frame } from '../../engine/core/frames';
import { quat, rotate } from '../../engine/core/quatd';
import { cross, length, normalize, vec3, type Vec3d } from '../../engine/core/vec3d';
import { DISC_INNER, discPeriod, horizonRadius } from '../../engine/sim/blackHole';
import { colorOf } from '../../engine/stars/starPhysics';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { blackHoleFragment } from '../shaders/blackHole.glsl';
import { screenVertex } from '../shaders/galaxy.glsl';
import type { FrameView } from '../view';
import { SkyCapture, type Pose } from './SkyCapture';

/** Smaller than this on screen, in pixels, a hole is not drawn. */
const SHOW_AT = 0.25;
/** The sky is bent out to this many horizon radii. */
const REACH = 90;
/** Turns per second of the disc's inner edge, at most. The real one can be thousands. */
export const MOST_TURNS = 0.12;
const HEAT_STEPS = 128;

interface Hole {
  frame: Frame;
  position: Vec3d;
  /** Metres. */
  horizon: number;
  /** What the disc turns about, or null without a disc. Along the frame's axes. */
  axis: Vec3d | null;
}

/** Draws the one black hole that looks largest, and bends the sky behind it. */
export class BlackHoleView {
  private readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly capture: SkyCapture;
  private readonly relative = vec3();
  private readonly axes = quat();
  private round = 0;

  constructor(background: Scene, resources: ResourceTracker, detail: 'low' | 'high') {
    this.capture = new SkyCapture(resources, detail);
    const triangle = new BufferGeometry();
    triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    resources.add(triangle, geometryBytes(triangle));
    this.mesh = new Mesh(
      triangle,
      resources.add(
        new ShaderMaterial({
          vertexShader: screenVertex,
          fragmentShader: blackHoleFragment,
          defines: detail === 'high' ? { STEPS: 110, SHARE: 0.16 } : { STEPS: 64, SHARE: 0.24 },
          uniforms: {
            uSky: { value: null },
            uHeat: { value: resources.add(heatTable(), HEAT_STEPS * 8) },
            uClouds: { value: null },
            uEye: { value: new Vector3() },
            uTurn: { value: new Matrix3() },
            uSpan: { value: new Vector2() },
            uAxis: { value: new Vector3() },
            uAcross: { value: new Vector3() },
            uDisc: { value: 0 },
            uRound: { value: 0 },
            uReach: { value: REACH },
          },
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
    background.add(this.mesh);
  }

  /** Run after everything else in the background has been placed. */
  update(gl: WebGLRenderer, background: Scene, engine: Engine, view: FrameView, clouds: Data3DTexture | null, pose: Pose, seconds: number): void {
    const { mesh } = this;
    const hole = this.largest(engine, view);
    mesh.visible = false;
    if (!hole || !clouds) {
      this.capture.release();
      return;
    }
    const pixelRatio = gl.getPixelRatio();
    this.capture.update(gl, background, pose, Math.min(1, Math.max(0.6, 512 / (view.focal * pixelRatio))));
    mesh.visible = true;

    const { uniforms: u } = mesh.material;
    const r = engine.relative(this.relative, hole.frame, hole.position);
    (u.uEye!.value as Vector3).set(-r.x / hole.horizon, -r.y / hole.horizon, -r.z / hole.horizon);
    const { orientation } = engine.camera;
    const right = rotate(vec3(), orientation, vec3(1, 0, 0));
    const up = rotate(vec3(), orientation, vec3(0, 1, 0));
    const back = rotate(vec3(), orientation, vec3(0, 0, 1));
    (u.uTurn!.value as Matrix3).set(right.x, up.x, back.x, right.y, up.y, back.y, right.z, up.z, back.z);
    (u.uSpan!.value as Vector2).set(view.width / 2 / view.focal, view.height / 2 / view.focal);
    u.uSky!.value = this.capture.texture;
    u.uClouds!.value = clouds;
    u.uDisc!.value = hole.axis ? 1 : 0;
    if (!hole.axis) return;
    engine.axesOf(this.axes, hole.frame);
    const axis = rotate(vec3(), this.axes, hole.axis);
    const across = normalize(vec3(), cross(vec3(), axis, vec3(0.3, 0.1, 0.95)));
    (u.uAxis!.value as Vector3).set(axis.x, axis.y, axis.z);
    (u.uAcross!.value as Vector3).set(across.x, across.y, across.z);
    const { rate } = engine.clock;
    const turns = Math.min(MOST_TURNS, Math.abs(rate) / discPeriod(DISC_INNER, hole.horizon)) * Math.sign(rate);
    // The pattern repeats, so the count can stay small.
    this.round = (this.round + turns * seconds + 6000) % 6000;
    u.uRound!.value = this.round;
  }

  private largest(engine: Engine, view: FrameView): Hole | null {
    const holes: Hole[] = [];
    for (const s of engine.specials) {
      if (s.data.kind === 'blackHole') holes.push({ frame: s.frame, position: s.position, horizon: horizonRadius(s.data.mass), axis: engine.discAxis });
    }
    const sandbox = engine.solar?.sandbox;
    if (sandbox?.stand.kind === 'blackHole') {
      const { frame, position } = engine.solar!.sun;
      holes.push({ frame, position, horizon: horizonRadius(sandbox.stand.mass), axis: null });
    }
    let best: Hole | null = null;
    let most = SHOW_AT;
    for (const h of holes) {
      const pixels = (h.horizon / length(engine.relative(this.relative, h.frame, h.position))) * view.focal;
      if (pixels > most) [most, best] = [pixels, h];
    }
    return best;
  }
}

/** Colours of glowing gas by temperature, up to 20,000 K. */
function heatTable(): DataTexture {
  const data = new Uint16Array(HEAT_STEPS * 4);
  for (let i = 0; i < HEAT_STEPS; i++) {
    const c = colorOf(((i + 0.5) / HEAT_STEPS) * 20_000);
    data.set([...c, 1].map((v) => DataUtils.toHalfFloat(v)), i * 4);
  }
  const t = new DataTexture(data, HEAT_STEPS, 1);
  t.type = HalfFloatType;
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
