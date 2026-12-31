import { deltaTDays } from './deltaT';

/** Simulated date, as UTC days since J2000 (2000-01-01 12:00), running at a chosen rate. */
const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12);
const DAY_MS = 86_400_000;

function yearStart(astronomicalYear: number): number {
  const d = new Date(0);
  d.setUTCFullYear(astronomicalYear, 0, 1);
  return d.getTime();
}

/** JPL's long-term planet table covers 3000 BC to 3000 AD. Year 0 is 1 BC, so 3000 BC is -2999. */
export const MIN_UNIX_MS = yearStart(-2999);
export const MAX_UNIX_MS = yearStart(3000);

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
  { seconds: 31_557_600, label: '1 year/s' },
] as const;

export class SimClock {
  /** UTC days since J2000. */
  daysSinceJ2000 = 0;
  rateIndex = 0;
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
    return J2000_UNIX_MS + this.daysSinceJ2000 * DAY_MS;
  }

  /** Uniform dynamical time, which the orbits use. */
  get dynamicalDays(): number {
    return this.daysSinceJ2000 + deltaTDays(this.daysSinceJ2000);
  }

  advance(realSeconds: number): void {
    if (this.paused) return;
    this.setUnixMs(this.unixMs + realSeconds * this.rate * 1e3);
    const now = this.unixMs;
    if (this.reversed ? now <= MIN_UNIX_MS : now >= MAX_UNIX_MS) this.paused = true;
  }

  changeRate(steps: number): void {
    this.rateIndex = Math.min(RATES.length - 1, Math.max(0, this.rateIndex + steps));
    this.paused = false;
  }

  setUnixMs(unixMs: number): void {
    if (!Number.isFinite(unixMs)) return;
    const clamped = Math.min(MAX_UNIX_MS, Math.max(MIN_UNIX_MS, unixMs));
    this.daysSinceJ2000 = (clamped - J2000_UNIX_MS) / DAY_MS;
  }
}
