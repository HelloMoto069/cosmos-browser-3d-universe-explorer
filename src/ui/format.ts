import { yearOf } from '../engine/sim/clock';
import { AU, KM, LIGHT_SPEED, LIGHT_YEAR, MEGAPARSEC, PARSEC } from '../engine/core/units';

/** Three or four significant digits with thousands separators, no exponent. */
function digits(value: number): string {
  const a = Math.abs(value);
  const places = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return value.toLocaleString('en-GB', { minimumFractionDigits: places, maximumFractionDigits: places });
}

type Quantity = [value: string, unit: string];

export function formatSpeed(metresPerSecond: number): Quantity {
  const v = metresPerSecond;
  if (v < 1_000) return [digits(v), 'm/s'];
  if (v < 0.01 * LIGHT_SPEED) return [digits(v / KM), 'km/s'];
  if (v < 1e6 * LIGHT_SPEED) return [digits(v / LIGHT_SPEED), 'c'];
  return [digits(v / LIGHT_YEAR), 'ly/s'];
}

export function formatDistance(metres: number): Quantity {
  if (metres < 1_000) return [digits(metres), 'm'];
  if (metres < 0.1 * AU) return [digits(metres / KM), 'km'];
  if (metres < 0.1 * LIGHT_YEAR) return [digits(metres / AU), 'AU'];
  if (metres < 1e4 * PARSEC) return [digits(metres / LIGHT_YEAR), 'ly'];
  if (metres < 0.1 * MEGAPARSEC) return [digits(metres / PARSEC / 1e3), 'kpc'];
  return [digits(metres / MEGAPARSEC), 'Mpc'];
}

/** For step sizes, which can be far below a millimetre. */
export function formatStep(metres: number): string {
  if (metres >= 1) return formatDistance(metres).join(' ');
  if (metres >= 1e-3) return `${digits(metres * 1e3)} mm`;
  if (metres >= 1e-6) return `${digits(metres * 1e6)} µm`;
  return metres > 0 ? '< 1 µm' : '0';
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Year for people: 2026, or "3000 BC". There is no year 0; astronomers' year 0 is 1 BC. */
export function formatYear(year: number): string {
  if (year <= 0) return `${plain(1 - year)} BC`;
  return year < 10_000 ? String(year) : `${plain(year)} AD`;
}
/** Thousands separators from five digits on. */
const plain = (n: number): string => (n < 10_000 ? String(n) : n.toLocaleString('en-GB'));

export function formatDate(unixMs: number): { day: string; time: string } {
  const year = yearOf(unixMs);
  // Far from today a day and a clock time mean nothing.
  if (Math.abs(year) >= 10_000) return { day: formatYear(year), time: '' };
  const d = new Date(unixMs);
  const month = d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  return {
    day: `${d.getUTCDate()} ${month} ${formatYear(year)}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`,
  };
}

export function formatDays(days: number): string {
  if (days >= 2 * 365.25) return `${digits(days / 365.25)} years`;
  if (days >= 2) return `${digits(days)} days`;
  return `${digits(days * 24)} hours`;
}

export const formatNumber = (value: number): string => digits(value);

export const formatMB = (bytes: number): string => `${(bytes / 1_048_576).toFixed(1)} MB`;
