import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cameraRelative } from '../../src/engine/core/floatingOrigin';
import { rotate } from '../../src/engine/core/quatd';
import { AU, KM, PARSEC } from '../../src/engine/core/units';
import { dot, length, normalize, scale, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { Engine } from '../../src/engine/Engine';
import { equatorialToEcliptic } from '../../src/engine/sim/rotation';
import { SolarSystem, toScene } from '../../src/engine/solarSystem';
import { StarCatalog } from '../../src/engine/stars/catalog';
import { byteLength, type StarText } from '../../src/engine/stars/format';
import { apparentMagnitude, colorOf, estimateStar } from '../../src/engine/stars/starPhysics';
import { StarSystems } from '../../src/engine/stars/starSystems';
import sample from '../fixtures/hyg-sample.json';

const DEG = Math.PI / 180;
const file = readFileSync('public/data/stars.bin');
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;
const text = JSON.parse(readFileSync('public/data/star-names.json', 'utf8')) as StarText;
const catalog = new StarCatalog(buffer, text);
const find = (name: string): number => {
  const index = catalog.search(name)[0]?.index;
  if (index === undefined) throw new Error(`No ${name}`);
  return index;
};
const angle = (a: Vec3d, b: Vec3d) => Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b)))) / DEG;
const sky = (raHours: number, dec: number): Vec3d => {
  const [a, d] = [raHours * 15 * DEG, dec * DEG];
  const v = vec3(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d));
  return toScene(vec3(), equatorialToEcliptic(vec3(), v));
};

describe('star file', () => {
  it('holds every star with a distance, and the naked-eye ones without', () => {
    expect([catalog.count, catalog.unplaced]).toEqual([109_401, 203]);
    expect(buffer.byteLength).toBe(byteLength(109_604));
    expect(catalog.name(0)).toBe('Sun');
    expect(catalog.distance(0)).toBe(0);
  });

  it.each(sample.stars.map((s) => [s.name, s] as const))('%s matches its catalogue row', (_, s) => {
    const i = s.hip ? catalog.fields.hip.indexOf(s.hip) : find(s.name);
    const placed = s.parsecs < 100_000;
    expect(catalog.hasDistance(i)).toBe(placed);
    expect(angle(catalog.position(vec3(), i), sky(s.raHours, s.dec))).toBeLessThan(0.002);
    expect(catalog.magnitude(i)).toBeCloseTo(placed ? s.absolute : s.magnitude, 3);
    expect(catalog.colorIndex(i)).toBeCloseTo(s.colorIndex, 3);
    expect(catalog.spectralType(i)).toBe(s.spectral);
    if (!placed) return;
    expect(catalog.distance(i) / s.parsecs).toBeCloseTo(1, 4);
    expect(apparentMagnitude(catalog.magnitude(i), catalog.distance(i))).toBeCloseTo(s.magnitude, 1);
  });

  it('refuses a damaged file', () => {
    expect(() => new StarCatalog(buffer.slice(0, 5000), text)).toThrow('incomplete');
    expect(() => new StarCatalog(new ArrayBuffer(64), text)).toThrow('Not a star file');
  });

  it('finds stars by any of their names', () => {
    const sirius = find('sirius');
    for (const q of ['Alpha CMa', 'α CMa', 'HIP 32349', '32349']) expect(find(q), q).toBe(sirius);
    expect(catalog.search('zzzz')).toEqual([]);
    expect(catalog.search('a', 5)).toHaveLength(5);
  });

  it("puts Polaris almost above Earth's north pole", () => {
    const solar = new SolarSystem();
    solar.update(0, 0);
    const pole = rotate(vec3(), solar.body('earth').orientation, vec3(0, 1, 0));
    expect(angle(pole, catalog.position(vec3(), find('Polaris')))).toBeLessThan(1);
  });

  it('draws constellations between bright stars close together in the sky', () => {
    expect(text.constellations).toHaveLength(89);
    const orion = new Set(text.constellations.find((c) => c.name === 'Orion')!.lines.flat());
    for (const n of ['Betelgeuse', 'Rigel', 'Bellatrix', 'Saiph']) expect(orion.has(find(n)), n).toBe(true);
    for (const line of text.constellations.flatMap((c) => c.lines)) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!].map((k) => catalog.position(vec3(), k)) as [Vec3d, Vec3d];
        expect(angle(a, b)).toBeLessThan(40);
      }
    }
  });
});

describe('star estimates', () => {
  const of = (name: string) => {
    const i = find(name);
    return estimateStar(catalog.magnitude(i), catalog.colorIndex(i), catalog.spectralType(i));
  };

  it('gives the Sun its own size and temperature', () => {
    const sun = estimateStar(catalog.magnitude(0), catalog.colorIndex(0), catalog.spectralType(0));
    expect(sun.radius).toBeCloseTo(1, 6);
    // Measured: 5772 K.
    expect(Math.abs(sun.temperature! - 5772)).toBeLessThan(50);
  });

  // Published radii in Suns: directly measured, from the literature as commonly quoted.
  it.each([
    ['Sirius', 1.71, 1.2], ['Vega', 2.5, 1.2], ['Rigil Kentaurus', 1.22, 1.2],
    ['Proxima Centauri', 0.154, 1.2], ["Barnard's Star", 0.19, 1.35], ['Arcturus', 25.4, 1.2],
    ['Betelgeuse', 760, 2.5],
  ])('sizes %s near its published radius', (name, radius, factor) => {
    const ratio = of(name).radius! / radius;
    expect(Math.max(ratio, 1 / ratio)).toBeLessThan(factor);
  });

  it('colours cool stars orange and hot stars blue', () => {
    const [r, , b] = of('Betelgeuse').color;
    expect(r).toBeGreaterThan(2 * b);
    const hot = of('Rigel').color;
    expect(hot[2]).toBeGreaterThan(1.4 * hot[0]);
    const nearWhite = colorOf(6500);
    expect(Math.min(...nearWhite)).toBeGreaterThan(0.9);
  });

  it('falls back to the spectral type, then to unknown', () => {
    expect(estimateStar(1, null, 'A0V').temperature).toBeGreaterThan(9000);
    expect(estimateStar(1, null, '')).toEqual({ temperature: null, radius: null, color: [1, 1, 1] });
  });

  it('gives every star in the catalogue a sane value', () => {
    for (let i = 0; i < catalog.count; i++) {
      const e = estimateStar(catalog.magnitude(i), catalog.colorIndex(i), catalog.spectralType(i));
      if (e.temperature === null) continue;
      const fine = e.temperature > 1000 && e.temperature < 50_000 && e.radius! > 0.001 && e.radius! < 2500;
      if (!fine) throw new Error(`${catalog.name(i)}: ${JSON.stringify(e)}`);
    }
  });
});

describe('star systems', () => {
  const engine = () => {
    const e = new Engine('test', () => Date.UTC(2026, 11, 31));
    e.addStars(catalog);
    return e;
  };
  const run = (e: Engine, seconds: number, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      e.update(1 / 60);
      each();
    }
  };
  const id = (name: string) => `star:${find(name)}`;

  it('loads Alpha Centauri as one system with its real separations', () => {
    const e = engine();
    const systems = new StarSystems(catalog, e.frames.galaxy, e.frames.system.position);
    const a = systems.star(find('Rigil Kentaurus'));
    const b = systems.star(find('Toliman'));
    const proxima = systems.star(find('Proxima Centauri'));
    expect([b.frame, proxima.frame]).toEqual([a.frame, a.frame]);
    const apart = (length(b.position) * KM) / AU;
    expect(apart).toBeGreaterThan(10);
    expect(apart).toBeLessThan(40);
    expect(systems.loaded.size).toBe(1);
  });

  it('never lets a frame reach a star of another system', () => {
    const systems = new StarSystems(catalog, engine().frames.galaxy, vec3());
    for (let i = 1; i < 60; i++) {
      const { frame } = systems.star(i);
      const members = systems.members(i);
      const reach = (frame.exitRadius * KM) / PARSEC;
      expect(catalog.within(members.reduce((a, b) => (catalog.magnitude(b) < catalog.magnitude(a) ? b : a)), reach)
        .every((k) => members.includes(k)), catalog.name(i)).toBe(true);
      systems.prune(() => false);
    }
    expect(systems.loaded.size).toBe(0);
  });

  it('flies to stars and home, centred each time, and unloads what it leaves', () => {
    const e = engine();
    for (const name of ['Proxima Centauri', 'Sirius', 'Betelgeuse']) {
      e.dispatch({ type: 'goTo', id: id(name) });
      run(e, 8.5);
      const star = e.starSystems!.star(find(name));
      const r = cameraRelative(vec3(), star.frame, star.position, e.camera.frame, e.camera.position);
      expect(e.snapshot().travelling).toBe(false);
      expect(length(r) / star.radius).toBeCloseTo(3.3, 1);
      expect(angle(r, rotate(vec3(), e.camera.orientation, vec3(0, 0, -1)))).toBeLessThan(0.1);
      expect(e.camera.frame).toBe(star.frame);
      expect(e.starSystems!.loaded.size).toBe(1);
    }
    e.dispatch({ type: 'goTo', id: 'earth' });
    run(e, 8.5);
    expect(e.camera.frame.id).toBe('earth');
    expect(e.starSystems!.loaded.size).toBe(0);
    expect(e.frames.galaxy.children.filter((f) => !f.id.startsWith('special:'))).toEqual([e.frames.system]);
  });

  it('loads a system when you simply fly up to it', () => {
    const e = engine();
    const sirius = catalog.position(vec3(), find('Sirius'));
    const o = e.frames.system.position;
    e.camera.frame = e.frames.galaxy;
    Object.assign(e.camera.position, { x: o.x + sirius.x + 0.02, y: o.y + sirius.y, z: o.z + sirius.z });
    run(e, 0.5);
    expect(e.camera.frame.name).toBe('Sirius');
  });

  it('selects a star of unknown distance but will not fly there', () => {
    const e = engine();
    const index = catalog.count;
    e.dispatch({ type: 'goTo', id: `star:${index}` });
    run(e, 0.1);
    const s = e.snapshot();
    expect([s.targetId, s.distance, s.travelling]).toEqual([`star:${index}`, null, false]);
    e.dispatch({ type: 'lookAt' });
    run(e, 1.6);
    const forward = rotate(vec3(), e.camera.orientation, vec3(0, 0, -1));
    expect(angle(forward, catalog.position(vec3(), index))).toBeLessThan(0.01);
  });

  it('holds a point beside Betelgeuse steady to well under a pixel', () => {
    const e = engine();
    e.dispatch({ type: 'goTo', id: id('Betelgeuse') });
    run(e, 8.5);
    const { camera } = e;
    // 1000 km ahead, 150 parsecs from the Sun.
    const ahead = rotate(vec3(), camera.orientation, vec3(100, 0, -1000));
    const mark = vec3(camera.position.x + ahead.x, camera.position.y + ahead.y, camera.position.z + ahead.z);
    const r = cameraRelative(vec3(), camera.frame, mark, camera.frame, camera.position);
    const want = normalize(vec3(), ahead);
    const got = normalize(vec3(), scale(r, r, 1));
    expect(Math.hypot(got.x - want.x, got.y - want.y, got.z - want.z) * 935).toBeLessThan(0.05);
  });
});
