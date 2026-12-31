import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cameraRelative } from '../../src/engine/core/floatingOrigin';
import { relativeOrientation } from '../../src/engine/core/frames';
import { quat, rotate, type Quatd } from '../../src/engine/core/quatd';
import { PARSEC } from '../../src/engine/core/units';
import { copy, distance, dot, length, normalize, scale, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { galaxyId, type Galaxy } from '../../src/engine/deepSpace';
import { Engine } from '../../src/engine/Engine';
import { movePlanets } from '../../src/engine/planets';
import { galaxiesIn } from '../../src/engine/procgen/galaxyField';
import { RATES, yearStart } from '../../src/engine/sim/clock';
import { DATA_FROM, DATA_TO, tooFast } from '../../src/engine/sim/dataRange';
import { TURN_AT_SUN } from '../../src/engine/sim/galaxyTurn';
import { equatorialToEcliptic } from '../../src/engine/sim/rotation';
import { SolarSystem, toScene } from '../../src/engine/solarSystem';
import { DRIFT_YEARS, StarCatalog } from '../../src/engine/stars/catalog';
import type { StarText } from '../../src/engine/stars/format';
import { StarSystems } from '../../src/engine/stars/starSystems';

const DEG = Math.PI / 180;
const YEAR = 365.25;
const START = Date.UTC(2026, 5, 1);
const angle = (a: Vec3d, b: Vec3d) => Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b)))) / DEG;
const turned = (a: Quatd, b: Quatd) => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)));

const file = readFileSync('public/data/stars.bin');
const load = () =>
  new StarCatalog(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer,
    JSON.parse(readFileSync('public/data/star-names.json', 'utf8')) as StarText,
  );
const catalog = load();
const find = (name: string, c = catalog): number => c.search(name)[0]!.index;

const setRate = (engine: Engine, label: string) => {
  const i = RATES.findIndex((r) => r.label === label);
  engine.dispatch({ type: 'changeRate', steps: i - engine.clock.rateIndex });
};
const run = (engine: Engine, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    engine.update(1 / 60);
    each?.();
  }
};

describe('planets beyond the data', () => {
  const at = (days: number) => {
    const solar = new SolarSystem();
    solar.update(days, days);
    return solar.bodies.map((b) => ({ id: b.id, p: { ...b.frame.position }, q: { ...b.orientation }, a: b.ellipse?.a ?? 0, e: b.ellipse?.e ?? 0, scale: b.frame.parent!.metresPerUnit }));
  };

  it.each([DATA_FROM, DATA_TO])('carries on smoothly at day %d', (edge) => {
    // As much before the edge as after it.
    const step = 0.01;
    const [a, b, c] = [at(edge - step), at(edge), at(edge + step)] as const;
    a.forEach((before, i) => {
      if (before.id === 'sun') return;
      const [one, two] = [distance(before.p, b[i]!.p), distance(b[i]!.p, c[i]!.p)];
      expect(Math.abs(two / one - 1), before.id).toBeLessThan(0.02);
      // Phobos also rocks to and fro by a degree on every orbit, which stops at the edge.
      expect(Math.abs(turned(before.q, b[i]!.q) - turned(b[i]!.q, c[i]!.q)), before.id).toBeLessThan(0.005);
    });
  });

  it.each([-1e9, -1e6, 5000, 1e6, 1e9])('keeps every body on its orbit in the year %d', (year) => {
    const edge = at(year < 0 ? DATA_FROM : DATA_TO);
    at(year * YEAR).forEach((b, i) => {
      if (b.id === 'sun') return;
      const away = (length(b.p) * b.scale) / 1000;
      expect(b.e, b.id).toBeCloseTo(edge[i]!.e, 9);
      expect(away, b.id).toBeGreaterThan(b.a * (1 - b.e) * 0.999);
      expect(away, b.id).toBeLessThan(b.a * (1 + b.e) * 1.001);
      expect(Math.hypot(b.q.x, b.q.y, b.q.z, b.q.w), b.id).toBeCloseTo(1, 9);
    });
  });
});

describe('moons beyond the data', () => {
  it('keep the face they had turned to their planet', () => {
    const solar = new SolarSystem();
    const facing = (id: string, days: number) => {
      solar.update(days, days);
      const { orientation, frame } = solar.body(id);
      const x = rotate(vec3(), orientation, vec3(1, 0, 0));
      return dot(x, normalize(vec3(), frame.position));
    };
    for (const id of ['moon', 'io', 'titan', 'triton']) {
      expect(Math.abs(facing(id, DATA_TO)), id).toBeGreaterThan(0.9);
      expect(Math.abs(facing(id, 9e8 * YEAR + 0.3)), id).toBeGreaterThan(0.9);
    }
  });
});

describe('time too fast to show', () => {
  it('holds a planet still, then puts it where it belongs', () => {
    const solar = new SolarSystem();
    const earth = solar.body('earth');
    solar.update(9000, 9000);
    const before = copy(vec3(), earth.frame.position);
    solar.update(9100, 9100, 10 * YEAR * 86_400);
    expect([earth.held, distance(before, earth.frame.position)]).toEqual([true, 0]);
    solar.update(9200, 9200, 86_400);
    const expected = new SolarSystem();
    expected.update(9200, 9200);
    expect([earth.held, distance(expected.body('earth').frame.position, earth.frame.position)]).toEqual([false, 0]);
  });

  it('holds the inner planets first', () => {
    const solar = new SolarSystem();
    const moving = (label: string) => {
      const { seconds } = RATES.find((r) => r.label === label)!;
      solar.update(0, 0, seconds);
      return solar.bodies.filter((b) => b.kind === 'planet' && !b.held).map((b) => b.id);
    };
    expect(moving('1 month/s')).toHaveLength(8);
    expect(moving('10 years/s')).toEqual(['jupiter', 'saturn', 'uranus', 'neptune']);
    expect(moving('100 years/s')).toEqual(['uranus', 'neptune']);
    expect(moving('1,000 years/s')).toEqual([]);
  });

  it('never flashes the ground of any world', () => {
    const engine = new Engine('cosmos', () => START);
    const solar = engine.solar!;
    for (const { seconds } of RATES) {
      const days = seconds / 86_400 / 60;
      const crossings = new Map<string, number>();
      const last = new Map<string, number>();
      for (let i = 0; i < 120; i++) {
        solar.update(i * days, i * days, seconds);
        for (const b of solar.bodies) {
          if (b.id === 'sun') continue;
          const toSun = cameraRelative(vec3(), solar.sun.frame, solar.sun.position, b.frame, vec3());
          const light = Math.sign(dot(toSun, rotate(vec3(), b.orientation, vec3(1, 0, 0))));
          if (light !== (last.get(b.id) ?? light)) crossings.set(b.id, (crossings.get(b.id) ?? 0) + 1);
          last.set(b.id, light);
        }
      }
      // Two seconds. Each flash is a sunrise and a sunset.
      for (const [id, n] of crossings) expect(n / 4, `${id} at ${seconds}`).toBeLessThanOrEqual(3.5);
    }
  });

  it('holds made-up planets too, but places new ones', () => {
    const engine = new Engine('cosmos', () => START);
    engine.addStars(catalog);
    const star = [...'abcdefghij'].map((_, i) => engine.starSystems!.star(i + 20)).find((s) => s.planets.length > 0)!;
    movePlanets(star, 5000, 1e7 * YEAR * 86_400);
    const p = star.planets[0]!;
    const before = copy(vec3(), p.frame.position);
    expect(length(before)).toBeGreaterThan(0);
    movePlanets(star, 5100, 1e7 * YEAR * 86_400);
    expect([p.held, distance(before, p.frame.position)]).toEqual([true, 0]);
    expect(tooFast(0, p.period)).toBe(false);
  });
});

describe('real stars on the move', () => {
  const direction = (index: number, years: number) => {
    catalog.setYears(years);
    return normalize(vec3(), catalog.position(vec3(), index));
  };

  it("moves Barnard's Star, Sirius and Arcturus as fast as measured, and the right way", () => {
    // Seconds of arc a year, and the direction from celestial north through east. Published values, from memory.
    for (const [name, speed, heading] of [["Barnard's Star", 10.39, 355.6], ['Sirius', 1.339, 204.1], ['Arcturus', 2.279, 208.7]] as const) {
      const i = find(name);
      const from = direction(i, 0);
      const to = direction(i, 100);
      expect((angle(from, to) * 3600) / 100 / speed, name).toBeCloseTo(1, 1);
      const pole = toScene(vec3(), equatorialToEcliptic(vec3(), vec3(0, 0, 1)));
      const east = normalize(vec3(), vec3(pole.y * from.z - pole.z * from.y, pole.z * from.x - pole.x * from.z, pole.x * from.y - pole.y * from.x));
      const north = vec3(from.y * east.z - from.z * east.y, from.z * east.x - from.x * east.z, from.x * east.y - from.y * east.x);
      const found = ((Math.atan2(dot(to, east), dot(to, north)) / DEG + 360) % 360) - heading;
      expect(Math.abs(found), name).toBeLessThan(2);
    }
  });

  it("brings Barnard's Star closest in about 10,000 years", () => {
    const i = find("Barnard's Star");
    const away = (y: number) => (catalog.setYears(y), catalog.distance(i));
    const years = Array.from({ length: 200 }, (_, k) => k * 100);
    const closest = years.reduce((a, b) => (away(b) < away(a) ? b : a));
    expect(closest).toBeGreaterThan(8500);
    expect(closest).toBeLessThan(11_500);
    expect(away(closest)).toBeLessThan(1.25);
  });

  it('keeps systems together, and stops all stars after a million years', () => {
    const [a, b] = [find('Rigil Kentaurus'), find('Proxima Centauri')];
    const between = (y: number) => (catalog.setYears(y), distance(catalog.position(vec3(), a), catalog.position(vec3(), b)));
    expect(between(1e6)).toBeCloseTo(between(0), 4);
    expect(direction(a, 5e8)).toEqual(direction(a, DRIFT_YEARS));
    expect(direction(a, -5e8)).toEqual(direction(a, -DRIFT_YEARS));
    catalog.setYears(0);
  });

  it('finds the nearest star and carries loaded systems along', () => {
    const engine = new Engine('cosmos', () => START);
    engine.addStars(load());
    const i = find('Sirius', engine.catalog!);
    const { frame } = engine.starSystems!.star(i);
    engine.dispatch({ type: 'setDate', unixMs: yearStart(100_000) });
    engine.dispatch({ type: 'select', id: `star:${i}` });
    engine.update(1 / 60);
    expect(engine.catalog!.nearest(engine.catalog!.position(vec3(), i)).distance).toBeLessThan(1e-9);
    const p = cameraRelative(vec3(), frame, vec3(), engine.frames.system, vec3());
    expect(distance(scale(p, p, 1 / PARSEC), engine.catalog!.position(vec3(), i))).toBeLessThan(1e-6);
    // The kilometres a star covers in a journey must not throw the camera off.
    engine.dispatch({ type: 'goTo', id: `star:${i}` });
    setRate(engine, '1,000 years/s');
    run(engine, 9);
    expect([engine.snapshot().travelling, engine.camera.frame]).toEqual([false, frame]);
  });

  it('loads the same systems whatever the date', () => {
    const c = load();
    const systems = new StarSystems(c, new Engine('x', () => START).frames.galaxy, vec3());
    const i = find('Rigil Kentaurus', c);
    const now = systems.members(i);
    c.setYears(300_000);
    expect(systems.members(i)).toEqual(now);
  });
});

describe('turning galaxies', () => {
  const sun = (engine: Engine) => {
    const p = cameraRelative(vec3(), engine.frames.system, vec3(), engine.frames.universe, vec3());
    return scale(p, p, 1 / PARSEC);
  };

  it('takes the Sun round once in 210 to 220 million years, towards Cygnus', () => {
    expect((2 * Math.PI) / TURN_AT_SUN / 1e6).toBeGreaterThan(210);
    expect((2 * Math.PI) / TURN_AT_SUN / 1e6).toBeLessThan(220);
    const engine = new Engine('cosmos', () => Date.UTC(2000, 0, 1, 12));
    const before = sun(engine);
    engine.dispatch({ type: 'setDate', unixMs: yearStart(1_000_000) });
    engine.update(1 / 60);
    const moved = vec3();
    const after = sun(engine);
    Object.assign(moved, { x: after.x - before.x, y: after.y - before.y, z: after.z - before.z });
    // Galactic longitude 90 degrees, on the plane: right ascension 318.0, declination 48.33.
    const [ra, dec] = [318.004 * DEG, 48.33 * DEG];
    const cygnus = toScene(vec3(), equatorialToEcliptic(vec3(), vec3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))));
    expect(angle(moved, cygnus)).toBeLessThan(2.5);
    // 238 pc in a million years, at 233.1 km/s and 8.12 of 8.21 kpc.
    expect(length(moved)).toBeGreaterThan(230);
    expect(length(moved)).toBeLessThan(240);
  });

  /** The camera's place and view, along the axes of the universe. */
  const outsideView = (engine: Engine) => {
    const { camera, frames } = engine;
    const p = cameraRelative(vec3(), camera.frame, camera.position, frames.universe, vec3());
    const q = relativeOrientation(quat(), camera.frame, frames.universe);
    return { p: scale(p, p, 1 / PARSEC), f: rotate(vec3(), q, rotate(vec3(), camera.orientation, vec3(0, 0, -1))) };
  };

  it('turns under a camera outside, and carries one inside', () => {
    const engine = new Engine('cosmos', () => START);
    engine.update(1 / 60);
    engine.dispatch({ type: 'goTo', id: galaxyId('mw') });
    run(engine, 9);
    expect([engine.snapshot().travelling, engine.camera.frame]).toEqual([false, engine.frames.galaxy]);
    const before = outsideView(engine);
    const from = sun(engine);
    setRate(engine, '10 million years/s');
    run(engine, 5);
    const after = outsideView(engine);
    expect(distance(before.p, after.p)).toBeLessThan(1);
    expect(angle(before.f, after.f)).toBeLessThan(0.001);
    expect(angle(from, sun(engine))).toBeGreaterThan(80);

    const inside = new Engine('cosmos', () => START);
    inside.update(1 / 60);
    const still = { ...inside.camera.position };
    setRate(inside, '10 million years/s');
    run(inside, 5);
    expect(distance(still, inside.camera.position)).toBeLessThan(1);
    expect(angle(from, sun(inside))).toBeGreaterThan(80);
  });

  it('arrives smoothly while time runs', () => {
    const engine = new Engine('cosmos', () => START);
    engine.update(1 / 60);
    setRate(engine, '10 million years/s');
    engine.dispatch({ type: 'goTo', id: galaxyId('mw') });
    let last = outsideView(engine);
    let worst = 0;
    run(engine, 9, () => {
      const now = outsideView(engine);
      worst = Math.max(worst, angle(last.f, now.f));
      last = now;
    });
    expect(engine.snapshot().travelling).toBe(false);
    expect(worst).toBeLessThan(3);
  });

  it('turns other galaxies as well', () => {
    const engine = new Engine('cosmos', () => START);
    const spiral = galaxiesIn(engine.seed, 0, 0, 0).find((e) => e.kind === 'spiral')!;
    const g = engine.deep!.galaxy(galaxyId(spiral.key)) as Galaxy;
    const before = { ...g.frame.orientation };
    engine.dispatch({ type: 'select', id: g.id });
    engine.dispatch({ type: 'setDate', unixMs: yearStart(20_000_000) });
    engine.update(1 / 60);
    expect(turned(before, g.frame.orientation)).toBeCloseTo((TURN_AT_SUN * 2e7) / spiral.size, 2);
  });
});
