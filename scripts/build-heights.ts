/**
 * Downloads real height maps, averages them down, and writes compact grids to public/data/heights
 * with a manifest in data/heights.json. The originals, up to 8.5 GB, are read in parts and not kept.
 * Run: npm run heights
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import sharp from 'sharp';

const OUT = 'public/data/heights';
const USGS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic';
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
mkdirSync(OUT, { recursive: true });

/** Rows from the north pole, columns from longitude -180. Values in metres at cell centres. */
interface Grid {
  width: number;
  height: number;
  metres: Float64Array;
}

interface World {
  id: string;
  width: number;
  /** Metres per stored step. */
  step: number;
  load: (width: number) => Promise<Grid>;
  /** Known places, to catch a flipped or shifted map: name, latitude, longitude, expected range. */
  checks: [string, number, number, number, number][];
}

async function bytes(url: string, from?: number, count?: number, tries = 5): Promise<Buffer> {
  try {
    const headers: Record<string, string> = from === undefined ? {} : { Range: `bytes=${from}-${from + count! - 1}` };
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(`${r.status} for ${url}`);
    const b = Buffer.from(await r.arrayBuffer());
    if (count !== undefined && b.length !== count) throw new Error(`Short read of ${url}`);
    return b;
  } catch (error) {
    if (tries <= 1) throw error;
    await new Promise((done) => setTimeout(done, 1000));
    return bytes(url, from, count, tries - 1);
  }
}

async function inParallel(count: number, workers: number, job: (i: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < count) await job(next++);
  }));
}

/** Where the rows of an uncompressed 16-bit TIFF start. */
async function tiffRows(url: string): Promise<{ width: number; height: number; start: number }> {
  const head = await bytes(url, 0, 16);
  const big = head.readUInt16LE(2) === 43;
  const at = big ? Number(head.readBigUInt64LE(8)) : head.readUInt32LE(4);
  const dir = await bytes(url, at, big ? 8 + 18 * 20 : 2 + 17 * 12);
  const tags = new Map<number, number>();
  for (let i = 0; i < 17; i++) {
    const o = big ? 8 + 20 * i : 2 + 12 * i;
    const short = dir.readUInt16LE(o + 2) === 3;
    const v = o + (big ? 12 : 8);
    tags.set(dir.readUInt16LE(o), short ? dir.readUInt16LE(v) : big ? Number(dir.readBigUInt64LE(v)) : dir.readUInt32LE(v));
  }
  const [width, height] = [tags.get(256)!, tags.get(257)!];
  if (tags.get(258) !== 16 || tags.get(259) !== 1 || tags.get(278) !== 1) throw new Error(`Unexpected layout: ${url}`);
  const size = big ? 8 : 4;
  const offsets = await bytes(url, tags.get(273)!, height * size);
  const read = (i: number) => (big ? Number(offsets.readBigUInt64LE(i * 8)) : offsets.readUInt32LE(i * 4));
  const start = read(0);
  for (let i = 1; i < height; i++) if (read(i) !== start + i * width * 2) throw new Error(`Rows are not in order: ${url}`);
  return { width, height, start };
}

/** `shift` turns the map by a share of its width. `scale` converts stored numbers to metres. */
const usgs = (file: string, scale: number, shift: number) => async (width: number): Promise<Grid> => {
  const url = `${USGS}/${file}`;
  const src = await tiffRows(url);
  const height = width / 2;
  const sum = new Float64Array(width * height);
  const count = new Float64Array(width * height);
  const rows = 48;
  await inParallel(Math.ceil(src.height / rows), 12, async (part) => {
    const first = part * rows;
    const n = Math.min(rows, src.height - first);
    const data = await bytes(url, src.start + first * src.width * 2, n * src.width * 2);
    const v = new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    for (let y = 0; y < n; y++) {
      const row = Math.floor(((first + y + 0.5) * height) / src.height) * width;
      for (let x = 0; x < src.width; x++) {
        const h = v[y * src.width + x]!;
        if (h <= -32767) continue;
        const col = Math.floor((((x + 0.5) / src.width + shift) % 1) * width);
        sum[row + col]! += h;
        count[row + col]!++;
      }
    }
  });
  const missing = count.reduce((a, c) => a + (c === 0 ? 1 : 0), 0);
  if (missing) console.log(`  ${missing} empty cells set to 0`);
  return { width, height, metres: sum.map((s, i) => (count[i]! ? (s * scale) / count[i]! : 0)) };
};

/** Earth from web map tiles, whose square projection stops at 85 degrees north and south. */
async function earth(width: number): Promise<Grid> {
  const zoom = 5;
  const n = 2 ** zoom;
  const size = n * 256;
  const world = new Float32Array(size * size);
  await inParallel(n * n, 24, async (i) => {
    const [tx, ty] = [i % n, Math.floor(i / n)];
    const { data, info } = await sharp(await bytes(`${TILES}/${zoom}/${tx}/${ty}.png`)).raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const o = (y * 256 + x) * info.channels;
        world[(ty * 256 + y) * size + tx * 256 + x] = data[o]! * 256 + data[o + 1]! + data[o + 2]! / 256 - 32768;
      }
  });
  const height = width / 2;
  const metres = new Float64Array(width * height);
  const sub = 4;
  for (let y = 0; y < height; y++)
    for (let sy = 0; sy < sub; sy++) {
      const lat = (0.5 - (y + (sy + 0.5) / sub) / height) * Math.PI;
      const my = 0.5 - Math.asinh(Math.tan(lat)) / (2 * Math.PI);
      const row = Math.min(size - 1, Math.max(0, Math.floor(my * size)));
      for (let x = 0; x < width; x++)
        for (let sx = 0; sx < sub; sx++)
          metres[y * width + x]! += world[row * size + Math.floor(((x + (sx + 0.5) / sub) / width) * size)]! / sub ** 2;
    }
  // Beyond the tiles, fade from their last row to its mean, so no spokes meet at the pole.
  const edge = Math.ceil((1 - 85.05 / 90) * 0.5 * height);
  for (const [last, step] of [[edge, -1], [height - 1 - edge, 1]] as const) {
    const row = metres.slice(last * width, (last + 1) * width);
    const mean = row.reduce((a, b) => a + b, 0) / width;
    for (let k = 1; k <= edge; k++) {
      const t = k / edge;
      for (let x = 0; x < width; x++) metres[(last + step * k) * width + x] = row[x]! + (mean - row[x]!) * t * t * (3 - 2 * t);
    }
  }
  return { width, height, metres };
}

const WORLDS: World[] = [
  { id: 'earth', width: 4096, step: 4, load: earth, checks: [
    ['Everest', 27.99, 86.93, 5000, 8849], ['Mariana Trench', 11.35, 142.2, -11000, -7500],
    ['Amazon basin', -3.1, -60, 0, 150], ['Tibet', 33, 88, 4500, 5500], ['Mid Pacific', 0, -140, -5500, -3500]] },
  { id: 'moon', width: 2048, step: 4, load: usgs('Lunar_LRO_LOLA_Global_LDEM_118m_Mar2014.tif', 0.5, 0), checks: [
    ['Aitken basin', -53, -169, -8000, -3500], ['Far side highlands', 5, -158, 4000, 11000], ['Mare Imbrium', 33, -16, -4000, -1500]] },
  { id: 'mars', width: 2048, step: 4, load: usgs('Mars_MGS_MOLA_DEM_mosaic_global_463m.tif', 1, 0), checks: [
    ['Olympus Mons', 18.65, -133.8, 17000, 22000], ['Hellas', -42.4, 70.5, -8300, -5500], ['Valles Marineris', -9.8, -76, -6000, 0]] },
  { id: 'mercury', width: 2048, step: 4, load: usgs('Mercury_Messenger_USGS_DEM_Global_665m_v2.tif', 0.5, 0.5), checks: [
    ['Caloris basin floor', 28, 158, -3500, 500], ['Rachmaninoff', 27.6, 57.6, -6000, -2500]] },
];

/** Each value is stored as its difference from a guess made from its neighbours, in two byte planes. */
function pack(g: Grid, step: number): { data: Buffer; min: number; max: number } {
  const q = Int32Array.from(g.metres, (m) => Math.round(m / step));
  const planes = new Uint8Array(q.length * 2);
  let [min, max] = [Infinity, -Infinity];
  for (let y = 0, i = 0; y < g.height; y++)
    for (let x = 0; x < g.width; x++, i++) {
      const left = x ? q[i - 1]! : 0;
      const up = y ? q[i - g.width]! : 0;
      const corner = x && y ? q[i - g.width - 1]! : 0;
      const d = (q[i]! - (left + up - corner)) & 0xffff;
      const zigzag = ((d << 1) ^ (d & 0x8000 ? 0xffff : 0)) & 0xffff;
      planes[i] = zigzag >> 8;
      planes[q.length + i] = zigzag & 255;
      min = Math.min(min, q[i]! * step);
      max = Math.max(max, q[i]! * step);
    }
  return { data: deflateRawSync(planes, { level: 9 }), min, max };
}

const wanted = process.argv.slice(2);
const manifest: Record<string, { width: number; step: number; min: number; max: number }> = {};
for (const w of WORLDS.filter((x) => !wanted.length || wanted.includes(x.id))) {
  const t = Date.now();
  const g = await w.load(w.width);
  for (const [name, lat, lon, low, high] of w.checks) {
    // The best match within two cells: a peak may straddle a border.
    const [cx, cy] = [Math.floor((lon / 360 + 0.5) * g.width), Math.floor((0.5 - lat / 180) * g.height)];
    const near = [-2, -1, 0, 1, 2].flatMap((dy) => [-2, -1, 0, 1, 2].map((dx) => g.metres[(cy + dy) * g.width + ((cx + dx + g.width) % g.width)]!));
    const [lo, hi] = [Math.min(...near), Math.max(...near)];
    console.log(`  ${name}: ${Math.round(lo)} to ${Math.round(hi)} m`);
    if (hi < low || lo > high) throw new Error(`${name} should be between ${low} and ${high} m`);
  }
  const { data, min, max } = pack(g, w.step);
  writeFileSync(`${OUT}/${w.id}.bin`, data);
  manifest[w.id] = { width: w.width, step: w.step, min, max };
  console.log(`${w.id}: ${(data.length / 1e6).toFixed(1)} MB, ${min} to ${max} m, ${((Date.now() - t) / 1000).toFixed(0)} s`);
}
if (!wanted.length) writeFileSync('data/heights.json', `${JSON.stringify(manifest, null, 1)}\n`);
