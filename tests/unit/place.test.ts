import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { cameraRelative } from '../../src/engine/core/floatingOrigin';
import { length, sub, vec3 } from '../../src/engine/core/vec3d';
import { Engine, type Command } from '../../src/engine/Engine';
import { GENERATOR_VERSION, readPlace, writePlace, type Place } from '../../src/engine/place';
import { findPlaces } from '../../src/engine/search';
import { StarCatalog } from '../../src/engine/stars/catalog';
import type { StarText } from '../../src/engine/stars/format';

const NOW = Date.UTC(2026, 8, 26, 12);
let catalog: StarCatalog;
beforeAll(() => {
  const file = readFileSync('public/data/stars.bin');
  catalog = new StarCatalog(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
    JSON.parse(readFileSync('public/data/star-names.json', 'utf8')) as StarText,
  );
});

const engine = (stars = true) => {
  const e = new Engine('cosmos-1', () => NOW);
  if (stars) e.addStars(catalog);
  return e;
};
/** Lets background work answer between updates. */
async function run(e: Engine, seconds: number, until: () => boolean = () => false): Promise<void> {
  for (let t = 0; t < seconds && !until(); t += 1 / 20) {
    e.update(1 / 20);
    await new Promise((r) => setTimeout(r, 0));
  }
}
const go = async (e: Engine, ...commands: Command[]) => {
  for (const c of commands) {
    e.dispatch(c);
    e.update(1 / 20);
    await run(e, 40, () => !e.snapshot().travelling && !e.snapshot().opening);
    await run(e, 0.3);
  }
};
const link = (e: Engine) => writePlace(e.place()!, e.camera.frame.metresPerUnit);
/** Opens a link in a new app and returns it. */
async function open(text: string): Promise<Engine> {
  const e = engine();
  const found: boolean[] = [];
  e.onRestored = (_, ok) => found.push(ok);
  e.dispatch({ type: 'restore', place: readPlace(text)! });
  e.update(1 / 20);
  await run(e, 60, () => !e.snapshot().opening);
  expect(found).toEqual([true]);
  return e;
}
/** Same spot, direction, target and date. */
function same(a: Place, b: Place, metresPerUnit: number): void {
  expect([b.frame, b.target, b.paused]).toEqual([a.frame, a.target, a.paused]);
  const size = length(a.position);
  expect(length(sub(vec3(), a.position, b.position)) * metresPerUnit).toBeLessThan(0.002 + size * metresPerUnit * 1e-15);
  const [p, q] = [a.orientation, b.orientation];
  expect(Math.abs(p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w)).toBeCloseTo(1, 9);
  expect(Math.abs(a.unixMs - b.unixMs)).toBeLessThan(200);
}

describe('links to a place', () => {
  it.each([
    ['a planet', [{ type: 'goTo', id: 'saturn' }]],
    ['a moon', [{ type: 'goTo', id: 'moon' }]],
    ['the Sun', [{ type: 'overview' }]],
    ['a real star', [{ type: 'goTo', id: 'star:5' }]],
    ['a planet of a real star', [{ type: 'goTo', id: 'PLANET' }]],
    ['a black hole', [{ type: 'goTo', id: 'special:sagittarius-a' }]],
    ['a nebula', [{ type: 'goTo', id: 'special:orion-nebula' }]],
    ['a generated star', [{ type: 'goTo', id: 'NEAR' }]],
    ['the whole galaxy', [{ type: 'goTo', id: 'galaxy:mw' }]],
    ['the ground', [{ type: 'goTo', id: 'moon' }, { type: 'descend' }]],
  ] as [string, Command[]][])('lead back to %s', async (_, commands) => {
    const e = engine();
    await run(e, 1);
    const withPlanets = () => {
      for (let i = 1; ; i++) if (e.star(`star:${i}`)?.planets.length) return e.star(`star:${i}`)!.planets[0]!.id;
    };
    for (const c of commands) {
      if (c.type === 'goTo' && c.id === 'NEAR') c.id = e.deep!.neighbours(e.camera, 1)[0]!.id;
      if (c.type === 'goTo' && c.id === 'PLANET') c.id = withPlanets();
      await go(e, c);
    }
    e.dispatch({ type: 'togglePause' });
    e.update(1 / 20);
    const back = await open(link(e));
    same(e.place()!, back.place()!, e.camera.frame.metresPerUnit);
  }, 60_000);

  it('stand on the same ground, and do not get pushed up while it loads', async () => {
    const e = engine();
    // The ground of Venus is generated, so it needs no file of heights.
    await go(e, { type: 'goTo', id: 'venus' }, { type: 'descend' });
    expect(e.ground!.state).toBe('ready');
    const height = e.snapshot().height!;
    const back = await open(link(e));
    expect(back.camera.frame.id).toBe('venus/ground');
    expect(back.ground!.state).toBe('ready');
    expect(back.snapshot().height!).toBeCloseTo(height, 1);
  }, 60_000);

  it('bring back the sandbox with its orbits', async () => {
    const e = engine();
    await go(e, { type: 'sandbox', stand: 'heavy-hole' }, { type: 'goTo', id: 'earth' });
    await run(e, 3);
    e.dispatch({ type: 'togglePause' });
    e.update(1 / 20);
    const back = await open(link(e));
    const { elapsed } = e.snapshot().sandbox!;
    expect(elapsed).toBeGreaterThan(86_400);
    expect(Math.abs(back.snapshot().sandbox!.elapsed - elapsed)).toBeLessThan(0.1);
    const where = (x: Engine) => cameraRelative(vec3(), x.solar!.body('mars').frame, vec3(), x.solar!.body('earth').frame, vec3());
    expect(length(sub(vec3(), where(e), where(back))) / length(where(e))).toBeLessThan(1e-6);
  }, 60_000);

  it('wait for the star file, and say so when it never comes', async () => {
    const e = engine();
    await go(e, { type: 'goTo', id: 'star:5' });
    const place = readPlace(link(e))!;
    for (const comes of [true, false]) {
      const late = engine(false);
      const heard: boolean[] = [];
      late.onRestored = (_, ok) => heard.push(ok);
      late.dispatch({ type: 'restore', place });
      await run(late, 0.5);
      expect([heard, late.snapshot().opening]).toEqual([[], true]);
      if (comes) late.addStars(catalog);
      else late.starsFailed();
      await run(late, 0.5);
      expect([heard, late.snapshot().opening, late.snapshot().targetId]).toEqual([[comes], false, comes ? 'star:5' : 'earth']);
    }
  });

  it('are refused when damaged, and leave the camera alone when they lead nowhere', async () => {
    const e = engine();
    e.update(0.05);
    const good = link(e);
    expect(readPlace(good)).not.toBeNull();
    for (const bad of [
      '',
      'hello',
      good.replace(/at=[^&]+/, 'at=1,2'),
      good.replace(/at=[^&]+/, 'at=1,2,NaN'),
      good.replace(/at=[^&]+/, 'at=1,2,1e99'),
      good.replace(/look=[^&]+/, 'look=0,0,0,0'),
      good.replace(/t=\d+/, 't=1e300'),
      good.replace(/to=[^&]+/, 'to=<script>'),
      `${good}&sun=hole`,
      `${good}&sun=banana&since=0`,
    ]) expect(readPlace(bad), bad).toBeNull();
    const heard: boolean[] = [];
    e.onRestored = (_, ok) => heard.push(ok);
    for (const [key, id] of [['in', 'vulcan'], ['to', 'vulcan'], ['in', 'proc:mw/9.9.9.9.9.9'], ['in', 'system:99999999'], ['to', 'star:99999999'], ['in', 'sun/ground'], ['in', 'galaxy:no']]) {
      const before = { ...e.camera.position };
      e.dispatch({ type: 'restore', place: readPlace(good.replace(new RegExp(`(^|&)${key}=[^&]+`), `$1${key}=${id}`))! });
      e.update(0.05);
      expect(length(sub(vec3(), before, e.camera.position)), id).toBeLessThan(1);
    }
    expect(heard).toEqual(Array(7).fill(false));
  });

  it('carry the version of the generator', () => {
    const e = engine();
    expect(readPlace(link(e))!.version).toBe(GENERATOR_VERSION);
  });
});

/** Everything that links depend on. If this fails, raise GENERATOR_VERSION and update the number. */
it('makes the same universe as when the version was last raised', async () => {
  const e = engine();
  await run(e, 1);
  const names = e.deep!.neighbours(e.camera, 5).map((n) => e.deep!.nameOf(n.id));
  const planets = [1, 2, 3, 4, 5].map((i) => e.star(`star:${i}`)?.planets.map((p) => `${p.plan.type}${p.radius.toFixed(0)}`).join());
  expect({ version: GENERATOR_VERSION, names, planets }).toMatchSnapshot();
});

describe('search', () => {
  const first = (e: Engine, q: string) => findPlaces(e, q)[0];
  it('finds every kind of place', async () => {
    const e = engine();
    await run(e, 1);
    for (const [q, name, kind, real] of [
      ['mars', 'Mars', 'Planet', true],
      ['EURO', 'Europa', 'Moon of Jupiter', true],
      ['sun', 'Sun', 'Star', true],
      ['Sirius', 'Sirius', 'Star', true],
      ['m42', 'Orion Nebula', 'Nebula', true],
      ['NGC 7293', 'Helix Nebula', 'Nebula', true],
      ['sagittarius', 'Sagittarius A*', 'Black hole', true],
      ['black hole', 'Sagittarius A*', 'Black hole', true],
      ['milky', 'Milky Way', 'Our galaxy', true],
      ['alpha ori', 'Betelgeuse', 'Star', true],
    ] as const) expect(first(e, q), q).toMatchObject({ name, kind, real });
    const near = e.deep!.nameOf(e.deep!.neighbours(e.camera, 1)[0]!.id);
    expect(first(e, near)).toMatchObject({ name: near, real: false });
  });
  it('returns nothing for nonsense, and works without stars', () => {
    expect(findPlaces(engine(), 'qqqzzz')).toEqual([]);
    expect(findPlaces(engine(), '  ')).toEqual([]);
    expect(first(engine(false), 'titan')!.name).toBe('Titan');
  });
});

it('jumps without a flight when asked', () => {
  const e = engine();
  e.instant = true;
  e.dispatch({ type: 'goTo', id: 'jupiter' });
  e.update(0.016);
  const s = e.snapshot();
  expect([s.travelling, s.frameName]).toEqual([false, 'Jupiter']);
  const jupiter = e.solar!.body('jupiter');
  expect(s.distance! / jupiter.radius).toBeCloseTo(2.3, 1);
});
