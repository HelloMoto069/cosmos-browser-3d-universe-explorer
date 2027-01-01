import { describe, expect, it } from 'vitest';
import { dot, length, normalize, sub, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { createSpecials, SPECIAL, spinAxis } from '../../src/engine/special/specialObjects';
import { DISC_INNER, discHeat, discPeriod, discShift, horizonRadius, SHADOW, shadowAngle, traceLight } from '../../src/engine/sim/blackHole';
import { SolarSystem } from '../../src/engine/solarSystem';

const DEG = Math.PI / 180;

describe('a black hole that does not spin', () => {
  it('has the known horizon size for the mass of the Sun', () => {
    expect(horizonRadius(1) / 1e3).toBeCloseTo(2.953, 3);
  });

  const look = (angle: number) => vec3(-Math.cos(angle), Math.sin(angle), 0);

  it.each([2, 3, 8, 50, 400])('shows the right dark disc from %s horizon radii', (r) => {
    const edge = shadowAngle(r);
    expect(traceLight(vec3(r), look(edge * 0.995)).from).toBeNull();
    expect(traceLight(vec3(r), look(edge * 1.005)).from).not.toBeNull();
  });

  it('bends far light by twice its size over the closest approach', () => {
    const r = 20_000;
    for (const b of [100, 300]) {
      const angle = Math.asin((b / r) * Math.sqrt(1 - 1 / r));
      const { from } = traceLight(vec3(r), look(angle), 20_000, 20_000);
      const bent = Math.acos(dot(from!, look(angle)));
      // The next term of the series is 15π/16 · (rs/b)².
      expect(bent).toBeCloseTo(2 / b + (15 * Math.PI) / 16 / b ** 2, 4);
    }
    expect(SHADOW).toBeCloseTo(2.598, 3);
  });

  it('has a disc that is hottest near its inner edge and brighter where it comes closer', () => {
    expect(discHeat(DISC_INNER)).toBe(0);
    expect(discHeat(4.083)).toBeCloseTo(1, 3);
    expect(discHeat(10)).toBeLessThan(0.75);
    expect(discShift(6, 5)).toBeGreaterThan(1);
    expect(discShift(6, -5)).toBeLessThan(0.75);
    // About half an hour at the inner edge, for Sagittarius A*.
    expect(discPeriod(DISC_INNER, horizonRadius(4.297e6)) / 60).toBeCloseTo(32.6, 0);
  });
});

describe('special objects', () => {
  const solar = new SolarSystem();
  const sun = solar.frames.system.position;
  const all = createSpecials(solar.frames.galaxy, sun);
  const find = (id: string) => all.find((s) => s.id === `special:${id}`)!;
  const fromSun = (id: string): Vec3d => {
    const s = find(id);
    return sub(vec3(), s.size ? s.position : s.frame.position, sun);
  };
  const ecliptic = (longitude: number, latitude: number) =>
    vec3(Math.cos(latitude * DEG) * Math.cos(longitude * DEG), Math.sin(latitude * DEG), -Math.cos(latitude * DEG) * Math.sin(longitude * DEG));
  const apart = (a: Vec3d, b: Vec3d) => Math.acos(dot(normalize(vec3(), a), normalize(vec3(), b))) / DEG;

  it('puts them where they are on the sky', () => {
    // Ecliptic longitude and latitude, J2000: the Crab lies 1.3° south of the ecliptic in Taurus.
    expect(apart(fromSun('crab-nebula'), ecliptic(84.1, -1.3))).toBeLessThan(0.1);
    expect(apart(fromSun('orion-nebula'), ecliptic(83, -28.7))).toBeLessThan(0.2);
    // The black hole against its measured direction, in Sagittarius.
    expect(apart(fromSun('sagittarius-a'), ecliptic(266.85, -5.6))).toBeLessThan(0.2);
    expect(length(fromSun('orion-nebula'))).toBeCloseTo(414, 6);
    expect(length(sub(vec3(), find('crab-pulsar').frame.position, find('crab-nebula').position))).toBeLessThan(1e-9);
  });

  it('gives them their real size', () => {
    const [half] = find('orion-nebula').size!;
    expect(half * 2).toBeCloseTo(414 * 90 * (DEG / 60), 1);
  });

  it('points spin axes as measured', () => {
    for (const id of ['crab-pulsar', 'vela-pulsar']) {
      const s = find(id);
      if (s.data.kind !== 'pulsar') throw new Error();
      const axis = spinAxis(s, s.data.spinAxis);
      const [position, tilt] = s.data.spinAxis;
      expect(length(axis)).toBeCloseTo(1, 12);
      expect(apart(axis, s.sky.towards)).toBeCloseTo(tilt, 9);
      expect(Math.atan2(dot(axis, s.sky.east), dot(axis, s.sky.north)) / DEG).toBeCloseTo(position, 9);
    }
    // East is where right ascension grows.
    const { sky } = find('vela-pulsar');
    expect(apart(sky.east, sky.north)).toBeCloseTo(90, 9);
  });

  it('names a source for every value', () => {
    for (const o of SPECIAL.objects) expect(o.url).toMatch(/^https:/);
  });
});
