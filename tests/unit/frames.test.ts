import { describe, expect, it } from 'vitest';
import { cameraRelative, floatStep } from '../../src/engine/core/floatingOrigin';
import {
  Frame,
  pointFromParent,
  pointToParent,
  relativeOrientation,
  resolveFrame,
  type Traveller,
} from '../../src/engine/core/frames';
import { fromAxisAngle, quat, rotate } from '../../src/engine/core/quatd';
import { Rng } from '../../src/engine/core/rng';
import { AU, KM, LIGHT_SPEED, LIGHT_YEAR, PARSEC } from '../../src/engine/core/units';
import { copy, length, normalize, sub, vec3 } from '../../src/engine/core/vec3d';
import { createTestScene } from '../../src/engine/testScene';

const AU_KM = AU / KM;

function tree() {
  const { universe, galaxy, system, planet } = createTestScene();
  const moon = new Frame({
    id: 'moon',
    name: 'Nested',
    kind: 'planet',
    metresPerUnit: 1,
    parent: planet,
    position: vec3(2e7, 1e7, 0),
    orientation: fromAxisAngle(quat(), normalize(vec3(), vec3(1, 2, 3)), 1.1),
    enterRadius: 1e6,
    exitRadius: 2e6,
  });
  return { universe, galaxy, system, planet, moon };
}

describe('units', () => {
  it('agree with independently known ratios', () => {
    expect(PARSEC / LIGHT_YEAR).toBeCloseTo(3.261563777, 8);
    expect(PARSEC / AU).toBeCloseTo(206264.806247, 5);
    expect(AU / LIGHT_SPEED).toBeCloseTo(499.004784, 5);
  });
});

describe('frame conversion', () => {
  it('round-trips points through a tilted, offset frame', () => {
    const { planet } = tree();
    const rng = new Rng(1);
    for (let i = 0; i < 200; i++) {
      const p = vec3(rng.range(-6e7, 6e7), rng.range(-6e7, 6e7), rng.range(-6e7, 6e7));
      const back = pointFromParent(vec3(), planet, pointToParent(vec3(), planet, p));
      // The system frame resolves about 0.03 mm at 1 AU.
      expect(length(sub(vec3(), back, p))).toBeLessThan(2e-4);
    }
  });

  it('gives opposite vectors when object and camera swap across frames', () => {
    const { system, moon } = tree();
    const p = vec3(10, 20, 30);
    const c = vec3(0.5 * AU_KM, 0.1 * AU_KM, 0);
    const ab = cameraRelative(vec3(), moon, p, system, c);
    const ba = cameraRelative(vec3(), system, c, moon, p);
    const turned = rotate(vec3(), relativeOrientation(quat(), moon, system), ba);
    expect(length(sub(vec3(), ab, vec3(-turned.x, -turned.y, -turned.z)))).toBeLessThan(1e-3);
  });

  it('keeps exact metre offsets between neighbours 1 AU out', () => {
    const { system } = tree();
    const a = vec3(0.6 * AU_KM, 0, 0.8 * AU_KM);
    const b = vec3(a.x + 0.001, 0, a.z);
    expect(cameraRelative(vec3(), system, b, system, a).x).toBeCloseTo(1, 4);
  });

  it('knows float step sizes', () => {
    expect(floatStep(1, 52)).toBe(Number.EPSILON);
    expect(floatStep(AU, 23)).toBe(16_384);
  });
});

describe('frame switching', () => {
  const traveller = (frame: Frame, position = vec3()): Traveller => ({
    frame,
    position,
    velocity: vec3(0, 0, -500),
    orientation: fromAxisAngle(quat(), vec3(0, 1, 0), 0.7),
  });

  it('preserves place, heading and velocity when crossing into a tilted frame', () => {
    const { system, planet } = tree();
    const t = traveller(system, vec3(planet.position.x + 50_000, planet.position.y, planet.position.z));
    const landmark = vec3(planet.position.x, 9_000, planet.position.z);
    const view = () => {
      const r = cameraRelative(vec3(), system, landmark, t.frame, t.position);
      // Express both in camera space, which must not change.
      const inv = quat(-t.orientation.x, -t.orientation.y, -t.orientation.z, t.orientation.w);
      return { r: rotate(vec3(), inv, r), v: rotate(vec3(), inv, t.velocity) };
    };
    const before = view();
    expect(resolveFrame(t)).toBe(true);
    expect(t.frame).toBe(planet);
    const after = view();
    expect(length(sub(vec3(), after.r, before.r))).toBeLessThan(1e-3);
    expect(length(sub(vec3(), after.v, before.v))).toBeLessThan(1e-9);
  });

  it('does not flicker between the enter and exit radii', () => {
    const { system, planet } = tree();
    const t = traveller(planet, vec3(planet.enterRadius * 1.2, 0, 0));
    expect(resolveFrame(t)).toBe(false);
    const outside = pointToParent(vec3(), planet, copy(vec3(), t.position));
    expect(resolveFrame(traveller(system, outside))).toBe(false);
  });

  it('climbs several levels in one step and comes back down', () => {
    const { universe, planet, moon } = tree();
    const t = traveller(moon, vec3(5 * 1e6 * PARSEC, 0, 0));
    resolveFrame(t);
    expect(t.frame).toBe(universe);
    pointToParent(t.position, moon, vec3());
    t.frame = planet;
    resolveFrame(t);
    expect(t.frame).toBe(moon);
  });
});
