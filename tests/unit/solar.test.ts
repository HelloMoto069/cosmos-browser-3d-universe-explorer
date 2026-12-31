import { Body as AstroBody, GeoVector, MakeTime, Seasons, RotationAxis } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { cameraRelative } from '../../src/engine/core/floatingOrigin';
import { rotate, rotateInverse } from '../../src/engine/core/quatd';
import { dot, length, normalize, sub, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { Engine } from '../../src/engine/Engine';
import { SOLAR_SYSTEM } from '../../src/engine/sim/bodyData';
import { SimClock } from '../../src/engine/sim/clock';
import { ACCURATE_TO, orbitState, solveOrbit } from '../../src/engine/sim/ephemeris';
import { ellipse, fromElements, fromState, pointAt, solveKepler } from '../../src/engine/sim/kepler';
import { poleAndSpin } from '../../src/engine/sim/rotation';
import { SolarSystem } from '../../src/engine/solarSystem';
import reference from '../fixtures/horizons.json';

const DEG = Math.PI / 180;
const J2000 = 2451545;
const angle = (a: Vec3d, b: Vec3d) =>
  Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b)))) / DEG;
const data = (id: string) => SOLAR_SYSTEM.bodies.find((b) => b.id === id)!;
const positions = reference.positions as unknown as Record<string, [number, number, number, number][]>;

describe('Kepler', () => {
  it('solves the equation from circular to nearly parabolic', () => {
    for (const e of [0, 0.01, 0.2, 0.7, 0.97, 0.9999]) {
      for (let m = -3.14; m < 3.14; m += 0.05) {
        const E = solveKepler(m, e);
        expect(Math.abs(E - e * Math.sin(E) - m)).toBeLessThan(1e-13);
      }
    }
  });

  it('recovers an orbit from position and velocity', () => {
    const gm = 398_600;
    const a = fromElements(ellipse(), 42_000, 0.3, 0.5, 1, 2, 0.7);
    const n = Math.sqrt(gm / 42_000 ** 3);
    const at = (t: number) => pointAt(vec3(), fromElements(ellipse(), 42_000, 0.3, 0.5, 1, 2, 0.7 + n * t), solveKepler(0.7 + n * t, 0.3));
    const [before, after] = [at(-0.5), at(0.5)];
    const b = fromState(ellipse(), at(0), sub(vec3(), after, before), gm);
    expect(b.a).toBeCloseTo(42_000, 1);
    expect(b.e).toBeCloseTo(0.3, 6);
    expect(b.anomaly).toBeCloseTo(a.anomaly, 5);
    expect(length(sub(vec3(), a.p, b.p))).toBeLessThan(0.1);
  });
});

describe('positions against JPL Horizons, 1800 to 2050', () => {
  /** JPL's published error for its approximate elements: longitude and latitude, arcseconds. */
  const PUBLISHED: Record<string, [number, number]> = {
    mercury: [15, 1], venus: [20, 1], earth: [20, 8], mars: [40, 2],
    jupiter: [400, 10], saturn: [600, 25], uranus: [50, 2], neptune: [10, 1],
  };
  const worst = (id: string) =>
    Math.max(
      ...positions[id]!.map(([jd, x, y, z]) =>
        angle(solveOrbit(orbitState(), data(id), jd - J2000).position, vec3(x, y, z)),
      ),
    );

  it.each(Object.entries(PUBLISHED))('%s is within about twice the published error', (id, [lon, lat]) => {
    // Published values are typical errors, not limits. For Uranus and Neptune the table follows the
    // Solar System's centre of mass, which the Sun strays from by up to 0.01 AU.
    const au = data(id).planet!.near.value[0]!;
    const wobble = au > 15 ? (0.01 / au) * (180 / Math.PI) * 3600 : 0;
    expect(worst(id)).toBeLessThan((2.2 * Math.hypot(lon, lat) + wobble) / 3600);
  });

  it('the Moon is within 0.01 degrees', () => expect(worst('moon')).toBeLessThan(0.01));

  const fitted = SOLAR_SYSTEM.bodies.filter((b) => b.moonFit);
  it.each(fitted.map((b) => [b.id, b] as const))('%s is as good as its fit claims on unseen dates', (id, b) => {
    expect(worst(id)).toBeLessThan(Math.max(0.05, 1.3 * b.moonFit!.worstDeg));
    expect(b.moonFit!.worstDeg).toBeLessThan(1.1);
  });

  it('distances match to 1%', () => {
    for (const b of SOLAR_SYSTEM.bodies.filter((x) => x.parent)) {
      for (const [jd, x, y, z] of positions[b.id]!) {
        const r = length(solveOrbit(orbitState(), b, jd - J2000).position);
        expect(Math.abs(r / Math.hypot(x, y, z) - 1), b.id).toBeLessThan(0.01);
      }
    }
  });

  it('never jumps where the two planet tables meet', () => {
    for (const id of Object.keys(PUBLISHED)) {
      for (const edge of [ACCURATE_TO, ACCURATE_TO + 5 * 365.25]) {
        // Speed just before the join, against just after it.
        const step = (d: number) =>
          angle(
            solveOrbit(orbitState(), data(id), d).position,
            solveOrbit(orbitState(), data(id), d + 0.01).position,
          );
        expect(Math.abs(step(edge) - step(edge - 0.02)), id).toBeLessThan(1e-3);
      }
    }
  });
});

describe('rotation', () => {
  it("follows the IERS definition of Earth's rotation angle", () => {
    for (const ut of [-20_000, 0, 9_500, 15_000]) {
      const { ra, spin } = poleAndSpin(data('earth'), ut, ut);
      const era = 360 * (0.779057273264 + 0.00273781191135448 * ut + (ut % 1));
      const difference = (ra + spin) / DEG + 90 - era;
      expect(Math.abs(difference - 360 * Math.round(difference / 360))).toBeLessThan(0.01);
    }
  });

  it('matches the pole directions of an independent library', () => {
    for (const b of ['Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'] as const) {
      const axis = RotationAxis(AstroBody[b], MakeTime(9_000));
      const own = poleAndSpin(data(b.toLowerCase()), 9_000);
      expect(own.dec / DEG, b).toBeCloseTo(axis.dec, 0);
      expect(Math.abs(own.ra / DEG - axis.ra * 15), b).toBeLessThan(0.5);
    }
  });

  it("keeps every moon's near side facing its planet", () => {
    const solar = new SolarSystem();
    for (const days of [-30_000, 0, 9_861, 18_000]) {
      solar.update(days, days);
      for (const moon of solar.bodies.filter((b) => b.kind === 'moon')) {
        const toPlanet = vec3(-moon.frame.position.x, -moon.frame.position.y, -moon.frame.position.z);
        const local = rotateInverse(vec3(), moon.orientation, toPlanet);
        // +X is longitude 0. Real moons rock by up to about 8 degrees as they orbit.
        const off = Math.abs(Math.atan2(-local.z, local.x)) / DEG;
        // Mimas swings by tens of degrees over decades and the IAU spin model does not follow it fully.
        expect(off, `${moon.id} at ${days}`).toBeLessThan(moon.id === 'mimas' ? 30 : 9);
      }
    }
  });
});

/** Latitude and east longitude on Earth directly below the Sun. */
function belowSun(unixMs: number): [number, number] {
  const clock = new SimClock(unixMs);
  const solar = new SolarSystem();
  solar.update(clock.dynamicalDays, clock.daysSinceJ2000);
  const earth = solar.body('earth');
  const p = earth.frame.position;
  const local = rotateInverse(vec3(), earth.orientation, normalize(vec3(), vec3(-p.x, -p.y, -p.z)));
  return [Math.asin(local.y) / DEG, Math.atan2(-local.z, local.x) / DEG];
}

describe('known events', () => {
  it('puts the Moon in front of the Sun at the 8 April 2024 eclipse', () => {
    const clock = new SimClock(Date.UTC(2024, 3, 8, 18, 17));
    const solar = new SolarSystem();
    solar.update(clock.dynamicalDays, clock.daysSinceJ2000);
    const toSun = solar.body('earth').frame.position;
    const separation = angle(solar.body('moon').frame.position, vec3(-toSun.x, -toSun.y, -toSun.z));
    // Seen from Earth's centre the two are up to a third of a degree apart in this eclipse.
    expect(separation).toBeLessThan(0.36);
    clock.setUnixMs(Date.UTC(2024, 3, 9, 18, 17));
    solar.update(clock.dynamicalDays, clock.daysSinceJ2000);
    expect(angle(solar.body('moon').frame.position, vec3(-toSun.x, -toSun.y, -toSun.z))).toBeGreaterThan(8);
  });

  it('puts the Sun over the equator at equinox and the tropics at solstice', () => {
    const { mar_equinox, jun_solstice, dec_solstice } = Seasons(2026);
    expect(Math.abs(belowSun(mar_equinox.date.getTime())[0])).toBeLessThan(0.02);
    expect(belowSun(jun_solstice.date.getTime())[0]).toBeCloseTo(23.44, 1);
    expect(belowSun(dec_solstice.date.getTime())[0]).toBeCloseTo(-23.44, 1);
  });

  it('puts noon over Greenwich at noon, UTC', () => {
    // 15 April and 1 September are when sundials agree with clocks.
    for (const [m, d] of [[3, 15], [8, 1]] as const) {
      expect(Math.abs(belowSun(Date.UTC(2026, m, d, 12))[1])).toBeLessThan(0.3);
    }
  });

  it('agrees with an independent library on where Mars appears from Earth', () => {
    const t = MakeTime(new Date(Date.UTC(2027, 1, 19)));
    const v = GeoVector(AstroBody.Mars, t, false);
    const solar = new SolarSystem();
    solar.update(t.tt, t.ut);
    const own = sub(vec3(), solar.body('mars').frame.position, solar.body('earth').frame.position);
    const e = 23.43928 * DEG;
    const ecliptic = vec3(v.x, v.y * Math.cos(e) + v.z * Math.sin(e), v.z * Math.cos(e) - v.y * Math.sin(e));
    expect(angle(own, vec3(ecliptic.x, ecliptic.z, -ecliptic.y))).toBeLessThan(0.05);
  });
});

describe('flying in the Solar System', () => {
  const NOW = Date.UTC(2026, 11, 31);
  const make = () => new Engine('test', () => NOW);
  const run = (engine: Engine, seconds: number, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      engine.update(1 / 60);
      each();
    }
  };
  const toBody = (engine: Engine, id: string) => {
    const b = engine.solar!.body(id);
    return cameraRelative(vec3(), b.frame, b.position, engine.camera.frame, engine.camera.position);
  };

  it('reaches every body, centred and lit, without passing through anything', () => {
    const engine = make();
    for (const { id } of engine.solar!.bodies.toReversed()) {
      engine.dispatch({ type: 'goTo', id });
      run(engine, 8.5, () => {
        for (const b of engine.solar!.bodies) {
          expect(length(toBody(engine, b.id)) / b.radius, `${b.id} on the way to ${id}`).toBeGreaterThan(1);
        }
      });
      const s = engine.snapshot();
      const body = engine.solar!.body(id);
      const r = toBody(engine, id);
      expect([s.travelling, s.targetId]).toEqual([false, id]);
      expect(engine.camera.frame).toBe(body.frame);
      expect(length(r)).toBeLessThan(body.viewRadius * 3.6);
      expect(angle(r, rotate(vec3(), engine.camera.orientation, vec3(0, 0, -1)))).toBeLessThan(0.1);
    }
  });

  it('moves smoothly: the view never turns or jumps abruptly', () => {
    const engine = make();
    engine.dispatch({ type: 'goTo', id: 'saturn' });
    engine.update(1 / 60);
    let last = rotate(vec3(), engine.camera.orientation, vec3(0, 0, -1));
    let lastLog = Math.log10(length(toBody(engine, 'saturn')));
    run(engine, 8, () => {
      const now = rotate(vec3(), engine.camera.orientation, vec3(0, 0, -1));
      const log = Math.log10(length(toBody(engine, 'saturn')));
      expect(angle(now, last)).toBeLessThan(4);
      expect(Math.abs(log - lastLog)).toBeLessThan(0.06);
      last = now;
      lastLog = log;
    });
  });

  it('arrives at a moving target while time runs fast', () => {
    const engine = make();
    engine.dispatch({ type: 'changeRate', steps: 5 });
    engine.dispatch({ type: 'goTo', id: 'mars' });
    run(engine, 8.5);
    expect(length(toBody(engine, 'mars'))).toBeLessThan(engine.solar!.body('mars').radius * 3.6);
  });

  it('gives control back when the pilot steers', () => {
    const engine = make();
    engine.dispatch({ type: 'goTo', id: 'neptune' });
    run(engine, 1);
    expect(engine.snapshot().travelling).toBe(true);
    engine.input.setStick(0, 1);
    engine.update(1 / 60);
    expect(engine.snapshot().travelling).toBe(false);
  });

  it('is not grabbed by a planet sweeping past at a high time rate', () => {
    const engine = make();
    const { solar, camera } = engine;
    engine.dispatch({ type: 'select', id: 'sun' });
    engine.dispatch({ type: 'changeRate', steps: 8 });
    engine.update(1 / 60);
    camera.frame = engine.frames.system;
    const p = solar!.body('mercury').frame.position;
    Object.assign(camera.position, { x: p.x, y: p.y + 4_000, z: p.z });
    run(engine, 2, () => expect(camera.frame).toBe(engine.frames.system));
    // At a normal rate the same place does belong to Mercury.
    engine.dispatch({ type: 'realTime' });
    engine.update(1 / 60);
    Object.assign(camera.position, { x: p.x, y: p.y + 4_000, z: p.z });
    engine.update(1 / 60);
    expect(camera.frame.id).toBe('mercury');
  });

  it('holds a cube near Neptune within 0.05 px while Neptune moves', () => {
    const engine = make();
    engine.dispatch({ type: 'changeRate', steps: 5 });
    engine.dispatch({ type: 'goTo', id: 'neptune' });
    run(engine, 8.5);
    const { camera } = engine;
    const cube = vec3(camera.position.x + 3, camera.position.y - 2, camera.position.z - 9);
    const focal = 540 / Math.tan(Math.PI / 6);
    run(engine, 2, () => {
      const r = cameraRelative(vec3(), camera.frame, cube, camera.frame, camera.position);
      const x = (Math.fround(r.x) / Math.fround(-r.z)) * focal;
      const y = (Math.fround(r.y) / Math.fround(-r.z)) * focal;
      expect(Math.hypot(x - (3 / 9) * focal, y + (2 / 9) * focal)).toBeLessThan(0.05);
    });
  });
});

it('covers all promised bodies, and only quotes real sources', () => {
  expect(SOLAR_SYSTEM.bodies).toHaveLength(29);
  for (const url of Object.values(SOLAR_SYSTEM.sources)) expect(url).toMatch(/^https:\/\/(ssd|naif)\.jpl\.nasa\.gov\//);
});
