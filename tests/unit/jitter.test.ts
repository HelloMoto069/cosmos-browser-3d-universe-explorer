import { describe, expect, it } from 'vitest';
import { cameraRelative, naiveCameraRelative } from '../../src/engine/core/floatingOrigin';
import { fromAxisAngle, quat, rotateInverse, type Quatd } from '../../src/engine/core/quatd';
import { Rng } from '../../src/engine/core/rng';
import { AU, KM } from '../../src/engine/core/units';
import { normalize, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { createTestScene } from '../../src/engine/testScene';

const f = Math.fround;
const HEIGHT = 1080;
const FOCAL = HEIGHT / 2 / Math.tan(Math.PI / 6);

/** Screen position using float32 for every step the GPU performs. */
function gpuProject(center: Vec3d, corner: Vec3d, q: Quatd): [number, number] {
  // three.js builds the model-view matrix on the CPU and uploads it as float32.
  const t = rotateInverse(vec3(), q, center);
  const axes = [vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)].map((a) => rotateInverse(vec3(), q, a));
  const row = (k: 'x' | 'y' | 'z') => {
    let sum = f(f(axes[0]![k]) * f(corner.x));
    sum = f(sum + f(f(axes[1]![k]) * f(corner.y)));
    sum = f(sum + f(f(axes[2]![k]) * f(corner.z)));
    return f(sum + f(t[k]));
  };
  const w = f(-row('z'));
  return [f(f(row('x') * f(FOCAL)) / w), f(f(row('y') * f(FOCAL)) / w)];
}

/** The same in float64, from offsets we know exactly. */
function truthProject(p: Vec3d, q: Quatd): [number, number] {
  const v = rotateInverse(vec3(), q, p);
  return [(v.x * FOCAL) / -v.z, (v.y * FOCAL) / -v.z];
}

/** Worst screen error over many small camera moves around the 1 AU anchor. */
function worstError(convert: typeof cameraRelative): number {
  const { system } = createTestScene();
  const rng = new Rng(42);
  const anchor = vec3((0.6 * AU) / KM, 0, (0.8 * AU) / KM);
  let worst = 0;
  for (let i = 0; i < 5_000; i++) {
    const axis = normalize(vec3(), vec3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)));
    const q = fromAxisAngle(quat(), axis, rng.range(-0.3, 0.3));
    const camera = vec3(rng.range(-3, 3), rng.range(-3, 3), rng.range(6, 40));
    const corner = vec3(rng.next() < 0.5 ? -0.5 : 0.5, rng.next() < 0.5 ? -0.5 : 0.5, 0.5);
    const cameraKm = vec3(anchor.x + camera.x / KM, anchor.y + camera.y / KM, anchor.z + camera.z / KM);
    const relative = convert(vec3(), system, anchor, system, cameraKm);
    const [x, y] = gpuProject(relative, corner, q);
    const [tx, ty] = truthProject(
      vec3(corner.x - camera.x, corner.y - camera.y, corner.z - camera.z),
      q,
    );
    const error = Math.hypot(x - tx, y - ty);
    worst = Math.max(worst, Number.isFinite(error) ? error : Infinity);
  }
  return worst;
}

describe('a 1 m cube, 1 AU from the origin, on a 1080p screen', () => {
  it('stays within 0.05 px with the floating origin', () => {
    expect(worstError(cameraRelative)).toBeLessThan(0.05);
  });

  it('is visibly wrong without it, so this test can detect jitter', () => {
    expect(worstError(naiveCameraRelative)).toBeGreaterThan(1);
  });
});
