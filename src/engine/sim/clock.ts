import { deltaTDays } from './deltaT';

const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12);
const DAY_MS = 86_400_000;
export const DAYS_PER_YEAR = 365.25;
/** Average length of a calendar year. */
const CALENDAR_YEAR_MS = 365.2425 * DAY_MS;
/** JavaScript dates end a little beyond this many years either way. */
const DATE_YEARS = 270_000;

/** Start of a year, counting 1 BC as 0. Beyond what a Date can hold, good to a few hours. */
export function yearStart(astronomicalYear: number): number {
  if (Math.abs(astronomicalYear) > DATE_YEARS) return (astronomicalYear - 1970) * CALENDAR_YEAR_MS;
  const d = new Date(0);
  d.setUTCFullYear(astronomicalYear, 0, 1);
  return d.getTime();
}

export function yearOf(unixMs: number): number {
  const rough = Math.floor(unixMs / CALENDAR_YEAR_MS) + 1970;
  return Math.abs(rough) > DATE_YEARS ? rough : new Date(unixMs).getUTCFullYear();
}

/** The clock stops a billion years either way. */
export const YEAR_LIMIT = 1_000_000_000;
export const MIN_UNIX_MS = yearStart(-YEAR_LIMIT);
export const MAX_UNIX_MS = yearStart(YEAR_LIMIT);

const YEAR = DAYS_PER_YEAR * 86_400;

/** Simulated seconds per real second. */
export const RATES = [
  { seconds: 1, label: 'Real time' },
  { seconds: 60, label: '1 min/s' },
  { seconds: 600, label: '10 min/s' },
  { seconds: 3_600, label: '1 hour/s' },
  { seconds: 21_600, label: '6 hours/s' },
  { seconds: 86_400, label: '1 day/s' },
  { seconds: 604_800, label: '1 week/s' },
  { seconds: 2_629_800, label: '1 month/s' },
  { seconds: YEAR, label: '1 year/s' },
  { seconds: 10 * YEAR, label: '10 years/s' },
  { seconds: 100 * YEAR, label: '100 years/s' },
  { seconds: 1e3 * YEAR, label: '1,000 years/s' },
  { seconds: 1e4 * YEAR, label: '10,000 years/s' },
  { seconds: 1e5 * YEAR, label: '100,000 years/s' },
  { seconds: 1e6 * YEAR, label: '1 million years/s' },
  { seconds: 1e7 * YEAR, label: '10 million years/s' },
] as const;

/** Simulated date, as UTC days since J2000 (2000-01-01 12:00), running at a chosen rate. */
export class SimClock {
  /** UTC days since J2000. */
  daysSinceJ2000 = 0;
  /** What rounding left out of the days, so a slow clock still moves a billion years from now. */
  private carry = 0;
  rateIndex = 0;
  /** The fastest rate allowed, as an index. Lower in the sandbox. */
  topRate = RATES.length - 1;
  reversed = false;
  paused = false;

  constructor(unixMs: number) {
    this.setUnixMs(unixMs);
  }

  /** Simulated seconds per real second, signed. Zero while paused. */
  get rate(): number {
    return this.paused ? 0 : RATES[this.rateIndex]!.seconds * (this.reversed ? -1 : 1);
  }

  get unixMs(): number {
    return SimClock.toUnixMs(this.daysSinceJ2000);
  }

  static toUnixMs(days: number): number {
    return J2000_UNIX_MS + days * DAY_MS;
  }

  static toDays(unixMs: number): number {
    return (unixMs - J2000_UNIX_MS) / DAY_MS;
  }

  get yearsSinceJ2000(): number {
    return this.daysSinceJ2000 / DAYS_PER_YEAR;
  }

  /** Uniform dynamical time, which the orbits use. */
  get dynamicalDays(): number {
    return this.daysSinceJ2000 + deltaTDays(this.daysSinceJ2000);
  }

  advance(realSeconds: number): void {
    if (this.paused) return;
    const step = (realSeconds * this.rate) / 86_400 + this.carry;
    const next = this.daysSinceJ2000 + step;
    this.carry = step - (next - this.daysSinceJ2000);
    this.daysSinceJ2000 = next;
    const now = this.unixMs;
    if (now > MIN_UNIX_MS && now < MAX_UNIX_MS) return;
    this.setUnixMs(now);
    if (this.reversed ? now <= MIN_UNIX_MS : now >= MAX_UNIX_MS) this.paused = true;
  }

  changeRate(steps: number): void {
    this.rateIndex = Math.min(this.topRate, Math.max(0, this.rateIndex + steps));
    this.paused = false;
  }

  /** Allows rates up to this many simulated seconds per second. */
  limit(seconds: number): void {
    this.topRate = Math.max(0, RATES.findLastIndex((r) => r.seconds <= seconds));
    this.rateIndex = Math.min(this.rateIndex, this.topRate);
  }

  setUnixMs(unixMs: number): void {
    if (!Number.isFinite(unixMs)) return;
    const clamped = Math.min(MAX_UNIX_MS, Math.max(MIN_UNIX_MS, unixMs));
    this.daysSinceJ2000 = SimClock.toDays(clamped);
    this.carry = 0;
  }
}
