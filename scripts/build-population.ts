/**
 * Counts the real stars near the Sun by brightness and colour, into data/star-population.json.
 * Procedural stars are drawn from this mix. Reads public/data/stars.bin. Run: npm run population.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { StarCatalog } from '../src/engine/stars/catalog';
import type { StarText } from '../src/engine/stars/format';
import { estimateStar } from '../src/engine/stars/starPhysics';

const file = readFileSync('public/data/stars.bin');
const text = JSON.parse(readFileSync('public/data/star-names.json', 'utf8')) as StarText;
const catalog = new StarCatalog(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, text);

const MAGNITUDE_STEP = 0.5;
const COLOR_STEP = 0.1;
/** The catalogue is close to complete down to this brightness as seen from Earth. */
const COMPLETE_TO = 7.5;
/** Beyond this, in parsecs, distances are poor and the disc visibly thins out. */
const FARTHEST = 300;

/** How far out the catalogue misses few stars of this absolute magnitude, in parsecs. */
function completeWithin(absolute: number): number {
  if (absolute >= 12) return 7;
  if (absolute >= 8) return 10;
  if (absolute >= 4.5) return 25;
  return Math.min(FARTHEST, 10 ** ((COMPLETE_TO - absolute + 5) / 5));
}

type Group = 'young' | 'middle' | 'old';
/** Hot and very luminous stars burn out young. Sun-like and redder stars are of any age. */
function groupOf(absolute: number, colorIndex: number): Group {
  if (absolute < -3.5 || (colorIndex < 0 && absolute < 6)) return 'young';
  return colorIndex < 0.5 && absolute < 6 ? 'middle' : 'old';
}

const bins = new Map<string, { magnitude: number; colorIndex: number; group: Group; density: number }>();
const byLetter: Record<string, number> = {};
let coloured = 0;
let all = 0;
for (let i = 1; i < catalog.count; i++) {
  const absolute = catalog.magnitude(i);
  const reach = completeWithin(absolute);
  if (catalog.distance(i) >= reach) continue;
  const density = 3 / (4 * Math.PI * reach ** 3);
  all += density;
  const colorIndex = catalog.colorIndex(i);
  if (colorIndex === null) continue;
  coloured += density;
  const letter = /^s?d?([OBAFGKMD])/.exec(catalog.spectralType(i))?.[1] ?? '?';
  byLetter[letter] = (byLetter[letter] ?? 0) + density;
  const m = Math.floor(absolute / MAGNITUDE_STEP);
  const c = Math.floor(colorIndex / COLOR_STEP);
  const group = groupOf((m + 0.5) * MAGNITUDE_STEP, (c + 0.5) * COLOR_STEP);
  const bin = bins.get(`${m}:${c}`) ?? { magnitude: m * MAGNITUDE_STEP, colorIndex: c * COLOR_STEP, group, density: 0 };
  bin.density += density;
  bins.set(`${m}:${c}`, bin);
}

// Stars without a measured colour are shared out among the others.
const share = all / coloured;
const rows = [...bins.values()]
  .toSorted((a, b) => a.magnitude - b.magnitude || a.colorIndex - b.colorIndex)
  .map((b) => [b.magnitude, Number(b.colorIndex.toFixed(1)), b.group, Number((b.density * share).toPrecision(4))] as const);

/** Light given off by each group, and its mix of colours. The Sun's output in visible light is 1. */
const light = Object.fromEntries(
  (['young', 'middle', 'old'] as const).map((group) => {
    const rgb = [0, 0, 0];
    for (const [m, c, g, density] of rows) {
      if (g !== group) continue;
      const output = density * 10 ** (0.4 * (4.85 - m - MAGNITUDE_STEP / 2));
      const { color } = estimateStar(m + MAGNITUDE_STEP / 2, c + COLOR_STEP / 2, '');
      const luminance = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
      color.forEach((v, k) => (rgb[k]! += (v / luminance) * output));
    }
    return [group, rgb.map((v) => Number(v.toPrecision(4)))];
  }),
);

writeFileSync(
  'data/star-population.json',
  `${JSON.stringify({
    source: 'Counted from the HYG Database v4.1, CC BY-SA 4.0',
    columns: ['absoluteMagnitude', 'colorIndex', 'group', 'starsPerCubicParsec'],
    magnitudeStep: MAGNITUDE_STEP,
    colorStep: COLOR_STEP,
    light,
    rows,
  }).replaceAll('],[', '],\n[')}\n`,
);
const percent = Object.entries(byLetter).map(([k, v]) => `${k} ${((100 * v) / coloured).toFixed(2)}%`);
console.log(`${rows.length} bins, ${(all).toFixed(4)} stars per cubic parsec; ${percent.join(', ')}\nlight`, light);
