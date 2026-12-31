import dwarfTable from '../../../data/dwarf-stars.json';
import { LIGHT_SPEED } from '../core/units';

/** Values worked out from a star's brightness and colour. All are estimates, not measurements. */
export interface StarEstimate {
  /** Kelvin, or null when neither colour nor spectral type is known. */
  temperature: number | null;
  /** In solar radii, or null without a temperature. */
  radius: number | null;
  /** Linear RGB, brightest channel 1. */
  color: [number, number, number];
}

type Dwarf = [type: string, temperature: number, radius: number, magnitude: number, colorIndex: number];
const DWARFS = dwarfTable.rows as Dwarf[];

/** From the Sun's row in the catalogue. */
const SUN_MAGNITUDE = 4.85;
const SUN_COLOR_INDEX = 0.656;

/** Ballesteros (2012), EPL 97, 34008: temperature of a black body with this B-V. */
export const temperatureFromColor = (bv: number): number =>
  4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));

const SUN_TEMPERATURE = temperatureFromColor(SUN_COLOR_INDEX);

/** h c / k in metre kelvin. Both h, c and k are exact in SI. */
const HC_K = (6.62607015e-34 * LIGHT_SPEED) / 1.380649e-23;
const GREEN = 550e-9;
const glow = (wavelength: number, t: number): number => 1 / Math.expm1(HC_K / (wavelength * t));

/**
 * Redder than this, molecules and dust colour the light, not a lower temperature. Carbon stars are
 * the usual case. Using their colour as it is would make them thousands of times the Sun's size.
 */
const REDDEST = 2;

/** Red dwarfs are far from black bodies in visible light, so measured averages are used instead. */
const isRedDwarf = (magnitude: number, bv: number): boolean => magnitude > 7.5 && bv > 0.95;

/** Reads the dwarf table at a value of one column, between rows. */
function fromTable(key: 3 | 4, value: number, wanted: 1 | 2): number {
  const last = DWARFS.length - 1;
  let i = 0;
  while (i < last - 1 && DWARFS[i + 1]![key] < value) i++;
  const [a, b] = [DWARFS[i]!, DWARFS[i + 1]!];
  const t = Math.min(1, Math.max(0, (value - a[key]) / (b[key] - a[key] || 1)));
  return a[wanted] * (b[wanted] / a[wanted]) ** t;
}

/** Colour index of a typical dwarf with this spectral type, such as "K2III" or "M5". */
function colorFromType(spectral: string): number | null {
  const m = /([OBAFGKM])(\d(?:\.\d)?)?/.exec(spectral);
  if (!m) return null;
  const letters = 'OBAFGKM';
  const order = (letter: string, digit: number) => letters.indexOf(letter) * 10 + digit;
  const wanted = order(m[1]!, m[2] ? Number(m[2]) : 5);
  const distance = (d: Dwarf) => Math.abs(order(d[0][0]!, Number(d[0].slice(1))) - wanted);
  return DWARFS.reduce((best, d) => (distance(d) < distance(best) ? d : best))[4];
}

export function estimateStar(absolute: number, colorIndex: number | null, spectral: string): StarEstimate {
  const bv = colorIndex ?? colorFromType(spectral);
  if (bv === null) return { temperature: null, radius: null, color: [1, 1, 1] };
  if (isRedDwarf(absolute, bv)) {
    const temperature = fromTable(3, absolute, 1);
    return { temperature, radius: fromTable(3, absolute, 2), color: colorOf(temperature) };
  }
  // Compares visible light output per area with the Sun's, treating both as black bodies.
  const temperature = temperatureFromColor(Math.min(bv, REDDEST));
  const output = 10 ** (0.4 * (SUN_MAGNITUDE - absolute));
  const perArea = glow(GREEN, temperature) / glow(GREEN, SUN_TEMPERATURE);
  return { temperature, radius: Math.sqrt(output / perArea), color: colorOf(temperature) };
}

/** Lopsided bell curve used by the fits below. Wavelengths in nanometres. */
const lobe = (x: number, center: number, below: number, above: number): number =>
  Math.exp(-0.5 * ((x - center) / (x < center ? below : above)) ** 2);

/** Colour seen by the eye, from the CIE 1931 fits of Wyman, Sloan and Shirley (2013), JCGT 2(2). */
function blackBodyColor(temperature: number): [number, number, number] {
  let [x, y, z] = [0, 0, 0];
  for (let nm = 380; nm <= 780; nm += 5) {
    const light = (nm / 500) ** -5 * glow(nm * 1e-9, temperature);
    x += light * (1.056 * lobe(nm, 599.8, 37.9, 31) + 0.362 * lobe(nm, 442, 16, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2));
    y += light * (0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1));
    z += light * (1.217 * lobe(nm, 437, 11.8, 36) + 0.681 * lobe(nm, 459, 26, 13.8));
  }
  // CIE XYZ to linear sRGB (IEC 61966-2-1).
  const rgb = [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ].map((v) => Math.max(0, v));
  const top = Math.max(...rgb);
  return [rgb[0]! / top, rgb[1]! / top, rgb[2]! / top];
}

const STEP = 100;
const table = new Map<number, [number, number, number]>();

/** Colour for a temperature, worked out once per 100 K. */
export function colorOf(temperature: number): [number, number, number] {
  const key = Math.round(Math.min(40_000, Math.max(1000, temperature)) / STEP) * STEP;
  let color = table.get(key);
  if (!color) table.set(key, (color = blackBodyColor(key)));
  return color;
}

/** Apparent magnitude at a distance in parsecs. */
export const apparentMagnitude = (absolute: number, parsecs: number): number =>
  absolute + 5 * Math.log10(Math.max(parsecs, 1e-12)) - 5;
