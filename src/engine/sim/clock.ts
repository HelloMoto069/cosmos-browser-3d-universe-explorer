/**
 * Simulated date, as days since J2000 (2000-01-01 12:00). Phase 1 runs at real-time rate.
 * This is civil UTC; the ~69 s offset to dynamical time matters only once orbits arrive (Phase 2).
 */
const J2000_UNIX_MS = Date.UTC(2000, 0, 1, 12);
const DAY_MS = 86_400_000;

export class SimClock {
  daysSinceJ2000: number;

  constructor(unixMs: number) {
    this.daysSinceJ2000 = (unixMs - J2000_UNIX_MS) / DAY_MS;
  }

  advance(seconds: number): void {
    this.daysSinceJ2000 += seconds / 86_400;
  }

  get unixMs(): number {
    return J2000_UNIX_MS + this.daysSinceJ2000 * DAY_MS;
  }
}
