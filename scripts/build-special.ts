/**
 * Writes data/special-objects.json: the black hole, pulsars and nebulae. Nebulae come from OpenNGC,
 * the rest are published values with their papers named below. Run: npm run special.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const CATALOG = 'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv';
const text = process.env.CACHE ? readFileSync(`${process.env.CACHE}/NGC.csv`, 'utf8') : await (await fetch(CATALOG)).text();
const [head, ...lines] = text.split(/\r?\n/).map((l) => l.split(';'));
const column = (name: string) => head!.indexOf(name);

/** Degrees from "05:35:16.48" or "-05:23:22.8". */
function degrees(s: string, perUnit: number): number {
  const [a, b, c] = s.replace(/^[+-]/, '').split(':').map(Number) as [number, number, number];
  return Number(((s.startsWith('-') ? -1 : 1) * perUnit * (a + b / 60 + c / 3600)).toFixed(6));
}

const CRAB = { distancePc: 1900, distanceFrom: 'Radio parallax of the pulsar, 2023', url: 'https://arxiv.org/abs/2306.01617' };
const ORION = { distancePc: 414, distanceFrom: 'Radio parallax, Menten et al. 2007', url: 'https://arxiv.org/abs/0709.0485' };

const NEBULAE = [
  { id: 'orion-nebula', ngc: 'NGC1976', name: 'Orion Nebula', shape: 'cloud', known: ORION },
  { id: 'crab-nebula', ngc: 'NGC1952', name: 'Crab Nebula', shape: 'remnant', known: CRAB },
  { id: 'eagle-nebula', ngc: 'NGC6611', name: 'Eagle Nebula', shape: 'cloud' },
  { id: 'carina-nebula', ngc: 'NGC3372', name: 'Carina Nebula', shape: 'cloud' },
  { id: 'helix-nebula', ngc: 'NGC7293', name: 'Helix Nebula', shape: 'shell' },
  { id: 'ring-nebula', ngc: 'NGC6720', name: 'Ring Nebula', shape: 'shell' },
  { id: 'cats-eye-nebula', ngc: 'NGC6543', name: 'Cat’s Eye Nebula', shape: 'shell' },
].map(({ id, ngc, name, shape, known }) => {
  const row = lines.find((l) => l[0] === ngc);
  if (!row) throw new Error(`${ngc} is missing from OpenNGC`);
  const value = (key: string) => row[column(key)]!;
  const parallax = Number(value('Pax'));
  if (!known && !(parallax > 0)) throw new Error(`${ngc} has no distance`);
  const major = Number(value('MajAx'));
  return {
    id,
    name,
    kind: 'nebula',
    shape,
    catalogue: ngc.replace(/^NGC0*/, 'NGC '),
    ...(value('M') ? { messier: `M ${Number(value('M'))}` } : {}),
    ra: degrees(value('RA'), 15),
    dec: degrees(value('Dec'), 1),
    /** Full width and height on the sky, in arcminutes. */
    arcminutes: [major, Number(value('MinAx')) || major],
    ...(known ?? { distancePc: Number((1000 / parallax).toPrecision(4)), distanceFrom: 'Parallax listed in OpenNGC', url: 'https://github.com/mattiaverga/OpenNGC' }),
  };
});

const crab = NEBULAE.find((n) => n.id === 'crab-nebula')!;
const TORI = 'https://arxiv.org/abs/0710.4168';
const objects = [
  {
    id: 'sagittarius-a',
    name: 'Sagittarius A*',
    kind: 'blackHole',
    /** In Suns, and parsecs. GRAVITY Collaboration 2022, A&A 657, L12. */
    mass: 4.297e6,
    distancePc: 8277,
    url: 'https://www.aanda.org/10.1051/0004-6361/202142465',
  },
  {
    id: 'crab-pulsar',
    name: 'Crab Pulsar',
    kind: 'pulsar',
    ra: crab.ra,
    dec: crab.dec,
    ...CRAB,
    /** From the spin rate of 29.545 Hz measured in autumn 2025. */
    periodMs: 33.85,
    periodFrom: 'https://arxiv.org/abs/2603.23808',
    /** Position angle on the sky and angle to our line of sight, from fits to X-ray images. */
    spinAxis: [124, 61],
    spinFrom: TORI,
  },
  {
    id: 'vela-pulsar',
    name: 'Vela Pulsar',
    kind: 'pulsar',
    ra: degrees('08:35:20.65525', 15),
    dec: degrees('-45:10:35.1545', 1),
    distancePc: 287,
    distanceFrom: 'Radio parallax, Dodson et al. 2003',
    url: 'https://doi.org/10.1086/378089',
    periodMs: 89.33,
    periodFrom: 'https://en.wikipedia.org/wiki/Vela_Pulsar',
    spinAxis: [130.6, 63.6],
    spinFrom: 'https://arxiv.org/abs/astro-ph/0310155',
  },
  ...NEBULAE,
];
/** NICER, for a neutron star of 1.4 Suns: Miller et al. 2021. */
const neutronStar = { mass: 1.4, radiusKm: 12.45, url: 'https://ntrs.nasa.gov/citations/20210026095' };
writeFileSync('data/special-objects.json', `${JSON.stringify({ catalogue: 'https://github.com/mattiaverga/OpenNGC', neutronStar, objects }, null, 1)}\n`);
console.log(objects.map((o) => `${o.name}: ${o.distancePc} pc`).join('\n'));
