import { galaxyKey, type Galaxy } from '../engine/deepSpace';
import type { Engine } from '../engine/Engine';
import { LIGHT_YEAR, PARSEC } from '../engine/core/units';
import { SUN_RADIUS_PC } from '../engine/procgen/galaxySpec';
import type { PlanetType } from '../engine/procgen/planets';
import { planetWorld, type World } from '../engine/terrain/surface';
import { galaxyAngle } from '../engine/sim/galaxyTurn';
import { formatDays, formatNumber } from './format';

const LY_PER_PC = PARSEC / LIGHT_YEAR;

export const PLANET_NAMES: Record<PlanetType, string> = {
  lava: 'Lava world',
  rock: 'Rocky world',
  desert: 'Desert world',
  temperate: 'Temperate world',
  ice: 'Ice world',
  iceGiant: 'Ice giant',
  gasGiant: 'Gas giant',
};
const GALAXY_NAMES = { spiral: 'Spiral galaxy', lenticular: 'Lenticular galaxy', elliptical: 'Elliptical galaxy' };

type Rows = [string, string][];
export interface MadeUpFacts {
  name: string;
  subtitle: string;
  measured: Rows;
  generated: Rows;
  notes: string[];
  sources: [string, string][];
}

function surfaceOf({ spec, ground }: World): string {
  if (ground === 'none') return 'None, only gas and haze';
  if (spec.sea === null) return 'Dry ground';
  return spec.climate.equator > 700 ? 'Rock and seas of lava' : 'Land and sea';
}
function airOf({ air, ground }: World): string {
  if (ground === 'none') return 'Deep';
  if (!air) return 'None';
  return air.clouds ? 'Thick, with clouds' : 'Thin and dusty';
}

const turnTime = (g: Galaxy): string => `${formatNumber((2 * Math.PI) / galaxyAngle(g.model, 1e6))} million years`;
const kelvin = (k: number): string => `${formatNumber(Math.round(k / 100) * 100)} K`;
const suns = (v: number): string => `${Number(v.toPrecision(2)).toLocaleString('en-GB')} × the Sun`;
const earths = (v: number): string => `${Number(v.toPrecision(2)).toLocaleString('en-GB')} × Earth`;

/** Facts for anything generated, or for the Milky Way. Null for real stars and Solar System bodies. */
export function madeUpFacts(engine: Engine, id: string): MadeUpFacts | null {
  const { deep } = engine;
  if (!deep) return null;

  const planet = engine.planet(id);
  if (planet) {
    const { plan, star } = planet;
    const world = planetWorld(planet);
    const notes = ['This planet is generated from a seed. It is not a known planet.', 'Its ground, seas, clouds and sky are generated too.'];
    if (star.index !== null) notes.unshift(`${star.name} is a real star. Its planets here are not.`);
    return {
      name: planet.name,
      subtitle: `${PLANET_NAMES[plan.type]} of ${star.name}`,
      measured: [],
      generated: [
        ['Radius', earths(plan.radius)],
        ['Mass', earths(plan.mass)],
        ['Gravity', `${Number((plan.mass / plan.radius ** 2).toPrecision(2))} × Earth`],
        ['Surface', surfaceOf(world)],
        ['Air', airOf(world)],
        ['Distance from star', `${formatNumber(plan.semiMajorAxis)} AU`],
        ['Year', formatDays(planet.period)],
        ['Day', formatDays(plan.day / 24)],
        ['Temperature, no air', `${formatNumber(Math.round(plan.temperature))} K`],
      ],
      notes,
      sources: [],
    };
  }

  const key = galaxyKey(id);
  if (key === 'mw') {
    return {
      name: 'Milky Way',
      subtitle: 'Our galaxy, barred spiral',
      measured: [
        ['Sun to centre', `${formatNumber(SUN_RADIUS_PC * LY_PER_PC)} ly`],
        ['Thin disc, scale height', `${formatNumber(300 * LY_PER_PC)} ly`],
        ['One turn at the Sun', turnTime(deep.milkyWay)],
      ],
      generated: [['Single stars, dust clouds', 'Made up to fit the model']],
      notes: [
        'The overall shape and the near side of the arms follow published measurements. The far side of the arms is a guess.',
        'It turns as one plate here. Really the stars nearer the centre take less time, and the arms turn at a speed of their own.',
        'The glow is brightened, like a long exposure.',
      ],
      sources: [
        ['Distance to the centre: GRAVITY 2018', 'https://doi.org/10.1051/0004-6361/201833718'],
        ['Disc, bulge and turning: McMillan 2017', 'https://doi.org/10.1093/mnras/stw2759'],
        ['Arms: Reid et al. 2019', 'https://doi.org/10.3847/1538-4357/ab4a11'],
      ],
    };
  }
  const galaxy = key === null ? null : deep.galaxies.get(id);
  if (galaxy?.entry) {
    const { entry, model } = galaxy;
    return {
      name: galaxy.name,
      subtitle: GALAXY_NAMES[entry.kind],
      measured: [],
      generated: [
        ['Distance from Milky Way', `${formatNumber((Math.hypot(entry.position.x, entry.position.y, entry.position.z) * 1e6 * LY_PER_PC) / 1e6)} million ly`],
        ['Diameter drawn', `${formatNumber((2 * model.spec.radius * LY_PER_PC) / 1e3)} thousand ly`],
        ['Absolute magnitude', entry.magnitude.toFixed(1)],
        ...(entry.kind === 'elliptical' ? [] : ([['One turn', turnTime(galaxy)]] as Rows)),
        ...(entry.kind === 'spiral' ? ([['Spiral arms', String(model.spec.arms.length)]] as Rows) : []),
      ],
      notes: ['This galaxy is generated from a seed. The mix of bright and dim galaxies follows real surveys.'],
      sources: [],
    };
  }

  const star = id.startsWith('proc:') ? engine.star(id) : null;
  if (!star) return null;
  const loaded = deep.star(id)!;
  return {
    name: star.name,
    subtitle: 'Procedural star',
    measured: [],
    generated: [
      ['Spectral type', loaded.spectralType],
      ['Temperature', kelvin(star.estimate.temperature!)],
      ['Radius', suns(star.estimate.radius!)],
      ['Mass', suns(loaded.mass)],
      ['Absolute magnitude', star.magnitude.toFixed(1)],
      ['Planets', String(star.planets.length)],
    ],
    notes: ['This star is generated from a seed. Star types occur as often as in the real sky near the Sun.'],
    sources: [],
  };
}
