import { length } from '../engine/core/vec3d';
import { SOLAR_SYSTEM } from '../engine/sim/bodyData';
import type { Sandbox, Stand } from '../engine/sandbox';
import type { Body } from '../engine/solarSystem';
import { SPECIAL } from '../engine/special/specialObjects';
import { bodyWorld, gridInfo, isGridId } from '../engine/terrain/surface';
import { isTextureId, textureInfo } from '../render/TextureStore';
import { formatDays, formatDistance, formatNumber } from './format';

/** Sourced or directly calculated values only. Nothing is shown when a source is missing. */
export function factsFor(body: Body, sandbox: Sandbox | null = null): [string, string][] {
  const { radiiKm, gm, rotation, planet, moon, moonFit } = body.data;
  const [a, b, c] = radiiKm as [number, number, number];
  const facts: [string, string][] = [];
  const irregular = (a - c) / a > 0.12 && a !== b;
  facts.push(
    irregular
      ? ['Size', `${formatNumber(a * 2)} × ${formatNumber(b * 2)} × ${formatNumber(c * 2)} km`]
      : ['Radius at equator', `${formatNumber(a)} km`],
  );
  if (!irregular) facts.push(['Gravity (GM/r²)', `${formatNumber((gm * 1e3) / (a * a))} m/s²`]);
  const { parent } = body;
  if (parent) {
    facts.push([
      sandbox && parent.kind === 'star' ? 'Distance from the middle' : `Distance from ${article(parent)}`,
      formatDistance(length(body.frame.position) * parent.frame.metresPerUnit).join(' '),
    ]);
  }
  const place = sandbox?.places[body.id];
  if (body.gone) facts.splice(-1, 1, ['Now', 'Swallowed in a collision']);
  else if (place) facts.push(['Orbit', place.period === null ? 'None, flying away' : formatDays(place.period)]);
  else if (planet) facts.push(['Orbit', formatDays((36_525 * 360) / planet.near.rate[3]!)]);
  else if (moonFit) facts.push(['Orbit', formatDays(360 / moonFit.longitude[1])]);
  else if (moon) facts.push(['Orbit', formatDays(moon.periodDays)]);
  const spin = rotation.pm[1]!;
  facts.push(['Rotation', `${formatDays(360 / Math.abs(spin))}${body.kind === 'planet' && spin < 0 ? ', backwards' : ''}`]);
  return facts;
}

/** What is known of a stand-in for the Sun. */
export function standFacts({ kind, mass, radiusKm, light }: Stand): { rows: [string, string][]; notes: string[]; sources: [string, string][] } {
  if (kind === 'nothing') return { rows: [['Mass', 'None']], notes: ['With nothing to hold them, the planets keep the speed and direction they had.'], sources: [] };
  const rows: [string, string][] = [
    ['Mass', `${mass} × the Sun`],
    [kind === 'blackHole' ? 'Horizon radius (2GM/c²)' : 'Radius', `${formatNumber(Number(radiusKm.toPrecision(3)))} km`],
  ];
  if (light) {
    rows.push(['Temperature', `${formatNumber(light.temperature)} K`]);
    return {
      rows,
      notes: ['Values of a typical star of this kind. Its light is brightened or dimmed so the planets can be seen.'],
      sources: [['Table by Pecaut and Mamajek', 'https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt']],
    };
  }
  if (kind === 'neutronStar') {
    return { rows, notes: ['A city-sized ball. It is hot but too small to light the planets.'], sources: [['Typical radius: NICER, 2021', SPECIAL.neutronStar.url]] };
  }
  const notes = ['It has no disc, because no gas falls in. Only the bent light of the stars behind it gives it away.'];
  if (mass === 1) notes.push('From afar its gravity is the same as the Sun’s, so the orbits do not change. Black holes do not suck things in.');
  return { rows, notes, sources: [] };
}

/** The parts of a world that are made up, so nobody takes them for measurements. */
export function generatedParts(body: Body): [string, string][] {
  const { air, ground } = bodyWorld(body, 0)!;
  const rows: [string, string][] = [];
  if (ground === 'none') return [['Haze', 'A likeness. There is no ground below']];
  rows.push(['Ground', GROUND[ground]]);
  if (body.id === 'earth') rows.push(['Sky', 'Published values, simplified'], ['Clouds', 'Real map, made-up detail']);
  else if (air) rows.push(['Sky', 'A likeness, tuned by eye']);
  return rows;
}
const GROUND = {
  measured: 'Real heights, made-up detail',
  mapped: 'Made-up heights under the real map',
  made: 'All made up',
};

const article = (b: Body): string => (b.kind === 'star' ? `the ${b.name}` : b.name);

/** Plain notes on what is real and what is not, for this body. */
export function notesFor(body: Body): string[] {
  const notes: string[] = [];
  const { id } = body;
  if (!isTextureId(id)) notes.push('No openly licensed global map found, so the surface is a plain grey placeholder.');
  else if (textureInfo(id).credit === 'sss') {
    notes.push('Surface map by Solar System Scope, based on NASA data and touched up by its artists.');
  } else notes.push('Surface map by the US Geological Survey.');
  if (isGridId(id)) {
    const km = (2 * Math.PI * body.radius) / 1e3 / gridInfo(id).width;
    notes.push(`Real heights every ${formatNumber(km)} km. Anything smaller is generated, and sharp peaks come out lower than they are.`);
    if (id === 'moon') notes.push('Heights come from the LOLA instrument on Lunar Reconnaissance Orbiter, prepared by the US Geological Survey.');
  } else if (id === 'venus') notes.push('The map shows cloud tops. The ground below is generated.');
  else if (body.kind !== 'star' && bodyWorld(body, 0)!.ground === 'mapped') notes.push('Hills and craters up close are generated, not measured.');
  if (id === 'triton') notes.push('Black areas have never been photographed.');
  if (['titan', 'europa', 'callisto', 'enceladus', 'tethys', 'dione', 'rhea', 'iapetus', 'phobos'].includes(id)) {
    notes.push('The map is greyscale, so true colours are not shown.');
  }
  if (id === 'sun') notes.push('Dimmed so its surface can be seen.');
  else if (body.kind === 'planet' && (body.data.planet?.near.value[0] ?? 0) > 5) {
    notes.push('Sunlight is brightened. The real light here is far weaker than at Earth.');
  }
  if (body.data.moonFit) {
    const worst = Math.max(0.1, Math.ceil(body.data.moonFit.worstDeg * 10) / 10);
    notes.push(`Orbit fitted to JPL Horizons, 1800 to 2050. It stays within about ${worst.toFixed(1)}° of it.`);
  }
  return notes;
}

const HEIGHTS: Record<string, string> = {
  mars: 'https://astrogeology.usgs.gov/search/map/mars_mgs_mola_dem_463m',
  mercury: 'https://astrogeology.usgs.gov/search/map/mercury_messenger_global_dem_665m',
};

export function sourcesFor(body: Body): [string, string][] {
  const s = SOLAR_SYSTEM.sources;
  const list: [string, string][] = [
    ['Size and rotation: NAIF', s.constants],
    ['Mass: JPL DE440', s.gm],
  ];
  if (body.kind === 'planet') list.push(['Orbit: JPL', s.planetElements]);
  if (body.id === 'moon') list.push(['Orbit: Astronomy Engine', 'https://github.com/cosinekitty/astronomy']);
  if (body.data.moonFit) list.push(['Orbit: JPL Horizons', 'https://ssd.jpl.nasa.gov/horizons/']);
  if (isTextureId(body.id)) {
    list.push(
      textureInfo(body.id).credit === 'sss'
        ? ['Map: Solar System Scope, CC BY 4.0', 'https://www.solarsystemscope.com/textures/']
        : ['Map: USGS Astrogeology', textureInfo(body.id).url],
    );
  }
  if (body.id === 'earth') list.push(['Heights: ETOPO1 and GMTED2010, Terrain Tiles', 'https://registry.opendata.aws/terrain-tiles/']);
  else if (HEIGHTS[body.id]) list.push(['Heights: USGS Astrogeology', HEIGHTS[body.id]!]);
  if (body.id === 'saturn') list.push(['Rings: Cassini mission', s.rings]);
  return list;
}

export const describe = (body: Body): string => {
  if (body.kind === 'star') return 'Star';
  return body.kind === 'planet' ? 'Planet' : `Moon of ${body.parent!.name}`;
};

