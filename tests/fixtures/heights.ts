import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import type { LoadHeights } from '../../src/engine/terrain/ground';

/** Reads the real height files from disk. */
export const fileHeights: LoadHeights = async (id) =>
  new Uint8Array(inflateRawSync(readFileSync(new URL(`../../public/data/heights/${id}.bin`, import.meta.url))));
