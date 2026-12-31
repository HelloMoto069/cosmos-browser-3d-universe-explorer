import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dcos, dexp, dlog, dpow, dsin, datan2 } from '../../src/engine/core/dmath';
import { AU, KM, PARSEC } from '../../src/engine/core/units';
import { distance, dot, length, normalize, scale, vec3, type Vec3d } from '../../src/engine/core/vec3d';
import { bandStarId, galaxyId, isWithin } from '../../src/engine/deepSpace';
import { Engine } from '../../src/engine/Engine';
import { planetId } from '../../src/engine/planets';
import { EMPTY_WITHIN, galaxiesAround, GALAXY_DENSITY, FIELD_REACH } from '../../src/engine/procgen/galaxyField';
import { GalaxyModel, sunInGalaxy } from '../../src/engine/procgen/galaxyModel';
import { milkyWay } from '../../src/engine/procgen/galaxySpec';
import { planPlanets } from '../../src/engine/procgen/planets';
import { BANDS, cellSize, REAL_ONLY_WITHIN, REAL_SKY_LIMIT, StarCells } from '../../src/engine/procgen/starCells';
import { equatorialToEcliptic } from '../../src/engine/sim/rotation';
import { toScene } from '../../src/engine/solarSystem';
import { StarCatalog } from '../../src/engine/stars/catalog';
import type { StarText } from '../../src/engine/stars/format';
import { apparentMagnitude, typeFor } from '../../src/engine/stars/starPhysics';
import type { Generate } from '../../src/engine/streaming/generator';
import { StarStreamer } from '../../src/engine/streaming/starStreamer';
import population from '../../data/star-population.json';
import expected from '../fixtures/universe-hash.json';
import { universeHashes } from '../fixtures/universeHash';

const DEG = Math.PI / 180;
const angle = (a: Vec3d, b: Vec3d) => Math.acos(Math.min(1, dot(a, b) / (length(a) * length(b)))) / DEG;
const sky = (ra: number, dec: number): Vec3d => {
  const [a, d] = [ra * DEG, dec * DEG];
  return toScene(vec3(), equatorialToEcliptic(vec3(), vec3(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d))));
};
const model = new GalaxyModel(milkyWay(1));
const sun = sunInGalaxy();

describe('arithmetic that is the same everywhere', () => {
  it('agrees with the built-in functions', () => {
    const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-14 * Math.max(1, Math.abs(b)));
    for (let x = -20; x <= 20; x += 0.0137) {
      near(dexp(x), Math.exp(x));
      near(dsin(x), Math.sin(x));
      near(dcos(x), Math.cos(x));
      near(datan2(x, 3 - x), Math.atan2(x, 3 - x));
      if (x > 0) {
        near(dlog(x), Math.log(x));
        near(dpow(x, 0.37), x ** 0.37);
      }
    }
  });

  it('is the only kind used for generation', () => {
    const files = ['galaxyField', 'galaxyMap', 'galaxyModel', 'galaxySpec', 'planets', 'starCells'].map((f) => `procgen/${f}`);
    for (const file of [...files, ...['noise', 'heightField', 'patch', 'globe', 'surface'].map((f) => `terrain/${f}`)]) {
      const text = readFileSync(`src/engine/${file}.ts`, 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
      expect(text, file).not.toMatch(/Math\.(sin|cos|tan|exp|log\w*|pow|atan2?|asin|acos|sinh|cosh|tanh|cbrt|hypot)\b/);
      // Powers are exact only for whole numbers, as in 2 ** depth or CELL ** 3.
      expect(text.replace(/\b2 \*\* |[A-Z_]{3,} \*\* \d|\((?:0, )?Math\.abs\(d\) - 1\) \*\* 2|steps \*\* 3/g, ''), file).not.toContain('**');
    }
  });
});

it('generates exactly the recorded universe', () => {
  // If this changes, shared places move. Raise GENERATOR_VERSION and record the new values.
  expect(universeHashes('cosmos-1')).toEqual(expected);
  expect(universeHashes('cosmos-2').stars).not.toBe(expected.stars);
}, 60_000);

describe('the Milky Way', () => {
  it("has its centre and north pole where they are in Earth's sky", () => {
    expect(angle(scale(vec3(), sun, -1), sky(266.405, -28.936))).toBeLessThan(0.25);
    const north = model.toScene(vec3(), vec3(0, 0, 1));
    expect(angle(north, sky(192.859, 27.128))).toBeLessThan(0.1);
  });

  it('adds nothing to the real sky, and no close neighbours', () => {
    const cells = new StarCells(model);
    let checked = 0;
    for (const away of [0, 40, 300, 1500]) {
      const at = vec3(sun.x + away, sun.y, sun.z);
      for (let band = 0; band < BANDS; band++) {
        const s = cells.around(band, at, REAL_SKY_LIMIT);
        for (let i = 0; i < s.count; i++, checked++) {
          const [x, y, z] = s.positions.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
          const d = distance(vec3(s.anchor.x + x, s.anchor.y + y, s.anchor.z + z), sun);
          if (d < REAL_ONLY_WITHIN - 0.01 || apparentMagnitude(s.magnitude[i]!, d) < REAL_SKY_LIMIT - 0.01)
            throw new Error(`Band ${band} star ${i} is ${d} pc from the Sun, magnitude ${s.magnitude[i]}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(10_000);
  });

  it('mixes star types as surveys count them', () => {
    const cells = new StarCells(model);
    // Across the galaxy, at the Sun's distance from the centre, so the rule above plays no part.
    const p = model.toGalaxy(vec3(), vec3(-sun.x, -sun.y, -sun.z));
    const density: Record<string, number> = {};
    for (let band = 6; band < BANDS; band++) {
      const size = cellSize(band);
      const n = band < 9 ? 3 : 6;
      for (let i = 0; i < n * n; i++) {
        const key = { band, depth: 0, x: Math.floor(p.x / size) + (i % n), y: Math.floor(p.y / size) + Math.floor(i / n), z: 0 };
        const s = cells.stars(key);
        for (let j = 0; j < s.count; j++) {
          const type = typeFor(s.magnitude[j]!, s.colorIndex[j]!)[0]!;
          density[type] = (density[type] ?? 0) + 1 / (size ** 3 * n * n);
        }
      }
    }
    const all = Object.values(density).reduce((a, b) => a + b, 0);
    // Near the Sun, HYG lists 60% as M and gives no type for another 9%, nearly all as dim as M.
    const counted: Record<string, number> = {};
    for (const [m, color, , n] of population.rows as [number, number, string, number][]) {
      const type = typeFor(m, color)[0]!;
      counted[type] = (counted[type] ?? 0) + n;
    }
    const total = Object.values(counted).reduce((a, b) => a + b, 0);
    expect(counted.M! / total).toBeGreaterThan(0.6);
    expect(counted.M! / total).toBeLessThan(0.76);
    for (const type of ['M', 'K', 'G', 'F', 'W']) {
      const [made, real] = [density[type]! / all, counted[type]! / total];
      expect(Math.abs(made - real), type).toBeLessThan(0.01 + 0.2 * Math.min(real, 0.15));
    }
  });

  it('gives a star the same place from every direction of approach', () => {
    const cells = new StarCells(model);
    const at = vec3(sun.x * 0.7, sun.y * 0.7, sun.z * 0.7);
    const places = (from: Vec3d) => {
      const s = cells.around(7, from, 6);
      return new Map(
        Array.from({ length: s.count }, (_, i) => [
          bandStarId('mw', s, i),
          vec3(s.anchor.x + s.positions[i * 3]!, s.anchor.y + s.positions[i * 3 + 1]!, s.anchor.z + s.positions[i * 3 + 2]!),
        ]),
      );
    };
    const [a, b] = [places(at), places(vec3(at.x + 90, at.y - 60, at.z + 30))];
    const shared = [...a].filter(([id]) => b.has(id));
    expect(shared.length).toBeGreaterThan(50);
    for (const [id, p] of shared) expect(distance(p, b.get(id)!)).toBeLessThan(1e-3);
  });
});

describe('planets', () => {
  it('stay clear of their star, of a companion and of each other', () => {
    let count = 0;
    for (let seed = 0; seed < 2000; seed++) {
      const companion = seed % 4 === 0 ? 20 : null;
      const { planets } = planPlanets(seed, { temperature: 5800, radius: 1, mass: 1, companion });
      let last = 0;
      for (const p of planets) {
        const near = p.semiMajorAxis * (1 - p.eccentricity);
        expect(near).toBeGreaterThan(last);
        last = p.semiMajorAxis * (1 + p.eccentricity);
        count++;
      }
      if (companion) expect(last).toBeLessThan(companion / 2);
    }
    expect(count / 2000).toBeGreaterThan(2);
    expect(count / 2000).toBeLessThan(5);
  });
});

describe('other galaxies', () => {
  const field = galaxiesAround(1, vec3());
  it('fill space evenly, but leave our real neighbourhood empty', () => {
    expect(field.filter((g) => length(g.position) < FIELD_REACH).length / ((4 / 3) * Math.PI * FIELD_REACH ** 3) / GALAXY_DENSITY).toBeCloseTo(1, 1);
    expect(Math.min(...field.map((g) => length(g.position)))).toBeGreaterThanOrEqual(EMPTY_WITHIN);
  });
});

describe('streaming', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  it('keeps going when making stars fails, and recovers', async () => {
    let broken = true;
    const real = new Engine('x', () => 0).generate;
    const generate = ((r: Parameters<Generate>[0]) => (broken ? Promise.reject(new Error('no')) : real(r))) as Generate;
    const s = new StarStreamer(generate);
    // The first update is a jump, after which only the largest cells are asked for.
    s.update(model, sun, 6.5);
    s.update(model, sun, 6.5);
    await settle();
    expect([s.count, s.failures]).toEqual([0, BANDS]);
    broken = false;
    s.update(model, sun, 6.5);
    await settle();
    expect(s.bands.every(Boolean)).toBe(true);
    s.update(model, vec3(1e6, 0, 0), 6.5);
    expect(s.count).toBe(0);
  });
});

describe('flights', () => {
  const file = readFileSync('public/data/stars.bin');
  const text = JSON.parse(readFileSync('public/data/star-names.json', 'utf8')) as StarText;
  const start = () => {
    const e = new Engine('cosmos-1', () => Date.UTC(2026, 0, 1));
    e.addStars(new StarCatalog(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, text));
    return e;
  };
  const fly = async (e: Engine, id: string) => {
    e.dispatch({ type: 'goTo', id });
    for (let i = 0; i < 3000; i++) {
      e.update(1 / 60);
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0));
      if (i > 5 && !e.snapshot().travelling) return e.snapshot();
    }
    throw new Error(`Never arrived at ${id}`);
  };

  it('reaches a made-up star, its planet, another galaxy and home, and unloads each', async () => {
    const e = start();
    const deep = e.deep!;
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    await new Promise((r) => setTimeout(r, 0));
    const id = deep.neighbours(e.camera, 20).map((n) => n.id).find((n) => (deep.star(n)?.planets.length ?? 0) > 1)!;
    const star = e.star(id)!;
    const there = await fly(e, id);
    expect(there.targetName).toBe(star.name);
    expect(there.distance!).toBeLessThan(star.radius * 8);
    expect(isWithin(e.camera.frame, star.frame)).toBe(true);

    const planet = e.star(id)!.planets[1]!;
    const at = await fly(e, planetId(id, 2));
    expect(at.frameKind).toBe('planet');
    expect(at.distance!).toBeLessThan(planet.radius * 10);
    const orbit = (length(planet.frame.position) * KM) / AU;
    const { semiMajorAxis: a, eccentricity } = planet.plan;
    expect(orbit).toBeGreaterThan(a * (1 - eccentricity) * 0.999);
    expect(orbit).toBeLessThan(a * (1 + eccentricity) * 1.001);

    await fly(e, galaxyId('mw'));
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    expect(deep.systems.size).toBe(0);
    const other = deep.field[0]!;
    const far = await fly(e, galaxyId(other.key));
    expect(deep.current.id).toBe(galaxyId(other.key));
    expect(far.distance! / PARSEC).toBeLessThan(80_000 * other.size);

    const home = await fly(e, 'earth');
    for (let i = 0; i < 30; i++) e.update(1 / 60);
    expect(home.frameName).toBe('Earth');
    expect(deep.galaxies.size).toBe(1);
    expect(e.frames.universe.children).toHaveLength(1);
    expect(length(normalize(vec3(), e.camera.position))).toBeCloseTo(1);
  }, 60_000);

  it('gives real stars generated planets, the same each time', () => {
    const planets = () => {
      const e = start();
      return Array.from({ length: 30 }, (_, i) => e.star(`star:${i + 1}`)!.planets.map((p) => p.plan));
    };
    const first = planets();
    expect(first.flat().length).toBeGreaterThan(20);
    expect(planets()).toEqual(first);
  });
});
