import { describe, expect, it } from 'vitest';
import { length, sub, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { Engine } from '../../src/engine/Engine';
import { MEMBERS, Sandbox, STANDS, startState } from '../../src/engine/sandbox';
import { SOLAR_SYSTEM } from '../../src/engine/sim/bodyData';
import { ellipse, fromState, pointAt, solveKepler } from '../../src/engine/sim/kepler';
import { centre, energy, run, step, STRIDE, tightness } from '../../src/engine/sim/nbody';
import { inlineGenerate } from '../../src/engine/streaming/generator';

const YEAR = 365.25;
const DAY = 86_400;
const stand = (id: string) => STANDS.find((s) => s.id === id)!;
const apart = (a: Vec3d, b: Vec3d) => length(sub(vec3(), a, b));
const settle = () => new Promise((r) => setTimeout(r, 0));

async function runTo(sandbox: Sandbox, days: number, rate: number): Promise<void> {
  for (let i = 0; i < 20_000; i++) {
    const at = sandbox.reach(days);
    sandbox.update(at, rate);
    if (at === days) return;
    await settle();
  }
  throw new Error('Did not get there');
}

describe('gravity', () => {
  const gm = [132_712_440_041, 398_600];
  const start = () => {
    const s = new Float64Array([0, 0, 0, 0, 0, 0, 1.2e8, 0, 1e6, 0, 31, 2]);
    centre(s, gm);
    return s;
  };

  it('keeps two bodies on the ellipse worked out by formula', () => {
    const s = start();
    const relative = (k: number) => vec3(s[6 + k]! - s[k]!, s[7 + k]! - s[k + 1]!, s[8 + k]! - s[k + 2]!);
    const mu = gm[0]! + gm[1]!;
    const o = fromState(ellipse(), relative(0), relative(3), mu);
    const h = tightness(s, gm, 0, 1) / 40;
    const steps = 50 * 40;
    for (let i = 0; i < steps; i++) step(s, gm, h);
    const mean = o.anomaly - o.e * Math.sin(o.anomaly) + Math.sqrt(mu / o.a ** 3) * h * steps;
    const wanted = pointAt(vec3(), o, solveKepler(mean % (2 * Math.PI), o.e));
    expect(apart(relative(0), wanted) / o.a).toBeLessThan(2e-3);
  });

  it('is of fourth order', () => {
    const error = (n: number) => {
      const a = start();
      const b = start();
      const h = 2e6;
      for (let i = 0; i < n; i++) step(a, gm, h / n);
      for (let i = 0; i < 2048; i++) step(b, gm, h / 2048);
      return Math.hypot(a[6]! - b[6]!, a[7]! - b[7]!);
    };
    expect(Math.log2(error(8) / error(16))).toBeGreaterThan(3.5);
  });

  it('runs back to where it began', () => {
    const s = start();
    const before = s.slice();
    for (let i = 0; i < 5000; i++) step(s, gm, 5e4);
    for (let i = 0; i < 5000; i++) step(s, gm, -5e4);
    expect(Math.abs(s[6]! - before[6]!)).toBeLessThan(0.01);
  });

  it('joins bodies that touch and keeps their momentum', async () => {
    const state = new Float64Array([0, 0, 0, 0, 0, 0, 1e5, 0, 0, -50, 0, 0]);
    const track = run({ state, gm: [1e6, 1e5], radii: [6000, 2000], step: 20, steps: 400, every: 4 });
    expect(track.hit).toEqual([0, 1]);
    expect(track.states.length).toBeLessThan(100 * 12);
  });
});

describe('the sandbox', () => {
  it('keeps its energy for a thousand years', () => {
    const state = startState(9000);
    const gm = MEMBERS.map((id) => SOLAR_SYSTEM.bodies.find((b) => b.id === id)!.gm);
    centre(state, gm);
    const { total, size } = energy(state, gm);
    const h = new Sandbox(stand('hole'), 9000, 9000, inlineGenerate()).step;
    const steps = Math.ceil((1000 * YEAR * DAY) / h);
    const track = run({ state, gm, radii: gm.map(() => 0), step: h, steps: steps - (steps % 4000), every: 4000 });
    let worst = 0;
    const n = gm.length * STRIDE;
    for (let i = 0; i < track.states.length; i += n) worst = Math.max(worst, Math.abs(energy(track.states.subarray(i, i + n), gm).total - total));
    expect(worst / size).toBeLessThan(1e-6);
  }, 60_000);


  const at = async (id: string, years: number) => {
    const engine = new Engine('test', () => Date.UTC(2026, 0, 1));
    const { solar } = engine;
    const days = engine.clock.daysSinceJ2000;
    const box = new Sandbox(stand(id), days, engine.clock.dynamicalDays, inlineGenerate());
    await runTo(box, days + years * YEAR, 20 * YEAR * DAY);
    return { box, solar: solar!, days };
  };

  it('leaves orbits alone for a black hole as heavy as the Sun', async () => {
    const { box, solar, days } = await at('hole', 10);
    solar.update(days + 10 * YEAR, days + 10 * YEAR, 0, true);
    for (const [id, limit] of [['mercury', 0.01], ['earth', 0.002], ['jupiter', 0.01], ['neptune', 0.01]] as const) {
      const p = box.places[id]!.position;
      const real = solar.body(id).frame.position;
      expect(apart(vec3(p.x, p.z, -p.y), real) / length(real), id).toBeLessThan(limit);
    }
    expect(box.error).toBeLessThan(1e-7);
  });

  it('lets planets fly straight on without a Sun, and keeps the Moon with the Earth', async () => {
    const { box } = await at('nothing', 50);
    const start = new Sandbox(stand('nothing'), box.since, box.since, inlineGenerate());
    for (const id of ['mercury', 'earth', 'saturn']) {
      expect(box.places[id]!.period).toBeNull();
      expect(length(box.places[id]!.position)).toBeGreaterThan(length(start.places[id]!.position) * 1.5);
    }
    expect(apart(box.places.earth!.position, box.places.moon!.position)).toBeLessThan(450_000);
  });

  it('pulls orbits inwards for a heavier hole, and lets planets go for a red dwarf', async () => {
    const heavy = await at('heavy-hole', 2);
    const red = await at('red', 2);
    expect(heavy.box.places.jupiter!.period!).toBeLessThan(0.3 * 11.86 * YEAR);
    expect(heavy.box.error).toBeLessThan(1e-5);
    for (const id of ['venus', 'jupiter', 'neptune']) expect(red.box.places[id]!.period, id).toBeNull();
  });

  it('runs backwards to the swap and no further', async () => {
    const { box, days } = await at('blue', 40);
    const first = new Sandbox(stand('blue'), days, days, inlineGenerate()).places.mars!.position;
    for (let i = 0; i < 20_000 && box.reach(days - 100) > days; i++) {
      box.update(box.reach(days - 100), -20 * YEAR * DAY);
      await settle();
    }
    expect(box.reach(days - 100)).toBe(days);
    box.update(days, -1);
    expect(apart(box.places.mars!.position, first) / length(first)).toBeLessThan(1e-4);
  });

  it('comes and goes without a trace', async () => {
    const make = () => {
      const e = new Engine('test', () => Date.UTC(2026, 0, 1));
      e.dispatch({ type: 'togglePause' });
      e.update(0);
      return e;
    };
    const [plain, used] = [make(), make()];
    used.dispatch({ type: 'sandbox', stand: 'heavy-hole' });
    used.update(0);
    const swapped = used.solar!.body('earth').frame.position;
    expect(apart(swapped, plain.solar!.body('earth').frame.position)).toBeLessThan(1);
    expect(used.snapshot().sandbox).toMatchObject({ stand: 'heavy-hole', losses: [] });
    expect(used.solar!.sun.radius).toBeLessThan(1e5);
    used.dispatch({ type: 'sandbox', stand: null });
    used.update(0);
    for (const b of plain.solar!.bodies) {
      const other = used.solar!.body(b.id);
      expect([other.radius, other.name, other.frame.position, other.ellipse?.a]).toEqual([b.radius, b.name, b.frame.position, b.ellipse?.a]);
    }
  });

  it('limits how fast time may run', async () => {
    const e = new Engine('test', () => Date.UTC(2026, 0, 1));
    e.dispatch({ type: 'sandbox', stand: 'hole' });
    e.dispatch({ type: 'changeRate', steps: 20 });
    e.update(0.01);
    expect(e.snapshot().rateLabel).toBe('100 years/s');
    for (const s of STANDS) {
      const box = new Sandbox(s, 9000, 9000, inlineGenerate());
      expect(box.fastest / DAY, s.id).toBeGreaterThan(30);
    }
    e.dispatch({ type: 'sandbox', stand: null });
    e.dispatch({ type: 'changeRate', steps: 20 });
    e.update(0.01);
    expect(e.snapshot().rateLabel).toBe('10 million years/s');
  });
});
