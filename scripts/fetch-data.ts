/**
 * Builds data/solar-system.json from JPL and NAIF tables, and keeps the raw tables in data/raw.
 * Run: npm run data          (add --cached to rebuild from data/raw without the network)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BODIES } from './bodies.ts';

const NAIF = 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/';
const SOURCES = {
  planetElements: 'https://ssd.jpl.nasa.gov/planets/approx_pos.html',
  moonElements: 'https://ssd.jpl.nasa.gov/sats/elem/',
  constants: `${NAIF}pck00011.tpc`,
  gm: `${NAIF}gm_de440.tpc`,
  rings: 'https://naif.jpl.nasa.gov/pub/naif/CASSINI/kernels/pck/cpck31Oct2017.tpc',
};
const cached = process.argv.includes('--cached');
mkdirSync('data/raw', { recursive: true });

async function download(url: string, triesLeft = 3): Promise<string> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} for ${url}`);
    return await response.text();
  } catch (error) {
    if (triesLeft === 0) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return download(url, triesLeft - 1);
  }
}

async function load(url: string, file: string, reduce = (text: string) => text): Promise<string> {
  const path = `data/raw/${file}`;
  if (cached) return readFileSync(path, 'utf8');
  const text = reduce(await download(url));
  writeFileSync(path, text);
  return text;
}

const RING_LINE = /BODY699_RING[1-5](_1)?(_NAME)? +=/;
const cell = (html: string) =>
  html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const number = (text: string | undefined, what: string): number => {
  const value = Number((text ?? '').replace(/[dD]/, 'e'));
  if (!text || !Number.isFinite(value)) throw new Error(`Not a number for ${what}: "${text}"`);
  return value;
};

// Planet elements: the three <pre> tables on the page.
const planetText = await load(SOURCES.planetElements, 'planet-elements.txt', (html) =>
  [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '')).join('\n=====\n'),
);
const planetTables = planetText.split('=====').filter((t) => /Jupiter/.test(t));
if (planetTables.length !== 3) throw new Error(`Expected 3 planet tables, found ${planetTables.length}`);

function planetRow(table: string, row: string) {
  const lines = table.split('\n');
  const at = lines.findIndex((l) => l.trimStart().startsWith(`${row} `));
  const parse = (line: string | undefined) => (line ?? '').trim().split(/\s+/).map((v) => number(v, row));
  const value = parse(lines[at]?.trim().slice(row.length));
  const rate = parse(lines[at + 1]);
  if (at < 0 || value.length !== 6 || rate.length !== 6) throw new Error(`Bad element row: ${row}`);
  return { value, rate };
}
function extraTerms(row: string): number[] | undefined {
  const line = planetTables[2]!.split('\n').find((l) => l.trimStart().startsWith(`${row} `));
  return line?.trim().slice(row.length).trim().split(/\s+/).map((v) => number(v, row));
}

// Moon elements: one table row per moon. Only our rows are kept.
const wanted = new Set(BODIES.map((b) => String(b.naif)));
const moonText = await load(SOURCES.moonElements, 'moon-elements.txt', (html) =>
  [...html.matchAll(/<tr[\s\S]*?<\/tr>/g)]
    .map((m) => [...m[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => cell(c[1]!)))
    .filter((c) => c.includes('Epoch(TDB)') || (c.length > 15 && wanted.has(c[3]!)))
    .map((c) => c.join('|'))
    .join('\n'),
);
const moonRows = new Map(moonText.split('\n').map((l) => l.split('|')).map((c) => [c[3], c]));

// SPICE text kernels: only assignments inside \begindata blocks count.
function kernel(text: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const block of text.split('\\begindata').slice(1)) {
    const data = block.split('\\begintext')[0]!;
    for (const m of data.matchAll(/(BODY\w+)\s*=\s*(?:\(([^)]*)\)|(\S+))/g)) {
      const values = (m[2] ?? m[3]!).trim().split(/[\s,]+/).map((v) => number(v, m[1]!));
      out.set(m[1]!, values);
    }
  }
  return out;
}
const constants = kernel(await load(SOURCES.constants, 'pck00011.tpc'));
const gms = kernel(await load(SOURCES.gm, 'gm_de440.tpc'));
const ringText = await load(SOURCES.rings, 'saturn-rings.txt', (text) =>
  text.split('\n').filter((l) => RING_LINE.test(l)).join('\n'),
);
/** Inner and outer radius in km of a named ring. */
function ring(name: string): [number, number] {
  const key = new RegExp(`(BODY699_RING\\w+)_NAME\\s*= '${name}'`).exec(ringText)?.[1];
  const values = new RegExp(`${key} +=\\s*\\(([^)]*)\\)`).exec(ringText)?.[1]?.trim().split(/\s+/);
  return [number(values?.[0], name), number(values?.[1], name)];
}
/**
 * The ring map is linear in radius. Its scale is set from two sharp edges, given as fractions of
 * its width. The Encke Gap, C ring and F ring then land on their published radii too.
 */
const EDGE_B_OUTER = 5508 / 8192;
const EDGE_A_OUTER = 7708 / 8192;
const kmPerWidth = (ring('A Ring')[1] - ring('B Ring')[1]) / (EDGE_A_OUTER - EDGE_B_OUTER);
const mapInner = ring('B Ring')[1] - EDGE_B_OUTER * kmPerWidth;
const rings = {
  innerKm: ring('C Ring')[0],
  outerKm: ring('A Ring')[1],
  mapInnerKm: Math.round(mapInner),
  mapOuterKm: Math.round(mapInner + kmPerWidth),
};

const need = (map: Map<string, number[]>, key: string): number[] => {
  const v = map.get(key);
  if (!v) throw new Error(`Missing ${key}`);
  return v;
};

const bodies = BODIES.map((b) => {
  const key = `BODY${b.naif}_`;
  const nutation = {
    ra: constants.get(`${key}NUT_PREC_RA`),
    dec: constants.get(`${key}NUT_PREC_DEC`),
    pm: constants.get(`${key}NUT_PREC_PM`),
  };
  const row = moonRows.get(String(b.naif));
  const at = (i: number) => number(row?.[i], `${b.name} column ${i}`);
  if (row && row[6] !== '2000-01-01.5') throw new Error(`Unexpected epoch for ${b.name}: ${row[6]}`);
  return {
    id: b.id,
    naif: b.naif,
    name: b.name,
    parent: b.parent,
    radiiKm: need(constants, `${key}RADII`),
    gm: need(gms, `${key}GM`)[0],
    rotation: {
      ra: need(constants, `${key}POLE_RA`),
      dec: need(constants, `${key}POLE_DEC`),
      pm: need(constants, `${key}PM`),
      ...(nutation.ra || nutation.dec || nutation.pm ? { nutation } : {}),
    },
    ...(b.row
      ? {
          planet: {
            near: planetRow(planetTables[0]!, b.row),
            far: { ...planetRow(planetTables[1]!, b.row), extra: extraTerms(b.row) },
          },
        }
      : {}),
    ...(row
      ? {
          moon: {
            ephemeris: row[4],
            plane: row[5],
            a: at(7),
            e: at(8),
            argPeriapsis: at(9),
            meanAnomaly: at(10),
            inclination: at(11),
            node: at(12),
            periodDays: at(13),
            apsisYears: at(14),
            nodeYears: at(15),
            ...(row[5] === 'Laplace' ? { pole: [at(16), at(17)] } : {}),
          },
        }
      : {}),
  };
});

// Shared nutation/precession angles, per planetary system: pairs or triples of polynomial terms.
const angles: Record<string, { degree: number; terms: number[] }> = {};
for (let system = 1; system <= 8; system++) {
  const terms = constants.get(`BODY${system}_NUT_PREC_ANGLES`);
  if (terms) angles[system] = { degree: constants.get(`BODY${system}_MAX_PHASE_DEGREE`)?.[0] ?? 1, terms };
}

writeFileSync(
  'data/solar-system.json',
  `${JSON.stringify({ sources: SOURCES, nutationAngles: angles, rings, bodies }, null, 1)}\n`,
);
console.log(`Wrote ${bodies.length} bodies`);
