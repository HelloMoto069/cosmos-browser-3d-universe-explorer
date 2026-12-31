/** Saves JPL Horizons positions as an independent reference for the tests. Run: npm run reference */
import { mkdirSync, writeFileSync } from 'node:fs';
import { BODIES } from './bodies.ts';
import { positions, type Row } from './horizons.ts';

/** Julian dates (TDB) from 1800 to 2050, plus some close together to check fast moons. */
const DATES = [
  2378500.5, 2396758.5, 2415020.5, 2433282.5, 2444239.5, 2451545, 2451550.3, 2455197.5, 2458849.5,
  2460409.25, 2460676.5, 2461405.5, 2465424.5, 2469807.5,
];

const when = { TLIST: DATES.map((d) => `'${d}'`).join(' '), TLIST_TYPE: 'JD' };
const naifOf = new Map(BODIES.map((b) => [b.id, b.naif]));
const out: Record<string, Row[]> = {};
for (const b of BODIES) {
  if (!b.parent) continue;
  out[b.id] = await positions(b.naif, naifOf.get(b.parent)!, when);
}
mkdirSync('tests/fixtures', { recursive: true });
writeFileSync(
  'tests/fixtures/horizons.json',
  `${JSON.stringify({ source: 'JPL Horizons API', note: 'Rows are [JD TDB, x, y, z] in km, ecliptic J2000, relative to the parent body', positions: out })}\n`,
);
console.log(`Saved ${Object.keys(out).length} bodies × ${DATES.length} dates`);
