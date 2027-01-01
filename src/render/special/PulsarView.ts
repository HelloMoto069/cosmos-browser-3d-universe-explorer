import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, Group, LineSegments, Mesh, Quaternion, ShaderMaterial, SphereGeometry, Vector3, type Scene } from 'three';
import type { Engine } from '../../engine/Engine';
import { rotate, quat } from '../../engine/core/quatd';
import { length, vec3 } from '../../engine/core/vec3d';
import { spinAxis, type PulsarData, type Special } from '../../engine/special/specialObjects';
import { geometryBytes } from '../geometryBytes';
import type { ResourceTracker } from '../ResourceTracker';
import { bodyVertex, sunFragment } from '../shaders/body.glsl';
import { beamFragment, beamVertex, fieldFragment } from '../shaders/pulsar.glsl';
import { StarGlow } from '../stars/glow';
import type { FrameView } from '../view';

/** Turns per second on screen. Real ones would only flicker, and fast flashes can harm people. */
export const TURNS = 0.2;
/** In star radii. */
const BEAM_LENGTH = 60;
const TINT: [number, number, number] = [0.55, 0.72, 1];
const UP = new Vector3(0, 1, 0);

interface Item {
  special: Special;
  data: PulsarData;
  group: Group;
  glow: StarGlow;
}

/** Neutron stars with two beams along a tilted magnetic axis. */
export class PulsarView {
  private readonly items: Item[];
  private readonly relative = vec3();
  private readonly axes = quat();
  private phase = 0;

  constructor(scene: Scene, specials: Special[], resources: ResourceTracker) {
    const sphere = new SphereGeometry(1, 64, 32);
    const beam = new CylinderGeometry(6.5, 0.35, BEAM_LENGTH, 48, 1, true).translate(0, BEAM_LENGTH / 2 + 0.9, 0);
    const field = fieldLines();
    for (const g of [sphere, beam, field]) resources.add(g, geometryBytes(g));
    const blank = resources.add(new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), 4);
    const surface = resources.add(
      new ShaderMaterial({
        vertexShader: bodyVertex,
        fragmentShader: sunFragment,
        uniforms: {
          uMap: { value: blank },
          uHasMap: { value: 0 },
          uColor: { value: new Color().setRGB(0.72, 0.84, 1) },
          uLift: { value: new Vector3(0.1, 0.1, 0.1) },
          uLimb: { value: new Vector3(0.35, 0.3, 0.2) },
          uFlatten: { value: new Vector3(1, 1, 1) },
        },
      }),
    );
    const light = (fragmentShader: string) =>
      resources.add(
        new ShaderMaterial({
          vertexShader: beamVertex,
          fragmentShader,
          uniforms: { uTint: { value: new Vector3(...TINT) } },
          blending: AdditiveBlending,
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
        }),
      );
    const [beams, lines] = [light(beamFragment), light(fieldFragment)];

    this.items = specials
      .filter((s) => s.data.kind === 'pulsar')
      .map((special) => {
        const group = new Group();
        const other = new Mesh(beam, beams);
        other.rotation.x = Math.PI;
        group.add(new Mesh(sphere, surface), new Mesh(beam, beams), other, new LineSegments(field, lines));
        for (const o of group.children) o.frustumCulled = false;
        group.scale.setScalar(special.radius);
        group.visible = false;
        const glow = new StarGlow(resources);
        glow.tint = TINT;
        scene.add(group, glow.mesh);
        return { special, data: special.data as PulsarData, group, glow };
      });
  }

  update(engine: Engine, view: FrameView, seconds: number): void {
    this.phase = (this.phase + seconds * TURNS * Math.sign(engine.clock.rate) * 2 * Math.PI) % (2 * Math.PI);
    for (const { special, data, group, glow } of this.items) {
      const r = engine.relative(this.relative, special.frame, special.position);
      const away = Math.max(1, length(r));
      glow.place(r, away, special.radius, view.focal);
      group.visible = ((special.radius * BEAM_LENGTH) / away) * view.focal > 2;
      if (!group.visible) continue;
      group.position.set(r.x, r.y, r.z);
      engine.axesOf(this.axes, special.frame);
      const axis = rotate(vec3(), this.axes, spinAxis(special, data.spinAxis));
      // We see it pulse, so a beam must sweep over us: the beams lean from the spin axis as far as we do.
      const tilt = (data.spinAxis[1] * Math.PI) / 180;
      group.quaternion
        .setFromUnitVectors(UP, new Vector3(axis.x, axis.y, axis.z))
        .multiply(new Quaternion().setFromAxisAngle(UP, this.phase))
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt));
    }
  }
}

/** Loops of a dipole, r = L sin², about the magnetic axis. */
function fieldLines(): BufferGeometry {
  const points: number[] = [];
  for (const reach of [5, 9, 15]) {
    for (let k = 0; k < 10; k++) {
      const turn = (k / 10) * 2 * Math.PI;
      const start = Math.asin(Math.sqrt(1 / reach));
      const at = (i: number) => {
        const a = start + ((Math.PI - 2 * start) * i) / 40;
        const r = reach * Math.sin(a) ** 2;
        return [r * Math.sin(a) * Math.cos(turn), r * Math.cos(a), r * Math.sin(a) * Math.sin(turn)];
      };
      for (let i = 0; i < 40; i++) points.push(...at(i), ...at(i + 1));
    }
  }
  const g = new BufferGeometry();
  const n = points.length / 3;
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
