/**
 * Turns the HYG star catalogue into public/data/stars.bin and star-names.json, and the table of
 * typical dwarf stars into data/dwarf-stars.json.
 * Run: npm run stars. Set CACHE to keep the downloads somewhere other than the temporary folder.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { set, vec3, type Vec3d } from '../src/engine/core/vec3d';
import { equatorialToEcliptic } from '../src/engine/sim/rotation';
import { toScene } from '../src/engine/solarSystem';
import { blocks, byteLength, DECI, HEADER_BYTES, MAGIC, MILLI, NO_COLOR, PC_PER_YEAR, UNPLACED_DISTANCE, VERSION, type StarText } from '../src/engine/stars/format';
import { LINK } from '../src/engine/stars/starSystems';

const GITHUB = 'https://raw.githubusercontent.com/';
const SOURCES = {
  'hygdata_v41.csv': `${GITHUB}astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv`,
  'lines.json': `${GITHUB}ofrohn/d3-celestial/master/data/constellations.lines.json`,
  'cons.json': `${GITHUB}ofrohn/d3-celestial/master/data/constellations.json`,
  'dwarfs.txt': `${GITHUB}dsavransky/MeanStars/main/MeanStars/EEM_dwarf_UBVIJHK_colors_Teff.txt`,
};
/** HYG marks a missing or doubtful distance with 100000 parsecs. */
const NO_DISTANCE = 100_000;
const NAKED_EYE = 6.5;
/** No star in the catalogue really moves faster, in km/s. It would leave the galaxy, so its distance must be wrong. */
const FASTEST = 600;
const DEG = Math.PI / 180;

const cache = process.env.CACHE ?? join(tmpdir(), 'cosmos-stars');
mkdirSync(cache, { recursive: true });

async function load(file: keyof typeof SOURCES): Promise<string> {
  const path = join(cache, file);
  if (!existsSync(path)) {
    const response = await fetch(SOURCES[file]);
    if (!response.ok) throw new Error(`${SOURCES[file]}: HTTP ${response.status}`);
    writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  }
  return readFileSync(path, 'utf8');
}

/** The catalogue quotes some fields, but none contains a line break. */
const cells = (line: string): string[] =>
  Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g), (m) => m[1] ?? m[2] ?? '');

const [header, ...rows] = (await load('hygdata_v41.csv')).split(/\r?\n/).filter(Boolean);
const column = new Map(cells(header!).map((name, i) => [name, i]));

interface Star {
  position: Vec3d;
  /** km/s relative to the Sun, along scene axes. */
  velocity: Vec3d;
  approach: number;
  apparent: number;
  absolute: number;
  colorIndex: number | null;
  spectral: string;
  hip: number;
  name: string;
  designation: string;
  known: boolean;
}

const GREEK: Record<string, string> = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ',
  Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ',
  Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

function parse(line: string): Star {
  const row = cells(line);
  const get = (name: string) => row[column.get(name)!]!.trim();
  const num = (name: string) => {
    const value = Number(get(name));
    if (get(name) === '' || !Number.isFinite(value)) throw new Error(`Star ${get('id')}: no ${name}`);
    return value;
  };
  const known = num('dist') < NO_DISTANCE;
  const sun = get('id') === '0';
  const [ra, dec] = [num('ra') * 15 * DEG, num('dec') * DEG];
  // From the coordinates, which are for the year 2000. HYG's own x, y, z differ for fast stars.
  const r = known ? num('dist') : 1;
  const equatorial = vec3(
    r * Math.cos(dec) * Math.cos(ra),
    r * Math.cos(dec) * Math.sin(ra),
    r * Math.sin(dec),
  );
  const position = sun ? vec3() : toScene(vec3(), equatorialToEcliptic(vec3(), equatorial));
  // Motion across the sky, in radians a year, and along the line of sight, in km/s.
  const reach = known ? num('dist') : UNPLACED_DISTANCE;
  const [east, north, approach] = sun ? [0, 0, 0] : [num('pmrarad') * reach / PC_PER_YEAR, num('pmdecrad') * reach / PC_PER_YEAR, num('rv')];
  const motion = vec3(
    -east * Math.sin(ra) - north * Math.sin(dec) * Math.cos(ra) + approach * Math.cos(dec) * Math.cos(ra),
    east * Math.cos(ra) - north * Math.sin(dec) * Math.sin(ra) + approach * Math.cos(dec) * Math.sin(ra),
    north * Math.cos(dec) + approach * Math.sin(dec),
  );
  const velocity = toScene(vec3(), equatorialToEcliptic(vec3(), motion));
  const [letter, power] = get('bayer').split('-');
  const greek = letter && (GREEK[letter] ?? letter) + (power ?? '').replace(/\d/g, (d) => SUPERSCRIPT[+d]!);
  const inConstellation = greek || get('flam');
  const other = get('gl') || (get('hd') && `HD ${get('hd')}`) || `HYG ${get('id')}`;
  const hip = Number(get('hip'));
  return {
    position,
    velocity,
    approach,
    apparent: num('mag'),
    absolute: num('absmag'),
    colorIndex: get('ci') === '' ? null : num('ci'),
    spectral: get('spect'),
    hip,
    name: sun ? 'Sun' : get('proper'),
    designation: inConstellation ? `${inConstellation} ${get('con')}` : hip ? '' : other,
    known,
  };
}

const all = rows.map(parse);
const known = all.filter((s) => s.known);
const unplaced = all.filter((s) => !s.known && s.apparent < NAKED_EYE);
// Brightest first, and the Sun first of all. Ties keep catalogue order, so the result is repeatable.
const byBrightness = (a: Star, b: Star) => a.apparent - b.apparent;
const stars = [...known.toSorted(byBrightness), ...unplaced.toSorted(byBrightness)];
if (stars[0]!.name !== 'Sun') throw new Error('The Sun is not first');

const spectralTypes = [...new Set(stars.map((s) => s.spectral))].toSorted();
const spectralIndex = new Map(spectralTypes.map((s, i) => [s, i]));
if (spectralTypes.length > 65_535) throw new Error('Too many spectral types');

const buffer = new ArrayBuffer(byteLength(stars.length));
new Uint32Array(buffer, 0, HEADER_BYTES / 4).set([MAGIC, VERSION, known.length, unplaced.length]);
const out = blocks(buffer, stars.length);
const milli = (value: number): number => {
  const v = Math.round(value * MILLI);
  if (Math.abs(v) > 32_767) throw new Error(`${value} does not fit`);
  return v;
};
const text: StarText = { spectralTypes, names: {}, designations: {}, constellations: [] };
stars.forEach((s, i) => {
  out.positions.set([s.position.x, s.position.y, s.position.z], i * 3);
  out.hip[i] = s.hip;
  out.magnitude[i] = milli(s.known ? s.absolute : s.apparent);
  out.colorIndex[i] = s.colorIndex === null ? NO_COLOR : milli(s.colorIndex);
  out.spectral[i] = spectralIndex.get(s.spectral)!;
  if (s.name) text.names[i] = s.name;
  if (s.designation) text.designations[i] = s.designation;
});

const doubtful = stars.filter((s) => Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z) > FASTEST);
for (const s of doubtful) set(s.velocity, 0, 0, 0);
/** Stars of one system orbit each other, so they share the motion of the brightest. Its orbit is not in the data. */
const at = out.positions;
const alongX = Array.from({ length: known.length - 1 }, (_, i) => i + 1).toSorted((a, b) => at[a * 3]! - at[b * 3]!);
const system = new Map(alongX.map((i) => [i, [i]]));
alongX.forEach((a, from) => {
  for (let k = from + 1; k < alongX.length; k++) {
    const b = alongX[k]!;
    if (at[b * 3]! - at[a * 3]! > LINK) break;
    const [one, two] = [system.get(a)!, system.get(b)!];
    if (one === two || Math.hypot(at[a * 3]! - at[b * 3]!, at[a * 3 + 1]! - at[b * 3 + 1]!, at[a * 3 + 2]! - at[b * 3 + 2]!) > LINK) continue;
    one.push(...two);
    for (const m of two) system.set(m, one);
  }
});
let shared = 0;
for (const members of new Set(system.values())) {
  if (members.length === 1) continue;
  members.sort((a, b) => a - b);
  shared += members.length;
  const primary = members.reduce((a, b) => (out.magnitude[b]! < out.magnitude[a]! ? b : a));
  for (const m of members) if (m !== primary) stars[m]!.velocity = { ...stars[primary]!.velocity };
}
stars.forEach((s, i) => {
  out.velocity.set([s.velocity.x, s.velocity.y, s.velocity.z].map((v) => Math.round(v * DECI)), i * 3);
});

/** Constellation lines come as sky coordinates. Each point is matched to a star. */
const bright = stars
  .map((s, index) => ({ s, index, r: Math.hypot(s.position.x, s.position.y, s.position.z) }))
  .filter(({ s, index }) => index > 0 && s.apparent < 7);
let worst = 0;
function match([lon, lat]: [number, number]): number {
  const [ra, dec] = [lon * DEG, lat * DEG];
  const d = set(vec3(), Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
  toScene(d, equatorialToEcliptic(vec3(), d));
  const near = bright
    .map(({ s, index, r }) => ({
      index,
      apparent: s.apparent,
      angle: Math.acos(Math.min(1, (s.position.x * d.x + s.position.y * d.y + s.position.z * d.z) / r)) / DEG,
    }))
    .filter((c) => c.angle < 0.1)
    .toSorted((a, b) => a.apparent - b.apparent);
  if (!near[0]) throw new Error(`No star at ${lon}, ${lat}`);
  worst = Math.max(worst, near[0].angle);
  return near[0].index;
}
interface Features<G, P> {
  features: { id: string; properties: P; geometry: { coordinates: G } }[];
}
const lineSet = JSON.parse(await load('lines.json')) as Features<[number, number][][], object>;
const nameSet = JSON.parse(await load('cons.json')) as Features<unknown, { name: string }>;
const failures: string[] = [];
for (const f of lineSet.features) {
  const name = nameSet.features.find((n) => n.id === f.id)?.properties.name;
  if (!name) throw new Error(`No name for constellation ${f.id}`);
  const lines = f.geometry.coordinates.map((line) =>
    line.map((p) => {
      try {
        return match(p);
      } catch (error) {
        failures.push(`${name}: ${String(error)}`);
        return -1;
      }
    }),
  );
  text.constellations.push({ name, lines });
}
if (failures.length > 0) throw new Error(`Constellation points without a clear star:\n${failures.join('\n')}`);

mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/stars.bin', Buffer.from(buffer));
writeFileSync('public/data/star-names.json', JSON.stringify(text));

/** Spectral type, temperature (K), radius (Suns), absolute magnitude, B-V and mass (Suns) of typical dwarfs. */
const dwarfs = (await load('dwarfs.txt'))
  .split('\n')
  .filter((l) => /^[OBAFGKM]\d/.test(l))
  .map((l) => l.trim().split(/\s+/))
  .map((c) => [c[0]!.replace(/V$/, ''), Number(c[1]), Number(c[6]), Number(c[7]), Number(c[8]), Number(c[30])] as const)
  .filter((r) => r.slice(1).every((v) => Number.isFinite(v)));
writeFileSync(
  'data/dwarf-stars.json',
  `${JSON.stringify({ source: SOURCES['dwarfs.txt'], columns: ['type', 'temperature', 'radius', 'absoluteMagnitude', 'colorIndex', 'mass'], rows: dwarfs }).replaceAll('],', '],\n')}\n`,
);

console.log(
  [
    `${all.length} rows; ${known.length} with a distance; ${unplaced.length} naked-eye stars without one;`,
    `${all.length - known.length - unplaced.length} fainter ones dropped; ${known.filter((s) => s.colorIndex === null).length} without a colour`,
    `\n${Object.keys(text.names).length} names, ${Object.keys(text.designations).length} designations, ${spectralTypes.length} spectral types`,
    `\n${text.constellations.length} constellations, worst line match ${worst.toFixed(3)} degrees; ${dwarfs.length} dwarf types`,
    `\n${stars.filter((s) => s.approach === 0).length} without a speed along the line of sight; ${doubtful.length} too fast to be true, kept still; ${shared} in shared systems`,
    `\nstars.bin ${(buffer.byteLength / 1e6).toFixed(2)} MB, star-names.json ${(JSON.stringify(text).length / 1e3).toFixed(0)} kB`,
  ].join(' '),
);
