import { LIGHT_YEAR, PARSEC } from '../engine/core/units';
import { DRIFT_YEARS, type StarCatalog } from '../engine/stars/catalog';
import { apparentMagnitude, estimateStar } from '../engine/stars/starPhysics';
import { formatNumber } from './format';

const LY_PER_PC = PARSEC / LIGHT_YEAR;
/** Hipparcos distances become doubtful beyond about this many parsecs. */
const FAR = 100;

export interface StarFacts {
  subtitle: string;
  measured: [string, string][];
  estimated: [string, string][];
  notes: string[];
}

export function starFacts(catalog: StarCatalog, index: number, year: number): StarFacts {
  const placed = catalog.hasDistance(index);
  const magnitude = catalog.magnitude(index);
  const color = catalog.colorIndex(index);
  const type = catalog.spectralType(index);
  const distance = catalog.distance(index);
  const e = estimateStar(magnitude, color, type);
  const fromEarth = placed ? apparentMagnitude(magnitude, distance) : magnitude;

  const measured: [string, string][] = [
    ['Distance from the Sun', placed ? `${formatNumber(distance * LY_PER_PC)} ly` : 'Unknown'],
    ['Magnitude from Earth', fromEarth.toFixed(2)],
    ['Spectral type', type || 'Unknown'],
    ['Colour index (B−V)', color === null ? 'Unknown' : color.toFixed(2)],
  ];
  if (catalog.hip(index)) measured.push(['Hipparcos number', String(catalog.hip(index))]);

  const estimated: [string, string][] = [
    ['Temperature', e.temperature === null ? 'Unknown' : `${formatNumber(Math.round(e.temperature / 100) * 100)} K`],
  ];
  if (placed) {
    estimated.push(['Radius', e.radius === null ? 'Unknown' : `${Number(e.radius.toPrecision(2))} × the Sun`]);
  }

  const notes: string[] = [];
  if (!placed) notes.push('Its distance has not been measured reliably, so it is shown only in the sky seen from the Solar System.');
  else if (distance > FAR) notes.push('At this range the measured distance can be off by tens of percent, and so can the size.');
  if (placed) {
    notes.push(
      e.radius === null
        ? 'Its colour is unknown, so it is drawn white and the size of the Sun.'
        : 'Temperature and size are worked out from its brightness and colour. Its surface is drawn plain.',
    );
  }
  const { speed, approachKnown } = catalog.motion(index);
  notes.push(
    speed === 0
      ? 'Its motion is unknown or doubtful, so it is kept still.'
      : approachKnown
        ? 'It moves in a straight line at its measured speed.'
        : 'Only its motion across the sky has been measured, not whether it comes closer.',
  );
  if (Math.abs(year - 2000) > DRIFT_YEARS) notes.push('Real stars are shown moving for a million years at most. Later their paths round the galaxy bend too much.');
  const designation = catalog.designation(index);
  return {
    subtitle: designation === catalog.name(index) ? 'Star' : `Star, ${designation}`,
    measured,
    estimated,
    notes,
  };
}

export const STAR_SOURCES: [string, string][] = [
  ['HYG star catalogue, CC BY-SA 4.0', 'https://github.com/astronexus/HYG-Database'],
  ['All star data licences', `${import.meta.env.BASE_URL}data/LICENSES.txt`],
];
