/**
 * JPL's long-term planet table covers 3000 BC to 3000 AD, given here as days since J2000. Further
 * out its formulas run away. Shapes and tilts then stay as they were at the edge, and bodies keep
 * going round at their average speed.
 */
const J2000 = Date.UTC(2000, 0, 1, 12);
const yearStart = (year: number): number => (new Date(0).setUTCFullYear(year, 0, 1) - J2000) / 864e5;
export const DATA_FROM = yearStart(-2999);
export const DATA_TO = yearStart(3000);

export const insideData = (days: number): number => Math.min(DATA_TO, Math.max(DATA_FROM, days));

/** Orbits and days that repeat more often than this each second are held still. Faster flashes of light can harm people. */
const MOST_TURNS = 3;
/** Whether something repeating every `period` days would only flicker. `rate` is simulated per real second. */
export const tooFast = (rate: number, period: number): boolean => Math.abs(rate) / 86_400 / Math.abs(period) > MOST_TURNS;
