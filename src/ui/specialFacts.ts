import { KM, LIGHT_YEAR, PARSEC } from '../engine/core/units';
import { DISC_INNER, discPeriod, horizonRadius } from '../engine/sim/blackHole';
import { SPECIAL, type Special } from '../engine/special/specialObjects';
import { formatNumber } from './format';

export interface SpecialFacts {
  subtitle: string;
  measured: [string, string][];
  generated: [string, string][];
  notes: string[];
  sources: [string, string][];
}

const ly = (parsecs: number): string => `${formatNumber((parsecs * PARSEC) / LIGHT_YEAR)} ly`;
const OPEN_NGC: [string, string] = ['Place and size: OpenNGC, CC BY-SA 4.0', SPECIAL.catalogue];
const SHAPES = {
  cloud: ['Cloud where stars form', 'A cloud lit from inside'],
  shell: ['Planetary nebula: gas shed by a dying star', 'A shell, open at the ends'],
  remnant: ['Supernova remnant', 'Threads round a glowing middle'],
} as const;

export function specialFacts({ data, size }: Special): SpecialFacts {
  if (data.kind === 'blackHole') {
    const horizon = horizonRadius(data.mass);
    return {
      subtitle: 'Black hole at the centre of our galaxy',
      measured: [
        ['Mass', `${formatNumber(data.mass / 1e6)} million × the Sun`],
        ['Distance from the Sun', ly(data.distancePc)],
        ['Horizon radius (2GM/c²)', `${formatNumber(horizon / KM / 1e6)} million km`],
      ],
      generated: [
        ['Glowing disc', 'A likeness, far brighter than the real gas'],
        ['One turn at the inner edge', `${formatNumber(discPeriod(DISC_INNER, horizon) / 60)} min, if it does not spin`],
      ],
      notes: [
        'Light from the stars and the galaxy behind it is bent as Einstein’s equations say, for a hole that does not spin. Stars close by are not bent, and the effect fades out far from the hole.',
        'The gas that comes towards you looks brighter and bluer, which is real physics.',
        'It sits at the centre of this model galaxy, which lies 1% nearer than the measured distance. You cannot fly inside.',
      ],
      sources: [['Mass and distance: GRAVITY Collaboration 2022', data.url]],
    };
  }
  if (data.kind === 'pulsar') {
    const { neutronStar } = SPECIAL;
    return {
      subtitle: 'Neutron star that spins',
      measured: [
        ['One turn', `${formatNumber(data.periodMs)} ms`],
        ['Turns per second', formatNumber(1000 / data.periodMs)],
        ['Distance from the Sun', ly(data.distancePc)],
        ['Spin axis to our line of sight', `${formatNumber(data.spinAxis[1])}°`],
      ],
      generated: [
        ['Beams and field lines', 'Made up. Real beams are not visible from the side'],
        ['Radius', `${formatNumber(neutronStar.radiusKm)} km, typical for 1.4 Suns`],
      ],
      notes: [
        `Slowed down: it turns once in 5 seconds here. At its true speed it would only flicker.`,
        'We see it pulse, so the beams are tilted to sweep across the Solar System.',
        'Its own gravity would bend the view of its surface. That is not shown.',
      ],
      sources: [
        [data.distanceFrom, data.url],
        ['Spin period', data.periodFrom],
        ['Spin axis, from X-ray images', data.spinFrom],
        ['Typical radius: NICER, 2021', neutronStar.url],
      ],
    };
  }
  const [half, other] = size!;
  const [kind, form] = SHAPES[data.shape];
  const across = half === other ? ly(half * 2) : `${ly(half * 2)} × ${ly(other * 2)}`;
  return {
    subtitle: kind,
    measured: [
      ['Catalogue', data.messier ? `${data.catalogue}, ${data.messier}` : data.catalogue],
      ['Distance from the Sun', ly(data.distancePc)],
      ['Width on the sky', data.arcminutes[0] === data.arcminutes[1] ? `${data.arcminutes[0]}′` : `${data.arcminutes[0]}′ × ${data.arcminutes[1]}′`],
      ['Size', across],
    ],
    generated: [
      ['Shape', form],
      ['Depth and tilt', 'Made up, the same each time'],
    ],
    notes: [
      'No open 3D map exists, so the gas is generated and does not match photographs.',
      'Brightened like a long exposure. To the eye it would be far dimmer and nearly grey.',
      'Shown as it is today on any date.',
    ],
    sources: [OPEN_NGC, ...(data.url === SPECIAL.catalogue ? [] : ([[`Distance: ${data.distanceFrom}`, data.url]] as [string, string][]))],
  };
}
