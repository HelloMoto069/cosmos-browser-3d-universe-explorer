import { BufferAttribute, BufferGeometry, Color, Line, ShaderMaterial, type Scene } from 'three';
import type { Engine } from '../engine/Engine';
import { KM } from '../engine/core/units';
import { vec3 } from '../engine/core/vec3d';
import { pointAt } from '../engine/sim/kepler';
import { geometryBytes } from './geometryBytes';
import type { ResourceTracker } from './ResourceTracker';
import { orbitFragment, orbitVertex } from './shaders/body.glsl';
import { smoothstep, type FrameView, type ViewBody } from './view';

const HALF = 192;
const POINTS = HALF * 2 + 1;
const ORIGIN = vec3();

/**
 * Orbits as lines through the bodies. Points are worked out in float64 relative to the camera and
 * bunch up around the body, so the line runs through it instead of cutting a corner beside it.
 */
export class OrbitLines {
  private readonly lines: { body: ViewBody; line: Line<BufferGeometry, ShaderMaterial>; at: BufferAttribute }[];
  private readonly offsets = new Float64Array(POINTS);
  private readonly center = vec3();
  private readonly point = vec3();

  constructor(scene: Scene, bodies: readonly ViewBody[], resources: ResourceTracker, colorOf: (id: string) => string) {
    const trail = new Float32Array(POINTS);
    for (let i = 0; i < POINTS; i++) {
      const s = (i - HALF) / HALF;
      this.offsets[i] = Math.sign(s) * Math.PI * Math.abs(s) ** 2.2;
      // Brightest just behind the body, showing which way it moves.
      trail[i] = s <= 0 ? 0.22 + 0.78 * (1 + s) ** 2.5 : 0.22;
    }
    this.lines = bodies
      .filter((b) => b.ellipse)
      .map((body) => {
        const geometry = new BufferGeometry();
        const at = new BufferAttribute(new Float32Array(POINTS * 3), 3);
        geometry.setAttribute('position', at);
        geometry.setAttribute('trail', new BufferAttribute(trail, 1));
        resources.add(geometry, geometryBytes(geometry));
        const color = new Color(colorOf(body.id)).lerp(new Color('#c8d4e6'), 0.45);
        const material = resources.add(
          new ShaderMaterial({
            vertexShader: orbitVertex,
            fragmentShader: orbitFragment,
            uniforms: { uColor: { value: color.convertLinearToSRGB() }, uAlpha: { value: 0 }, uHeld: { value: 0 } },
            transparent: true,
            depthWrite: false,
          }),
        );
        const line = new Line(geometry, material);
        line.frustumCulled = false;
        scene.add(line);
        return { body, line, at };
      });
  }

  update(engine: Engine, view: FrameView, show: boolean): void {
    for (const { body, line, at } of this.lines) {
      const alpha = show ? this.alpha(body, view) : 0;
      line.visible = alpha > 0.01;
      if (!line.visible) continue;
      line.material.uniforms.uAlpha!.value = alpha;
      line.material.uniforms.uHeld!.value = body.held ? 1 : 0;
      const { ellipse } = body;
      const c = engine.relative(this.center, body.orbitFrame!, body.orbitCenter ?? ORIGIN);
      const out = at.array as Float32Array;
      for (let i = 0; i < POINTS; i++) {
        const p = pointAt(this.point, ellipse!, ellipse!.anomaly + this.offsets[i]!);
        out[i * 3] = c.x + p.x * KM;
        out[i * 3 + 1] = c.y + p.y * KM;
        out[i * 3 + 2] = c.z + p.z * KM;
      }
      at.needsUpdate = true;
    }
  }

  private alpha(body: ViewBody, view: FrameView): number {
    const self = view.bodies.find((v) => v.body === body)!;
    const parent = view.bodies.find((v) => v.body === body.parent)!;
    const size = (body.ellipse!.a * KM * view.focal) / parent.distance;
    // Hidden when tiny on screen, and near the body itself, where the line would cross its face.
    return 0.6 * smoothstep(14, 60, size) * (1 - smoothstep(12, 60, self.pixelRadius));
  }
}
