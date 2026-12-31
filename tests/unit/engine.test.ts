import { describe, expect, it } from 'vitest';
import { depthResolution, logDepth } from '../../src/engine/core/depth';
import { hashInts, hashString, objectSeed } from '../../src/engine/core/hash';
import { quat } from '../../src/engine/core/quatd';
import { Rng } from '../../src/engine/core/rng';
import { AU, LIGHT_SPEED } from '../../src/engine/core/units';
import { length, vec3 } from '../../src/engine/core/vec3d';
import { Engine } from '../../src/engine/Engine';
import { emptyIntent } from '../../src/engine/input/intent';
import { MAX_UNIX_MS, MIN_UNIX_MS, RATES, SimClock, yearOf, yearStart } from '../../src/engine/sim/clock';
import { Flight, MAX_LOG_SPEED, MAX_SPEED } from '../../src/engine/sim/flight';
import { createTestScene } from '../../src/engine/testScene';
import { generateTestSector } from '../../src/engine/testStars';
import { AdaptiveResolution } from '../../src/render/AdaptiveResolution';
import { ResourceTracker } from '../../src/render/ResourceTracker';
import { formatDate, formatDistance, formatSpeed } from '../../src/ui/format';

describe('seeded generation', () => {
  it('matches fixed reference values', () => {
    // If these change, every saved universe changes. Bump the generator version instead.
    const rng = new Rng(12345);
    expect([hashString('cosmos-1'), hashInts(1, -2, 3), rng.nextUint(), rng.nextUint()]).toMatchInlineSnapshot(`
      [
        3329112469,
        2552921691,
        3491664854,
        3512409393,
      ]
    `);
  });

  it('separates neighbouring seeds', () => {
    const seen = new Set<number>();
    for (let x = -10; x < 10; x++)
      for (let y = -10; y < 10; y++)
        for (let i = 0; i < 50; i++) seen.add(objectSeed(7, { x, y, z: 0 }, i, 1));
    // 20,000 random 32-bit values collide about 0.05 times on average.
    expect(seen.size).toBeGreaterThanOrEqual(19_998);
  });

  it('is uniform enough', () => {
    const rng = new Rng(3);
    const bins = Array.from({ length: 10 }, () => 0);
    for (let i = 0; i < 100_000; i++) bins[Math.floor(rng.next() * 10)]!++;
    for (const n of bins) expect(Math.abs(n - 10_000)).toBeLessThan(500);
  });

  it('rebuilds a sector identically, and differently for another seed', () => {
    const a = generateTestSector(5, 1, -2, 3);
    expect(generateTestSector(5, 1, -2, 3)).toEqual(a);
    expect(generateTestSector(6, 1, -2, 3).positions).not.toEqual(a.positions);
  });
});

describe('flight', () => {
  const fly = (fps: number) => {
    const { system } = createTestScene();
    const t = { frame: system, position: vec3(), velocity: vec3(), orientation: quat() };
    const flight = new Flight();
    flight.setLogSpeed(3);
    for (let i = 0; i < fps * 2; i++) flight.step(t, { ...emptyIntent(), moveZ: -1 }, 1 / fps);
    for (let i = 0; i < fps; i++) flight.step(t, emptyIntent(), 1 / fps);
    return t.position.z;
  };

  it('covers the same ground at 30 and 144 fps', () => {
    expect(fly(30)).toBeCloseTo(fly(144), 3);
    // 2 s at 1 km/s, in kilometres. Spin-up and coasting cancel out.
    expect(fly(60)).toBeCloseTo(-2, 2);
  });

  it('spans m/s to many times light speed and stays in range', () => {
    const flight = new Flight();
    flight.setLogSpeed(-5);
    expect(flight.cruiseSpeed).toBe(1);
    flight.setLogSpeed(99);
    expect(flight.logSpeed).toBe(MAX_LOG_SPEED);
    expect(MAX_SPEED / LIGHT_SPEED).toBeGreaterThan(1e12);
  });
});

describe('engine', () => {
  it('runs commands on the next update and reports 1 AU', () => {
    const engine = new Engine('test', () => 0, 'test');
    engine.dispatch({ type: 'goTo', id: 'light' });
    expect(engine.snapshot().targetId).toBe('au');
    engine.update(0.016);
    expect(engine.snapshot().targetId).toBe('light');
    engine.dispatch({ type: 'goTo', id: 'au' });
    engine.update(0.016);
    const light = engine.relative(vec3(), engine.frames.system, vec3());
    expect(length(light) / AU).toBeCloseTo(1, 6);
    expect(engine.snapshot().step32).toBe(16_384);
  });

  it('starts every site in the frame it belongs to', () => {
    const engine = new Engine('test', () => 0, 'test');
    for (const s of engine.test!.sites) {
      engine.dispatch({ type: 'goTo', id: s.id });
      engine.update(0);
      expect(engine.camera.frame).toBe(s.frame);
    }
  });
});

describe('clock', () => {
  const start = Date.UTC(2031, 4, 6);

  it('round-trips a date and advances', () => {
    const clock = new SimClock(start);
    clock.advance(86_400);
    expect(clock.unixMs - start).toBeCloseTo(86_400_000, 0);
  });

  it('pauses, reverses and changes rate', () => {
    const clock = new SimClock(start);
    clock.changeRate(5);
    clock.advance(2);
    expect(clock.unixMs - start).toBeCloseTo(2 * 864e5, 0);
    clock.reversed = true;
    clock.advance(3);
    expect(clock.unixMs - start).toBeCloseTo(-864e5, 0);
    clock.paused = true;
    clock.advance(100);
    expect(clock.unixMs - start).toBeCloseTo(-864e5, 0);
  });

  it('has a year and a date for every time it can reach', () => {
    for (const y of [-1e9, -2_450_000, -270_001, -2999, 0, 1, 1999, 2026, 9999, 270_001, 2_450_000, 1e9]) {
      expect(Math.abs(yearOf(yearStart(y) + 864e5 * 40) - y)).toBeLessThanOrEqual(0);
    }
    expect(formatDate(yearStart(2_450_000) + 1e9)).toEqual({ day: '2,450,000 AD', time: '' });
    expect(formatDate(yearStart(-2_449_999) + 1e9).day).toBe('2,450,000 BC');
    expect(formatDate(yearStart(3000)).day).toBe('1 Jan 3000');
  });

  it('keeps time at every speed, both ways', () => {
    RATES.forEach(({ seconds }, i) => {
      const clock = new SimClock(start);
      clock.changeRate(i);
      for (let k = 0; k < 60; k++) clock.advance(1 / 60);
      expect((clock.unixMs - start) / (seconds * 1000)).toBeCloseTo(1, 3);
      clock.reversed = true;
      for (let k = 0; k < 60; k++) clock.advance(1 / 60);
      expect(Math.abs(clock.unixMs - start) / (seconds * 1000)).toBeLessThan(0.001);
    });
    // Even in real time, a billion years from now, where a day is only known to a few seconds.
    const far = new SimClock(yearStart(9e8));
    const from = far.daysSinceJ2000;
    for (let k = 0; k < 60 * 600; k++) far.advance(1 / 60);
    expect((far.daysSinceJ2000 - from) * 86_400).toBeGreaterThan(590);
  });

  it('stops after a billion years', () => {
    const clock = new SimClock(start);
    clock.changeRate(99);
    clock.advance(1e3);
    // Days are only known to a few seconds this far out.
    expect(Math.abs(clock.unixMs - MAX_UNIX_MS)).toBeLessThan(1e4);
    expect(clock.paused).toBe(true);
    clock.reversed = true;
    clock.paused = false;
    clock.advance(1);
    expect(clock.paused).toBe(false);
    clock.advance(1e4);
    expect(Math.abs(clock.unixMs - MIN_UNIX_MS)).toBeLessThan(1e4);
    expect(clock.paused).toBe(true);
    expect(formatDate(yearStart(-2999)).day).toBe('1 Jan 3000 BC');
  });
});

describe('log depth', () => {
  it('resolves a few parts per million at every distance', () => {
    for (const d of [1e3, 1e6, AU, 30 * AU]) expect(depthResolution(d) / d).toBeLessThan(3e-6);
    expect(logDepth(30 * AU)).toBeLessThan(1);
  });

  it('agrees with the depth function it describes', () => {
    const d = 1e6;
    const step = logDepth(d + depthResolution(d)) - logDepth(d);
    expect(step * 2 ** 24).toBeCloseTo(1, 3);
  });
});

describe('adaptive resolution', () => {
  const run = (a: AdaptiveResolution, fps: number, seconds: number) => {
    for (let i = 0; i < fps * seconds; i++) a.sample(1 / fps);
  };
  const make = () => new AdaptiveResolution({ targetFps: 60, minScale: 0.5, window: 1 });

  it('drops to the floor when slow, then recovers', () => {
    const a = make();
    run(a, 25, 20);
    expect(a.scale).toBe(0.5);
    run(a, 60, 120);
    expect(a.scale).toBe(1);
  });

  it('ignores hidden tabs and stays put at the target', () => {
    const a = make();
    for (let i = 0; i < 10; i++) a.sample(3);
    run(a, 60, 20);
    expect(a.scale).toBe(1);
  });
});

describe('resource tracker', () => {
  it('returns to zero after disposal', () => {
    let disposed = 0;
    const tracker = new ResourceTracker();
    const item = tracker.add({ dispose: () => disposed++ }, 100);
    tracker.add(item, 40);
    expect(tracker.bytes).toBe(40);
    tracker.dispose();
    expect([disposed, tracker.bytes, tracker.count]).toEqual([1, 0, 0]);
  });
});

describe('formatting', () => {
  it('picks readable units', () => {
    expect(formatSpeed(LIGHT_SPEED * 2)).toEqual(['2.00', 'c']);
    expect(formatSpeed(12_300)).toEqual(['12.3', 'km/s']);
    expect(formatDistance(AU)).toEqual(['1.00', 'AU']);
  });
});
