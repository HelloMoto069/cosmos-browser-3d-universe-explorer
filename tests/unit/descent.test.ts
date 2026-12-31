import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine/Engine';
import { rotate, rotateInverse } from '../../src/engine/core/quatd';
import { addScaled, distance, dot, length, normalize, scale, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { inlineGenerate, type Generate } from '../../src/engine/streaming/generator';
import { fileHeights } from '../fixtures/heights';

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
/** Patches with few vertices: only the flight is tested here. */
const inline = inlineGenerate();
const quick: Generate = (request) => inline((request.type === 'patch' ? { ...request, cells: 8 } : request) as never);
const NOW = Date.UTC(2026, 5, 1);

/** Height above the true ground, in metres. */
function heightOf(engine: Engine): number {
  const ground = engine.ground!;
  const p = vec3();
  const { camera } = engine;
  if (camera.frame === ground.frame) return length(camera.position) - ground.radiusBelow(camera.position);
  rotateInverse(p, ground.host.orientation, camera.position);
  return length(p) - ground.radiusBelow(p);
}

describe('flying down', () => {
  const start = () => {
    const engine = new Engine('test', () => NOW, 'solar', quick, fileHeights);
    engine.terrainDetail = { reach: 1, keep: 400, perUpdate: 24, parallel: 24 };
    return engine;
  };

  for (const id of ['earth', 'moon', 'mars', 'jupiter', 'phobos', 'venus']) {
    it(`descends to ${id} in daylight, level with the horizon`, async () => {
      const engine = start();
      engine.dispatch({ type: 'goTo', id });
      for (let i = 0; i < 260; i++) engine.update(0.05);
      engine.dispatch({ type: 'descend' });
      let lowest = Infinity;
      for (let i = 0; i < 500; i++) {
        engine.update(0.05);
        if (i % 4 === 0) await settle();
        if (engine.ground?.state === 'ready') lowest = Math.min(lowest, heightOf(engine));
      }
      const { camera, ground } = engine;
      expect(ground!.host.id).toBe(id);
      expect(camera.frame).toBe(ground!.frame);
      expect(engine.snapshot().travelling).toBe(false);
      if (id !== 'jupiter') expect(lowest).toBeGreaterThan(1.9);
      expect(heightOf(engine)).toBeLessThan(700);
      const up = normalize(vec3(), camera.position);
      const sun = normalize(vec3(), rotateInverse(vec3(), ground!.host.orientation, engine.solar!.sun.frame === ground!.host.frame ? vec3() : toSun(engine)));
      expect(dot(up, sun)).toBeGreaterThan(0.2);
      expect(Math.abs(dot(rotate(vec3(), camera.orientation, vec3(1, 0, 0)), up))).toBeLessThan(0.06);
    }, 30_000);
  }

  const toSun = (engine: Engine): Vec3d => {
    // The host's place in the Solar System frame, turned round.
    const out = vec3();
    for (let f = engine.ground!.host.frame; f.kind === 'planet'; f = f.parent!) addScaled(out, out, f.position, f.parent!.metresPerUnit);
    return scale(out, out, -1);
  };

  it('never goes below the ground in a full-speed dive, at any time speed', async () => {
    // Real time, and a year every second.
    for (const steps of [0, 20]) {
      const engine = start();
      engine.dispatch({ type: 'changeRate', steps });
      engine.dispatch({ type: 'goTo', id: 'mars' });
      for (let i = 0; i < 260; i++) engine.update(0.05);
      engine.dispatch({ type: 'setLogSpeed', value: 14 });
      const forward = engine.input;
      const push = () => forward.setStick(0, 1);
      let lowest = Infinity;
      for (let i = 0; i < 900; i++) {
        push();
        engine.update(1 / 30);
        if (i % 20 === 0) await settle();
        if (engine.ground?.state === 'ready') lowest = Math.min(lowest, heightOf(engine));
      }
      expect(engine.ground?.host.id).toBe('mars');
      expect(lowest).toBeGreaterThan(1.99);
      expect(lowest).toBeLessThan(steps ? 1e6 : 200);
    }
  }, 60_000);

  it('does not jump when it starts to turn with the ground', async () => {
    const engine = start();
    const mars = engine.solar!.body('mars');
    engine.dispatch({ type: 'goTo', id: 'mars' });
    for (let i = 0; i < 260; i++) engine.update(0.05);
    await settle();
    const { camera } = engine;
    const inFrame = () => (camera.frame === mars.frame ? { ...camera.position } : rotate(vec3(), mars.orientation, camera.position));
    engine.dispatch({ type: 'setLogSpeed', value: 6 });
    let last = inFrame();
    let entered = false;
    for (let i = 0; i < 2000 && !entered; i++) {
      engine.input.setStick(0, 1);
      engine.update(1 / 60);
      const now = inFrame();
      expect(distance(now, last)).toBeLessThan((1e6 * 1.05) / 60 + 1);
      last = now;
      entered = camera.frame.kind === 'ground';
    }
    expect(entered).toBe(true);
  });

  it('keeps working without its height file', async () => {
    const engine = new Engine('test', () => NOW, 'solar', quick, () => Promise.reject(new Error('missing')));
    await settle();
    engine.dispatch({ type: 'goTo', id: 'moon' });
    for (let i = 0; i < 260; i++) engine.update(0.05);
    await settle();
    engine.dispatch({ type: 'descend' });
    for (let i = 0; i < 400; i++) {
      engine.update(0.05);
      if (i < 5) await settle();
    }
    expect(engine.snapshot().terrain?.state).toBe('failed');
    expect(heightOf(engine)).toBeLessThan(20);
    expect(heightOf(engine)).toBeGreaterThan(1.9);
  });
});
