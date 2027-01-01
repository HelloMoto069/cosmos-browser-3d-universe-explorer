import type { Engine } from '../engine/Engine';
import { cameraRelative } from '../engine/core/floatingOrigin';
import { rotateInverse } from '../engine/core/quatd';
import { length, vec3 } from '../engine/core/vec3d';
import { pathSize } from '../engine/sim/kepler';
import { smoothstep, type FrameView, type ViewBody } from './view';

export const createView = (bodies: readonly ViewBody[]): FrameView => ({
  width: 1,
  height: 1,
  focal: 1,
  bodies: bodies.map((body) => ({
    body,
    relative: vec3(),
    distance: 1,
    pixelRadius: 0,
    x: 0,
    y: 0,
    ahead: false,
    separation: 1,
  })),
});

const local = vec3();

/** Works out where every body of a view is, and how large it looks. */
export function measureBodies(engine: Engine, view: FrameView): void {
  const { width, height, focal, bodies } = view;
  const { frame, position, orientation } = engine.camera;
  for (const v of bodies) {
    cameraRelative(v.relative, v.body.frame, v.body.position, frame, position);
    v.distance = Math.max(1, length(v.relative));
    const radius = v.body.gone ? 0 : v.body.radius;
    // Exact outline of a sphere, which matters close up.
    const beyond = Math.sqrt(Math.max(v.distance ** 2 - radius ** 2, (radius * 0.05) ** 2, 1));
    v.pixelRadius = (radius / beyond) * focal;
    const p = rotateInverse(local, orientation, v.relative);
    v.ahead = !v.body.gone && p.z < 0 && Math.abs(p.x) < -p.z * 20 && Math.abs(p.y) < -p.z * 20;
    v.x = v.ahead ? width / 2 - (p.x / p.z) * focal : 0;
    v.y = v.ahead ? height / 2 + (p.y / p.z) * focal : 0;
  }
  for (const v of bodies) {
    if (v.body.kind === 'star') continue;
    const parent = bodies.find((o) => o.body === v.body.parent)!;
    if (v.body.gone) {
      v.separation = 0;
      continue;
    }
    const orbit = ((v.body.ellipse ? pathSize(v.body.ellipse) : 0) * 1e3 * focal) / Math.max(parent.distance, 1);
    v.separation = Math.max(smoothstep(12, 30, orbit), smoothstep(1, 4, v.pixelRadius));
  }
}
