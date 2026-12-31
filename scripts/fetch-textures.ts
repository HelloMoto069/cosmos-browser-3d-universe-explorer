/**
 * Downloads the maps in textures.ts and writes web-sized copies to public/textures, with a manifest
 * of average colours. Run: npm run textures -- [cache folder]
 */
import { createWriteStream, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { TEXTURES, type TextureSpec } from './textures.ts';

const cache = process.argv[2] ?? 'node_modules/.cache/cosmos-textures';
const OUT = 'public/textures';
mkdirSync(cache, { recursive: true });
mkdirSync(OUT, { recursive: true });

async function fetchFile(url: string, triesLeft = 3): Promise<string> {
  const path = join(cache, basename(url));
  if (existsSync(path)) return path;
  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`${response.status} for ${url}`);
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(`${path}.part`));
    renameSync(`${path}.part`, path);
    return path;
  } catch (error) {
    if (triesLeft === 0) throw error;
    return fetchFile(url, triesLeft - 1);
  }
}

interface Entry {
  widths: number[];
  /** Mean colour, used for distant dots and while the map loads. */
  color: string;
  url: string;
  credit: string;
}

async function build(spec: TextureSpec): Promise<[string, Entry]> {
  const file = await fetchFile(spec.url);
  const open = () => sharp(file, { limitInputPixels: false });
  const hex = (channels: { mean: number }[]) => {
    const c = channels.length < 3 ? [channels[0]!, channels[0]!, channels[0]!] : channels;
    return `#${c.slice(0, 3).map((x) => Math.round(x.mean).toString(16).padStart(2, '0')).join('')}`;
  };
  const entry = { widths: spec.widths, url: spec.url, credit: spec.credit };
  if (spec.id === 'saturn_ring') {
    // Only the radial profile matters, so a thin strip is enough.
    const strip = open().resize(2048, 4, { fit: 'fill' });
    await strip.png().toFile(join(OUT, 'saturn_ring.png'));
    return [spec.id, { ...entry, widths: [2048], color: '#ffffff' }];
  }
  let color = '';
  for (const width of spec.widths) {
    const height = width / 2;
    let image = await open().removeAlpha().resize(width, height, { fit: 'fill' }).toColourspace('srgb').png().toBuffer();
    const dx = Math.round((spec.shift ?? 0) * width);
    if (dx) {
      const right = await sharp(image).extract({ left: dx, top: 0, width: width - dx, height }).toBuffer();
      const left = await sharp(image).extract({ left: 0, top: 0, width: dx, height }).toBuffer();
      image = await sharp({ create: { width, height, channels: 3, background: '#000' } })
        .composite([{ input: right, left: 0, top: 0 }, { input: left, left: width - dx, top: 0 }])
        .png()
        .toBuffer();
    }
    if (!color) color = hex((await sharp(image).stats()).channels);
    await sharp(image).jpeg({ quality: 80, mozjpeg: true }).toFile(join(OUT, `${spec.id}_${width / 1024}k.jpg`));
  }
  return [spec.id, { ...entry, color }];
}

const entries = new Map<string, Entry>();
const queue = [...TEXTURES];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let spec = queue.shift(); spec; spec = queue.shift()) {
      const [id, entry] = await build(spec);
      entries.set(id, entry);
    }
  }),
);
const sorted = Object.fromEntries(TEXTURES.map((t) => [t.id, entries.get(t.id)!]));
writeFileSync('data/textures.json', `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`Wrote ${entries.size} maps to ${OUT}`);
