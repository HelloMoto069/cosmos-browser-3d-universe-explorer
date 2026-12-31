import { length } from '../engine/core/vec3d';
import { SOLAR_SYSTEM } from '../engine/sim/bodyData';
import type { Body } from '../engine/solarSystem';
import { isTextureId, textureInfo } from '../render/TextureStore';
import { formatDays, formatDistance, formatNumber } from './format';

/** Sourced or directly calculated values only. Nothing is shown when a source is missing. */
export function factsFor(body: Body): [string, string][] {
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
      `Distance from ${article(parent)}`,
      formatDistance(length(body.frame.position) * parent.frame.metresPerUnit).join(' '),
    ]);
  }
  if (planet) facts.push(['Orbit', formatDays((36_525 * 360) / planet.near.rate[3]!)]);
  else if (moonFit) facts.push(['Orbit', formatDays(360 / moonFit.longitude[1])]);
  else if (moon) facts.push(['Orbit', formatDays(moon.periodDays)]);
  const spin = rotation.pm[1]!;
  facts.push(['Rotation', `${formatDays(360 / Math.abs(spin))}${body.kind === 'planet' && spin < 0 ? ', backwards' : ''}`]);
  return facts;
}

const article = (b: Body): string => (b.kind === 'star' ? `the ${b.name}` : b.name);

/** Plain notes on what is real and what is not, for this body. */
export function notesFor(body: Body): string[] {
  const notes: string[] = [];
  const { id } = body;
  if (!isTextureId(id)) notes.push('No openly licensed global map found, so the surface is a plain grey placeholder.');
  else if (textureInfo(id).credit === 'sss') {
    notes.push('Surface map by Solar System Scope, based on NASA data and touched up by its artists.');
  } else notes.push('Surface map by the US Geological Survey.');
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
  if (body.id === 'saturn') list.push(['Rings: Cassini mission', s.rings]);
  return list;
}

export const describe = (body: Body): string => {
  if (body.kind === 'star') return 'Star';
  return body.kind === 'planet' ? 'Planet' : `Moon of ${body.parent!.name}`;
};

