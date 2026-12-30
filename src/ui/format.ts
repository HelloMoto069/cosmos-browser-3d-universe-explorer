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
  if (metres < 0.01 * AU) return [digits(metres / KM), 'km'];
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

export function formatDate(unixMs: number): string {
  const iso = new Date(unixMs).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export const formatMB = (bytes: number): string => `${(bytes / 1_048_576).toFixed(1)} MB`;
